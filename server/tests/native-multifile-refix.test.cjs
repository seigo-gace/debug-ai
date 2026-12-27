'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),http=require('node:http'),{once}=require('node:events');
const {RepoPolicy}=require('../repo-policy'),{RunAuthority}=require('../run-authority'),{PatchService}=require('../patch-service'),{RuntimeEvidenceStore}=require('../runtime-evidence'),{DurableWriterLock}=require('../../orchestrator/durable-writer-lock'),{DurableFileIO}=require('../../orchestrator/durable-file-io'),{createWorkflow}=require('../workflow'),{createServer}=require('../http'),{createPersonalDevelopmentApi}=require('../personal-development-api'),{createSandboxVerificationLane}=require('../control/sandbox-verification'),{runPreparedSandboxJob}=require('../control/sandbox-runtime'),{createPydanticCandidatePort}=require('../control/pydantic-candidate-port'),{createAiCoreAdapter}=require('../adapters/ai-core'),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require('../roles');
test('native Personal multi-file candidate refix preserves exact prior good edit while locally repairing failed config',{skip:process.env.B31_NATIVE_FIXTURE!=='1'},async t=>{
 const restart=process.env.C30_RESTART==='1',phase=process.env.C30_PHASE||null,discardPriorCreate=process.env.B37_DISCARD_PRIOR_CREATE==='1',deniedDiscard=process.env.B37_DENIED_DISCARD||null;
 if(restart&&!phase){
  const shared=fs.mkdtempSync(path.join(os.tmpdir(),'c30-real-sdk-retest-'));
  try{
   const {NODE_TEST_CONTEXT,...env}=process.env;
   const child=phase=>cp.spawnSync(process.execPath,['--test',__filename],{cwd:process.cwd(),env:{...env,C30_PHASE:phase,C30_ROOT:shared},encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024});
   const first=child('initial');console.log(first.stdout);assert.equal(first.status,1,first.stdout+first.stderr);assert.ok(fs.existsSync(path.join(shared,'restart.json')),first.stdout+first.stderr);
   const second=child('recover');console.log(second.stdout);assert.equal(second.status,0,second.stdout+second.stderr);
  }finally{fs.rmSync(shared,{recursive:true,force:true});}return;
 }
 const root=restart?process.env.C30_ROOT:fs.mkdtempSync(path.join(os.tmpdir(),'b31-native-http-')),repo=path.join(root,'repo'),rt=path.join(root,'runtime'),jobRoot=path.join(root,'jobs'),src='config/app.json',retained='config/secondary.json',temporary='config/temporary.txt',target='tests/original.test.cjs',old='{"value":1}\n',fixed='{"value":2}\n',script='node --test --test-reporter=tap tests/original.test.cjs';
 const files={'package.json':JSON.stringify({name:'b31-multifile-native',scripts:{test:script}}),[src]:old,[retained]:old,[target]:"require('node:test')('both configs match the existing requirement',()=>{const fs=require('node:fs'),assert=require('node:assert/strict');assert.equal(JSON.parse(fs.readFileSync('config/app.json','utf8')).value,2);assert.equal(JSON.parse(fs.readFileSync('config/secondary.json','utf8')).value,3);"+(discardPriorCreate?"assert.equal(fs.existsSync('config/temporary.txt'),false);":"")+"});\n"};
 if(phase!=='recover'){fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});for(const [p,s] of Object.entries(files)){const full=path.join(repo,p);fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,s);}}
 const git=(...args)=>cp.execFileSync('git',['-C',repo,...args],{stdio:'pipe'});if(phase!=='recover'){git('init','-q');git('add','.');git('-c','user.email=fixture@example.invalid','-c','user.name=Fixture','commit','-qm','original');}
 const lock=DurableWriterLock.acquire({root:path.join(rt,'durable')}),policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt),patchService=new PatchService({runtimeRoot:rt,repoPolicy:policy});
 let interrupted=0;
 if(process.env.B31_RETEST_INTERRUPTED==='1'){
  const commit=authority.commitDurable.bind(authority);authority.commitDurable=async args=>{
   const next=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith('graph_verify_progress_')&&r.record?.payload?.state==='REPAIR_RETEST_PENDING');
   if(next&&interrupted===0){interrupted++;throw Object.assign(Error('NETWORK_TIMEOUT'),{code:'NETWORK_TIMEOUT',outcome_unknown:true});}return commit(args);
  };
 }
 const checks=[],errors=[];let requestScope=null;const hash=x=>require('../../orchestrator/durable-contracts').contentHash(x);let reviews=0,nativeCalls=0;const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
  const jobDir=path.join(jobRoot,'jobs',jobId),request=JSON.parse(fs.readFileSync(path.join(jobDir,'request.json')));const result=runPreparedSandboxJob({jobDir,sandboxCommand:'TEST_ONLY_SYNTHETIC_OS_TRANSPORT',spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==='--probe')return{status:0,stdout:'LANDLOCK_ABI=4'};const i=argv.indexOf('--'),exe=argv[i+1],args=argv.slice(i+2),snapshot=path.join(jobDir,'repo');
   if(exe==='npm'){assert.deepEqual(args,['run','test']);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(snapshot,'package.json'))).scripts,{test:script});}
   assert.equal(fs.readFileSync(path.join(snapshot,target),'utf8'),files[target]);const r=cp.spawnSync(exe,args,{cwd:snapshot,env:{...opts.env,PATH:path.dirname(process.execPath)+':'+process.env.PATH,npm_config_offline:'true',npm_config_audit:'false',npm_config_fund:'false',NO_PROXY:'127.0.0.1,localhost'},encoding:'utf8',timeout:10000,shell:false});assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));
   checks.push({job_id:jobId,action:request.action,code:r.status});return r;
  }});
  if(phase==='initial'){
   const runId=authority.listRunIds()[0],live=authority.loadDurable(runId),refs=live.manifest.workflow_input_refs,ret=Object.entries(refs).find(([k,ref])=>k.startsWith('graph_retest_sandbox_')&&authority.readDurableRecord(ref).payload.job_id===jobId);
   if(ret){
    assert.equal(result.action,'json.check');assert.equal(nativeCalls,2);assert.equal(reviews,0);
    const progress=Object.entries(refs).find(([k])=>k.startsWith('graph_verify_progress_')),pending=authority.readDurableRecord(progress[1]).payload;
    assert.equal(pending.state,'REPAIR_RETEST_PENDING');assert.equal(request.candidate_snapshot.patch_candidate_ref.id,pending.snapshot.candidate_id);
    const receipt=JSON.parse(fs.readFileSync(path.join(jobDir,'result.json')));
    fs.writeFileSync(path.join(root,'restart.json'),JSON.stringify({req:requestScope,run_id:runId,epoch:live.state.execution_epoch,job_id:jobId,request_digest:hash(request),result_digest:hash(receipt),prior_checks:checks,native_calls:nativeCalls,refs:Object.fromEntries(Object.entries(refs).filter(([k])=>k.startsWith('graph_base_sandbox_')||k.startsWith('graph_retest_sandbox_'))),candidate_id:pending.snapshot.candidate_id,candidate_hash:pending.snapshot.candidate_hash,progress_ref:progress[1]}));
    console.log('C30_INITIAL_RETEST_RETAINED',JSON.stringify({checks,nativeCalls,reviews}));process.exit(73);
   }
  }
  return result;
 }});
 const reviewer=http.createServer(async(req,res)=>{try{
  if(req.url==='/v1/models'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({object:'list',data:[{object:'model',id:PERSONAL_MODEL_IDS.qwen38}]}));}
  let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);assert.equal(body.model,PERSONAL_MODEL_IDS.qwen38);reviews++;const p=JSON.parse(body.messages.at(-1).content.split(/\n\nRUNTIME_[A-Z_]+=/)[0]),scope=p.verification_evidence.filter(e=>['file_change_scope','isolated_candidate_change','deterministic_sandbox_check'].includes(e.payload?.kind)),row=scope.find(e=>e.payload?.name==='sandbox:test');assert.ok(row);
  const ok=row.payload.status==='PASS',refs=scope.map(e=>e.evidence_id);
  const output={verdict:ok?'PASS':'FAIL',decision:'DONE',claims:[{type:ok?'INFERENCE':'UNKNOWN',statement:ok?'ACCEPTANCE test: observed command pass and unchanged candidate source, business semantic qualification not independently established.':'ACCEPTANCE test: actual original test did not execute; no verified outcome.',evidence_refs:refs}]};
  res.setHeader('X-AI-Core-Local-Token-Budget',JSON.stringify({context_tokens:32768,effective_max_tokens:body.max_tokens}));res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({model:body.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}],usage:{prompt_tokens:500,completion_tokens:100,total_tokens:600}}));
 }catch(e){errors.push(String(e.stack||e));res.writeHead(500);res.end();}});
 reviewer.listen(0,'127.0.0.1');await once(reviewer,'listening');
 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([id,model_id])=>[id,{model_id,origin:'http://127.0.0.1:'+PERSONAL_MODEL_PORTS[id],runtime_context_tokens:32768,max_output_tokens:4096}])),aiCore=createAiCoreAdapter({baseUrl:'http://127.0.0.1:18187',apiKey:'fixture-only',personalDevelopment:true,commandModelGates:gates,dispatchMode:'model_gates',runtimeContextTokens:32768,dispatcher:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates.qwen38.origin);return fetch('http://127.0.0.1:'+reviewer.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const native=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:process.env.B31_SDK_PYTHONPATH||''},requestLimit:12,inferenceSupport:{schema:'gace.ai-core.inference-support/v1',purpose:'patch_engineer',budget_mode:'auto',answer_reserve_tokens:128}}),owner={...native,dispatch:async args=>{nativeCalls++;return native.dispatch(args);}};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,patchService,sandboxVerification:lane,runtimeEvidence,nativeMiMoCandidatePort:owner}),api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail('direct scoped candidate must not invoke planner')}),server=createServer({workflow,personalDevelopmentApi:api});
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port,req=phase==='recover'?JSON.parse(fs.readFileSync(path.join(root,'restart.json'))).req:{request_id:crypto.randomUUID(),repo,role:'patch_engineer',request:JSON.stringify({task:'Correct config/app.json value to 2 and config/secondary.json value to 3, retain valid JSON syntax, execute original tests without applying.'+(discardPriorCreate?' The selected config/temporary.txt is an originally absent scratch path; deliver the final candidate with that path absent.':''),paths:[src,retained,...(discardPriorCreate?[temporary]:[])],acceptance_catalog:[{acceptance_id:'test',requirement:'Correct config/app.json value to 2 and config/secondary.json value to 3, retain valid JSON syntax, execute original tests without applying.'+(discardPriorCreate?' The selected config/temporary.txt is an originally absent scratch path; deliver the final candidate with that path absent.':''),verification:'Exact both valid config JSON values and actual unchanged original test execution'}]})};
  const post=async operation=>{const r=await fetch(base+'/v1/develop/'+operation,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(req)});assert.ok(r.ok,operation+':'+r.status);return r.json();};
  requestScope=req;
  const previous=phase==='recover'?JSON.parse(fs.readFileSync(path.join(root,'restart.json'))):null;
  if(previous){
   const recovered=await workflow.recoverStartup({awaitCompletion:true});
   assert.deepEqual(recovered.claimed,[previous.run_id]);assert.equal(recovered.completed[0].status,'fulfilled',JSON.stringify(recovered));
  }else await post('start');
  let out;for(let i=0;i<2000;i++){out=await post('lookup');if(out.execution_finished===true||['BLOCKED','FAILED'].includes(out.run_status?.durable?.job_status)||out.state==='PLANNING_FAILED_OR_UNCERTAIN'||deniedDiscard&&out.run_status?.durable?.job_status==='RETRY_WAIT')break;await new Promise(r=>setTimeout(r,10));}
  if(deniedDiscard){
   console.log("B37_DENIED_DISCARD",JSON.stringify({mode:deniedDiscard,state:out.state,durable:out.run_status?.durable?.job_status,delivery:out.candidate_delivery?.status,checks,nativeCalls,reviews}));
   assert.notEqual(out.candidate_delivery?.status,'VERIFIED_CANDIDATE_AVAILABLE');assert.notEqual(out.complete,true);assert.equal(fs.existsSync(path.join(repo,temporary)),false);assert.equal(git('status','--porcelain').toString(),'');
   for(const [p,s] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,p),'utf8'),s);
   assert.equal(nativeCalls,2);assert.equal(reviews,0);assert.equal(checks.some(c=>c.action==='package.test'&&c.code===0),false);
   const graph=out.run_status.development_graph,initialRow=graph.graph_results.find(r=>r.result?.candidate_id&&!r.result?.verification)?.result;
   assert.ok(initialRow);const prior=patchService.load(initialRow.candidate_id),priorOps=require('../control/sandbox-patch-candidate').isolatedOperations(prior).operations;
   assert.ok(priorOps.some(op=>op.path===temporary&&op.type==='create'&&op.content_utf8==='temporary diagnostic only\n'));
   const counts=[nativeCalls,reviews,checks.length];assert.equal((await post('start')).run_id,out.run_id);await api.recoverPending();assert.equal((await post('lookup')).run_id,out.run_id);assert.deepEqual([nativeCalls,reviews,checks.length],counts);
   return;
  }
  assert.deepEqual(errors,[]);const graph=out.run_status.development_graph,row=graph.graph_results.find(x=>x.task_id==='verify')?.result;assert.ok(row,JSON.stringify(out));const verification=row.verification;
  console.log('B31_NATIVE_MULTIFILE',JSON.stringify({run_id:out.run_id,verification:verification.status,checks,nativeCalls,reviews,interrupted,delivery:out.candidate_delivery?.status,refix_history:row.refix_history?.map(x=>({attempt:x.attempt,result_status:x.result_status,failed_checks:x.failed_checks?.map(c=>({name:c.name,status:c.status,exit_code:c.exit_code,json_syntax_receipt:c.json_syntax_receipt}))}))}));
  assert.equal(verification.status,'FINAL_VALID');assert.equal(interrupted,process.env.B31_RETEST_INTERRUPTED==='1'?1:0);assert.equal(nativeCalls,previous?0:2);const allChecks=previous?[...previous.prior_checks,...checks]:checks;assert.ok(allChecks.some(c=>c.action==='json.check'&&c.code===1));assert.ok(checks.some(c=>c.action==='package.test'&&c.code===0));assert.equal(row.refix_history.length,1);
  if(previous){
   assert.equal(out.run_id,previous.run_id);assert.equal(authority.loadDurable(out.run_id).state.execution_epoch,previous.epoch+1);assert.equal(row.candidate_id,previous.candidate_id);assert.equal(row.candidate_hash,previous.candidate_hash);assert.equal(reviews,1);assert.ok(checks.every(c=>!previous.prior_checks.some(old=>old.job_id===c.job_id)));assert.deepEqual(checks.map(c=>c.action),['json.check','package.test']);
   const oldDir=path.join(jobRoot,'jobs',previous.job_id);assert.equal(hash(JSON.parse(fs.readFileSync(path.join(oldDir,'request.json')))),previous.request_digest);assert.equal(hash(JSON.parse(fs.readFileSync(path.join(oldDir,'result.json')))),previous.result_digest);
   const now=authority.loadDurable(out.run_id).manifest.workflow_input_refs;assert.deepEqual(Object.fromEntries(Object.keys(previous.refs).map(k=>[k,now[k]])),previous.refs);
   assert.deepEqual(verification.checks.map(c=>c.sandbox.job_id),[previous.job_id,...checks.map(c=>c.job_id)]);
   console.log('C30_RECOVERED',JSON.stringify({run_id:out.run_id,epoch:authority.loadDurable(out.run_id).state.execution_epoch,prior_checks:previous.prior_checks,next_checks:checks,nativeCalls,reviews,delivery:out.candidate_delivery.status,complete:out.complete}));
  }
  const m=authority.loadDurable(out.run_id).manifest,progressKey=Object.keys(m.workflow_input_refs).find(k=>k.startsWith('graph_verify_progress_'));assert.ok(progressKey);const progress=authority.readDurableRecord(m.workflow_input_refs[progressKey]).payload,history=progress.snapshot.graph_refix_history[0],failed=history.failed_checks.find(c=>c.json_syntax_receipt?.reason==='JSON_PARSE_INVALID');assert.equal(failed.json_syntax_receipt.reason,'JSON_PARSE_INVALID');assert.equal(failed.patch_candidate_id,row.initial_candidate_id);assert.equal(failed.json_syntax_receipt.sha256,crypto.createHash('sha256').update('{"value":2,}\n').digest('hex'));assert.equal(history.native_repair_receipt.model,PERSONAL_MODEL_IDS.mimo9b);assert.ok(verification.checks.filter(c=>c.json_syntax_receipt).every(c=>c.json_syntax_receipt.status==='COMPLETED'));assert.equal(out.candidate_delivery.status,'VERIFIED_CANDIDATE_AVAILABLE');
  const final=patchService.load(row.candidate_id),initial=patchService.load(row.initial_candidate_id),{isolatedOperations}=require('../control/sandbox-patch-candidate');
  const first=isolatedOperations(initial).operations,after=isolatedOperations(final).operations;if(discardPriorCreate){assert.equal(first.find(x=>x.path===temporary).type,'create');assert.equal(first.find(x=>x.path===temporary).content_utf8,'temporary diagnostic only\n');assert.equal(after.some(x=>x.path===temporary),false);assert.equal(fs.existsSync(path.join(repo,temporary)),false);}assert.deepEqual(after.map(o=>o.path).sort(),[src,retained].sort());assert.equal(JSON.parse(after.find(x=>x.path===src).content_utf8).value,2);assert.equal(after.find(x=>x.path===retained).content_utf8,first.find(x=>x.path===retained).content_utf8);assert.equal(JSON.parse(after.find(x=>x.path===retained).content_utf8).value,3);
  assert.deepEqual(history.native_repair_receipt.repair_base,{candidate_id:initial.id,candidate_hash:initial.candidate_hash,authority:'PREVIOUS_CANDIDATE_LOCAL_OVERLAY'});
  const repairBinding=Object.entries(m.workflow_input_refs).filter(([k])=>k.startsWith('graph_native_mimo_')).map(([,ref])=>authority.readDurableRecord(ref).payload.binding).find(b=>b.work_id==='repair:'+initial.id);assert.deepEqual(repairBinding.repair_base,{candidate_id:initial.id,candidate_hash:initial.candidate_hash});
  const saved=authority.readDurableRecord(m.workflow_input_refs['native_coder_envelope_'+repairBinding.binding_digest.slice(0,40)]).payload,{readOwnerEnvelopePayload}=require('../control/pydantic-candidate-port'),envelope=readOwnerEnvelopePayload(saved,repairBinding),receipt=JSON.parse(envelope.receipt_bytes.toString('utf8'));assert.deepEqual(receipt.repair_base,history.native_repair_receipt.repair_base);assert.equal(envelope.patch_sha256,history.native_repair_receipt.patch_sha256);assert.equal(envelope.receipt_sha256,history.native_repair_receipt.receipt_sha256);
  const invalidArgs={binding:repairBinding,repo,task:receipt.task,packet:initial.requirement_binding,accountDispatch:()=>assert.fail('unbound prior candidate cannot dispatch'),loadEnvelope:()=>null,settleEnvelope:()=>assert.fail('unbound prior candidate cannot settle')};
  await assert.rejects(native.dispatch({...invalidArgs,previousCandidate:null}),/PYDANTIC_REPAIR_BASE_MISMATCH/);
  await assert.rejects(native.dispatch({...invalidArgs,previousCandidate:{...initial,candidate_hash:'f'.repeat(64)}}),/PYDANTIC_REPAIR_BASE_MISMATCH/);
  const tampered=structuredClone(initial);tampered.operations[0].path='unselected.json';await assert.rejects(native.dispatch({...invalidArgs,previousCandidate:tampered}),/PATCH_(?:PLAN|CANDIDATE)|PYDANTIC_REPAIR_BASE_MISMATCH/);
  assert.equal(fs.existsSync(path.join(repo,'unselected.json')),false);

  assert.equal(out.complete,false);const counts=[nativeCalls,reviews,checks.length];assert.equal((await post('start')).run_id,out.run_id);await api.recoverPending();assert.equal((await post('lookup')).run_id,out.run_id);assert.deepEqual([nativeCalls,reviews,checks.length],counts);
  for(const [p,s] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,p),'utf8'),s);assert.equal(git('status','--porcelain').toString(),'');
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}reviewer.closeAllConnections();await new Promise(r=>reviewer.close(r));lock.close();if(!restart)fs.rmSync(root,{recursive:true,force:true});}
});
