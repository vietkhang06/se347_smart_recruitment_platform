"""Isolated runtime negatives/fault injection. Does not change application code."""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import secrets
import subprocess
import time
import urllib.error
import urllib.request
import uuid


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file', required=True)
    parser.add_argument('--project-name', required=True)
    parser.add_argument('--output-directory', required=True)
    parser.add_argument('--base-url', required=True)
    args = parser.parse_args()
    if not args.project_name.startswith('matchajob-p6-test-acceptance-'):
        parser.error('Only the dedicated matchajob-p6-test-acceptance-* stack is supported.')
    repo = Path(__file__).resolve().parent.parent
    out = Path(args.output_directory).resolve()
    out.mkdir(parents=True, exist_ok=True)
    compose = ['docker', 'compose', '--env-file', str(Path(args.env_file).resolve()), '-p', args.project_name]
    from urllib.parse import urlparse
    target = urlparse(args.base_url)
    internal = subprocess.check_output(compose + ['exec', '-T', 'backend', 'printenv', 'BACKEND_CONTAINER_PORT'], cwd=repo, text=True).strip()
    published = subprocess.check_output(compose + ['port', 'backend', internal], cwd=repo, text=True).strip()
    if target.hostname not in ('localhost', '127.0.0.1') or str(target.port) != published.rsplit(':', 1)[-1] or target.path != '/api':
        parser.error('URL must match this isolated local stack.')
    cases = []

    def check(name, ok, **details):
        cases.append(dict(case=name, status='PASS' if ok else 'FAIL', **details))
        (out / 'failure-modes.json').write_text(json.dumps(cases, ensure_ascii=False, indent=2), encoding='utf-8')
        print(cases[-1], flush=True)

    def docker(*command):
        return subprocess.run(compose + list(command), cwd=repo, check=True, capture_output=True, text=True).stdout.strip()

    def sql(query):
        return subprocess.check_output(compose + ['exec', '-T', 'database', 'sh', '-c',
            'psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],
            input=query, cwd=repo, text=True, encoding='utf-8').strip()

    def http(method, path, token=None, payload=None, file=None):
        headers = {'Authorization': 'Bearer ' + token} if token else {}
        data = None
        if payload is not None:
            headers['Content-Type'] = 'application/json'
            data = json.dumps(payload).encode()
        if file is not None:
            filename, content, mime, field = file
            boundary = secrets.token_hex(16)
            data = (f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{filename}"\r\n'
                    f'Content-Type: {mime}\r\n\r\n').encode() + content + f'\r\n--{boundary}--\r\n'.encode()
            headers['Content-Type'] = 'multipart/form-data; boundary=' + boundary
        request = urllib.request.Request(args.base_url + path, data=data, headers=headers, method=method)
        try:
            response = urllib.request.urlopen(request, timeout=45)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            raw = response.read()
            media = response.headers.get('Content-Type', '').split(';')[0]
            return response.code, json.loads(raw) if media.endswith('/json') or media.endswith('+json') else raw, dict(response.headers)

    def expect(name, method, path, expected, **kwargs):
        status, body, headers = http(method, path, **kwargs)
        check(name, status in expected if isinstance(expected, tuple) else status == expected, http=status, expected=expected)
        return body, headers

    def ready(expected=200):
        for _ in range(120):
            try:
                status, body, _ = http('GET', '/actuator/health/readiness')
                if status == expected:
                    return body
            except (OSError, TimeoutError):
                pass
            time.sleep(2)
        raise RuntimeError('Readiness did not reach expected status ' + str(expected))

    prefix = 'negative-' + secrets.token_hex(5)
    password = secrets.token_urlsafe(24) + '!Aa1'
    tokens = {}
    for role in ('candidate', 'other', 'employer'):
        email = f'{prefix}-{role}@example.test'
        actual_role = 'candidate' if role == 'other' else role
        expect(role + ' register', 'POST', '/v1/auth/register', 201, payload=dict(email=email, password=password, role=actual_role))
        login, _ = expect(role + ' login', 'POST', '/v1/auth/login', 200, payload=dict(email=email, password=password))
        tokens[role] = login['access_token']
    token = tokens['candidate']
    profile, _ = expect('Own profile', 'GET', '/v1/candidates/profile', 200, token=token)
    cid = profile['id']
    route = f'/v1/candidates/{cid}/cv'
    # Synthetic credentials stay outside Git/evidence bundles; never print them.
    (out / 'private-runtime.json').write_text(json.dumps(dict(email=prefix+'-candidate@example.test', password=password, token=token, candidateId=cid)), encoding='utf-8')
    expect('Registration missing password', 'POST', '/v1/auth/register', 400, payload=dict(email='valid@example.test', role='candidate'))
    expect('Registration invalid email', 'POST', '/v1/auth/register', 400, payload=dict(email='bad', password=password, role='candidate'))
    expect('No admin self registration', 'POST', '/v1/auth/register', 400, payload=dict(email=prefix+'-admin@example.test', password=password, role='admin'))
    expect('Wrong password', 'POST', '/v1/auth/login', 401, payload=dict(email=prefix+'-candidate@example.test', password='WrongPassword!123'))
    expect('Empty CV history', 'GET', route, 200, token=token)
    expect('No active CV yet', 'GET', route+'/active', 404, token=token)
    pdf = (repo/'ai-worker/tests/fixtures/cv_en_backend.pdf').read_bytes()
    before = sql('SELECT count(*) FROM cv_versions')
    invalids = [('Empty file', '', b'', 'application/pdf', 'file'),
                ('Missing file field', 'cv.pdf', pdf, 'application/pdf', 'wrong_field'),
                ('Unsupported extension', 'cv.txt', b'text', 'text/plain', 'file'),
                ('MIME mismatch', 'cv.pdf', pdf, 'image/png', 'file'),
                ('Filename too long', 'x'*256+'.pdf', pdf, 'application/pdf', 'file'),
                ('Fake PDF signature', 'cv.pdf', b'%PDF-not-a-document', 'application/pdf', 'file')]
    for label, name, content, mime, field in invalids:
        expect(label, 'POST', route, 400, token=token, file=(name, content, mime, field))
    check('Invalid uploads create no metadata', sql('SELECT count(*) FROM cv_versions') == before)
    upload, _ = expect('Valid PDF extraction', 'POST', route+'?sync=true', 202, token=token, file=('cv.pdf', pdf, 'application/pdf', 'file'))
    cv_id = upload['cv_version_id']
    expect('Foreign upload', 'POST', route, 403, token=tokens['other'], file=('cv.pdf', pdf, 'application/pdf', 'file'))
    expect('Employer upload', 'POST', route, 403, token=tokens['employer'], file=('cv.pdf', pdf, 'application/pdf', 'file'))
    expect('Foreign activate', 'PUT', route+'/'+cv_id+'/active', 403, token=tokens['other'])
    expect('Nonexistent CV', 'GET', route+'/'+str(uuid.uuid4()), 404, token=token)
    expect('Invalid UUID', 'GET', route+'/not-a-uuid', 400, token=token)
    expect('Invalid disposition', 'GET', route+'/'+cv_id+'/download?disposition=bad', 400, token=token)
    head, payload, signature = token.split('.')
    wrong = ('A' if signature[0] != 'A' else 'B') + signature[1:]
    expect('Tampered JWT', 'GET', route, 401, token=head+'.'+payload+'.'+wrong)
    _, headers = expect('Inline private download', 'GET', route+'/'+cv_id+'/download?disposition=inline', 200, token=token)
    headers = {k.lower():v for k,v in headers.items()}
    check('Inline security headers', 'no-store' in headers.get('cache-control','') and headers.get('x-content-type-options') == 'nosniff' and headers.get('content-disposition','').startswith('inline'))

    # A valid PDF whose comment padding comes BEFORE all objects; xref stays correct.
    def boundary_pdf(padding):
        result = bytearray(b'%PDF-1.4\n%'+b' '*padding+b'\n')
        stream = b'BT /F1 12 Tf 72 720 Td (Java boundary CV) Tj ET'
        objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
            b'<< /Length '+str(len(stream)).encode()+b' >>\nstream\n'+stream+b'\nendstream',
            b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
        offsets = []
        for i, obj in enumerate(objects,1):
            offsets.append(len(result)); result.extend(f'{i} 0 obj\n'.encode()+obj+b'\nendobj\n')
        xref = len(result)
        result.extend(b'xref\n0 6\n0000000000 65535 f \n')
        for offset in offsets: result.extend(f'{offset:010d} 00000 n \n'.encode())
        result.extend(f'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
        return bytes(result)
    padding = 10*1024*1024-len(boundary_pdf(0))
    large = boundary_pdf(padding)
    for _ in range(3):
        padding += 10*1024*1024-len(large); large = boundary_pdf(padding)
    assert len(large) == 10*1024*1024
    expect('Exactly 10MiB valid PDF', 'POST', route, 202, token=token, file=('boundary.pdf', large, 'application/pdf', 'file'))
    expect('10MiB plus one byte', 'POST', route, 413, token=token, file=('boundary.pdf', large+b' ', 'application/pdf', 'file'))
    def concurrent_upload(_):
        return http('POST', route, token=token, file=('concurrent.pdf', pdf, 'application/pdf', 'file'))[:2]
    with ThreadPoolExecutor(max_workers=2) as pool: parallel = list(pool.map(concurrent_upload, range(2)))
    check('Concurrent uploads both accepted and unique', all(s==202 for s,_ in parallel) and len({b['cv_version_id'] for _,b in parallel}) == 2)
    listed, _ = expect('Version list after concurrency', 'GET', route, 200, token=token)
    check('Exactly one active version after concurrency', sum(bool(v['is_active']) for v in listed) == 1)
    before = sql('SELECT count(*) FROM cv_versions')
    try:
        docker('stop', 'ai-worker')
        check('AI outage readiness DOWN', ready(503)['status'] == 'DOWN')
        expect('AI outage liveness UP', 'GET', '/actuator/health/liveness', 200)
        body, _ = expect('Existing CV available during AI outage', 'GET', route+'/'+cv_id+'/download', 200, token=token)
        check('AI outage preserves CV bytes', body == pdf)
        queued, _ = expect('Upload retained during AI outage', 'POST', route+'?sync=true', 202, token=token, file=('outage.pdf', pdf, 'application/pdf', 'file'))
        check('AI outage never claims extraction complete', queued['status'] != 'extracted')
    finally:
        docker('up', '-d', '--wait', '--wait-timeout', '120', 'ai-worker')
    check('AI recovery readiness UP', ready()['status'] == 'UP')
    recovered = False
    for _ in range(45):
        status, body, _ = http('GET', route+'/'+queued['cv_version_id'], token=token)
        if status == 200 and body['status'] == 'extracted': recovered = True; break
        time.sleep(2)
    check('Queued CV recovers after AI returns', recovered)
    try:
        docker('stop', 'database')
        check('DB outage readiness DOWN', ready(503)['status'] == 'DOWN')
        expect('DB outage liveness UP', 'GET', '/actuator/health/liveness', 200)
        status, body, _ = http('GET', route+'/'+cv_id+'/download', token=token)
        check('DB outage no false successful download', status in (500,503), http=status)
    finally:
        docker('up', '-d', '--wait', '--wait-timeout', '120', 'database')
    check('DB recovery readiness UP', ready()['status'] == 'UP')
    check('Service faults preserve CV count', int(sql('SELECT count(*) FROM cv_versions')) == int(before)+1)
    body, _ = expect('CV after DB recovery', 'GET', route+'/'+cv_id+'/download', 200, token=token)
    check('DB recovery CV checksum', hashlib.sha256(body).digest() == hashlib.sha256(pdf).digest())

    def backup(label):
        directory = out/label
        cmd = ['powershell','-NoProfile','-File','scripts/backup-demo.ps1','-ProjectName',args.project_name,
               '-EnvFile',str(Path(args.env_file).resolve()),'-OutputDirectory',str(directory)]
        with (out/(label+'.log')).open('w',encoding='utf-8') as log:
            result = subprocess.run(cmd,cwd=repo,stdout=log,stderr=subprocess.STDOUT)
        return result.returncode, directory
    code, good = backup('backup-good')
    check('Valid DB and CV backup', code == 0, exit=code)
    tables = sql("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename").splitlines()
    query = ' UNION ALL '.join(f"SELECT '{t}',count(*)::text,md5(COALESCE(string_agg(to_jsonb(r)::text,'|' ORDER BY to_jsonb(r)::text),'')) FROM public.\"{t}\" r" for t in tables)
    (out/'backup-good-table-hashes.json').write_text(json.dumps(dict(tables=tables, rows=sql(query).splitlines())), encoding='utf-8')
    relative = sql(f"SELECT file_path FROM cv_versions WHERE id='{cv_id}'")
    assert relative.startswith('candidates/'+cid+'/') and '..' not in relative
    def alter(mode):
        script = ("import pathlib,sys,base64; p=pathlib.Path('/cv')/sys.argv[1]; "
            "assert p.resolve().is_relative_to(pathlib.Path('/cv')); mode=sys.argv[2]; "
            "saved=p.with_name(p.name+'.qa-held'); "
            "p.rename(saved) if mode=='hide' else saved.rename(p) if mode=='unhide' else "
            "p.write_bytes(p.read_bytes()+b'\\nQA_CORRUPTION\\n') if mode=='corrupt' else p.write_bytes(base64.b64decode(sys.argv[3]))")
        subprocess.run(['docker','run','--rm','--user','0','-v',args.project_name+'_cv_storage:/cv',
            args.project_name+'-ai-worker','python','-c',script,relative,mode,base64.b64encode(pdf).decode()],check=True,capture_output=True)
    try:
        alter('hide')
        code, missing = backup('backup-missing-file')
        check('Missing referenced CV refuses backup', code != 0 and not (missing/'manifest.json').exists(), exit=code)
    finally:
        alter('unhide')
    try:
        alter('corrupt')
        code, corrupt = backup('backup-corrupt-file')
        check('CV checksum mismatch refuses backup', code != 0, exit=code, backup=str(corrupt))
    finally:
        alter('restore')
    check('Backend returns after backup scenarios', ready()['status'] == 'UP')
    body, _ = expect('Injected CV restored to fixture', 'GET', route+'/'+cv_id+'/download', 200, token=token)
    check('Fault injection leaves original test CV intact', body == pdf)
    print(json.dumps({s:sum(c['status']==s for c in cases) for s in ('PASS','FAIL')}),flush=True)
    return 1 if any(c['status']=='FAIL' for c in cases) else 0


if __name__ == '__main__':
    raise SystemExit(main())
