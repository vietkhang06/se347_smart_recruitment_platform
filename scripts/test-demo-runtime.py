"""Check the immutable demo frontend, including restart, assets and a timed HTTP soak."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib,json,re,time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen
from phase7_ops import Ops


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project-name',required=True)
    parser.add_argument('--env-file',required=True)
    parser.add_argument('--output',required=True)
    parser.add_argument('--duration-seconds',type=int,default=1200)
    args=parser.parse_args()
    if not args.project_name.startswith('matchajob-gk-test-') or args.duration_seconds<60:
        parser.error('Use a dedicated matchajob-gk-test-* project and at least 60 seconds')
    ops=Ops(args.project_name,args.env_file);ops.require_database()
    container=ops.cc('ps','-q','frontend').decode().strip()
    project=ops.run(['docker','inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}',container]).decode().strip()
    assert project==args.project_name
    port=ops.cc('exec','-T','frontend','printenv','PORT').decode().strip()
    host_port=ops.cc('port','frontend',port).decode().strip().rsplit(':',1)[-1]
    base='http://127.0.0.1:'+host_port
    result={'status':'RUNNING','project':args.project_name,'cases':[],'samples':[]}
    def save():Path(args.output).write_text(json.dumps(result,indent=2),encoding='utf-8')
    def check(case,ok,**details):
        result['cases'].append({'case':case,'status':'PASS' if ok else 'FAIL',**details})
        if not ok:result['status']='FAIL'
        save();print(('PASS ' if ok else 'FAIL ')+case,flush=True)
        if not ok:raise AssertionError(case)
    def request(path):
        began=time.monotonic()
        try:response=urlopen(base+path,timeout=5)
        except HTTPError as error:response=error
        with response:
            body=response.read()
            return body,{'path':path,'http':response.code,'mime':response.headers.get('Content-Type',''),
                         'sha256':hashlib.sha256(body).hexdigest(),'latency_ms':round((time.monotonic()-began)*1000,2)}
    mode=ops.cc('exec','-T','frontend','printenv','FRONTEND_SERVING_MODE').decode().strip()
    uid=ops.cc('exec','-T','frontend','id','-u').decode().strip()
    node=ops.cc('exec','-T','frontend','sh','-c','command -v node || true').decode().strip()
    mounts=json.loads(ops.run(['docker','inspect','--format','{{json .Mounts}}',container]))
    check('Static Nginx runtime is non-root, without Node/Vite or source/dependency mounts',mode=='static' and uid!='0' and not node and not any(m['Type']=='bind' or m['Destination'].startswith('/app') for m in mounts),uid=uid)
    config,meta=request('/build-config.json')
    built=json.loads(config)
    configured=ops.cc('exec','-T','frontend','printenv','VITE_API_BASE_URL').decode().strip()
    check('Baked API configuration agrees with container env',meta['http']==200 and built['data_source']=='api' and built['api_base_url']==configured,api_base_url=configured)
    with urlopen(configured+'/actuator/health/readiness',timeout=10) as response:
        check('Baked browser API URL reaches actual backend',response.code==200 and json.loads(response.read())['status']=='UP')
    html,home=request('/')
    check('Actual demo index is HTML',home['http']==200 and 'text/html' in home['mime'])
    assets=sorted(set(re.findall(r'(?:src|href)="([^" ]+\.(?:js|css))"',html.decode())))
    check('Build emits JavaScript and stylesheet assets',any(a.endswith('.js') for a in assets) and any(a.endswith('.css') for a in assets))
    expected={}
    for path in assets:
        check('Asset uses local immutable build path',path.startswith('/assets/'),path=path)
        _,asset=request(path)
        check('Asset HTTP/MIME '+path,asset['http']==200 and ('javascript' in asset['mime'] if path.endswith('.js') else 'text/css' in asset['mime']),sha256=asset['sha256'])
        expected[path]=asset['sha256']
    for path in ('/','/login','/jobs','/companies'):
        _,page=request(path)
        check('SPA deep link '+path,page['http']==200 and page['sha256']==home['sha256'] and 'text/html' in page['mime'])
        expected[path]=page['sha256']
    _,missing=request('/assets/gk-definitely-missing.js')
    check('Unknown JavaScript asset returns 404',missing['http']==404)
    ops.cc('restart','frontend');ops.cc('up','-d','--no-build','--wait','--wait-timeout','180','frontend')
    for path,digest in expected.items():
        _,actual=request(path)
        check('Restart preserves '+path,actual['http']==200 and actual['sha256']==digest)
    before=ops.run(['docker','inspect','--format','{{.State.StartedAt}}',container]).decode().strip()
    began=time.monotonic();deadline=began+args.duration_seconds;latencies=[]
    def sample(path):
        _,actual=request(path)
        if actual['http']!=200 or actual['sha256']!=expected[path]:raise AssertionError('Unexpected static HTTP/hash: '+path)
        return actual
    try:
        with ThreadPoolExecutor(max_workers=4) as pool:
            while True:
                batch=list(pool.map(sample,expected))
                result['samples'].append({'elapsed_seconds':round(time.monotonic()-began,2),'requests':batch})
                latencies.extend(item['latency_ms'] for item in batch);save()
                print('SOAK sample='+str(len(result['samples']))+' requests='+str(len(latencies)),flush=True)
                if time.monotonic()>=deadline:break
                time.sleep(min(10,max(0,deadline-time.monotonic())))
    except Exception as error:
        result.update(status='FAIL',error_type=type(error).__name__);save();raise
    after=ops.run(['docker','inspect','--format','{{.State.StartedAt}} {{.State.Health.Status}}',container]).decode().strip()
    check('No unplanned restart and frontend remains healthy',after==before+' healthy')
    ordered=sorted(latencies)
    result.update(status='PASS',elapsed_seconds=round(time.monotonic()-began,2),http_requests=len(latencies),
                  latency_ms={'p50':ordered[int((len(ordered)-1)*.5)],'p95':ordered[int((len(ordered)-1)*.95)],'max':max(ordered)})
    save();print('PASS timed static runtime acceptance',flush=True)


if __name__=='__main__':main()
