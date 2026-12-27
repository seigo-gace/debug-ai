"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {RepoPolicy}=require("../repo-policy.js"),{createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js"),{runRoleWithReadOnlyTools,TOOL_OBSERVATION_MARKER}=require("../control/tool-loop.js");
for(const mode of ["named-missing","named-complete","list-only"])test("explicit named source quote proof on the real read-only Scout tool path: "+mode,async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"scout-named-quotes-")),repo=path.join(root,"repo");fs.mkdirSync(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const files={"a.js":"module.exports = 42;\n","b.js":"module.exports = 7;\n"};for(const [p,b] of Object.entries(files))fs.writeFileSync(path.join(repo,p),b);
 const actualRuntime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root})});let calls=0,returnedActual=0,sourceReads=0;const runtime={...actualRuntime,execute:async args=>{if(args.tool==="source.read")sourceReads++;return actualRuntime.execute(args);}};
 const user=JSON.stringify({task:mode==="list-only"?"Restrict this request to a.js and b.js. List source files only.":"Restrict this request to a.js and b.js. Return exact source quotes for each named implementation file.",initial_scope:{source_paths:Object.keys(files)}});
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async(_role,opts)=>{
  calls++;const marker=opts.user.indexOf(TOOL_OBSERVATION_MARKER);
  if(marker<0)return {content:JSON.stringify({tool_requests:Object.keys(files).map(p=>({tool:"source.read",arguments:{path:p},reason:"Read selected original"}))})};
  const raw=opts.user.slice(marker+TOOL_OBSERVATION_MARKER.length).split("\n\nRUNTIME_")[0],view=JSON.parse(raw),items=view.evidence_window.items;
  const refs=Object.fromEntries(items.filter(i=>i.range?.path in files).map(i=>[i.range.path,i.parent_evidence_id]));
  assert.equal(Object.keys(refs).length,2);returnedActual=2;
  const claims=mode==="named-complete"?Object.entries(files).map(([p,content])=>({type:"FACT",statement:p+" contains the quoted literal assignment",evidence_refs:[refs[p]],comparison:{source_ref:refs[p],source_quote:content.trim()}})):[];
  return {content:JSON.stringify({relevant_files:Object.keys(files),call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[],claims})};
 }};
 const request={aiCore,role:"code_scout",user,toolRuntime:runtime,requireSourceRead:true,strictEvidenceRefs:true,maxRounds:4};
 if(mode==="named-missing")await assert.rejects(()=>runRoleWithReadOnlyTools(request),/CODE_SCOUT_SOURCE_PROOF_REQUIRED/);
 else {const result=await runRoleWithReadOnlyTools(request);assert.deepEqual(result.validated_output.relevant_files,Object.keys(files));assert.equal(result.validated_output.claims.length,mode==="named-complete"?2:0);}
 assert.equal(returnedActual,2);assert.equal(sourceReads,2);assert.ok(calls<=5);for(const [p,b] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,p),"utf8"),b);
 console.log("NAMED_SOURCE_QUOTE_PROOF",JSON.stringify({mode,calls,actual_pages:returnedActual,sourceReads}));
});
if(process.env.B40_NATIVE_FIXTURE==='1')test('native MiMo owner enforces named exact source quotes without repeated source effect',async t=>{
 const crypto=require('node:crypto'),{DurableWriterLock}=require('../../orchestrator/durable-writer-lock.js'),{DurableFileIO}=require('../../orchestrator/durable-file-io.js'),{RunAuthority}=require('../run-authority.js'),{RuntimeEvidenceStore}=require('../runtime-evidence.js'),{createWorkflow}=require('../workflow.js'),{createPersonalDevelopmentApi}=require('../personal-development-api.js'),{createPydanticCandidatePort}=require('../control/pydantic-candidate-port.js'),{PERSONAL_MODEL_IDS}=require('../roles.js');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'native-named-quotes-')),repo=path.join(root,'repo'),rt=path.join(root,'runtime');fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});const files={'a.js':'module.exports = 42;\n','b.js':'module.exports = 7;\n'};for(const [p,b] of Object.entries(files))fs.writeFileSync(path.join(repo,p),b);
 const lock=DurableWriterLock.acquire({root:path.join(rt,'durable')});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 const config={repoPolicy:policy,runtimeEvidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:1024},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:''},requestLimit:8,inferenceSupport:{schema:'gace.ai-core.inference-support/v1',purpose:'patch_engineer',budget_mode:'auto',answer_reserve_tokens:128}};
 const streaming=process.env.B40_SCOUT_STREAM==='1',truncated=process.env.B40_SCOUT_TRUNCATED==='1',idleTimeout=process.env.B40_SCOUT_PROGRESS_COMPARE==='1'&&!streaming,unknown=truncated||idleTimeout;
 const actual=createPydanticCandidatePort({...config,scoutStreaming:streaming}),otherRoute=createPydanticCandidatePort({...config,scoutStreaming:!streaming});
 assert.notEqual(actual.route_binding,otherRoute.route_binding);
 assert.throws(()=>actual.reconcileScout({binding:{owner_route_binding:otherRoute.route_binding},loadEnvelope:()=>assert.fail('foreign route cannot load receipt')}),/PYDANTIC_SCOUT_BINDING_MISMATCH/);
 let dispatches=0,receipt,reads=[];const port={...actual,dispatchScout:async options=>{dispatches++;const run=options.executeScoutTool;receipt=await actual.dispatchScout({...options,executeScoutTool:async(...args)=>{const r=await run(...args);if(r.request?.tool==='source.read')reads.push({path:r.request.arguments.path,effect:r.effect_id,digest:r.result.integrity?.result_sha256});return r;}});return receipt;}};
 const aiCore={active_role_profile:'PERSONAL_DEVELOPMENT',planning_model:'deepseek4b',local_role_route_binding:'a'.repeat(64),commandModelStatus:()=>({configured_models:['deepseek4b','qwen38','mimo9b','dasd4b']}),callCommandModel:async()=>assert.fail('no planner'),callRoleModel:async()=>assert.fail('no model substitution')};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail('read only')}}),api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail('direct Scout')});
 const req={request_id:crypto.randomUUID(),repo,role:'code_scout',request:'Restrict this request to a.js and b.js. Return exact source quotes for each named implementation file.'};await api.start(req);let out;for(let i=0;i<400;i++){out=await api.lookup(req);if(out.execution_finished||['BLOCKED','FAILED','RETRY_WAIT'].includes(out.run_status?.durable?.job_status))break;await new Promise(r=>setTimeout(r,10));}
 const bad=process.env.B40_BAD_CASE==='1';console.log('B40_NATIVE_NAMED',JSON.stringify({bad,state:out.state,status:out.run_status?.durable?.job_status,error:out.run_status?.durable?.last_execution_error,dispatches,reads}));
 assert.equal(dispatches,1);assert.equal(reads.length,2);assert.deepEqual(reads.map(r=>r.path).sort(),Object.keys(files).sort());assert.equal(new Set(reads.map(r=>r.effect)).size,2);
 if(unknown){
   assert.equal(receipt,undefined);assert.equal(out.run_status?.durable?.job_status,'RETRY_WAIT');assert.equal(out.run_status?.durable?.last_execution_error,'NATIVE_SCOUT_RECEIPT_OUTCOME_UNKNOWN');assert.equal(Boolean(out.run_status.read_only_research),false);
   assert.equal((await api.start(req)).run_id,out.run_id);await api.recoverPending();await workflow.recoverStartup({awaitCompletion:true});const recovered=await api.lookup(req);
   assert.equal(recovered.run_id,out.run_id);assert.ok(['RETRY_WAIT','BLOCKED'].includes(recovered.run_status.durable.job_status));assert.equal(recovered.run_status.durable.last_execution_error,'NATIVE_SCOUT_RECEIPT_NOT_OBSERVED');assert.equal(Boolean(recovered.run_status.read_only_research),false);assert.equal(dispatches,1);assert.equal(reads.length,2);
   console.log('SCOUT_STREAM_UNKNOWN_RECOVERY',JSON.stringify({status:recovered.run_status.durable.job_status,error:recovered.run_status.durable.last_execution_error,dispatches,reads:reads.length}));
 }else assert.ok(receipt);
 if(unknown){}else if(bad){assert.ok(['BLOCKED','FAILED','RETRY_WAIT'].includes(out.run_status?.durable?.job_status));assert.equal(out.run_status?.durable?.last_execution_error,'CODE_SCOUT_SOURCE_PROOF_REQUIRED');assert.equal(Boolean(out.run_status.read_only_research),false);}else{assert.equal(out.state,'READ_ONLY_RESULT_UNVERIFIED');assert.equal(out.complete,false);assert.equal(out.run_status?.durable?.job_status,'DONE');assert.equal(out.run_status.read_only_research.scouts[0].claims.length,2);}
 for(const [p,b] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,p),'utf8'),b);
});
