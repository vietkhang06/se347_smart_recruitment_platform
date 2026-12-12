"""Real HTTP/Docker acceptance against a disposable P6 project. Python stdlib only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import time
import urllib.error
import urllib.request


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', required=True, help='Backend URL ending in /api')
    parser.add_argument('--project-name', required=True)
    parser.add_argument('--env-file', required=True)
    parser.add_argument('--output', required=True, help='Evidence JSON, never contains JWT/password')
    args = parser.parse_args()
    if not args.project_name.startswith('matchajob-p6-test-'):
        parser.error('Only a separate matchajob-p6-test-* project may be mutated/restarted.')
    repo = Path(__file__).resolve().parent.parent
    compose = ['docker', 'compose', '--env-file', args.env_file, '-p', args.project_name]
    subprocess.run(compose + ['config', '--quiet'], cwd=repo, check=True)
    internal_port = subprocess.check_output(compose + ['exec', '-T', 'backend', 'printenv', 'BACKEND_CONTAINER_PORT'], cwd=repo, text=True).strip()
    published = subprocess.check_output(compose + ['port', 'backend', internal_port], cwd=repo, text=True).strip()
    from urllib.parse import urlparse
    url = urlparse(args.base_url)
    if url.hostname not in ('localhost', '127.0.0.1') or str(url.port) != published.rsplit(':', 1)[-1] or url.path != '/api':
        parser.error('Base URL must match the local test project backend port and /api path.')
    results = []

    def record(label, ok, **details):
        results.append(dict(case=label, status='PASS' if ok else 'FAIL', **details))
        Path(args.output).write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
        print(('PASS ' if ok else 'FAIL ') + label, flush=True)
        if not ok:
            raise AssertionError(label)

    def call(label, method, path, expected=200, token=None, payload=None, file=None):
        headers = {'Authorization': 'Bearer ' + token} if token else {}
        data = None
        if payload is not None:
            data = json.dumps(payload).encode()
            headers['Content-Type'] = 'application/json'
        if file:
            name, content, mime = file
            boundary = 'P6Boundary' + secrets.token_hex(12)
            data = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\n'
                    f'Content-Type: {mime}\r\n\r\n').encode() + content + f'\r\n--{boundary}--\r\n'.encode()
            headers['Content-Type'] = 'multipart/form-data; boundary=' + boundary
        req = urllib.request.Request(args.base_url + path, data=data, headers=headers, method=method)
        try:
            response = urllib.request.urlopen(req, timeout=120)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            body = response.read()
            status = response.code
            record(label, status in (expected if isinstance(expected, tuple) else (expected,)), http=status)
            if response.headers.get('Content-Type', '').startswith('application/json'):
                return json.loads(body)
            return body

    def sql(query):
        return subprocess.check_output(compose + ['exec', '-T', 'database', 'sh', '-c',
            'psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
            ], input=query, cwd=repo, text=True, encoding='utf-8').strip()

    def snapshot():
        return json.loads(sql("SELECT json_build_object('users',(SELECT count(*) FROM users),"
            "'jobs',(SELECT count(*) FROM jobs),'applications',(SELECT count(*) FROM applications),"
            "'cv_versions',(SELECT json_agg(row(id,candidate_id,file_path,sha256_hash)::text ORDER BY id) FROM cv_versions))"))

    call('Readiness includes DB/vector/AI', 'GET', '/actuator/health/readiness')
    suffix = os.getenv('MATCHAJOB_ACCEPTANCE_EMAIL_PREFIX', 'p6-' + secrets.token_hex(5))
    password = os.getenv('MATCHAJOB_ACCEPTANCE_PASSWORD') or secrets.token_urlsafe(24) + '!Aa1'
    users = {}
    for role in ('candidate', 'othercandidate', 'employer'):
        email = f'{suffix}-{role}@example.test'
        call(role + ' registration', 'POST', '/v1/auth/register', 201,
             payload=dict(email=email, password=password, role='candidate' if role == 'othercandidate' else role))
        users[role] = call(role + ' login', 'POST', '/v1/auth/login', payload=dict(email=email, password=password))['access_token']
    candidate, foreign, employer = (users[x] for x in ('candidate', 'othercandidate', 'employer'))
    profile = call('Candidate profile', 'GET', '/v1/candidates/profile', token=candidate)
    route = f'/v1/candidates/{profile["id"]}/cv'
    versions = []
    fixtures = [('cv_en_backend.pdf', 'application/pdf'),
                ('cv_vi_backend.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')]
    for name, mime in fixtures:
        content = (repo / 'ai-worker/tests/fixtures' / name).read_bytes()
        upload = call(name + ' upload', 'POST', route + '?sync=true', 202, candidate, file=(name, content, mime))
        identifier = upload['cv_version_id']
        versions.append((identifier, content))
        metadata = call(name + ' metadata', 'GET', route + '/' + identifier, token=candidate)
        record(name + ' extracted', metadata['status'].lower() == 'extracted', cv_id=identifier)
    call('Invalid PDF rejected', 'POST', route, 400, candidate, file=('bad.pdf', b'not pdf', 'application/pdf'))
    call('Oversize PDF rejected', 'POST', route, 413, candidate,
         file=('large.pdf', b'%PDF-' + b'x' * (10 * 1024 * 1024), 'application/pdf'))
    call('Unauthenticated download rejected', 'GET', route + '/' + versions[0][0] + '/download', 401)
    call('Foreign candidate download rejected', 'GET', route + '/' + versions[0][0] + '/download', 403, foreign)
    call('Select older active CV', 'PUT', route + '/' + versions[0][0] + '/active', token=candidate)
    listed = call('CV version list', 'GET', route, token=candidate)
    record('Exactly two distinct versions', len(listed) == 2 and len({v['id'] for v in listed}) == 2)
    company = call('Employer company', 'POST', '/v1/companies', 201, employer,
                   payload=dict(name='P6 Acceptance Company', tax_code=suffix, size='1-49', location='Ho Chi Minh City'))
    job = call('Employer publishes job', 'POST', '/v1/employer/jobs', 201, employer, payload=dict(
        companyId=company['id'], title='P6 Java Backend Engineer', status='active', deadline='2027-01-31',
        description='Java Spring Boot PostgreSQL APIs', requirements='Java SQL Docker',
        location='Ho Chi Minh City', level='middle', workType='full_time', salaryMode='negotiable',
        skills=[dict(skillName='Java', isRequired=True)]))
    call('Public search', 'GET', '/v1/jobs?keyword=P6&page=0&size=10')
    application = call('Candidate applies with CV', 'POST', '/v1/applications', 201, candidate,
                       payload=dict(jobId=job['id'], cvVersionId=versions[0][0]))
    app_id = application.get('application_id') or application.get('applicationId') or application.get('id')
    call('Employer downloads applied CV', 'GET', route + '/' + versions[0][0] + '/download', token=employer)
    call('Employer cannot download unsubmitted CV', 'GET', route + '/' + versions[1][0] + '/download', 403, employer)
    call('Matching trigger', 'POST', f'/v1/applications/{app_id}/match', (200, 202, 409), employer)
    matched = False
    for _ in range(45):
        match = call('Matching poll', 'GET', f'/v1/applications/{app_id}/match', (200, 202), employer)
        if match.get('status') == 'COMPLETED' and match.get('overallScore') is not None:
            matched = True
            break
        time.sleep(2)
    record('Application matching result persisted', matched)
    before = snapshot()
    subprocess.run(compose + ['restart', 'database', 'ai-worker', 'backend', 'frontend'], cwd=repo, check=True)
    subprocess.run(compose + ['up', '-d', '--wait', '--wait-timeout', '300'], cwd=repo, check=True)
    record('Counts and CV metadata unchanged after all-service restart', snapshot() == before, before=before, after=snapshot())
    active = call('Active CV after restart', 'GET', route + '/active', token=candidate)
    record('Active selection survives restart', active['id'] == versions[0][0])
    for identifier, content in versions:
        actual = call('Download CV after restart', 'GET', route + '/' + identifier + '/download?disposition=inline', token=candidate)
        record('CV checksum survives restart', hashlib.sha256(actual).digest() == hashlib.sha256(content).digest(),
               cv_id=identifier, sha256=hashlib.sha256(actual).hexdigest())
    print('PASS P6 live acceptance; synthetic accounts/objects retained in TEST project only.', flush=True)


if __name__ == '__main__':
    main()
