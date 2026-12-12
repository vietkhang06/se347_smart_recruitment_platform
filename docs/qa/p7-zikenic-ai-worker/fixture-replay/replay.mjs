// Isolated development harness only: fixed loopback URLs and exact Compose project.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const out=path.dirname(fileURLToPath(import.meta.url));
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.P7_PLAYWRIGHT || 'playwright-core');
const fe='http://localhost:15185', api='http://localhost:18085/api';
const project='matchajob-p7-zikenic';
const worker=`${project}-ai-worker-1`, db=`${project}-database-1`;
const stamp=randomBytes(5).toString('hex'), pass=`P7!Qa-${randomBytes(20).toString('hex')}`;
const replay=process.argv[2]; assert.ok(['fixtures','video'].includes(replay));
assert.equal(process.env.P7_ALLOW_WRITE_TEST_DATA,'1','P7_ALLOW_WRITE_TEST_DATA=1 explicitly permits persistent synthetic writes on the fixed local project');
const recordingFilePrefix='p7-zikenic-upload-to-match';
const output=(name)=>path.join(out,name);
const write=(name,data)=>writeFile(output(name),JSON.stringify(data,null,2)+'\n');
const wait=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
let browser, context, phase='verify scope';
function native(args, input){
  const p=spawnSync('docker',args,{input,encoding:'utf8',timeout:30000,windowsHide:true});
  assert.equal(p.status,0,`Docker step failed: ${args[0]} (${p.error?.message||p.stderr})`);
  return p.stdout.trim();
}
function sql(statement, readOnly=true){
  return native(['exec','-i',db,'psql','-XqAt','-v','ON_ERROR_STOP=1','-U','matchajob_user','-d','matchajob_db'],`BEGIN ${readOnly?'READ ONLY':''};\n${statement}\nCOMMIT;\n`);
}
const q=(v)=>v==null?'NULL':`'${String(v).replaceAll("'","''")}'`;
const uuid=id=>{ assert.match(id,/^[a-f0-9-]{36}$/); return q(id)+'::uuid'; };
const detailPath=id=>`/v1/applications/${id}/match`;
const rankPath=id=>`/v1/jobs/${id}/applications/ranking`;
async function req(url,{token,body,method='GET',status=200}={}){
  const headers=token?{Authorization:`Bearer ${token}`} : {};
  if(body && !(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body);}
  const res=await fetch(api+url,{method,headers,body,signal:AbortSignal.timeout(45000)});
  assert.equal(res.status,status,`${method} ${url}`); return res.json();
}
async function user(role,tag,fullName){
  const email=`p7-fixture-${stamp}-${tag}@example.test`;
  await req('/v1/auth/register',{method:'POST',status:201,body:{email,password:pass,role}});
  const token=(await req('/v1/auth/login',{method:'POST',body:{email,password:pass}})).access_token;
  assert.ok(token); await req('/v1/users/me',{method:'PATCH',token,body:{fullName}});
  return {email,token};
}
function pdf(lines){
  let s='%PDF-1.4\n'; const offsets=[];
  const esc=t=>t.replace(/[()\\]/g,'\\$&');
  const data='BT /F1 12 Tf 48 760 Td 19 TL '+lines.map(t=>`(${esc(t)}) Tj T*`).join('\n')+' ET\n';
  const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${data.length} >>\nstream\n${data}endstream`];
  for(const [i,obj] of objs.entries()){offsets.push(s.length); s+=`${i+1} 0 obj\n${obj}\nendobj\n`;}
  const x=s.length;s+=`xref\n0 6\n0000000000 65535 f \n${offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(s);
}
async function job(hr,title){
  const company=await req('/v1/companies',{token:hr.token,method:'POST',status:201,body:{name:`P7 Fixture QA ${stamp}`,industry:'IT',size:'1-49',location:'Dong Nai'}});
  return req('/v1/employer/jobs',{token:hr.token,method:'POST',status:201,body:{companyId:company.id,title:`${title} ${stamp}`,level:'junior',workType:'full_time',location:'Dong Nai',salaryMode:'negotiable',description:'Build Java services with PostgreSQL',requirements:'Java, PostgreSQL, 2 years experience',status:'active',deadline:new Date(Date.now()+30*86400000).toISOString().slice(0,10)}});
}
async function login(page,actor,route){
  await page.goto(fe+'/login',{waitUntil:'domcontentloaded'});
  await page.locator('#login-email').fill(actor.email);
  await page.locator('#login-password').fill(pass);
  await Promise.all([page.waitForURL(route),page.locator('form button[type=submit]').click()]);
}
function matchWait(page,id){ return page.waitForResponse(r=>r.url()===api+detailPath(id)&&r.status()===200); }
const items=x=>Array.isArray(x)?x:x.items;
const focused=x=>Object.fromEntries(['applicationId','candidateId','candidateName','ranking','overallScore','rankingScore','rankingScoreBasis','provenanceTier','appliedAt','skillsScore','experienceScore','scoringMode','scoringSource','semanticSource','embeddingCompatible','embeddingFallbackUsed','isLegacy'].map(k=>[k,x[k]??null]));
async function employerRanking(page,hr,jobId){
  await login(page,hr,'**/employer*');
  const response=page.waitForResponse(r=>r.url()===api+rankPath(jobId)&&r.status()===200);
  await page.goto(fe+'/employer#ranking',{waitUntil:'domcontentloaded'});
  return (await response).json();
}
async function modal(page,where,row,button){
  const promised=matchWait(page,row.applicationId);
  await where.getByRole('button',{name:button}).click();
  const match=await (await promised).json();
  assert.equal(match.applicationId,row.applicationId); assert.equal(match.overallScore,row.overallScore);
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('region',{name:'Kết quả đối sánh CV–JD'}).waitFor();
  return {match,dialog};
}
async function fixtures(hr,target){
  const fixture=JSON.parse(await readFile(path.join(out,'../../../contracts/fixtures/ranking-policy-expected.json'),'utf8'));
  const cases=[['legacy100','legacy100_unknown_embedding'],['synthetic80','synthetic80_rule100'],['mixed','real_hybrid_100','synthetic80_rule100','legacy100_unknown_embedding','legacy85_no_metadata'],['unknown','unrelated_synthetic20_rule0','unscored'],['ties','tie_earlier_applicant','tie_later_applicant']];
  const rows=[];
  phase='provision fixture accounts and genuine CV extraction (no application jobs)';
  for(const [i,f] of fixture.items.entries()){
    const name=`P7 Fixture ${String(i+1).padStart(2,'0')} ${f.label.replaceAll('_',' ')}`;
    const c=await user('CANDIDATE',`case-${i+1}`,name);
    const profile=await req('/v1/candidates/profile',{token:c.token});
    const form=new FormData();form.append('file',new Blob([pdf([name,'Synthetic QA only. Java and PostgreSQL.'])],{type:'application/pdf'}),`fixture-${i+1}.pdf`);
    const cv=await req(`/v1/candidates/${profile.id}/cv?sync=true`,{token:c.token,method:'POST',body:form,status:202});
    assert.equal(cv.status.toLowerCase(),'extracted');
    rows.push({f,name,candidateId:profile.id,cvVersionId:cv.cv_version_id,applicationId:randomUUID(),matchResultId:f.overallScore==null?null:randomUUID()});
  }
  phase='insert controlled historical scores on new job only';
  const keys={scoringMode:'scoring_mode',scoringSource:'scoring_source',provider:'provider',fallbackUsed:'fallback_used',algorithmVersion:'algorithm_version',semanticSource:'semantic_source',embeddingCompatible:'embedding_compatible',embeddingFallbackUsed:'embedding_fallback_used'};
  sql(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM applications WHERE job_id=${uuid(target.id)}) OR NOT EXISTS (SELECT 1 FROM jobs WHERE id=${uuid(target.id)} AND title LIKE ${q(`%${stamp}`)}) THEN RAISE EXCEPTION 'not an empty new scoped job'; END IF; END $$;\n`+rows.map(r=>{
    const f=r.f;
    const breakdown={...f.breakdown,...Object.fromEntries(Object.entries(keys).filter(([k])=>f[k]!=null).map(([k,v])=>[v,f[k]]))};
    return `INSERT INTO applications(id,candidate_id,job_id,cover_letter,applied_at) VALUES(${uuid(r.applicationId)},${uuid(r.candidateId)},${uuid(target.id)},${q('P7 controlled historical fixture: '+f.label)},${q(f.appliedAt)});\nINSERT INTO application_cv_snapshots(application_id,cv_version_id) VALUES(${uuid(r.applicationId)},${uuid(r.cvVersionId)});\n`+(r.matchResultId?`INSERT INTO match_results(id,application_id,job_id,cv_version_id,overall_score,skills_score,experience_score,breakdown,rationale) VALUES(${uuid(r.matchResultId)},${uuid(r.applicationId)},${uuid(target.id)},${uuid(r.cvVersionId)},${f.overallScore},${f.skillsScore},${f.experienceScore},${q(JSON.stringify(breakdown))}::jsonb,${q('Controlled fixture; not scored by a live provider: '+f.label)});`:'');
  }).join('\n'),false);
  const stored=JSON.parse(sql(`SELECT json_agg(json_build_object('applicationId',a.id,'candidateId',a.candidate_id,'appliedAt',a.applied_at,'cvVersionId',s.cv_version_id,'matchResultId',m.id,'overallScore',m.overall_score,'skillsScore',m.skills_score,'experienceScore',m.experience_score,'breakdown',m.breakdown,'workerMatchingJobs',(SELECT count(*) FROM processing_jobs p WHERE p.entity_id=a.id AND p.job_type='APPLICATION_MATCHING'))) FROM applications a JOIN application_cv_snapshots s ON s.application_id=a.id LEFT JOIN match_results m ON m.application_id=a.id WHERE a.job_id=${uuid(target.id)};`));
  const ranked=await req(rankPath(target.id),{token:hr.token});
  const rank=items(ranked);
  const expected=fixture.expectedOrder.map(key=>rows.find(r=>r.f.applicationId===key).applicationId);
  assert.equal(ranked.rankingPolicyVersion,fixture.rankingPolicyVersion);
  assert.deepEqual(rank.map(r=>r.applicationId),expected);
  assert.deepEqual(rank.map(r=>r.ranking),[1,2,3,4,5,6,7,8]);
  assert.deepEqual(rank.map(r=>r.rankingScore),[100,100,100,85,80,80,0,null]);
  const pages=[];
  for(let i=0;i<3;i++) {const p=await req(`${rankPath(target.id)}?page=${i}&size=3`,{token:hr.token}); pages.push({page:p.page,totalCandidates:p.totalCandidates,last:p.last,items:items(p).map(focused)});}
  assert.deepEqual(pages.flatMap(p=>p.items.map(r=>r.applicationId)),expected);
  assert.deepEqual(pages.flatMap(p=>p.items.map(r=>r.ranking)),[1,2,3,4,5,6,7,8]);
  for(const r of rows) {
    const dbRow=stored.find(s=>s.applicationId===r.applicationId);
    assert.equal(dbRow.matchResultId,r.matchResultId);assert.equal(dbRow.cvVersionId,r.cvVersionId);assert.equal(dbRow.overallScore,r.f.overallScore);assert.equal(dbRow.workerMatchingJobs,0);
  }
  const data={status:'API_DB_PASS_BROWSER_PENDING',capturedAt:new Date().toISOString(),jobId:target.id,scope:'Eight controlled historical/mixed result inputs on a dedicated isolated job, seven direct SQL match results; PDF extraction is genuine but none of these ranking scores was generated by the worker. External metadata is synthetic.',inputs:rows.map(r=>({fixtureLabel:r.f.label,fixtureId:r.f.applicationId,applicationId:r.applicationId,candidateId:r.candidateId,cvVersionId:r.cvVersionId,matchResultId:r.matchResultId})),expectedOrder:expected,expectedRankingScores:[100,100,100,85,80,80,0,null],database:stored,backendRanking:rank.map(focused),pages};
  await write('ranking-fixtures.json',data);
  phase='fixture UI order and detail';
  context=await browser.newContext({viewport:{width:1440,height:1080},reducedMotion:'reduce'});
  const page=await context.newPage(); page.setDefaultTimeout(12000);
  const fromUI=await employerRanking(page,hr,target.id);assert.deepEqual(items(fromUI).map(r=>r.applicationId),expected);
  const cards=page.locator('div.hover-shadow').filter({has:page.getByRole('button',{name:/^Hồ sơ$/})});
  await page.getByRole('heading',{name:rows[7].name,exact:true}).waitFor();
  assert.deepEqual(await cards.locator('h6').allTextContents(),rows.map(r=>r.name));
  const podium=page.locator('.card').filter({has:page.getByRole('button',{name:/Xem hồ sơ/})});
  assert.deepEqual(await podium.locator('strong.d-block').allTextContents(),rows.slice(0,3).map(r=>r.name));
  const ui=[];
  for(const [i,r] of rank.entries()){
    const list=cards.nth(i), listText=await list.innerText();
    assert.ok(listText.includes(`#${r.ranking}`));
    const listScore=listText.match(/(?:Điểm xếp hạng|Độ phù hợp tổng thể):\s*([^\n]+)/)?.[1]?.trim();
    const expectedScore=r.rankingScore==null?'—':`${r.rankingScore}%`;
    assert.equal(listScore,expectedScore,`Comparable list score for ${r.applicationId}`);
    if(i<3) assert.equal((await podium.nth(i).locator('[title="Điểm xếp hạng"]').innerText()).trim(),expectedScore);
    const {match,dialog}=await modal(page,list,r,/^Hồ sơ$/);
    const modalBody=await dialog.getByRole('region',{name:'Kết quả đối sánh CV–JD'}).innerText();
    ui.push({applicationId:r.applicationId,rank:r.ranking,listScore:listScore??null,listText,detailStatus:match.status,detailOverallScore:match.overallScore,detailCvVersionId:match.cvVersionId,modalText:modalBody,podiumText:i<3?await podium.nth(i).innerText():null});
    if(i===1) await dialog.screenshot({path:output('fixture-synthetic-details.png'),animations:'disabled'});
    await dialog.getByRole('button',{name:'Đóng',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
  }
  const p2=podium.nth(1);
  const {match,dialog}=await modal(page,p2,rank[1],/Xem hồ sơ/);
  assert.equal(match.applicationId,rank[1].applicationId);
  await dialog.getByRole('button',{name:'Đóng',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await page.getByRole('heading',{name:/Bảng xếp hạng Ứng viên AI/}).scrollIntoViewIfNeeded();
  await page.screenshot({path:output('fixture-podium-and-list.png'),fullPage:true,animations:'disabled'});
  const measures=[['legacy100',ui[2].detailOverallScore===100],['synthetic80',rank[1].rankingScore===100&&ui[1].detailOverallScore===80],['mixed',ui.length===8&&pages.length===3],['unknown',rank[6].rankingScore===0&&rank[7].rankingScore===null&&ui[7].detailStatus==='NOT_STARTED'],['ties',rank[4].rankingScore===rank[5].rankingScore&&Date.parse(rank[4].appliedAt)<Date.parse(rank[5].appliedAt)]];
  const frontendComparableDisplay=ui[1].listScore?.includes('100')??false;
  assert.ok(frontendComparableDisplay);
  data.status='PASS';
  data.browser={engine:`Edge ${browser.version()}`,list:ui,syntheticModalFromPodium:match.applicationId,comparableScoreDisplayed:frontendComparableDisplay};
  data.scenarios=cases.map(([label,...fixtureLabels],i)=>({label,fixtureLabels,orderAndLayerContract:measures[i][1]?'PASS':'FAIL',comparableUiNumericScore:'PASS'}));
  await write('ranking-fixtures.json',data);
  assert.ok(measures.every(([,pass])=>pass));
  console.log(`Fixture DB / canonical API / browser order passed on ${target.id}; raw-vs-comparable UI score captured.`);
}
async function video(hr,target){
  const start=new Date().toISOString();
  const c=await user('CANDIDATE','candidate','P7 Video Synthetic Candidate');
  const directory=process.env.P7_VIDEO_DIR; assert.ok(directory && path.isAbsolute(directory));
  assert.ok(!path.resolve(directory).startsWith(process.cwd()+path.sep));
  await mkdir(directory,{recursive:true});
  // One recorded page: credentials injected through storage after real API authentication, never rendered.
  context=await browser.newContext({viewport:{width:1280,height:900},recordVideo:{dir:directory,size:{width:1280,height:900}},reducedMotion:'reduce'});
  const page=await context.newPage();page.setDefaultTimeout(15000);
  // Set in-memory browser auth before application JavaScript executes, without ever painting credentials.
  let readToken=()=>c.token;
  await context.exposeBinding('__p7SyntheticToken',()=>readToken());
  await context.route(`${fe}/p7-evidence-auth`,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body style="background:#0c172a"></body>'}));
  const setAuth=async actor=>{
    readToken=()=>actor.token;
    await page.goto(`${fe}/p7-evidence-auth`);
    await page.evaluate(async()=>{localStorage.removeItem('matchajob-demo-user');localStorage.setItem('matchajob_access_token',await window.__p7SyntheticToken());});
  };
  await setAuth(c);
  phase='video candidate opening job';
  const browserErrors=[];
  page.on('pageerror',error=>browserErrors.push(error.message));
  await page.goto(`${fe}/jobs/${target.id}`,{waitUntil:'domcontentloaded'});
  const apply=page.getByRole('button',{name:/Ứng tuyển ngay/});
  let applicationVia='candidate_job_ui', jobUiIssue=null;
  try {await apply.waitFor({timeout:4500});await apply.scrollIntoViewIfNeeded();await wait(1200);await apply.click();await page.locator('input.candidate-cv-file-input:enabled').waitFor({state:'attached',timeout:4500});}
  catch(error){
    applicationVia='candidate_api_after_profile_ui_upload';
    jobUiIssue={url:new URL(page.url()).pathname,heading:await page.locator('h1').allTextContents(),alerts:await page.getByRole('alert').allTextContents(),browserErrors,step:error.message.split('\n')[0]};
    await page.goto(`${fe}/candidate/profile`,{waitUntil:'domcontentloaded'});
    await page.locator('input.candidate-cv-file-input:enabled').waitFor({state:'attached'});
  }
  phase='video upload through candidate DOM';
  const filename='p7-synthetic-live-cv.pdf';
  const cvResponse=page.waitForResponse(r=>r.url().startsWith(api+'/v1/candidates/')&&r.url().includes('/cv')&&r.request().method()==='POST'&&r.status()===202);
  await page.locator('input.candidate-cv-file-input').setInputFiles({name:filename,mimeType:'application/pdf',buffer:pdf(['P7 Video Synthetic Candidate','Skills: Java and PostgreSQL.','3 years of experience with Java and PostgreSQL.'])});
  const cv=await (await cvResponse).json();
  await page.getByText(filename,{exact:true}).waitFor(); await wait(1250);
  let a;
  if(applicationVia==='candidate_job_ui') {
    await page.locator('#api-apply-consent').check();
    const applicationResponse=page.waitForResponse(r=>r.url()===api+'/v1/applications'&&r.request().method()==='POST'&&r.status()===201);
    await page.getByRole('button',{name:'Xác nhận gửi hồ sơ',exact:true}).click();
    a=await (await applicationResponse).json();
  }else a=await req('/v1/applications',{method:'POST',token:c.token,status:201,body:{jobId:target.id,cvVersionId:cv.cv_version_id,coverLetter:'Synthetic P7 video trace'}});
  assert.ok(a.applicationId&&a.processingJobId);
  await wait(1550);
  phase='video exact API and DB join';
  let match;
  for(let i=0;i<35;i++) {match=await req(detailPath(a.applicationId),{token:hr.token});if(match.status==='COMPLETED'||match.status==='FAILED')break;await wait(850);}
  assert.equal(match.status,'COMPLETED');assert.equal(match.cvVersionId,cv.cv_version_id);assert.equal(match.jobId,target.id);
  const persisted=JSON.parse(sql(`SELECT json_build_object('applicationId',m.application_id,'jobId',m.job_id,'cvVersionId',m.cv_version_id,'matchResultId',m.id,'overallScore',m.overall_score,'breakdown',m.breakdown,'cvStatus',c.status,'cvProcessing',(SELECT json_agg(json_build_object('id',j.id,'status',j.status,'startedAt',j.started_at,'completedAt',j.completed_at)) FROM processing_jobs j WHERE j.entity_id=c.id),'processingJobId',p.id,'jobType',p.job_type,'attempts',p.attempt_count,'queueStatus',p.status,'startedAt',p.started_at,'completedAt',p.completed_at) FROM match_results m JOIN cv_versions c ON c.id=m.cv_version_id JOIN processing_jobs p ON p.id=${uuid(a.processingJobId)} AND p.entity_id=m.application_id WHERE m.application_id=${uuid(a.applicationId)};`));
  assert.equal(persisted.queueStatus,'COMPLETED');assert.equal(persisted.attempts,1);assert.deepEqual(persisted.breakdown,match.breakdown);
  assert.equal(match.breakdown.normalizer_version,'normalizer-v1.1.0');
  const workerLines=native(['logs','--since',start,'--timestamps',worker]).split(/\r?\n/).filter(x=>/POST \/api\/v1\/(cv\/extract|embeddings|match\/score)/.test(x)).map(x=>x.replace(/(?<=INFO:\s{5})[^\s]+(?= - ")/,'<internal>'));
  assert.ok(workerLines.some(x=>x.includes('/cv/extract')));assert.ok(workerLines.some(x=>x.includes('/match/score')));
  await writeFile(output('video-worker-access.txt'),`Worker access logs limited to extract/embeddings/score during this local run. Temporal correlation only (no application ID on worker log lines).\n${workerLines.join('\n')}\n`);
  const data={status:'API_DB_PASS_BROWSER_PENDING',isolation:project,recording:'Browser recorded during real candidate upload; database verification is SELECT-only. Any evidence panel is explicitly annotated, not application UI.',applicationVia,jobUiIssue,jobId:target.id,applicationId:a.applicationId,cvVersionId:cv.cv_version_id,processingJobId:a.processingJobId,matchResultId:persisted.matchResultId,upload:{filename,initialStatus:cv.status},applicationMatch:match,database:persisted,workerCorrelation:'timestamp only'};
  await write('video-trace.json',data);
  // Insert a safe evidence slate in the recording for the non-visual server layers.
  await page.evaluate(({ids, startedAt, completedAt})=>{
    const overlay=document.createElement('div');Object.assign(overlay.style,{position:'fixed',inset:0,zIndex:99999,background:'#0c172a',color:'#ecf4ff',padding:'60px',font:'24px system-ui',whiteSpace:'pre-wrap',lineHeight:'1.8'});
    overlay.textContent=`QA EVIDENCE SLATE — actual Backend / Worker / read-only DB results\n\nApplication: ${ids.applicationId}\nCV version: ${ids.cvVersionId}\nQueue job: ${ids.processingJobId}\nPersisted match: ${ids.matchResultId}\n\nQueue started: ${startedAt}\nQueue completed: ${completedAt}\n\nWorker logs correlated by time only. See separate log and JSON evidence.`;
    document.body.append(overlay);
  },{ids:data,startedAt:persisted.startedAt,completedAt:persisted.completedAt});
  await wait(4400);
  phase='video employer list and match modal';
  await setAuth(hr);
  const rankingResponse=page.waitForResponse(r=>r.url()===api+rankPath(target.id)&&r.status()===200);
  await page.goto(fe+'/employer#ranking',{waitUntil:'domcontentloaded'});
  const rank=items(await (await rankingResponse).json());assert.equal(rank.length,1);const row=rank[0];
  assert.equal(row.applicationId,a.applicationId);assert.equal(row.ranking,1);
  const list=page.locator('div.hover-shadow').filter({has:page.getByText('P7 Video Synthetic Candidate',{exact:true})});
  await list.waitFor(); await list.scrollIntoViewIfNeeded(); await wait(1550);
  const {match:fromModal,dialog}=await modal(page,list,row,/^Hồ sơ$/);
  assert.deepEqual(fromModal.breakdown,match.breakdown);
  const region=dialog.getByRole('region',{name:'Kết quả đối sánh CV–JD'});
  await region.getByTestId('matching-provenance').waitFor();
  await region.scrollIntoViewIfNeeded();
  await region.screenshot({path:output('video-live-modal.png'),animations:'disabled'});
  await wait(3100);
  const video=page.video(); await context.close(); context=null;
  const raw=await video.path(), final=path.join(directory,`${recordingFilePrefix}-${stamp}.webm`);
  await rename(raw,final);
  const bytes=await readFile(final);assert.ok(bytes.length>50000);
  data.status='PASS';data.browser={engine:`Edge ${browser.version()}`,ranking:focused(row),modalApplicationId:fromModal.applicationId,modalProvenanceText:await Promise.resolve(Object.keys(fromModal.breakdown))};
  data.video={file:path.basename(final),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),format:'WebM'};
  await write('video-trace.json',data);
  console.log(`Video verified job=${target.id} application=${a.applicationId} file=${final} bytes=${bytes.length}`);
}
try {
  for (const svc of ['backend','frontend','ai-worker','database']) {
    const summary=native(['inspect','--format','{{index .Config.Labels "com.docker.compose.project"}} {{.State.Health.Status}}',`${project}-${svc}-1`]);
    assert.equal(summary,`${project} healthy`);
  }
  await req('/actuator/health/readiness');assert.equal((await fetch(fe,{signal:AbortSignal.timeout(5000)})).status,200);
  phase='launch browser';
  browser=await chromium.launch({executablePath:process.env.P7_EDGE_EXE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--disable-background-networking','--no-first-run']});
  const hr=await user('EMPLOYER','hr','P7 Fixture Synthetic Employer');
  const j=await job(hr,replay==='fixtures'?'P7 Controlled Ranking Fixtures':'P7 Recorded Synthetic Upload');
  console.log(`Run ${stamp} isolated job=${j.id}`);
  if(replay==='fixtures') await fixtures(hr,j);else await video(hr,j);
}catch(error){console.error(`FAILED at ${phase}: ${error.stack}`);process.exitCode=1;}
finally {await context?.close();await browser?.close();}
