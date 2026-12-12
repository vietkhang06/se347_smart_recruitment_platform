"""Light-load real system acceptance after repeated restarts; isolated GK QA only."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib,json,re,time
from pathlib import Path
from urllib.request import Request,urlopen
from phase7_ops import Ops


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project-name',required=True)
    parser.add_argument('--env-file',required=True)
    parser.add_argument('--state',required=True)
    parser.add_argument('--output',required=True)
    parser.add_argument('--duration-seconds',type=int,default=600)
    parser.add_argument('--restart-cycles',type=int,default=3)
    args=parser.parse_args()
    if not args.project_name.startswith('matchajob-gk-test-') or args.duration_seconds<600 or not 1<=args.restart_cycles<=5:
        parser.error('Use isolated matchajob-gk-test-* project, >=600 seconds and 1..5 restart cycles')
    ops=Ops(args.project_name,args.env_file);ops.require_database()
    state=json.loads(Path(args.state).read_text(encoding='utf-8'))
    env=dict(l.split('=',1) for l in Path(args.env_file).read_text(encoding='utf-8-sig').splitlines() if '=' in l and not l.startswith('#'))
    front_port=ops.cc('exec','-T','frontend','printenv','PORT').decode().strip()
    front='http://127.0.0.1:'+ops.cc('port','frontend',front_port).decode().strip().rsplit(':',1)[-1]
    base=ops.base_url()
    result={'status':'RUNNING','project':args.project_name,'restart_cycles':[],'samples':[]}
    def save():Path(args.output).write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    def http(url,token=None,data=None):
        headers={'Authorization':'Bearer '+token} if token else {}
        if data is not None:headers['Content-Type']='application/json'
        with urlopen(Request(url,data,headers),timeout=5) as response:
            body=response.read()
            if response.code!=200:raise AssertionError('Unexpected HTTP status')
            return body,response.headers.get('Content-Type','')
    login=json.dumps({'email':'gk-demo-candidate@example.test','password':env['GK_SEED_PASSWORD']}).encode()
    token=json.loads(http(base+'/v1/auth/login',data=login)[0])['access_token']
    html,mime=http(front+'/')
    assert 'text/html' in mime
    assets=re.findall(r'<script[^>]+src="([^"]+)"',html.decode())
    assert assets and assets[0].startswith('/assets/')
    script,script_mime=http(front+assets[0]);assert 'javascript' in script_mime
    html_hash=hashlib.sha256(html).hexdigest();script_hash=hashlib.sha256(script).hexdigest()
    cv='/v1/candidates/'+state['candidate_id']+'/cv/'+state['cv_id']+'/download'
    specs=[('frontend_home',front+'/',html_hash,'text/html',False),
           ('frontend_deep_link',front+'/login',html_hash,'text/html',False),
           ('frontend_js',front+assets[0],script_hash,'javascript',False),
           ('frontend_config',front+'/build-config.json',None,'json',False),
           ('backend_readiness',base+'/actuator/health/readiness',None,'json',False),
           ('backend_smtp_health',base+'/actuator/health',None,'json',False),
           ('jobs_api',base+'/v1/jobs?size=10',None,'json',False),
           ('private_cv',base+cv,state['cv_sha256'],None,True),
           ('public_media',base+state['media_url'].removeprefix('/api'),state['media_sha256'],None,False)]
    def probe(spec):
        name,url,digest,expected_mime,private=spec;began=time.monotonic()
        body,mime=http(url,token if private else None)
        if expected_mime and expected_mime not in mime:raise AssertionError(name+' MIME')
        if digest and hashlib.sha256(body).hexdigest()!=digest:raise AssertionError(name+' content hash')
        if name in ('backend_readiness','backend_smtp_health') and json.loads(body)['status']!='UP':raise AssertionError(name+' not UP')
        if name=='frontend_config' and json.loads(body)!={'data_source':'api','api_base_url':base}:raise AssertionError('Baked API config mismatch')
        if name=='jobs_api':
            page=json.loads(body);jobs=page['content'] if isinstance(page,dict) else page
            if not any(j['title']=='GK Demo Java Engineer' for j in jobs):raise AssertionError('Seed job missing from API')
        return {'probe':name,'status':'PASS','latency_ms':round((time.monotonic()-began)*1000,2)}
    def ai():
        began=time.monotonic()
        body=ops.cc('exec','-T','ai-worker','python','-c',"import json,time,urllib.request;t=time.monotonic();r=urllib.request.urlopen('http://127.0.0.1:8000/health/ready',timeout=3);v=json.load(r);print(json.dumps({'status':v['status'],'http_latency_ms':(time.monotonic()-t)*1000}))")
        control_ms=(time.monotonic()-began)*1000;measurement=json.loads(body)
        if measurement['status']!='ready':raise AssertionError('AI not ready')
        assert 0<=measurement['http_latency_ms']<=control_ms,'Invalid AI HTTP timing'
        return {'probe':'ai_http_readiness','status':'PASS','latency_ms':round(measurement['http_latency_ms'],2),'docker_exec_ms':round(control_ms,2)}
    def snapshot():
        ids=ops.cc('ps','-q').decode().split();assert len(ids)==5
        rows=json.loads(ops.run(['docker','inspect',*ids]))
        answer={}
        for r in rows:
            assert r['Config']['Labels']['com.docker.compose.project']==args.project_name
            assert r['State']['Health']['Status']=='healthy' and not r['State']['OOMKilled']
            answer[r['Name']]={'id':r['Id'],'started_at':r['State']['StartedAt'],'restart_count':r['RestartCount'],'oom_killed':r['State']['OOMKilled']}
        return answer
    def batch(pool):return list(pool.map(probe,specs))+[ai()]
    try:
        with ThreadPoolExecutor(max_workers=4) as pool:
            for index in range(args.restart_cycles):
                began=time.monotonic()
                ops.cc('restart','database','ai-worker','backend','frontend')
                ops.cc('--profile','qa-mail','up','-d','--no-build','--wait','--wait-timeout','300')
                cycle={'cycle':index+1,'ready_seconds':round(time.monotonic()-began,2),'containers':snapshot(),'probes':batch(pool)}
                result['restart_cycles'].append(cycle);save()
                print('PASS restart cycle '+str(index+1)+' and real HTTP readback',flush=True)
            before=snapshot();began=time.monotonic();deadline=began+args.duration_seconds;latencies=[]
            while True:
                probes=batch(pool);latencies.extend(x['latency_ms'] for x in probes)
                result['samples'].append({'elapsed_seconds':round(time.monotonic()-began,2),'probes':probes});save()
                print('PASS system sample '+str(len(result['samples'])),flush=True)
                if time.monotonic()>=deadline:break
                time.sleep(min(5,max(0,deadline-time.monotonic())))
            assert snapshot()==before,'Unexpected container restart or OOM during timed acceptance'
            ordered=sorted(latencies);p95=ordered[int((len(ordered)-1)*.95)]
            assert p95<=2000,'Light-load HTTP probe p95 exceeds 2000 ms'
            result.update(status='PASS',elapsed_seconds=round(time.monotonic()-began,2),probe_requests=len(latencies),
                          latency_ms={'p50':ordered[int((len(ordered)-1)*.5)],'p95':p95,'max':max(ordered)},
                          stable_containers=before,scope='Light-load HTTP probes; AI HTTP timed inside container, Docker orchestration reported separately; scheduled restart windows excluded')
            control=sorted(p['docker_exec_ms'] for s in result['samples'] for p in s['probes'] if 'docker_exec_ms' in p)
            result['docker_exec_ms']={'p50':control[int((len(control)-1)*.5)],'p95':control[int((len(control)-1)*.95)],'max':max(control)}
        save();print('PASS real system stability acceptance',flush=True)
    except Exception as error:
        result.update(status='FAIL',error_type=type(error).__name__);save();raise


if __name__=='__main__':main()
