"""Fault-inject invalid media metadata on a disposable GK QA project."""
import argparse
from pathlib import Path
import tempfile
import uuid

from phase7_ops import Ops


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project-name', required=True)
    parser.add_argument('--env-file', required=True)
    args = parser.parse_args()
    if not args.project_name.startswith('matchajob-gk-test-'):
        parser.error('Only a dedicated matchajob-gk-test-* project may be changed')

    ops = Ops(args.project_name, args.env_file)
    ops.require_database()
    owner = ops.sql('SELECT id FROM users ORDER BY id LIMIT 1')
    if not owner:
        raise ValueError('QA fixture requires one user')
    wrong_company_pair = ops.sql("SELECT c.id::text || ',' || u.id::text FROM companies c CROSS JOIN users u WHERE u.id<>c.owner_id AND NOT EXISTS (SELECT 1 FROM company_members cm WHERE cm.company_id=c.id AND cm.user_id=u.id) ORDER BY c.id,u.id LIMIT 1")
    if not wrong_company_pair:
        raise ValueError('QA fixture requires one company and two users')
    company, foreign_owner = wrong_company_pair.split(',')
    cases = [
        ('invalid URL', owner, None, 'user_avatar'),
        ('wrong company owner', foreign_owner, company, 'company_logo'),
    ]
    with tempfile.TemporaryDirectory(prefix='p8-media-fault-') as work:
        for index, (label, asset_owner, asset_company, media_type) in enumerate(cases):
            asset_id = str(uuid.uuid4())
            directory = Path(work) / f'backup-{index}'
            company_value = f"'{asset_company}'" if asset_company else 'NULL'
            public_url = '/api/v1/media/wrong-id' if index == 0 else '/api/v1/media/' + asset_id
            try:
                ops.sql(
                    "INSERT INTO media_assets(id,owner_user_id,company_id,media_type,storage_key,public_url,mime_type,file_size_bytes) "
                    f"VALUES ('{asset_id}','{asset_owner}',{company_value},'{media_type}',"
                    f"'{media_type}/{asset_id}.png','{public_url}','image/png',1)"
                )
                try:
                    ops.backup(directory)
                except ValueError as error:
                    if 'Invalid media asset ownership' not in str(error):
                        raise
                else:
                    raise AssertionError('Backup accepted invalid image metadata')
                if (directory / 'manifest.json').exists():
                    raise AssertionError('Failed backup published a PASS manifest')
                backend = ops.cc('ps', '-q', 'backend').decode().strip()
                if not backend:
                    raise AssertionError('Backup did not restart the writer')
                health = ops.run(['docker', 'inspect', '--format', '{{.State.Health.Status}}', backend]).decode().strip()
                if health != 'healthy':
                    raise AssertionError('Writer was not healthy after failed backup')
                print(f'PASS {label} rejected; no manifest; writer healthy')
            finally:
                ops.sql(f"DELETE FROM media_assets WHERE id='{asset_id}'")
    print('PASS synthetic fault rows removed')


if __name__ == '__main__':
    main()
