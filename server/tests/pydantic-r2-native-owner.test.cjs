"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{randomUUID}=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js");
const {createWorkflow}=require("../workflow.js"),{createPydanticCandidatePort}=require("../control/pydantic-candidate-port.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
// External harness supplies actual local Gate and pinned SDK only. Ordinary
// regressions retain original product default and don't start a model.
test("Scout deferred catalog keeps existing role and tool scope; activation receipt rejects unauthorized ids",()=>{
 const {compileInvocation}=require("../control/invocation-compiler.js"),{scoutSkillCatalog,validateScoutSkillObservation}=require("../control/pydantic-candidate-port.js");
 const task="trace source",selectedSkillIds=["failure-scope-reduction"],availableTools=["source.read"];
 const inv=compileInvocation("code_scout",{task,selectedSkillIds,availableTools,personalDevelopment:true,deferredScoutSkills:true});
 assert.deepEqual(inv.admitted_tool_ids,availableTools);assert.match(inv.system,/SKILL_SELECTION=SDK_DEFERRED/);assert.doesNotMatch(inv.system,/Report contract_mismatch only when an explicit supplied contract conflicts/);
 assert.throws(()=>compileInvocation("researcher",{task,selectedSkillIds:["evidence-first-research"],availableTools:[],personalDevelopment:true,deferredScoutSkills:true}),/INVOCATION_DEFERRED_SCOUT_SKILLS_INVALID/);
 const catalog=scoutSkillCatalog(task).map(s=>s.id),o={schema:"debugai.pydantic-skill-observation/v1",authority:"PROCEDURE_ACTIVATION_ONLY",catalog,recommended:selectedSkillIds,active_on_model_request:[[],["source-contract-mismatch"]]};
 const info=validateScoutSkillObservation(o,{task,selectedSkillIds,modelCalls:2});assert.deepEqual(info.activated,["source-contract-mismatch"]);assert.equal(info.semantic_verified,false);
 for(const bad of [{...o,active_on_model_request:[[],["rollback-plan-builder"]]},{...o,catalog:[...catalog,"rollback-plan-builder"]},{...o,recommended:["rollback-plan-builder"]},{...o,active_on_model_request:[[]]}])assert.throws(()=>validateScoutSkillObservation(bad,{task,selectedSkillIds,modelCalls:2}),/PYDANTIC_SCOUT_SKILL_OBSERVATION_INVALID/);
});
if(process.env.R2_NATIVE_SDK_FIXTURE==="1")test("R2 registered Pydantic owner source trace, reverse references and independent reviewer",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"r2-native-owner-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});
 const docs=process.env.R2_NATIVE_DOCS==="1",docsFormalGap=docs&&process.env.R2_NATIVE_DOCS_FORMAL_GAP==="1",http=require("node:http"),{once}=require("node:events");assert.ok(!docs||process.env.R2_NATIVE_DIRECT!=="1","docs fixture uses independently reviewed owner graph");
 const files={"entry.ts":"import { bindModel } from './impl';\nexport function dispatch(input: {id:string}) { return bindModel(input); }\n","impl.ts":"export function bindModel(value: {id:string}) { return value.id; }\n","caller.ts":"import { dispatch } from './entry';\nexport function caller(x: {id:string}) { return dispatch(x); }\n","tsconfig.json":JSON.stringify({compilerOptions:{target:"ES2022",module:"ESNext",moduleResolution:"bundler"},include:["*.ts"]})};
 if(docs){files["docs/api.md"]="---\nsummary: API dispatch contract\nread_when:\n  - Tracing dispatch\n---\nDispatch returns input identifier unchanged.\n";files["docs/unselected.md"]="---\nsummary: UNSCOPED_MARKER\n---\nUnselected body.\n";}
 if(process.env.R2_NATIVE_STRUCTURE==="1")files["Widget.swift"]="public struct Widget {\n public func render() -> String { return \"value\" }\n}\n";
 for(const [name,text] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(repo,name)),{recursive:true});fs.writeFileSync(path.join(repo,name),text);}
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 const actual=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:1024},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:process.env.PYTHONPATH},requestLimit:16,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}});
 let scouts=0,reconciles=0,reviews=0,observedSkill=null;const progressive=process.env.SCOUT_PROGRESSIVE_FIXTURE==="1",structure=process.env.R2_NATIVE_STRUCTURE==="1";
 const port={...actual,dispatchScout:async options=>{scouts++;const r=await actual.dispatchScout(options);observedSkill=r.skill_observation;if(progressive){assert.ok(observedSkill.catalog.includes("source-contract-mismatch"));if(process.env.R2_NATIVE_DIRECT!=="1")assert.ok(!observedSkill.recommended.includes("source-contract-mismatch"));assert.ok(observedSkill.active_on_model_request.slice(1).some(ids=>ids.includes("source-contract-mismatch")));assert.ok(!observedSkill.catalog.includes("rollback-plan-builder"));assert.ok(observedSkill.active_on_model_request.every(ids=>!ids.includes("rollback-plan-builder")));}if(process.env.R2_NATIVE_LOSE_REPLY==="1"){new RuntimeEvidenceStore(rt,{retentionMs:0}).rotate(Date.now()+1000);throw Object.assign(Error("NETWORK_TIMEOUT"),{outcome_unknown:true});}return r;},reconcileScout:async options=>{reconciles++;return actual.reconcileScout(options);}};
 const reject=process.env.R2_NATIVE_REVIEW_REJECT==="1",badQuote=process.env.R2_NATIVE_BAD_QUOTE==="1";
 let aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async()=>assert.fail("planner or replan not authorized"),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"local_reviewer");assert.notEqual(model,"mimo9b");reviews++;
  const payload=JSON.parse(opts.user);
  const sources=payload.evidence.filter(e=>e.payload?.kind==="tool_result"||e.source_type==="TOOL_RUNTIME");
  const raw=JSON.stringify(payload);
  assert.match(raw,/return bindModel/);assert.match(raw,/return value.id/);assert.match(raw,/return dispatch/);if(structure)assert.match(raw,/SYMBOL_LOCATOR_ONLY_NOT_CALL_EDGE/);
  const ids=[...new Set(payload.evidence.map(r=>r.evidence_id))];assert.ok(ids.length>2);
  return {content:JSON.stringify({verdict:reject?"FAIL":"PASS",decision:reject?"BLOCKED":"DONE",claims:[{type:"INFERENCE",statement:reject?"ACCEPTANCE trace: Static references cannot establish every runtime dispatch; material execution uncertainty remains.":"ACCEPTANCE trace: Actual source and reverse navigation establish the named static parameter propagation, dynamic execution remains unknown.",evidence_refs:ids}]})};
 }};
 if(docs){
  const errors=[],{createAiCoreAdapter}=require("../adapters/ai-core.js"),{PERSONAL_MODEL_PORTS}=require("../roles.js");
  const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:32768,max_output_tokens:4096}]));
  const server=http.createServer(async(req,res)=>{try{
   if(req.url==="/v1/models"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.qwen38}]}));return;}
   assert.equal(req.url,"/v1/chat/completions");reviews++;let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);assert.equal(body.model,PERSONAL_MODEL_IDS.qwen38);
   const p=JSON.parse(body.messages.at(-1).content.split(/\n\nRUNTIME_[A-Z_]+=/)[0]),encoded=JSON.stringify(p);
   assert.match(encoded,/DOCUMENT_LOCATOR_ONLY_NOT_SOURCE_PROOF/);assert.match(encoded,/Dispatch returns input identifier unchanged\./);assert.match(encoded,/return bindModel/);assert.match(encoded,/return value.id/);assert.match(encoded,/return dispatch/);assert.doesNotMatch(encoded,/UNSCOPED_MARKER/);
   const ids=[...new Set([...p.evidence,...p.tool_evidence].map(r=>r.evidence_id))];assert.ok(ids.every(id=>typeof id==="string")&&ids.length>4);
   const sourceRefs=p.dependencies.flatMap(d=>d.claims??[]).filter(c=>c.type==="FACT"&&c.comparison?.source_quote).map(c=>c.comparison.source_ref);assert.equal(sourceRefs.length,4);assert.ok(sourceRefs.every(id=>ids.includes(id)));console.log("R2_DOCS_REVIEW_WIRE",JSON.stringify({source_fact_refs:sourceRefs,registered_refs:ids.length,locator_only:true}));
   const output={verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"ACCEPTANCE trace: independent review compared the actual exact document clause with named static code propagation and reverse locations. Locator metadata is not evidence of source semantics; dynamic execution remains unknown.",evidence_refs:ids}]};
   res.writeHead(200,{"content-type":"application/json","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:32768,effective_max_tokens:body.max_tokens})});res.end(JSON.stringify({model:body.model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(output)}}],usage:{prompt_tokens:500,completion_tokens:100,total_tokens:600}}));
  }catch(err){errors.push(String(err.stack||err));console.log("REVIEW_FIXTURE_ERROR",String(err?.code||err?.name||"ERROR"),String(err?.message||"").slice(0,250));res.writeHead(500);res.end();}});
  server.listen(0,"127.0.0.1");await once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));assert.deepEqual(errors,[]);});
  aiCore=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture-only",personalDevelopment:true,commandModelGates:gates,dispatchMode:"model_gates",runtimeContextTokens:32768,dispatcher:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates.qwen38.origin,"only independent review may reach this fixture");return fetch("http://127.0.0.1:"+server.address().port+url.pathname,{...o,dispatcher:undefined});}});
 }
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail("R2 is read-only; never run tests")}});
 const request=(docs?"Locate selected docs/api.md using the document index, then read its exact contract clause and compare it to code. ":"")+"Trace caller.ts caller to entry.ts dispatch and impl.ts bindModel, with exact source quotes, reverse references, dependency candidates, and explicit dynamic-execution unknowns. Read only.";
 if(process.env.R2_NATIVE_DIRECT==="1"){
   const api=require("../personal-development-api.js").createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("direct Scout must not invoke planner")});
   const req={request_id:randomUUID(),repo,request,role:"code_scout"};await api.start(req);
   let out;for(let i=0;i<2000;i++){out=await api.lookup(req);if(out.execution_finished===true||out.run_status?.durable?.job_status==="BLOCKED")break;await new Promise(r=>setTimeout(r,10));}
   assert.equal(out.state,"READ_ONLY_RESULT_UNVERIFIED",JSON.stringify(out));assert.equal(out.complete,false);assert.equal(scouts,1);assert.equal(reviews,0);
   const result=out.run_status.read_only_research;assert.deepEqual(result.scouts[0].relevant_files.sort(),["caller.ts","entry.ts","impl.ts"]);assert.ok(result.scouts[0].unknowns.some(x=>x.includes("dynamic")));
   const tools=result.source_evidence;assert.equal(tools.filter(r=>r.tool==="source.read").length,3);const lsps=tools.filter(r=>r.tool==="symbol.lookup");assert.equal(lsps.length,2);const lsp=lsps.find(r=>r.data.path==="impl.ts");assert.ok(lsp?.data.locations.some(x=>x.path==="entry.ts"));assert.equal(lsp.data.authority,"EXACT_SOURCE_LOCATION_NOT_CALL_EDGE");assert.ok(lsps.find(r=>r.data.path==="entry.ts")?.data.locations.some(x=>x.path==="caller.ts"));
   await api.recoverPending();assert.equal((await api.lookup(req)).run_id,out.run_id);assert.equal(scouts,1);assert.equal(result.patch_applied,false);assert.equal(authority.loadDurable(out.run_id).manifest.job.tool_dispatches,(progressive?10:8)+(structure?1:0));
   return;
 }
 const graph=[{task_id:"trace",kind:"research",role:"code_scout",paths:["caller.ts","entry.ts","impl.ts",...(docs?["docs/api.md"]:[])],depends_on:[],deliverable:request,verification:"Exact source and dependency evidence",acceptance_ids:["trace"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["trace"],deliverable:"Independently review static source trace and preserve unknowns",verification:"Actual registered citations",acceptance_ids:["trace"]}];
 const plan={disposition:"PLAN",expected_decision:"Read-only trace",action_plan:["Trace source","Independent review"],model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph,...((badQuote||docsFormalGap)?{acceptance_catalog:[{acceptance_id:"trace",requirement:request,verification:"Exact source quotations required"}]}:{})},tool_selection:"registered source tools only",correction:"preserve original evidence",verification:"independent review",completion_criteria:"read-only source trace",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:request,executionProfile:"PERSONAL_DEVELOPMENT"},opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await workflow.startAnalysis(input,opts);
 let st;for(let i=0;i<2000;i++){st=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const manifest=authority.loadDurable(accepted.run_id).manifest,refs=manifest.workflow_input_refs;assert.equal(manifest.job.tool_dispatches,(progressive?10:8)+(structure?1:0)+(docs?2:0),"each SDK tool must be charged exactly once");
 assert.equal(scouts,1,JSON.stringify({st,refs}));
 if(docsFormalGap){
  const result=st.read_only_research,trace=result.graph_results.find(x=>x.task_id==="trace"),review=result.graph_results.find(x=>x.task_id==="review");
  // Static-only historical evidence is observed, but explicit acceptance
  // requires the existing qualification/replan mechanism. This fixture does
  // not authorize a planner dispatch or decide it may ignore real unknowns.
  assert.equal(trace.status,"RESULT");assert.ok(trace.result.unknowns.some(x=>x.includes("dynamic")));assert.equal(review.status,"DEPENDENCY_PENDING");assert.equal(reviews,0);assert.equal(st.durable.job_status,"BLOCKED");assert.equal(result.requested_result_complete,false);assert.ok(Object.keys(refs).some(k=>k.startsWith("graph_replan_")));
  assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(scouts,1);assert.equal(reconciles,process.env.R2_NATIVE_LOSE_REPLY==="1"?1:0);
  for(const [name,text] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,name),"utf8"),text);
  console.log("R2_DOCS_FORMAL_SCOPE_BLOCKED",JSON.stringify({run_id:accepted.run_id,trace_status:trace.status,unknowns:trace.result.unknowns,review_status:review.status,planner_fixture_not_admitted:true,qualifies_formal:false,requested_result_complete:false}));return;
 }
 if(badQuote){assert.equal(reviews,0);assert.equal(st.durable.job_status,"BLOCKED");assert.notEqual(st.read_only_research.requested_result_complete,true);assert.equal(st.read_only_research.patch_applied,false);assert.equal(st.read_only_research.evidence_gap,true);assert.ok(st.read_only_research.graph_results.some(r=>r.task_id==="trace"&&r.status==="FAILED"));assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(scouts,1);return;}assert.equal(reviews,1,JSON.stringify({st,refs}));assert.ok(Object.keys(refs).some(k=>k.startsWith("native_scout_")&&!k.startsWith("native_scout_budget_")));
 assert.equal(st.durable.job_status,"DONE",JSON.stringify({durable:st.durable,research:st.read_only_research}));
 const result=st.read_only_research,trace=result.graph_results.find(x=>x.task_id==="trace");
 assert.ok(trace);assert.deepEqual(trace.result.relevant_files.sort(),["caller.ts",...(docs?["docs/api.md"]:[]),"entry.ts","impl.ts"]);assert.ok(trace.result.unknowns.some(x=>x.includes("dynamic")));
 if(structure){const map=result.result_evidence.find(r=>r.tool==="source.structure");assert.ok(map);assert.equal(map.data.scanned_files_reported,2);assert.equal(map.data.authority,"SYMBOL_LOCATOR_ONLY_NOT_CALL_EDGE");assert.equal(map.data.repository_absence_proven,false);assert.match(map.data.content,/Widget/);assert.match(map.data.content,/render/);}
 const sourceRecords=result.result_evidence.filter(r=>r.tool==="source.read");assert.equal(sourceRecords.length,docs?4:3);
 const lsps=result.result_evidence.filter(r=>r.tool==="symbol.lookup");assert.equal(lsps.length,2);const lsp=lsps.find(r=>r.data.path==="impl.ts");assert.ok(lsp&&lsp.data.locations.some(x=>x.path==="entry.ts"),JSON.stringify(lsp));assert.equal(lsp.data.authority,"EXACT_SOURCE_LOCATION_NOT_CALL_EDGE");assert.ok(lsps.find(r=>r.data.path==="entry.ts")?.data.locations.some(x=>x.path==="caller.ts"));
 const deps=result.result_evidence.filter(r=>r.tool==="dependency.map");assert.equal(deps.length,2);assert.ok(deps.some(r=>r.data.local_candidates.some(c=>c.path==="impl.ts")));assert.ok(deps.every(r=>r.data.coverage.repository_absence_proven===false));
 const search=result.result_evidence.find(r=>r.tool==="source.search");assert.ok(search?.integrity?.search_coverage);assert.equal(search.integrity.search_coverage.repository_absence_proven,false);
 assert.ok(Object.keys(refs).some(k=>k.startsWith("native_scout_result_")));
 if(progressive){const direct=Object.keys(refs).filter(k=>k.startsWith("role_result_")).map(k=>authority.readDurableRecord(refs[k],{expectedSchema:"workflow-data/v1"}).payload).find(p=>p.role==="code_scout");assert.ok(direct?.tool_loop?.skill_observation?.activated.includes("source-contract-mismatch"));assert.equal(direct.tool_loop.skill_observation.semantic_verified,false);assert.equal(direct.tool_loop.observations.length,8);}

 if(docs){
  const locator=result.result_evidence.find(r=>r.tool==="source.structure"&&r.data?.mode==="docs"),doc=sourceRecords.find(r=>r.data?.path==="docs/api.md");
  assert.ok(locator&&doc);assert.equal(locator.data.authority,"DOCUMENT_LOCATOR_ONLY_NOT_SOURCE_PROOF");assert.equal(locator.data.asset.sha256,"8a95fb7b325131cc163083537d1f5d03507b59aed296e43b1ef6603f8d94cb74");assert.equal(locator.data.repository_absence_proven,false);assert.equal(locator.data.source_semantics_verified,false);assert.match(locator.data.content,/API dispatch contract/);assert.doesNotMatch(locator.data.content,/Dispatch returns input identifier unchanged|UNSCOPED_MARKER/);assert.match(JSON.stringify(doc.data),/Dispatch returns input identifier unchanged/);
  assert.equal(locator.data.files[0].sha256,require("node:crypto").createHash("sha256").update(files["docs/api.md"]).digest("hex"));assert.equal(doc.data.sha256,locator.data.files[0].sha256);assert.notEqual(doc.evidence_id,locator.evidence_id);
  const claims=trace.result.claims??[];const docClaim=claims.find(c=>c.comparison?.source_quote==="Dispatch returns input identifier unchanged.");assert.ok(docClaim,JSON.stringify(trace.result));assert.equal(docClaim.comparison.source_ref,doc.evidence_id);assert.deepEqual(docClaim.evidence_refs,[doc.evidence_id]);
  console.log("R2_NATIVE_DOCS_EVIDENCE",JSON.stringify({run_id:accepted.run_id,locator_id:locator.evidence_id,source_id:doc.evidence_id,document_sha256:doc.data.sha256,locator_source_proof:false,source_read_actual:true,tool_dispatches:manifest.job.tool_dispatches,scouts,reconciles,reviews,requested_result_complete:result.requested_result_complete,physical_r2:false}));
 }
 assert.equal(result.patch_applied,false);assert.equal(result.mission_complete,false);assert.notEqual(result.requested_result_complete,true);assert.equal(result.local_review?.verdict,reject?"FAIL":"PASS",JSON.stringify({review:result.graph_results.find(x=>x.task_id==="review"),local_review:result.local_review,evidence_gap:result.evidence_gap,durable:st.durable}));if(reject)assert.equal(result.evidence_gap,true);
 assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(scouts,1);assert.equal(reconciles,process.env.R2_NATIVE_LOSE_REPLY==="1"?1:0);
 for(const [name,text] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,name),"utf8"),text);
});
