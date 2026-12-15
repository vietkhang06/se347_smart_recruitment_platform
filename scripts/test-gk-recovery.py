"""Real isolated format-2 recovery acceptance; never target an existing project."""
import argparse
import hashlib
from http.client import HTTPException
import json
import secrets
from pathlib import Path
import shutil
import tempfile
import time
from urllib.request import Request, urlopen
from phase7_ops import Ops, ROOT, sha, read_env


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file',required=True)
    parser.add_argument('--project-name',default='matchajob-gk-test-20261208')
    parser.add_argument('--build-restored-stack',action='store_true',help='Build the restored frontend with its new API URL and prepare normal Compose images')
    parser.add_argument('--state',required=True)
    parser.add_argument('--output',required=True)
    parser.add_argument('--work-directory',required=True)
    parser.add_argument('--resume-after-restore',action='store_true',help='Resume only an interrupted run with exactly the four successful pre-boot checks')
    args=parser.parse_args()
    if not args.project_name.startswith('matchajob-gk-test-'):parser.error('Only a dedicated matchajob-gk-test-* source may be mutated')
    work=Path(args.work_directory).resolve();work.mkdir(exist_ok=args.resume_after_restore,parents=True)
    env=read_env(args.env_file)
    source=Ops(args.project_name,args.env_file);source.require_database()
    state=json.loads(Path(args.state).read_text());results=[]
    if args.resume_after_restore:
        results=json.loads(Path(args.output).read_text())
        expected=['Consistent source DB/CV/media backup','Backup returns with healthy writer','Restore whole-table/schema/object equality BEFORE boot','Refuse restore into existing project']
        if [(r['case'],r['status']) for r in results] != [(case,'PASS') for case in expected]:
            raise ValueError('Resume requires the original four successful pre-boot checks, and no later steps')
        saved=json.loads((work/'positive/manifest.json').read_text())
        if any(sha(work/'positive'/name)!=digest for name,digest in saved['files'].items()):
            raise ValueError('Interrupted run backup artifacts changed')
    def check(case,ok,**details):
        results.append({'case':case,'status':'PASS' if ok else 'FAIL',**details})
        Path(args.output).write_text(json.dumps(results,indent=2),encoding='utf-8')
        print(('PASS ' if ok else 'FAIL ')+case,flush=True)
        if not ok:raise AssertionError(case)
    def rejected(case,operation,reason):
        try:operation()
        except (ValueError,RuntimeError) as error:
            check(case,reason in str(error),error_type=type(error).__name__)
        else:check(case,False)
    def wait_ready(ops):
        for _ in range(90):
            try:
                with urlopen(ops.base_url()+'/actuator/health/readiness',timeout=5) as response:
                    if response.code==200:return
            except (OSError,HTTPException):pass
            time.sleep(2)
        raise RuntimeError('Backend readiness did not recover')
    backup=work/'positive'
    if not args.resume_after_restore:
        manifest=source.backup(backup)
        check('Consistent source DB/CV/media backup',manifest['status']=='PASS',tables=manifest['tables'],cv_objects=manifest['cv_objects'],media_objects=manifest['media_objects'])
        backend_id=source.cc('ps','-q','backend').decode().strip()
        check('Backup returns with healthy writer',source.run(['docker','inspect','--format','{{.State.Health.Status}}',backend_id]).decode().strip()=='healthy')
    wait_ready(source)
    restore_env=work/'restore.env'
    restore_project='matchajob-gk-restore-20261208-'+work.name
    restored_values={**env,'COMPOSE_PROJECT_NAME':restore_project,
        'FRONTEND_HOST_PORT':'48574','BACKEND_HOST_PORT':'48882',
        'MAILPIT_HTTP_PORT':'48526','MAILPIT_SMTP_PORT':'48527','GK_TEST_DATABASE_PORT':'48834',
        'VITE_API_BASE_URL':'http://127.0.0.1:48882/api',
        'APP_CORS_ALLOWED_ORIGINS':'http://127.0.0.1:48574,http://localhost:48574',
        'MAIL_FRONTEND_BASE_URL':'http://127.0.0.1:48574',
        'DEMO_SEED_ENABLED':'false'}
    restore_env.write_text('\n'.join(k+'='+v for k,v in restored_values.items())+'\n')
    target=Ops(restore_project,restore_env)
    if not args.resume_after_restore:
        restored=target.restore(backup)
        check('Restore whole-table/schema/object equality BEFORE boot',restored['before_boot_equality'],tables=restored['tables'])
        rejected('Refuse restore into existing project',lambda:target.restore(backup),'new project')
    else:
        target.require_database()
    if args.build_restored_stack:
        target.cc('build','backend','frontend','ai-worker')
    target.cc('--profile','qa-mail','up','-d','--no-build','--wait','--wait-timeout','300')
    wait_ready(target)
    check('Restored five-service Compose boot',len(target.cc('ps','--status','running','-q').split())==5)
    payload=json.dumps({'email':'gk-demo-candidate@example.test','password':env['GK_SEED_PASSWORD']}).encode()
    with urlopen(Request(target.base_url()+'/v1/auth/login',payload,{'Content-Type':'application/json'}),timeout=30) as response:
        token=json.loads(response.read())['access_token'];check('Login against restored DB',response.code==200)
    for kind,path,expected in [('CV','/v1/candidates/'+state['candidate_id']+'/cv/'+state['cv_id']+'/download',state['cv_sha256']),
                               ('media',state['media_url'].removeprefix('/api'),state['media_sha256'])]:
        with urlopen(Request(target.base_url()+path,headers={'Authorization':'Bearer '+token}),timeout=30) as response:
            digest=hashlib.sha256(response.read()).hexdigest()
            check('Restored '+kind+' HTTP bytes/hash',response.code==200 and digest==expected,sha256=digest)
    # Downloads alone cannot detect a restored volume that appuser cannot write.
    cv_route='/v1/candidates/'+state['candidate_id']+'/cv'
    for kind,route,name,mime,content in [
        ('media','/v1/media?purpose=avatar','restore-write.png','image/png',(ROOT/'backend/src/test/resources/media/gk.png').read_bytes()),
        ('CV',cv_route+'?sync=true','restore-write.pdf','application/pdf',(ROOT/'ai-worker/tests/fixtures/cv_en_backend.pdf').read_bytes()+b'\n% recovery-write-'+secrets.token_hex(8).encode()+b'\n')]:
        boundary='GK'+secrets.token_hex(12)
        body=(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: {mime}\r\n\r\n').encode()+content+f'\r\n--{boundary}--\r\n'.encode()
        with urlopen(Request(target.base_url()+route,body,{'Authorization':'Bearer '+token,'Content-Type':'multipart/form-data; boundary='+boundary}),timeout=120) as response:
            uploaded=json.loads(response.read())
            check('Restored '+kind+' volume writable through upload',response.code==(201 if kind=='media' else 202))
        path=uploaded['url'].removeprefix('/api') if kind=='media' else cv_route+'/'+uploaded['cv_version_id']+'/download'
        with urlopen(Request(target.base_url()+path,headers={'Authorization':'Bearer '+token}),timeout=30) as response:
            check('Restored new '+kind+' upload readback/hash',response.code==200 and hashlib.sha256(response.read()).digest()==hashlib.sha256(content).digest())
    bad=Path(tempfile.mkdtemp(prefix='tampered-',dir=work));shutil.copytree(backup,bad,dirs_exist_ok=True)
    with (bad/'media.tar.gz').open('ab') as stream:stream.write(b'TAMPER')
    invalid_target=Ops(restore_project+'-corrupt',restore_env)
    rejected('Reject changed archive before target creation',lambda:invalid_target.restore(bad),'checksum mismatch')
    check('Checksum rejection created no target containers/volumes',not invalid_target.cc('ps','-aq').strip() and not invalid_target.run(['docker','volume','ls','--filter','label=com.docker.compose.project='+invalid_target.project,'--format','{{.Name}}']).strip())
    for index,name in enumerate(('postgres.dump','cv.tar.gz','media.tar.gz')):
        incomplete=Path(tempfile.mkdtemp(prefix='missing-checksum-',dir=work))
        shutil.copytree(backup,incomplete,dirs_exist_ok=True)
        incomplete_manifest=json.loads((incomplete/'manifest.json').read_text(encoding='utf-8'))
        incomplete_manifest['files'].pop(name)
        (incomplete/'manifest.json').write_text(json.dumps(incomplete_manifest),encoding='utf-8')
        empty=Ops(restore_project+'-missing'+str(index),restore_env)
        rejected('Reject missing checksum '+name,lambda:empty.restore(incomplete),'artifact checksum set')
        check('Missing '+name+' checksum created no target resources',not empty.cc('ps','-aq').strip() and not empty.run(['docker','volume','ls','--filter','label=com.docker.compose.project='+empty.project,'--format','{{.Name}}']).strip())
    # Fault injection touches only this run's own QA object, and restores it in finally.
    key=source.sql("SELECT object_key FROM media_objects WHERE id='"+state['media_id']+"'")
    import re
    if not re.fullmatch(r'[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)',key):raise ValueError('Unexpected QA fixture key')
    volume=source.volume('media_storage')
    def mutate(script):return source.run(['docker','run','--rm','-v',volume+':/source','pgvector/pgvector:pg16','sh','-c',script,'--',key])
    for fault,mutation in [('missing','mv -- "/source/$1" "/source/$1.gk-recovery"'),
                           ('corrupt','cp -p -- "/source/$1" "/source/$1.gk-recovery" && printf corrupt > "/source/$1"')]:
        source.cc('stop','backend')
        mutate('test ! -e "/source/$1.gk-recovery"')
        mutate(mutation)
        fault_directory=Path(tempfile.mkdtemp(prefix='fault-'+fault+'-',dir=work))/'backup'
        try:
            source.cc('start','backend')
            rejected('Backup refuses '+fault+' referenced object',lambda:source.backup(fault_directory),'Missing/corrupt object')
            check('Failed '+fault+' backup publishes no PASS manifest',not (fault_directory/'manifest.json').exists())
            check('Backup finally restarts writer after '+fault+' error',bool(source.cc('ps','-q','backend').strip()))
        finally:
            source.cc('stop','backend')
            mutate('mv -f -- "/source/$1.gk-recovery" "/source/$1"')
            source.cc('start','backend');wait_ready(source)
    with urlopen(source.base_url()+state['media_url'].removeprefix('/api'),timeout=30) as response:
        check('Source bytes restored after fault injection',hashlib.sha256(response.read()).hexdigest()==state['media_sha256'])
    print('Recovery acceptance complete. Backup/env contain private data; do not publish them.',flush=True)


if __name__=='__main__':main()
