"""Exercise existing V7 reconciliation SQL on a disposable database copy only."""
import argparse,json
from pathlib import Path
from phase7_ops import Ops,ROOT

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file',required=True);parser.add_argument('--dump',required=True);parser.add_argument('--output',required=True)
    parser.add_argument('--project-name',required=True)
    args=parser.parse_args()
    if not args.project_name.startswith(('matchajob-gk-copy-', 'matchajob-gk-test-')):
        parser.error('Use a dedicated GK copy or test project')
    ops=Ops(args.project_name,args.env_file);ops.require_database()
    database='matchajob_gk_v7_copy';results=[]
    def sql(query,apply=False):
        return ops.cc('exec','-T','database','sh','-c','psql -X -At -v ON_ERROR_STOP=1 -v apply='+str(apply).lower()+' -U "$POSTGRES_USER" -d '+database,data=query.encode()).decode().strip()
    def check(case,ok):
        results.append({'case':case,'status':'PASS' if ok else 'FAIL'})
        Path(args.output).write_text(json.dumps(results,indent=2),encoding='utf-8')
        print(('PASS ' if ok else 'FAIL ')+case,flush=True)
        if not ok:raise AssertionError(case)
    script=(ROOT/'scripts/reconcile-v7-copy.sql').read_text(encoding='utf-8')
    ops.sql('CREATE DATABASE '+database)
    try:
        ops.cc('cp',str(Path(args.dump).resolve()),'database:/tmp/gk-v7-copy.dump')
        ops.cc('exec','-T','database','sh','-c','pg_restore --no-owner --exit-on-error -U "$POSTGRES_USER" -d '+database+' /tmp/gk-v7-copy.dump')
        before=sql("SELECT row_to_json(t)::text FROM flyway_schema_history t WHERE version='7'")
        sql(script)
        check('V7 dry-run preserves input history',before==sql("SELECT row_to_json(t)::text FROM flyway_schema_history t WHERE version='7'"))
        sql("UPDATE flyway_schema_history SET checksum=-642267012 WHERE version='7'")
        sql(script)
        check('V7 legacy -642267012 dry-run preserves history',sql("SELECT checksum FROM flyway_schema_history WHERE version='7'")=='-642267012')
        sql(script,True)
        check('V7 legacy -642267012 reconciles on verified copy',sql("SELECT checksum FROM flyway_schema_history WHERE version='7'")=='1971385371')
        sql("UPDATE flyway_schema_history SET checksum=805328429 WHERE version='7'")
        sql(script)
        check('V7 known legacy dry-run keeps legacy checksum',sql("SELECT checksum FROM flyway_schema_history WHERE version='7'")=='805328429')
        sql(script,True)
        check('V7 known legacy apply canonicalizes only reviewed checksum',sql("SELECT checksum FROM flyway_schema_history WHERE version='7'")=='1971385371')
        for case,mutation,expected in [
            ('Unknown V7 checksum rejected',"UPDATE flyway_schema_history SET checksum=42 WHERE version='7'",'Unknown V7 history'),
            ('V7 index drift rejected',"UPDATE flyway_schema_history SET checksum=1971385371 WHERE version='7'; DROP INDEX idx_jobs_created_at; CREATE INDEX idx_jobs_created_at ON jobs(updated_at)",'index drift/missing')]:
            sql(mutation)
            try:sql(script,True)
            except RuntimeError as error:check(case,expected in str(error))
            else:check(case,False)
        check('V7 failed apply leaves checksum unchanged',sql("SELECT checksum FROM flyway_schema_history WHERE version='7'")=='1971385371')
    finally:
        ops.sql('DROP DATABASE '+database+' WITH (FORCE)')
    print('Only a disposable database copy was changed; real team legacy DB remains unverified.',flush=True)

if __name__=='__main__':main()
