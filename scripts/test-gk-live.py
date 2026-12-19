"""Real HTTP/Docker owner acceptance; only mutates an explicitly isolated GK test project."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib,json,secrets,time,threading
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request,urlopen
from phase7_ops import Ops,ROOT,read_env


def pdf_with_padding(padding=0):
    parts=[b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
           b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>',
           b'<< /Length 0 >>\nstream\n\nendstream',
           b'<< /Length '+str(padding).encode()+b' >>\nstream\n'+b' '*padding+b'\nendstream']
    data=b'%PDF-1.4\n';offsets=[0]
    for i,part in enumerate(parts,1):offsets.append(len(data));data+=str(i).encode()+b' 0 obj\n'+part+b'\nendobj\n'
    xref=len(data);data+=b'xref\n0 6\n0000000000 65535 f \n'
    data+=b''.join(f'{offset:010d} 00000 n \n'.encode() for offset in offsets[1:])
    return data+b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+str(xref).encode()+b'\n%%EOF\n'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project-name',required=True);parser.add_argument('--env-file',required=True)
    parser.add_argument('--output',required=True);parser.add_argument('--state',required=True)
    args=parser.parse_args()
    if not args.project_name.startswith('matchajob-gk-test-'):parser.error('Only a dedicated matchajob-gk-test-* project may be mutated')
    ops=Ops(args.project_name,args.env_file);ops.require_database();base=ops.base_url()
    results=[]
    result_lock=threading.RLock()
    def record(case,ok,**details):
        with result_lock:
            results.append({'case':case,'status':'PASS' if ok else 'FAIL',**details})
            Path(args.output).write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
            print(('PASS ' if ok else 'FAIL ')+case,flush=True)
        if not ok:raise AssertionError(case)
    def call(case,method,path,expected=200,token=None,payload=None,file=None):
        data=None;headers={}
        if token:headers['Authorization']='Bearer '+token
        if payload is not None:data=json.dumps(payload).encode();headers['Content-Type']='application/json'
        if file:
            name,content,mime=file;boundary='GK'+secrets.token_hex(12)
            data=(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: {mime}\r\n\r\n').encode()+content+f'\r\n--{boundary}--\r\n'.encode()
            headers['Content-Type']='multipart/form-data; boundary='+boundary
        try:response=urlopen(Request(base+path,data,headers,method=method),timeout=120)
        except HTTPError as error:response=error
        with response:
            body=response.read();status=response.code;response_headers=dict(response.headers)
            record(case,status in (expected if isinstance(expected,tuple) else (expected,)),http=status)
            return (json.loads(body) if 'json' in response.headers.get('Content-Type','') else body),response_headers
    call('GK readiness real DB/vector/worker','GET','/actuator/health/readiness')
    call('GK root health including configured SMTP','GET','/actuator/health')
    env=read_env(args.env_file)
    password=env['GK_SEED_PASSWORD'];tokens={}
    for role in ('candidate','othercandidate','employer'):
        result,_=call('Seed '+role+' login','POST','/v1/auth/login',payload={'email':f'gk-demo-{role}@example.test','password':password})
        tokens[role]=result['access_token']
    candidate,foreign,employer=[tokens[k] for k in ('candidate','othercandidate','employer')]
    owner=ops.sql("SELECT id FROM users WHERE email='gk-demo-candidate@example.test'")
    images={ext:(ROOT/'backend/src/test/resources/media'/('gk.'+ext)).read_bytes() for ext in ('png','jpg','webp')}
    uploaded=[]
    for ext,data in images.items():
        mime='image/'+('jpeg' if ext=='jpg' else ext)
        result,_=call('Upload actual '+ext,'POST','/v1/media?purpose=avatar',201,candidate,file=('gk.'+ext,data,mime));uploaded.append(result)
        content,headers=call('Public '+ext+' bytes','GET',result['url'].removeprefix('/api'))
        record(ext+' size/hash/type readback',content==data and result['sha256']==hashlib.sha256(data).hexdigest() and result['ownerId']==owner and headers.get('Content-Type')==mime and headers.get('X-Content-Type-Options')=='nosniff',media_id=result['id'],sha256=result['sha256'])
    image=uploaded[0]
    metadata,_=call('Owner reads own metadata','GET','/v1/media/'+image['id']+'/metadata',200,candidate)
    record('Owner metadata matches upload',metadata['id']==image['id'] and metadata['ownerId']==owner)
    call('Anonymous metadata blocked','GET','/v1/media/'+image['id']+'/metadata',401)
    call('Foreign metadata blocked','GET','/v1/media/'+image['id']+'/metadata',403,foreign)
    call('Foreign delete blocked','DELETE','/v1/media/'+image['id'],403,foreign)
    call('Candidate company logo blocked','POST','/v1/media?purpose=company_logo',403,candidate,file=('gk.png',images['png'],'image/png'))
    logo,_=call('Employer uploads company logo','POST','/v1/media?purpose=company_logo',201,employer,file=('gk.webp',images['webp'],'image/webp'))
    before=ops.sql('SELECT count(*) FROM media_objects')
    invalid=[('SVG','bad.svg',b'<svg/>','image/svg+xml',400),('HTML disguised as PNG','bad.png',b'<html>bad</html>','image/png',400),
             ('MIME mismatch','bad.jpg',images['png'],'image/jpeg',400),('traversal','../bad.png',images['png'],'image/png',400),
             ('truncated','bad.png',images['png'][:20],'image/png',400),('oversize','large.png',b'x'*(5*1024*1024+1),'image/png',413)]
    for label,name,data,mime,expected in invalid:call('Reject image '+label,'POST','/v1/media?purpose=avatar',expected,candidate,file=(name,data,mime))
    record('Rejected media creates no metadata',ops.sql('SELECT count(*) FROM media_objects')==before)
    # This is a DB fixture for the storage reference guard, not Profile API integration.
    previous=ops.sql(f"SELECT quote_nullable(avatar_url) FROM users WHERE id='{owner}'")
    try:
        ops.sql(f"UPDATE users SET avatar_url='{image['url']}' WHERE id='{owner}'")
        call('Referenced image delete blocked (DB fixture)','DELETE','/v1/media/'+image['id'],409,candidate)
    finally:
        ops.sql(f"UPDATE users SET avatar_url={previous} WHERE id='{owner}' AND avatar_url='{image['url']}'")
    call('Unbound image tombstone','DELETE','/v1/media/'+image['id'],204,candidate)
    call('Tombstoned image is unavailable','GET',image['url'].removeprefix('/api'),404)
    profile,_=call('Candidate CV profile','GET','/v1/candidates/profile',token=candidate)
    route='/v1/candidates/'+profile['id']+'/cv'
    original=(ROOT/'ai-worker/tests/fixtures/cv_en_backend.pdf').read_bytes()
    cv,_=call('CV PDF through real extraction','POST',route+'?sync=true',202,candidate,file=('gk-live.pdf',original,'application/pdf'))
    cv_id=cv['cv_version_id']
    metadata,_=call('CV extracted metadata','GET',route+'/'+cv_id,token=candidate)
    record('CV extraction completed through actual worker',metadata['status']=='extracted',cv_id=cv_id)
    actual,_=call('Private CV content','GET',route+'/'+cv_id+'/download',token=candidate)
    record('Private CV exact checksum',actual==original)
    call('Anonymous CV blocked','GET',route+'/'+cv_id+'/download',401)
    call('Foreign CV blocked','GET',route+'/'+cv_id+'/download',403,foreign)
    call('Corrupt CV blocked','POST',route,400,candidate,file=('bad.pdf',b'%PDF-bad','application/pdf'))
    limit=10*1024*1024;padding=limit-len(pdf_with_padding())
    for _ in range(4):padding+=limit-len(pdf_with_padding(padding))
    exact=pdf_with_padding(padding);record('Exact configured CV boundary fixture',len(exact)==limit)
    boundary,_=call('CV exactly max bytes accepted','POST',route,202,candidate,file=('boundary.pdf',exact,'application/pdf'))
    call('CV max plus one byte blocked','POST',route,413,candidate,file=('overflow.pdf',exact+b' ','application/pdf'))
    def concurrent_upload(i):
        body,_=call('Concurrent CV upload '+str(i),'POST',route,202,candidate,file=(f'parallel{i}.pdf',original,'application/pdf'))
        return body['cv_version_id']
    with ThreadPoolExecutor(max_workers=3) as pool:parallel=list(pool.map(concurrent_upload,range(3)))
    record('Concurrent CV uploads are distinct',len(set(parallel))==3)
    versions,_=call('Versions after concurrent upload','GET',route,token=candidate)
    record('Exactly one active CV after concurrency',sum(v['is_active'] for v in versions)==1)
    call('Select known CV active','PUT',route+'/'+cv_id+'/active',token=candidate)
    # Wait for all actual processing jobs before comparing restart snapshots.
    for _ in range(60):
        if ops.sql("SELECT count(*) FROM processing_jobs WHERE job_type='CV_TEXT_EXTRACTION' AND status IN ('pending','processing','PENDING','PROCESSING')")=='0':break
        time.sleep(2)
    snapshot=ops.fingerprint()
    ops.cc('restart','database','ai-worker','backend','frontend')
    ops.cc('up','-d','--wait','--wait-timeout','300')
    record('Whole database unchanged across four-service restart',ops.fingerprint()==snapshot)
    active,_=call('Active CV after restart','GET',route+'/active',token=candidate)
    record('Active CV persists after restart',active['id']==cv_id)
    content,_=call('CV download after restart','GET',route+'/'+cv_id+'/download',token=candidate)
    record('CV hash after restart',hashlib.sha256(content).digest()==hashlib.sha256(original).digest())
    content,_=call('Media download after restart','GET',uploaded[1]['url'].removeprefix('/api'))
    record('Media hash after restart',hashlib.sha256(content).hexdigest()==uploaded[1]['sha256'])
    ops.sql("UPDATE media_objects SET deleted_at=now()-interval '25 hours' WHERE id='"+image['id']+"'")
    plan=ops.gc_media()
    record('Media GC dry-run selects only aged unbound object',any(row['id']==image['id'] for row in plan['candidates']))
    ops.cc('stop','backend')
    try:
        gc=ops.gc_media(True)
        record('Offline GC saves backup and removes aged trash',gc['status']=='PASS' and gc['deleted']>=1)
    finally:
        ops.cc('start','backend');ops.cc('up','-d','--wait','--wait-timeout','300')
    content,_=call('Live media remains after GC','GET',uploaded[1]['url'].removeprefix('/api'))
    record('GC preserves remaining media bytes',hashlib.sha256(content).hexdigest()==uploaded[1]['sha256'])
    state={'candidate_id':profile['id'],'cv_id':cv_id,'cv_sha256':hashlib.sha256(original).hexdigest(),
           'media_id':uploaded[1]['id'],'media_url':uploaded[1]['url'],'media_sha256':uploaded[1]['sha256'],
           'pending_owner_integrations':['Auth token/OTP/reset delivery business flow','Profile/company media binding and FE','Google/payment callbacks','Other-owner final packets and independent reviewer']}
    Path(args.state).write_text(json.dumps(state,ensure_ascii=False,indent=2),encoding='utf-8')
    print('Live owner checks completed; pending integrations remain explicit.',flush=True)


if __name__=='__main__':main()
