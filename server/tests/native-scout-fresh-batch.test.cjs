"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{randomUUID,createHash}=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock"),{DurableFileIO}=require("../../orchestrator/durable-file-io"),{RunAuthority}=require("../run-authority"),{RepoPolicy}=require("../repo-policy"),{RuntimeEvidenceStore}=require("../runtime-evidence"),{createWorkflow}=require("../workflow"),{createPydanticCandidatePort}=require("../control/pydantic-candidate-port"),{PERSONAL_MODEL_IDS}=require("../roles");
test("native Scout pressure preserves freshly requested source pages in one model batch",{skip:process.env.AC_SCOUT_BATCH_FIXTURE!=="1"},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"ac-scout-fresh-batch-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});
 const page=(head)=>head+"\n// "+"x".repeat(1200-head.length-5)+"\n";
 const files={"old.js":page("exports.old = 1;"),"target.js":page("exports.first = 2;")+page("exports.second = 3;")};
 assert.equal(files["old.js"].length,1200);assert.equal(files["target.js"].length,2400);
 for(const [p,b] of Object.entries(files))fs.writeFileSync(path.join(repo,p),b);
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 const actual=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:1024},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:""},requestLimit:10,scoutStreaming:process.env.AC_SCOUT_STREAM==="1",inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}});
 let dispatches=0,receipt;const pages=[],port={...actual,dispatchScout:async options=>{dispatches++;const run=options.executeScoutTool;receipt=await actual.dispatchScout({...options,executeScoutTool:async (...args)=>{const r=await run(...args);pages.push({request:r.request,effect_id:r.effect_id,result:r.result});return r;}});return receipt;}};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async()=>assert.fail("no planner"),callRoleModel:async()=>assert.fail("no substitution")};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail("read only")}}),api=require("../personal-development-api").createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("direct Scout")});
 const req={request_id:randomUUID(),repo,role:"code_scout",request:"Restrict this request to old.js and target.js. Return exact source quotes for each named implementation. Inspect both pages of target.js, read only."};
 await api.start(req);let out;for(let i=0;i<500;i++){out=await api.lookup(req);if(out.execution_finished||["BLOCKED","FAILED","RETRY_WAIT"].includes(out.run_status?.durable?.job_status))break;await new Promise(r=>setTimeout(r,10));}
 console.log("SCOUT_FRESH_BATCH_OWNER",JSON.stringify({state:out.state,status:out.run_status?.durable?.job_status,error:out.run_status?.durable?.last_execution_error,dispatches,pages:pages.map(p=>({path:p.request.arguments.path,offset:p.request.arguments.offset_chars,effect_id:p.effect_id}))}));
 assert.equal(dispatches,1);
 const preprojected=process.env.AC_SCOUT_PREPROJECTED_REFUSAL==="1",refusal=preprojected||process.env.AC_SCOUT_BATCH_REFUSAL==="1",second=process.env.AC_SCOUT_PREPROJECTED_SECOND==="1";
 if(second){
  assert.equal(out.run_status.durable.job_status,"RETRY_WAIT");assert.equal(receipt,undefined);assert.equal(out.run_status.durable.last_execution_error,"NATIVE_SCOUT_RECEIPT_OUTCOME_UNKNOWN");
  const proof=out.run_status.durable.last_execution_failure.native_scout_capacity_refusal;
  assert.equal(proof.model_request,4);assert.equal(proof.prior_refusals,1);assert.equal(proof.completed_model_usages,2);assert.equal(proof.context_refusal.generation_dispatch_status,"NOT_EXECUTED");
  assert.equal(pages.length,3);
  const refs=authority.loadDurable(out.run_id).manifest.workflow_input_refs,refusalKeys=Object.keys(refs).filter(k=>k.startsWith("native_scout_refusal_")).sort();
  assert.equal(refusalKeys.length,2);assert.deepEqual(authority.readDurableRecord(refs[refusalKeys.at(-1)]).payload.native_scout_capacity_refusal,proof);
  assert.equal(Boolean(out.run_status.read_only_research),false);assert.equal((await api.start(req)).run_id,out.run_id);await api.recoverPending();await workflow.recoverStartup({awaitCompletion:true});
  const recovered=await api.lookup(req);assert.equal(recovered.run_id,out.run_id);assert.equal(dispatches,1);assert.equal(pages.length,3);
  assert.ok(["RETRY_WAIT","BLOCKED"].includes(recovered.run_status.durable.job_status));assert.equal(recovered.run_status.durable.last_execution_error,"NATIVE_SCOUT_RECEIPT_NOT_OBSERVED");
  assert.deepEqual(recovered.run_status.durable.last_execution_failure.native_scout_capacity_refusal,proof);
  for(const [p,b] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,p),"utf8"),b);
  console.log("PREPROJECTED_SECOND_REFUSAL",JSON.stringify({request:proof.model_request,prior_refusals:proof.prior_refusals,dispatches,reads:pages.length,recovered:recovered.run_status.durable.job_status}));
  return;
 }
 assert.equal(out.run_status.durable.job_status,"DONE");
 assert.equal(out.state,"READ_ONLY_RESULT_UNVERIFIED");assert.equal(out.complete,false);assert.equal(receipt.model_calls,refusal?4:3);assert.equal(pages.length,3);assert.equal(new Set(pages.map(p=>p.effect_id)).size,3);
 assert.deepEqual(pages.map(p=>[p.request.arguments.path,p.request.arguments.offset_chars]).sort((a,b)=>a[0].localeCompare(b[0])||a[1]-b[1]),[["old.js",0],["target.js",0],["target.js",1200]]);
 const last=process.env.AC_SCOUT_REVERSE_CALLS==="1"?0:1200,research=out.run_status.read_only_research,claims=research.scouts[0].claims;
 for(const p of pages){const a=p.request.arguments,d=p.result.data;assert.equal(d.content,files[a.path].slice(a.offset_chars,a.offset_chars+a.max_chars));assert.equal(d.sha256,createHash("sha256").update(files[a.path]).digest("hex"));
  assert.ok(research.source_evidence.some(r=>r.evidence_id===p.result.evidence_id&&r.integrity.result_sha256===p.result.integrity.result_sha256&&r.data.content===d.content));
  if(!refusal||a.path==="old.js"||a.offset_chars===last)assert.ok(claims.some(c=>c.comparison?.source_ref===p.result.evidence_id&&c.comparison?.source_quote===d.content.split("\n")[0]&&c.evidence_refs.includes(p.result.evidence_id)));
 }
 const views=receipt.history_projection_observations;assert.equal(views.length,preprojected?2:1);
 if(preprojected){assert.equal(views[0].model_request,3);assert.deepEqual(views[0].pages.map(p=>[p.source_rehydrate.arguments.path,p.source_rehydrate.arguments.offset_chars]),[["old.js",0]]);}
 const finalView=views.at(-1);assert.equal(finalView.model_request,refusal?4:3);
 assert.deepEqual(finalView.pages.map(p=>[p.source_rehydrate.arguments.path,p.source_rehydrate.arguments.offset_chars]),refusal?[["old.js",0],["target.js",1200-last]]:[["old.js",0]]);
 if(refusal){
  assert.equal(receipt.capacity_refusals.length,1);assert.equal(receipt.capacity_retry_wires.length,1);
  assert.equal(receipt.capacity_refusals[0].model_request,3);assert.equal(receipt.capacity_retry_wires[0].model_request,4);
  assert.equal(receipt.capacity_retry_wires[0].prior_wire_sha256,receipt.capacity_refusals[0].wire_sha256);
  assert.ok(receipt.capacity_retry_wires[0].wire_bytes<receipt.capacity_retry_wires[0].prior_wire_bytes);
 }
 assert.equal((await api.start(req)).run_id,out.run_id);await api.recoverPending();await workflow.recoverStartup({awaitCompletion:true});assert.equal(dispatches,1);assert.equal(pages.length,3);
 for(const [p,b] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,p),"utf8"),b);
});

test("owner fresh batch grouping never overrides existing exact capacity refusal or ordinary duplicate policy",()=>{
 const {makeToolResult}=require("../control/read-only-tool-runtime-base"),{projectScoutSourceHistory}=require("../control/pydantic-candidate-port");
 const page=(path,offset,request,round)=>{const args={path,max_chars:1600,offset_chars:offset,expected_sha256:"a".repeat(64)},result=makeToolResult("source.read",{path,sha256:"a".repeat(64),size:5000,content:"Q".repeat(1600),offset_chars:offset,next_offset_chars:offset+1600,source_length_chars:5000,truncated:true});return {round,model_request:request,results:[{request:{tool:"source.read",arguments:args},result,effect_id:String(round),request_fingerprint:String(round)}]};};
 const observations=[page("old.js",0,1,1),page("target.js",0,2,2),page("target.js",1600,2,3)],rows=observations.map(o=>o.results[0].result),original=JSON.stringify(observations),support={input_tokens:6200,context_tokens:8192,requested_max_tokens:1024};
 const regular=projectScoutSourceHistory(rows,observations,support,2,2);
 assert.ok(regular[0]);assert.deepEqual(regular.slice(1),[null,null]);
 // A known refusal was request 3; no fresh Tool result belongs to it.
 // Existing capacity retry may again project older pages, retaining last.
 const refusal=projectScoutSourceHistory(rows,observations,support,3,3,true);
 assert.ok(refusal[0]);assert.ok(refusal[1]);assert.equal(refusal[2],null);
 const noPressure=projectScoutSourceHistory(rows,observations,{...support,input_tokens:100},2,2);
 assert.deepEqual(noPressure,[null,null,null]);
 // Deterministic reversed owner arrival order; result projection follows
 // SDK order without mutating actual owner observations.
 const reverseOwner=[observations[0],observations[2],observations[1]];
 const reversed=projectScoutSourceHistory(rows,reverseOwner,support,2,2);
 assert.equal(reversed[0].evidence_id,rows[0].evidence_id);assert.deepEqual(reversed.slice(1),[null,null]);
 const reversedRefusal=projectScoutSourceHistory(rows,reverseOwner,support,3,3,true);
 assert.equal(reversedRefusal[1].source_rehydrate.arguments.offset_chars,0);assert.equal(reversedRefusal[2],null);
 const ambiguous=structuredClone(observations);
 ambiguous[2].results[0].result=ambiguous[1].results[0].result;
 const sameResult=[rows[0],rows[1],rows[1]];
 // Same result bytes, but different effect/request: no provenance guess.
 const ambiguousView=projectScoutSourceHistory(sameResult,ambiguous,support,3,3,true);
 assert.ok(ambiguousView[0]);assert.deepEqual(ambiguousView.slice(1),[null,null]);
 assert.throws(()=>projectScoutSourceHistory([rows[0],rows[0],rows[1]],reverseOwner,support,2,2),/PYDANTIC_SCOUT_HISTORY_BINDING_MISMATCH/);
 assert.equal(JSON.stringify(observations),original);
});

test("preprojected retry needs an additional smaller exact pointer and cannot invalidate alias promises",()=>{
 const {makeToolResult}=require("../control/read-only-tool-runtime-base"),{projectScoutSourceHistory,stricterScoutCapacityProjection}=require("../control/pydantic-candidate-port");
 const make=(p,off,n)=>{const args={path:p,max_chars:1600,offset_chars:off},result=makeToolResult("source.read",{path:p,sha256:"a".repeat(64),size:5000,content:"Q".repeat(1600),offset_chars:off,next_offset_chars:off+1600,source_length_chars:5000,truncated:true});return {round:n,model_request:n===1?1:2,results:[{request:{tool:"source.read",arguments:args},result,effect_id:String(n),request_fingerprint:String(n)}]};};
 const obs=[make("old.js",0,1),make("target.js",0,2),make("target.js",1600,3)],rows=obs.map(x=>x.results[0].result),s={input_tokens:6200,context_tokens:8192,requested_max_tokens:1024};
 const prior=projectScoutSourceHistory(rows,obs,s,2,2),proposed=projectScoutSourceHistory(rows,obs,s,3,3,true),snapshot=JSON.stringify([rows,prior,proposed]);
 const stronger=stricterScoutCapacityProjection(rows,prior,proposed,true);
 assert.equal(stronger[0],prior[0]);assert.equal(stronger[1],proposed[1]);assert.equal(stronger[2],null);
 assert.equal(stricterScoutCapacityProjection(rows,prior,prior,true),null);
 assert.equal(stricterScoutCapacityProjection(rows,prior,proposed,false),null);
 assert.equal(stricterScoutCapacityProjection(rows,[{...prior[0],retained_full_copy_in_request:true},null,null],proposed,true),null);
 assert.equal(stricterScoutCapacityProjection(rows,[{...prior[0],digest:"f".repeat(64)},null,null],proposed,true),null);
 assert.equal(stricterScoutCapacityProjection(rows,prior,[proposed[0],proposed[1],proposed[1]],true),null);
 assert.equal(JSON.stringify([rows,prior,proposed]),snapshot);
});
