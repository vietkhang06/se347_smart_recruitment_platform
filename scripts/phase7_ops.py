"""Isolated demo/test seed and consistent DB/CV/media backup/restore. Python stdlib only."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import secrets
import subprocess
import tarfile
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent


def read_env(path):
    values = {}
    for line in Path(path).read_text(encoding='utf-8-sig').splitlines():
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        key, separator, value = line.partition('=')
        if not separator or not key.strip():
            raise ValueError('Invalid environment assignment')
        value = value.strip()
        if value.startswith(('"', "'")):
            if len(value) < 2 or value[-1] != value[0]:
                raise ValueError('Unclosed environment quote')
            value = value[1:-1]
        values[key.strip()] = value
    return values


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def canonical_schema_definition(definition):
    # pg_restore reparses varchar[]::text[] as per-element text casts; preserve the values and every other clause.
    literal = re.compile(r"\(('(?:[^']|'')*')::character varying\)::text")
    def array(match):
        values = literal.findall(match[1])
        if not values or literal.sub('', match[1]).replace(',', '').strip():
            return match[0]
        return '(ARRAY[' + ', '.join(value + '::character varying' for value in values) + '])::text[]'
    return re.sub(r'ARRAY\[([^\]]+)\]', array, definition)


def inspect_archive(path):
    objects = {}
    with tarfile.open(path, 'r:gz') as archive:
        for member in archive:
            key = PurePosixPath(member.name)
            if key.is_absolute() or '..' in key.parts or member.issym() or member.islnk():
                raise ValueError('Unsafe object archive member')
            if member.isdir():
                continue
            if not member.isfile() or str(key) in objects:
                raise ValueError('Invalid or duplicate object archive member')
            with archive.extractfile(member) as stream:
                digest = hashlib.file_digest(stream, 'sha256').hexdigest()
            objects[str(key)] = {'size': member.size, 'sha256': digest}
    return objects


def verify_references(refs, objects, prefix):
    for ref in refs:
        key = ref['path'].removeprefix(prefix)
        if not key or key.startswith('/') or '\\' in key or any(p in ('', '.', '..') for p in key.split('/')):
            raise ValueError('Unsafe storage key in metadata')
        if prefix == '/data/media/' and ref.get('source') == 'media_assets' and 'sha256' not in ref:
            # V14 only stores size. The archive inventory pins SHA-256 from backup onward.
            if key not in objects or objects[key]['size'] != ref['size']:
                raise ValueError('Missing/corrupt media asset or metadata size mismatch')
            continue
        expected = {'size': ref['size'], 'sha256': ref['sha256']}
        if objects.get(key) != expected:
            raise ValueError('Missing/corrupt object or metadata size/hash mismatch')


class Ops:
    def __init__(self, project, env_file):
        if not project.startswith('matchajob-') or not re.search(r'(^|-)(test|demo|copy|restore)(-|$)', project) or re.search('prod|live', project, re.I):
            raise ValueError('Only explicitly named MatchaJob demo/test/copy/restore projects are supported')
        self.project = project
        self.env_file = str(Path(env_file).resolve())
        self.compose = ['docker', 'compose', '--env-file', self.env_file, '-p', project]
        self.run(self.compose + ['config', '-q'])

    def run(self, command, data=None):
        result = subprocess.run(command, cwd=ROOT, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if result.returncode:
            # Never forward env dumps, auth response bodies or SMTP payloads.
            raise RuntimeError(f'{command[0]} operation failed (exit {result.returncode}): ' + result.stderr.decode(errors='replace')[-1500:])
        return result.stdout

    def cc(self, *args, data=None):
        return self.run(self.compose + list(args), data)

    def sql(self, query):
        return self.cc('exec', '-T', 'database', 'sh', '-c',
                       'psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"', data=query.encode()).decode().strip()

    def require_database(self):
        ids = self.cc('ps', '-q', 'database').decode().split()
        if len(ids) != 1:
            raise ValueError('Expected one running target database')
        project = self.run(['docker', 'inspect', '--format', '{{index .Config.Labels "com.docker.compose.project"}}', ids[0]]).decode().strip()
        if project != self.project:
            raise ValueError('Database project label does not match target')

    def volume(self, kind):
        names = self.run(['docker', 'volume', 'ls', '--filter', f'label=com.docker.compose.project={self.project}',
                          '--filter', f'label=com.docker.compose.volume={kind}', '--format', '{{.Name}}']).decode().split()
        if len(names) != 1:
            raise ValueError(f'Expected exactly one {kind} volume for the target project')
        return names[0]

    def fingerprint(self):
        tables = json.loads(self.sql("SELECT coalesce(json_agg(tablename ORDER BY tablename),'[]') FROM pg_tables WHERE schemaname='public'"))
        parts = []
        for table in tables:
            ident = '"' + table.replace('"', '""') + '"'
            literal = "'" + table.replace("'", "''") + "'"
            parts.append(f"SELECT {literal} name, count(*) n, encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text),''),'UTF8')),'hex') hash FROM public.{ident} t")
        content = json.loads(self.sql("SELECT json_object_agg(name,json_build_object('count',n,'sha256',hash)) FROM (" + ' UNION ALL '.join(parts) + ') all_tables'))
        schema = json.loads(self.sql("SELECT json_build_object('columns',(SELECT json_agg(row(table_name,column_name,data_type,is_nullable,column_default)::text ORDER BY table_name,ordinal_position) FROM information_schema.columns WHERE table_schema='public'),'constraints',(SELECT json_agg(row(c.conname,c.conrelid::regclass::text,pg_get_constraintdef(c.oid))::text ORDER BY c.conname,c.conrelid::regclass::text) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public'),'indexes',(SELECT json_agg(row(tablename,indexname,indexdef)::text ORDER BY tablename,indexname) FROM pg_indexes WHERE schemaname='public'))"))
        for kind in ('constraints','indexes'):
            schema[kind] = [canonical_schema_definition(value) for value in schema[kind] or []]
        return {'tables': content, 'schema': schema}

    def references(self):
        cv = json.loads(self.sql("SELECT coalesce(json_agg(json_build_object('path',file_path,'size',file_size_bytes,'sha256',sha256_hash)),'[]') FROM cv_versions"))
        media = json.loads(self.sql("SELECT coalesce(json_agg(json_build_object('path',object_key,'size',size_bytes,'sha256',sha256_hash)),'[]') FROM media_objects"))
        if self.sql("SELECT to_regclass('public.media_assets') IS NOT NULL") == 't':
            invalid_bindings = self.sql("""SELECT count(*) FROM (
                SELECT 1 FROM users u JOIN media_assets a ON a.id=u.avatar_media_id
                WHERE a.owner_user_id<>u.id OR a.media_type<>'user_avatar' OR a.deleted_at IS NOT NULL
                   OR u.avatar_url IS DISTINCT FROM a.public_url
                UNION ALL
                SELECT 1 FROM companies c JOIN media_assets a ON a.id=c.logo_media_id
                WHERE a.company_id IS DISTINCT FROM c.id OR a.media_type<>'company_logo' OR a.deleted_at IS NOT NULL
                   OR c.logo_url IS DISTINCT FROM a.public_url
                UNION ALL
                SELECT 1 FROM companies c JOIN media_assets a ON a.id=c.cover_media_id
                WHERE a.company_id IS DISTINCT FROM c.id OR a.media_type<>'company_cover' OR a.deleted_at IS NOT NULL
                   OR c.cover_image_url IS DISTINCT FROM a.public_url
                UNION ALL
                SELECT 1 FROM media_assets a LEFT JOIN companies c ON c.id=a.company_id
                WHERE a.deleted_at IS NULL AND (
                    a.public_url IS DISTINCT FROM '/api/v1/media/' || a.id::text
                    OR NOT starts_with(a.storage_key, a.media_type || '/' || a.id::text || '.')
                    OR (a.media_type='user_avatar' AND a.company_id IS NOT NULL)
                    OR (a.media_type IN ('company_logo','company_cover')
                        AND (c.id IS NULL OR (
                            c.owner_id IS DISTINCT FROM a.owner_user_id
                            AND NOT EXISTS (
                                SELECT 1 FROM company_members cm
                                WHERE cm.company_id=c.id AND cm.user_id=a.owner_user_id
                            )
                        )))
                )
            ) invalid""")
            if invalid_bindings != '0':
                raise ValueError('Invalid media asset ownership, purpose or bound URL; refusing backup')
            media.extend(json.loads(self.sql("SELECT coalesce(json_agg(json_build_object('source','media_assets','path',storage_key,'size',file_size_bytes)),'[]') FROM media_assets WHERE deleted_at IS NULL")))
        return {'cv': cv, 'media': media}

    def require_format2(self):
        tables=json.loads(self.sql("SELECT json_build_object('history',to_regclass('public.flyway_schema_history') IS NOT NULL,'media',to_regclass('public.media_objects') IS NOT NULL)"))
        if not tables['history']:
            raise ValueError('Format-2 backup requires Flyway history and schema V13 or newer')
        history=json.loads(self.sql("SELECT json_build_object('version',(SELECT version FROM flyway_schema_history WHERE success AND version IS NOT NULL ORDER BY installed_rank DESC LIMIT 1),'failed',EXISTS(SELECT 1 FROM flyway_schema_history WHERE NOT success))"))
        version=history['version'] or ''
        if history['failed']:
            raise ValueError('Format-2 backup refuses failed Flyway history; do not repair automatically')
        if not version.split('.')[0].isdigit() or int(version.split('.')[0])<13:
            raise ValueError('Format-2 backup requires schema V13 or newer; use pinned V12 backup/restore tooling before upgrade (see deployment runbook)')
        if not tables['media']:
            raise ValueError('Schema V13+ is missing media_objects; not a valid legacy backup state')
        if int(version.split('.')[0]) >= 14 and self.sql("SELECT to_regclass('public.media_assets') IS NOT NULL") != 't':
            raise ValueError('Schema V14+ is missing media_assets; refusing incomplete backup')
        return {'schema_version':version,'volumes':{kind:self.volume(kind+'_storage') for kind in ('cv','media')}}

    def backup(self, directory):
        self.require_database()
        preflight=self.require_format2()
        directory = Path(directory).resolve()
        directory.mkdir(parents=True, exist_ok=False)
        running = bool(self.cc('ps', '-q', 'backend').strip())
        try:
            if running:
                self.cc('stop', 'backend')
            # All replicas of this Compose backend service must be stopped.
            if self.cc('ps', '-q', 'backend').strip():
                raise ValueError('Backend writer is still running')
            refs = self.references()
            fingerprint = self.fingerprint()
            self.cc('exec', '-T', 'database', 'sh', '-c', 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/gk-backup.dump')
            self.cc('cp', 'database:/tmp/gk-backup.dump', str(directory/'postgres.dump'))
            objects = {}
            for kind in ('cv', 'media'):
                volume = preflight['volumes'][kind]
                self.run(['docker', 'run', '--rm', '-v', f'{volume}:/source:ro', '-v', f'{directory}:/backup',
                          'pgvector/pgvector:pg16', 'tar', '-czf', f'/backup/{kind}.tar.gz', '-C', '/source', '.'])
                objects[kind] = inspect_archive(directory/f'{kind}.tar.gz')
                verify_references(refs[kind], objects[kind], f'/data/{kind}/')
            if self.fingerprint() != fingerprint:
                raise ValueError('Database changed during backup; stop all external writers')
            manifest = {'format': 2, 'reference_inventory_version': 2, 'schema_version':preflight['schema_version'], 'project': self.project, 'database': fingerprint,
                        'references': refs, 'objects': objects,
                        'files': {name: sha(directory/name) for name in ('postgres.dump', 'cv.tar.gz', 'media.tar.gz')}}
        finally:
            if running:
                self.cc('start', '--wait', '--wait-timeout', '180', 'backend')
        # A completed manifest also promises that the previously running writer recovered.
        pending_manifest = directory / 'manifest.json.tmp'
        pending_manifest.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
        pending_manifest.replace(directory / 'manifest.json')
        return {'status': 'PASS', 'backup': str(directory), 'tables': len(fingerprint['tables']),
                'cv_objects': len(objects['cv']), 'media_objects': len(objects['media'])}

    def restore(self, directory):
        directory = Path(directory).resolve()
        manifest = json.loads((directory/'manifest.json').read_text(encoding='utf-8-sig'))
        if manifest.get('format') != 2:
            raise ValueError('Use a format-2 backup containing DB, CV and media')
        if not isinstance(manifest.get('files'),dict) or set(manifest['files']) != {'postgres.dump','cv.tar.gz','media.tar.gz'}:
            raise ValueError('Backup artifact checksum set must contain exactly DB, CV and media')
        for name, digest in manifest['files'].items():
            if name not in ('postgres.dump', 'cv.tar.gz', 'media.tar.gz') or sha(directory/name) != digest:
                raise ValueError('Backup artifact checksum mismatch')
        for kind in ('cv', 'media'):
            objects = inspect_archive(directory/f'{kind}.tar.gz')
            if objects != manifest['objects'][kind]:
                raise ValueError('Backup object inventory mismatch')
            verify_references(manifest['references'][kind], objects, f'/data/{kind}/')
        if self.run(['docker', 'volume', 'ls', '--filter', f'label=com.docker.compose.project={self.project}', '--format', '{{.Name}}']).strip() or self.cc('ps', '-aq').strip():
            raise ValueError('Restore requires a new project without containers or volumes')
        self.cc('up', '-d', '--wait', 'database')
        self.require_database()
        self.cc('cp', str(directory/'postgres.dump'), 'database:/tmp/gk-restore.dump')
        self.cc('exec', '-T', 'database', 'sh', '-c', 'pg_restore --clean --if-exists --no-owner --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB" /tmp/gk-restore.dump')
        for kind in ('cv', 'media'):
            volume = f'{self.project}_{kind}_storage'
            self.run(['docker', 'volume', 'create', '--label', f'com.docker.compose.project={self.project}',
                      '--label', f'com.docker.compose.volume={kind}_storage', volume])
            self.run(['docker', 'run', '--rm', '-v', f'{volume}:/target', '-v', f'{directory}:/backup:ro',
                      'pgvector/pgvector:pg16', 'tar', '-xzf', f'/backup/{kind}.tar.gz', '-C', '/target'])
            # Re-read the target volume rather than trusting extraction exit alone.
            actual = self.run(['docker', 'run', '--rm', '-v', f'{volume}:/source:ro', 'pgvector/pgvector:pg16', 'tar', '-czf', '-', '-C', '/source', '.'])
            import io
            with tarfile.open(fileobj=io.BytesIO(actual), mode='r:gz') as archive:
                recovered = {str(PurePosixPath(m.name)): {'size': m.size, 'sha256': hashlib.sha256(archive.extractfile(m).read()).hexdigest()}
                             for m in archive if m.isfile()}
            if recovered != manifest['objects'][kind]:
                raise ValueError('Restored object content mismatch')
        restored_refs = {kind: list(refs) for kind, refs in self.references().items()}
        # Legacy format-2 inventories omitted media_assets, but still pin every
        # archived byte and the whole database fingerprint.
        has_asset_inventory = manifest.get('reference_inventory_version') == 2 or any(
            ref.get('source') == 'media_assets' for ref in manifest['references']['media'])
        if not has_asset_inventory:
            verify_references(restored_refs['media'], manifest['objects']['media'], '/data/media/')
            restored_refs['media'] = [ref for ref in restored_refs['media'] if ref.get('source') != 'media_assets']
        if self.fingerprint() != manifest['database'] or any(
                sorted(restored_refs[k], key=lambda r: r['path']) != sorted(manifest['references'][k], key=lambda r: r['path'])
                for k in ('cv', 'media')):
            raise ValueError('Restored whole-table/schema/reference equality failed before boot')
        return {'status': 'PASS', 'project': self.project, 'tables': len(manifest['database']['tables']),
                'before_boot_equality': True, 'boot_login_download': 'NOT_RUN; start stack and verify via API'}

    def base_url(self):
        internal = self.cc('exec','-T','backend','printenv','BACKEND_CONTAINER_PORT').decode().strip()
        if not internal.isdigit() or not 1 <= int(internal) <= 65535:
            raise ValueError('Invalid configured backend port')
        port = self.cc('port', 'backend', internal).decode().strip().rsplit(':',1)[-1]
        if not port.isdigit() or not 1 <= int(port) <= 65535:
            raise ValueError('Could not determine the target backend port')
        return 'http://127.0.0.1:' + port + '/api'

    def gc_media(self, apply=False):
        self.require_database()
        rows=json.loads(self.sql("SELECT coalesce(json_agg(json_build_object('id',m.id,'path',m.object_key)),'[]') FROM media_objects m WHERE coalesce(m.deleted_at,m.created_at)<now()-interval '24 hours' AND NOT EXISTS(SELECT 1 FROM users u WHERE u.avatar_url LIKE '%/api/v1/media/'||m.id||'/content') AND NOT EXISTS(SELECT 1 FROM companies c WHERE c.logo_url LIKE '%/api/v1/media/'||m.id||'/content' OR c.cover_image_url LIKE '%/api/v1/media/'||m.id||'/content')"))
        if self.sql("SELECT to_regclass('public.media_assets') IS NOT NULL") == 't':
            rows.extend(json.loads(self.sql("""
                SELECT coalesce(json_agg(json_build_object('id',a.id,'path',a.storage_key,'source','media_assets')),'[]')
                FROM media_assets a
                WHERE a.deleted_at < now() - interval '24 hours'
                  AND NOT EXISTS (
                    SELECT 1 FROM users u WHERE u.avatar_media_id=a.id
                      OR rtrim(split_part(split_part(u.avatar_url,'?',1),'#',1),'/') ILIKE '%' || a.public_url
                  )
                  AND NOT EXISTS (
                    SELECT 1 FROM companies c WHERE c.logo_media_id=a.id OR c.cover_media_id=a.id
                      OR rtrim(split_part(split_part(c.logo_url,'?',1),'#',1),'/') ILIKE '%' || a.public_url
                      OR rtrim(split_part(split_part(c.cover_image_url,'?',1),'#',1),'/') ILIKE '%' || a.public_url
                  )
                """)))
        if not apply: return {'mode':'DRY_RUN','candidates':rows,'policy':'Unbound/deleted >=24h; media_assets must be tombstoned; --apply requires backend stopped and creates a consistent recovery backup first'}
        if self.cc('ps','-q','backend').strip(): raise ValueError('Stop all backend writers before applying media cleanup')
        if not rows: return {'status':'PASS','deleted':0}
        key_patterns = {
            'media_objects': r'[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)',
            'media_assets': r'(user_avatar|company_logo|company_cover)/[0-9a-f-]{36}\.(jpg|png|webp)',
        }
        ids_by_table = {table: [] for table in key_patterns}
        for row in rows:
            source = row.get('source', 'media_objects')
            if source not in key_patterns or not re.fullmatch(key_patterns[source], row['path']):
                raise ValueError('Unsafe GC object key')
            ids_by_table[source].append("'" + str(__import__('uuid').UUID(row['id'])) + "'")
        from datetime import datetime,timezone
        backup=ROOT/'backups'/('media-gc-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%f'))
        self.backup(backup)
        deletes = [f"DELETE FROM {table} WHERE id IN ({','.join(ids)});"
                   for table, ids in ids_by_table.items() if ids]
        self.sql('BEGIN; ' + ' '.join(deletes) + ' COMMIT;')
        # If deletion fails, the recovery backup retains bytes and metadata. Unbound
        # leftovers are safer than deleting bytes still referenced by a live row.
        self.run(['docker','run','--rm','-v',self.volume('media_storage')+':/source','pgvector/pgvector:pg16',
                  'bash','-c','for key do resolved=$(realpath -e -- "/source/$key") || exit 1; [[ "$resolved" == /source/* && -f "$resolved" ]] || exit 1; rm -- "$resolved" || exit 1; done','--']+[row['path'] for row in rows])
        return {'status':'PASS','deleted':len(rows),'recovery_backup':str(backup)}

    def seed(self):
        self.require_database()
        base = self.base_url()
        env_values=read_env(self.env_file)
        password = os.environ.get('GK_SEED_PASSWORD') or env_values.get('GK_SEED_PASSWORD')
        if not password or len(password)<12 or len(password.encode())>72 or password.startswith('replace_') or not all(re.search(p,password) for p in ('[A-Z]','[a-z]','[0-9]','[^A-Za-z0-9]')):
            raise ValueError('Set a strong private GK_SEED_PASSWORD and reuse it for idempotent seed')
        tokens = {}
        def call(method,path,payload=None,token=None,file=None,allowed_status=()):
            body = json.dumps(payload).encode() if payload is not None else None
            headers = {'Content-Type':'application/json'} if payload is not None else {}
            if token: headers['Authorization']='Bearer '+token
            if file:
                name,content,mime=file; boundary='GK'+secrets.token_hex(12)
                body=(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: {mime}\r\n\r\n').encode()+content+f'\r\n--{boundary}--\r\n'.encode()
                headers['Content-Type']='multipart/form-data; boundary='+boundary
            try:
                response=urlopen(Request(base+path,body,headers,method=method),timeout=120)
            except HTTPError as error:
                if error.code in allowed_status: return {'_status':error.code}
                raise RuntimeError(f'Seed HTTP request failed: {method} {path}, status {error.code}') from None
            with response: return json.loads(response.read())
        for role in ('candidate','othercandidate','employer'):
            email=f'gk-demo-{role}@example.test'
            call('POST','/v1/auth/register',{'email':email,'password':password,'fullName':'GK Demo '+role,'role':'candidate' if role=='othercandidate' else role},allowed_status=(409,))
            tokens[role]=call('POST','/v1/auth/login',{'email':email,'password':password})['access_token']
        companies=call('GET','/v1/companies',token=tokens['employer'])
        company=next((item for item in companies if item['name']=='GK Acceptance Demo'),None)
        if company is None:
            company=call('POST','/v1/companies',{'name':'GK Acceptance Demo','tax_code':'GK-DEMO-20261208','size':'1-49','location':'Ho Chi Minh City'},tokens['employer'])
        listing=call('GET','/v1/employer/jobs?companyId='+company['id']+'&size=100',token=tokens['employer'])
        jobs=listing if isinstance(listing,list) else listing.get('content',[])
        if not any(j['title']=='GK Demo Java Engineer' for j in jobs):
            call('POST','/v1/employer/jobs',{'companyId':company['id'],'title':'GK Demo Java Engineer','status':'active','deadline':'2027-06-30','description':'Java Spring Boot PostgreSQL APIs','requirements':'Java SQL Docker','location':'Ho Chi Minh City','level':'middle','workType':'full_time','salaryMode':'negotiable','skills':[{'skillName':'Java','isRequired':True}]},tokens['employer'])
        for role in ('candidate','othercandidate'):
            profile=call('GET','/v1/candidates/profile',token=tokens[role])
            route='/v1/candidates/'+profile['id']+'/cv'
            existing=call('GET',route,token=tokens[role])
            for name,mime in [('cv_en_backend.pdf','application/pdf'),('cv_vi_backend.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document')]:
                if not any(v['file_name']==name for v in existing):
                    call('POST',route+'?sync=true',token=tokens[role],file=(name,(ROOT/'ai-worker/tests/fixtures'/name).read_bytes(),mime))
        # A small real PNG is generated with stdlib and uploaded only once per account.
        import struct,zlib,binascii
        def chunk(kind,data): return struct.pack('>I',len(data))+kind+data+struct.pack('>I',binascii.crc32(kind+data)&0xffffffff)
        png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',1,1,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b'\0\x10\x80\x30'))+chunk(b'IEND',b'')
        if self.sql("SELECT count(*) FROM media_objects m JOIN users u ON u.id=m.owner_id WHERE u.email='gk-demo-candidate@example.test' AND m.deleted_at IS NULL")== '0':
            call('POST','/v1/media?purpose=avatar',token=tokens['candidate'],file=('gk-demo.png',png,'image/png'))
        return {'status':'PASS','namespace':'gk-demo-*','counts':self.fingerprint()['tables'],
                'note':'Repeated login changes users.last_login_at; no duplicate CV/version/media/job is created. Profile binding is deferred.'}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation',choices=['seed','backup','restore','fingerprint','gc_media'])
    parser.add_argument('--project-name',required=True)
    parser.add_argument('--env-file',required=True)
    parser.add_argument('--directory')
    parser.add_argument('--output')
    parser.add_argument('--apply',action='store_true',help='Apply offline media GC; default is dry-run')
    args=parser.parse_args()
    ops=Ops(args.project_name,args.env_file)
    if args.operation in ('backup','restore') and not args.directory: parser.error('--directory is required')
    result=ops.gc_media(args.apply) if args.operation=='gc_media' else (getattr(ops,args.operation)(args.directory) if args.directory else getattr(ops,args.operation)())
    text=json.dumps(result,ensure_ascii=False,indent=2)
    if args.output: Path(args.output).write_text(text+'\n',encoding='utf-8')
    print(text)


if __name__=='__main__': main()
