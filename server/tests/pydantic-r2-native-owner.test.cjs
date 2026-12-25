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
 const files={"entry.ts":"import { bindModel } from './impl';\nexport function dispatch(input: {id:string}) { return bindModel(input); }\n","impl.ts":"export function bindModel(value: {id:string}) { return value.id; }\n","caller.ts":"import { dispatch } from './entry';\nexport function caller(x: {id:string}) { return dispatch(x); }\n","tsconfig.json":JSON.stringify({compilerOptions:{target:"ES2022",module:"ESNext",moduleResolution:"bundler"},include:["*.ts"]})};
 if(process.env.R2_NATIVE_STRUCTURE==="1")files["Widget.swift"]="public struct Widget {\n public func render() -> String { return \"value\" }\n}\n";
 for(const [name,text] of Object.entries(files))fs.writeFileSync(path.join(repo,name),text);
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 const actual=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:1024},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:process.env.PYTHONPATH},requestLimit:16,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}});
 let scouts=0,reconciles=0,reviews=0,observedSkill=null;const progressive=process.env.SCOUT_PROGRESSIVE_FIXTURE==="1",structure=process.env.R2_NATIVE_STRUCTURE==="1";
 const port={...actual,dispatchScout:async options=>{scouts++;const r=await actual.dispatchScout(options);observedSkill=r.skill_observation;if(progressive){assert.ok(observedSkill.catalog.includes("source-contract-mismatch"));if(process.env.R2_NATIVE_DIRECT!=="1")assert.ok(!observedSkill.recommended.includes("source-contract-mismatch"));assert.ok(observedSkill.active_on_model_request.slice(1).some(ids=>ids.includes("source-contract-mismatch")));assert.ok(!observedSkill.catalog.includes("rollback-plan-builder"));assert.ok(observedSkill.active_on_model_request.every(ids=>!ids.includes("rollback-plan-builder")));}if(process.env.R2_NATIVE_LOSE_REPLY==="1"){new RuntimeEvidenceStore(rt,{retentionMs:0}).rotate(Date.now()+1000);throw Object.assign(Error("NETWORK_TIMEOUT"),{outcome_unknown:true});}return r;},reconcileScout:async options=>{reconciles++;return actual.reconcileScout(options);}};
 const reject=process.env.R2_NATIVE_REVIEW_REJECT==="1",badQuote=process.env.R2_NATIVE_BAD_QUOTE==="1";
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async()=>assert.fail("planner or replan not authorized"),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"local_reviewer");assert.notEqual(model,"mimo9b");reviews++;
  const payload=JSON.parse(opts.user);
  const sources=payload.evidence.filter(e=>e.payload?.kind==="tool_result"||e.source_type==="TOOL_RUNTIME");
  const raw=JSON.stringify(payload);
  assert.match(raw,/return bindModel/);assert.match(raw,/return value.id/);assert.match(raw,/return dispatch/);if(structure)assert.match(raw,/SYMBOL_LOCATOR_ONLY_NOT_CALL_EDGE/);
  const ids=[...new Set(payload.evidence.map(r=>r.evidence_id))];assert.ok(ids.length>2);
  return {content:JSON.stringify({verdict:reject?"FAIL":"PASS",decision:reject?"BLOCKED":"DONE",claims:[{type:"INFERENCE",statement:reject?"ACCEPTANCE trace: Static references cannot establish every runtime dispatch; material execution uncertainty remains.":"ACCEPTANCE trace: Actual source and reverse navigation establish the named static parameter propagation, dynamic execution remains unknown.",evidence_refs:ids}]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail("R2 is read-only; never run tests")}});
 const request="Trace caller.ts caller to entry.ts dispatch and impl.ts bindModel, with exact source quotes, reverse references, dependency candidates, and explicit dynamic-execution unknowns. Read only.";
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
 const graph=[{task_id:"trace",kind:"research",role:"code_scout",paths:["caller.ts","entry.ts","impl.ts"],depends_on:[],deliverable:request,verification:"Exact source and dependency evidence",acceptance_ids:["trace"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["trace"],deliverable:"Independently review static source trace and preserve unknowns",verification:"Actual registered citations",acceptance_ids:["trace"]}];
 const plan={disposition:"PLAN",expected_decision:"Read-only trace",action_plan:["Trace source","Independent review"],model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph,...(badQuote?{acceptance_catalog:[{acceptance_id:"trace",requirement:request,verification:"Exact source quotations required"}]}:{})},tool_selection:"registered source tools only",correction:"preserve original evidence",verification:"independent review",completion_criteria:"read-only source trace",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:request,executionProfile:"PERSONAL_DEVELOPMENT"},opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await workflow.startAnalysis(input,opts);
 let st;for(let i=0;i<2000;i++){st=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const manifest=authority.loadDurable(accepted.run_id).manifest,refs=manifest.workflow_input_refs;assert.equal(manifest.job.tool_dispatches,(progressive?10:8)+(structure?1:0),"each SDK tool must be charged exactly once");
 assert.equal(scouts,1,JSON.stringify({st,refs}));if(badQuote){assert.equal(reviews,0);assert.equal(st.durable.job_status,"BLOCKED");assert.notEqual(st.read_only_research.requested_result_complete,true);assert.equal(st.read_only_research.patch_applied,false);assert.equal(st.read_only_research.evidence_gap,true);assert.ok(st.read_only_research.graph_results.some(r=>r.task_id==="trace"&&r.status==="FAILED"));assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(scouts,1);return;}assert.equal(reviews,1,JSON.stringify({st,refs}));assert.ok(Object.keys(refs).some(k=>k.startsWith("native_scout_")&&!k.startsWith("native_scout_budget_")));
 assert.equal(st.durable.job_status,"DONE",JSON.stringify({durable:st.durable,research:st.read_only_research}));
 const result=st.read_only_research,trace=result.graph_results.find(x=>x.task_id==="trace");
 assert.ok(trace);assert.deepEqual(trace.result.relevant_files.sort(),["caller.ts","entry.ts","impl.ts"]);assert.ok(trace.result.unknowns.some(x=>x.includes("dynamic")));
 if(structure){const map=result.result_evidence.find(r=>r.tool==="source.structure");assert.ok(map);assert.equal(map.data.scanned_files_reported,2);assert.equal(map.data.authority,"SYMBOL_LOCATOR_ONLY_NOT_CALL_EDGE");assert.equal(map.data.repository_absence_proven,false);assert.match(map.data.content,/Widget/);assert.match(map.data.content,/render/);}
 const sourceRecords=result.result_evidence.filter(r=>r.tool==="source.read");assert.equal(sourceRecords.length,3);
 const lsps=result.result_evidence.filter(r=>r.tool==="symbol.lookup");assert.equal(lsps.length,2);const lsp=lsps.find(r=>r.data.path==="impl.ts");assert.ok(lsp&&lsp.data.locations.some(x=>x.path==="entry.ts"),JSON.stringify(lsp));assert.equal(lsp.data.authority,"EXACT_SOURCE_LOCATION_NOT_CALL_EDGE");assert.ok(lsps.find(r=>r.data.path==="entry.ts")?.data.locations.some(x=>x.path==="caller.ts"));
 const deps=result.result_evidence.filter(r=>r.tool==="dependency.map");assert.equal(deps.length,2);assert.ok(deps.some(r=>r.data.local_candidates.some(c=>c.path==="impl.ts")));assert.ok(deps.every(r=>r.data.coverage.repository_absence_proven===false));
 const search=result.result_evidence.find(r=>r.tool==="source.search");assert.ok(search?.integrity?.search_coverage);assert.equal(search.integrity.search_coverage.repository_absence_proven,false);
 assert.ok(Object.keys(refs).some(k=>k.startsWith("native_scout_result_")));
 if(progressive){const direct=Object.keys(refs).filter(k=>k.startsWith("role_result_")).map(k=>authority.readDurableRecord(refs[k],{expectedSchema:"workflow-data/v1"}).payload).find(p=>p.role==="code_scout");assert.ok(direct?.tool_loop?.skill_observation?.activated.includes("source-contract-mismatch"));assert.equal(direct.tool_loop.skill_observation.semantic_verified,false);assert.equal(direct.tool_loop.observations.length,8);}

 assert.equal(result.patch_applied,false);assert.equal(result.mission_complete,false);assert.notEqual(result.requested_result_complete,true);assert.equal(result.local_review.verdict,reject?"FAIL":"PASS");if(reject)assert.equal(result.evidence_gap,true);
 assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(scouts,1);assert.equal(reconciles,process.env.R2_NATIVE_LOSE_REPLY==="1"?1:0);
 for(const [name,text] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,name),"utf8"),text);
});
