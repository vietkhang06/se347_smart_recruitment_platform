"""Exercise V7 reconciliation guards on an already-restored disposable COPY database."""
import argparse
import json
from pathlib import Path
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file', required=True)
    parser.add_argument('--project-name', required=True)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    if not args.project_name.startswith('matchajob-p6-copy-'):
        parser.error('Only an offline matchajob-p6-copy-* project is supported.')
    repo = Path(__file__).resolve().parent.parent
    compose = ['docker', 'compose', '--env-file', args.env_file, '-p', args.project_name]
    results = []

    def sql(query):
        return subprocess.check_output(compose + ['exec', '-T', 'database', 'sh', '-c',
            'psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],
            input=query, cwd=repo, text=True, encoding='utf-8').strip()

    def check(label, ok):
        results.append(dict(case=label, status='PASS' if ok else 'FAIL'))
        Path(args.output).write_text(json.dumps(results, indent=2), encoding='utf-8')
        print(results[-1], flush=True)
        assert ok, label

    tool = ['powershell', '-NoProfile', '-File', 'scripts/reconcile-v7-copy.ps1',
            '-EnvFile', args.env_file, '-ProjectName', args.project_name]

    def run(extra=(), allowed=True):
        result = subprocess.run(tool + list(extra), cwd=repo, capture_output=True, text=True, encoding='utf-8', errors='replace')
        print(result.stdout, flush=True)
        if not allowed:
            print(result.stderr[-1500:], flush=True)
        return result.returncode

    original = sql("SELECT checksum FROM flyway_schema_history WHERE version='7'")
    history_before = sql('SELECT json_agg(to_jsonb(h) ORDER BY installed_rank) FROM flyway_schema_history h')
    other_before = sql("SELECT json_agg(to_jsonb(h) ORDER BY installed_rank) FROM flyway_schema_history h WHERE version<>'7'")
    check('Dry-run known legacy checksum/schema', run() == 0)
    check('Dry-run leaves all history untouched', sql('SELECT json_agg(to_jsonb(h) ORDER BY installed_rank) FROM flyway_schema_history h') == history_before)
    check('Wrong database confirmation refused', run(['-Apply', '-ConfirmDatabase', 'NOT_THE_DATABASE'], False) != 0)
    try:
        sql("UPDATE flyway_schema_history SET checksum=123456 WHERE version='7'")
        check('Unknown checksum refused', run(allowed=False) != 0)
        check('Unknown checksum not overwritten', sql("SELECT checksum FROM flyway_schema_history WHERE version='7'") == '123456')
    finally:
        sql(f"UPDATE flyway_schema_history SET checksum={original} WHERE version='7'")
    try:
        sql('ALTER INDEX idx_jobs_created_at RENAME TO p6_saved_idx_jobs_created_at; CREATE INDEX idx_jobs_created_at ON jobs(category_id)')
        check('Wrong index definition refused', run(allowed=False) != 0)
    finally:
        sql('DROP INDEX IF EXISTS idx_jobs_created_at; ALTER INDEX p6_saved_idx_jobs_created_at RENAME TO idx_jobs_created_at')
    db_name = sql('SELECT current_database()')
    check('Explicit V7 reconciliation with backup', run(['-Apply', '-ConfirmDatabase', db_name]) == 0)
    check('V7 now matches current artifact', sql("SELECT checksum FROM flyway_schema_history WHERE version='7'") == '1971385371')
    check('All other migration history preserved', sql("SELECT json_agg(to_jsonb(h) ORDER BY installed_rank) FROM flyway_schema_history h WHERE version<>'7'") == other_before)
    after = sql('SELECT json_agg(to_jsonb(h) ORDER BY installed_rank) FROM flyway_schema_history h')
    check('Second application idempotent', run(['-Apply', '-ConfirmDatabase', db_name]) == 0)
    check('Second application leaves history identical', sql('SELECT json_agg(to_jsonb(h) ORDER BY installed_rank) FROM flyway_schema_history h') == after)


if __name__ == '__main__':
    main()
