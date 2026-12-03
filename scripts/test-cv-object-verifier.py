"""Small Docker self-check for the shared verifier; no application volumes touched."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys

scripts = Path(__file__).resolve().parent
digest = hashlib.sha256(b'abc').hexdigest()


def record(path='cv.pdf', size=3, sha=digest, newline='\n'):
    return f'{base64.b64encode(path.encode()).decode()}|{size}|{sha}{newline}'


cases = [
    ('No metadata and no objects', '', '', 0, '0'),
    ('Matching object and Windows CRLF metadata', 'printf abc > /source/cv.pdf', record(newline='\r\n'), 0, '1'),
    ('Missing referenced object', '', record(), 1, None),
    ('Wrong size only', 'printf abc > /source/cv.pdf', record(size=4), 1, None),
    ('Wrong hash with unchanged size', 'printf abd > /source/cv.pdf', record(), 1, None),
    ('Symlink escape', 'ln -s /etc/hostname /source/link', record(path='link'), 1, None),
    ('Traversal escape', '', record(path='../etc/hostname'), 1, None),
]
results = []
for name, setup, metadata, expected, count in cases:
    command = ['docker', 'run', '--rm', '-i', '--tmpfs', '/source', '-v',
               f'{scripts}:/verification:ro', '--entrypoint', 'bash', 'pgvector/pgvector:pg16',
               '-c', (setup + '; ' if setup else '') + 'exec bash /verification/verify-cv-objects.sh']
    result = subprocess.run(command, input=metadata.encode(), capture_output=True)
    stdout, stderr = result.stdout.decode().strip(), result.stderr.decode().strip()
    passed = result.returncode == expected and (count is None or stdout == count)
    results.append(dict(case=name, status='PASS' if passed else 'FAIL', exit=result.returncode,
                        stdout=stdout, stderr=stderr))
print(json.dumps(results, indent=2))
sys.exit(0 if all(row['status'] == 'PASS' for row in results) else 1)
