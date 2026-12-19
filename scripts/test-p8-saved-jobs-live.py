"""Saved Jobs HTTP smoke against an isolated GK QA project."""
import json
import argparse
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from phase7_ops import Ops, read_env


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project-name', required=True)
    parser.add_argument('--env-file', required=True)
    parser.add_argument('--exercise-mutations', action='store_true')
    args = parser.parse_args()
    if not args.project_name.startswith('matchajob-gk-test-'):
        parser.error('Use an isolated GK test project')
    project = args.project_name
    env_file = args.env_file
    ops = Ops(project, env_file)
    base = ops.base_url()
    password = read_env(env_file)['GK_SEED_PASSWORD']
    def login(email):
        body = json.dumps({'email': email, 'password': password}).encode()
        with urlopen(Request(base + '/v1/auth/login', body, {'Content-Type': 'application/json'})) as response:
            return json.load(response)['access_token']
    token = login('gk-demo-candidate@example.test')
    def request(route, auth=token, method='GET'):
        with urlopen(Request(base + route, headers={'Authorization': 'Bearer ' + auth}, method=method)) as response:
            return response.status, json.load(response)
    failed = False
    for route in ('/count', '/ids', ''):
        try:
            with urlopen(Request(base + '/v1/saved-jobs' + route,
                                 headers={'Authorization': 'Bearer ' + token})) as response:
                status = response.status
        except HTTPError as error:
            status = error.code
        print(f'Saved Jobs {route or "/"}: {status}')
        failed |= status != 200
    if args.exercise_mutations and not failed:
        other = login('gk-demo-othercandidate@example.test')
        _, jobs = request('/v1/jobs?page=0&size=100')
        _, mine = request('/v1/saved-jobs/ids')
        _, theirs = request('/v1/saved-jobs/ids', other)
        existing = set(mine['jobIds']) | set(theirs['jobIds'])
        job_id = next((job['id'] for job in jobs['content'] if job['id'] not in existing), None)
        if job_id is None:
            raise RuntimeError('No unsaved public QA job available for mutation test')
        route = '/v1/saved-jobs/' + job_id
        try:
            request(route, method='PUT')
            request(route, method='PUT')
            _, mine_after = request('/v1/saved-jobs/ids')
            _, other_after = request('/v1/saved-jobs/ids', other)
            ok = mine_after['jobIds'].count(job_id) == 1 and job_id not in other_after['jobIds']
            print('Saved Jobs save twice and account isolation:', 'PASS' if ok else 'FAIL')
            failed |= not ok
        finally:
            request(route, method='DELETE')
        _, mine_final = request('/v1/saved-jobs/ids')
        ok = job_id not in mine_final['jobIds']
        print('Saved Jobs remove:', 'PASS' if ok else 'FAIL')
        failed |= not ok
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
