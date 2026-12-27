"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createPersonalDevelopmentApi}=require("../personal-development-api.js");
const {createServer}=require("../http.js");
const {once}=require("node:events");
const input={request_id:"11111111-1111-4111-8111-111111111111",repo:"/workspace/debug-ai",request:"Inspect source and verify."};
function fixture(developOverride=null){
 const accepted=new Map(),bindings=new Map(),outcomes=new Map(),calls=[];let release;
 const gate=new Promise(resolve=>{release=resolve;});
 const workflow={findChatAnalysis:origin=>accepted.get(JSON.stringify(origin))??null};
 const authority={bindPersonalDevelopmentRequest({requestId,repo,rawRequest,role=null,claim}){const key=JSON.stringify([repo,rawRequest,role]),prior=bindings.get(requestId);if(prior&&prior.key!==key)throw Object.assign(Error("PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"),{code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});if(claim&&!prior)bindings.set(requestId,{key,request_id:requestId,repo,request:rawRequest,...(role?{role}:{})});return bindings.get(requestId)??null;},_admissionIntents:new Set(),personalDevelopmentAdmissionIntent(binding,{claim=false}={}){if(this._admissionIntents.has(binding.request_id))return "INTENT_PRESENT";if(!claim)return "NOT_STARTED";this._admissionIntents.add(binding.request_id);return "CLAIMED";},personalDevelopmentRequests:()=>[...bindings.values()].map(({key,...input})=>input),personalDevelopmentOutcome(id,value=null){if(value)outcomes.set(id,value);return outcomes.get(id)??null;},assertPersonalDevelopmentRevision:()=>"git_fixture"};
 const makeApi=()=>createPersonalDevelopmentApi({authority,aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT"},workflow,repoPolicy:{assertRepo:p=>{assert.equal(p,input.repo);return p}},develop:developOverride??(async args=>{calls.push(args);await gate;accepted.set(JSON.stringify(args.chatOrigin),{run_id:"run_a",state:"RUNNING"});return {content:"plan",develop:{run_id:"run_a",workflow_state:"RUNNING"}}})});
 return {api:makeApi(),calls,release,workflow,makeApi,authority};
}
test("local API shares accepted identity and suppresses duplicate planning",async()=>{
 const {api,calls,release}=fixture();const first=await api.start(input);
 assert.equal(first.state,"PLANNING");
 assert.equal((await api.lookup(input)).state,"PLANNING");
 assert.equal((await api.start(input)).state,"PLANNING");
 await assert.rejects(api.start({...input,request:"different"}),{code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});
 await assert.rejects(api.lookup({...input,request:"different"}),{code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});
 await assert.rejects(api.start({...input,request:input.request+" "}),{code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});
 release();await new Promise(resolve=>setImmediate(resolve));
 assert.equal((await api.start(input)).run_id,"run_a");assert.equal((await api.lookup(input)).run_id,"run_a");
 assert.equal(calls.length,1);assert.equal(calls[0].collectHostEvidence,false);assert.equal(calls[0].targetRepo,input.repo);
 await assert.rejects(api.start({...input,executionProfile:"legacy"}),{code:"PERSONAL_DEVELOPMENT_REQUEST_INVALID"});
});
test("actual HTTP transport exposes the same API only for personal profile",async()=>{
 const {api,release,workflow}=fixture();release();
 const server=createServer({workflow,personalDevelopmentApi:api});server.listen(0,"127.0.0.1");await once(server,"listening");
 try{
 const url="http://127.0.0.1:"+server.address().port;
 const caps=await (await fetch(url+"/v1/develop/capabilities")).json();
 assert.equal(caps.product_name,"Lord");assert.equal(caps.schema,"debugai.personal-development-capabilities/v1");assert.equal(caps.planner,"deepseek4b");assert.equal(Object.keys(caps.roles).length,6);
 const post=(route,body=input)=>fetch(url+"/v1/develop/"+route,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
 const start=await post("start");assert.equal(start.status,202);assert.equal((await start.json()).state,"PLANNING");
 assert.equal((await (await post("lookup")).json()).run_id,"run_a");
 const conflict=await post("start",{...input,request:"different"});assert.equal(conflict.status,409);assert.equal((await conflict.json()).code,"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT");
 }finally{await new Promise(r=>server.close(r));}
 assert.equal(createPersonalDevelopmentApi({aiCore:{active_role_profile:"QWEN_CODER"}}),null);
});

test("startup intake recovery reuses accepted run and schedules unadmitted request",async()=>{
 const {api,calls,release,makeApi,authority}=fixture();
 authority.bindPersonalDevelopmentRequest({requestId:input.request_id,repo:input.repo,rawRequest:input.request,claim:true});
 await api.recoverPending();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);assert.equal(calls[0].expectedRepositorySnapshotId,"git_fixture");
 release();await new Promise(resolve=>setImmediate(resolve));
 const recovered=makeApi();await recovered.recoverPending();
 assert.equal((await recovered.lookup(input)).run_id,"run_a");assert.equal(calls.length,1);
});

test("same UUID start reads current accepted status rather than stale planning receipt",async()=>{
 const {api,calls,release,workflow}=fixture();
 const starts=await Promise.all([api.start(input),api.start(input)]);
 assert.deepEqual(starts.map(x=>x.state),["PLANNING","PLANNING"]);
 release();await new Promise(resolve=>setImmediate(resolve));
 const found=workflow.findChatAnalysis;
 workflow.findChatAnalysis=origin=>{const value=found(origin);return value?{...value,state:"WAITING_APPROVAL"}:null;};
 assert.equal((await api.lookup(input)).state,"WAITING_APPROVAL");
 const retry=await api.start(input);
 assert.equal(retry.state,"WAITING_APPROVAL");
 assert.equal(retry.run_id,"run_a");
 assert.equal(retry.complete,false);
 assert.equal(calls.length,1);
});

test("completion receipt requires existing strict mission completion evidence",async()=>{
 const {api,calls,release,workflow}=fixture();
 await api.start(input);release();await new Promise(resolve=>setImmediate(resolve));
 const find=workflow.findChatAnalysis;let state="COMPLETE",proof=false;
 workflow.findChatAnalysis=origin=>{const run=find(origin);return run?{...run,state,chat_execution:{patch_continuation:{mission_complete:proof}}}:null;};
 assert.equal((await api.lookup(input)).complete,false);
 assert.equal((await api.start(input)).complete,false);
 proof=true;
 assert.equal((await api.lookup(input)).complete,true);
 assert.equal((await api.start(input)).complete,true);
 state="WAITING_APPROVAL";
 assert.equal((await api.start(input)).complete,false);
 assert.equal(calls.length,1);
});

test("blocked personal planning stays explicit failure rather than PLAN_ONLY",async()=>{
 const {api}=fixture(async()=>({content:"invalid candidate",develop:{state:"BLOCKED",reason:"COMMAND_CANDIDATE_FIELD_INVALID"}}));
 assert.equal((await api.start(input)).state,"PLANNING");await new Promise(resolve=>setImmediate(resolve));
 const out=await api.lookup(input);assert.equal(out.state,"PLANNING_FAILED_OR_UNCERTAIN");assert.equal(out.error_code,"COMMAND_CANDIDATE_FIELD_INVALID");assert.equal(out.run_id,null);assert.equal(out.complete,false);
});

test("settled read-only result is explicit, does not create a new run or claim mission completion",async()=>{
 const {api,calls,release,workflow}=fixture();
 await api.start(input);release();await new Promise(resolve=>setImmediate(resolve));
 const find=workflow.findChatAnalysis;let active=true,gap=true;
 workflow.findChatAnalysis=origin=>{const run=find(origin);return run?{...run,state:"RESOLVING",durable:{job_status:"DONE",active_in_process:active},read_only_research:{schema:"debugai.read-only-research/v1",run_id:run.run_id,evidence_gap:gap,research:{research_status:gap?"INSUFFICIENT_EVIDENCE":"SUPPORTED"}}}:null;};
 assert.equal((await api.lookup(input)).state,"RESOLVING");
 active=false;
 const result=await api.lookup(input);assert.equal(result.state,"READ_ONLY_INSUFFICIENT_EVIDENCE");assert.equal(result.execution_finished,true);assert.equal(result.followup_required,true);assert.equal(result.complete,false);assert.equal(result.run_status.state,"RESOLVING");
 gap=false;const insufficient=await api.start(input);assert.equal(insufficient.state,"READ_ONLY_RESULT_UNVERIFIED");assert.equal(insufficient.requested_result_complete,false);assert.equal(insufficient.followup_required,true);
 const unverified=workflow.findChatAnalysis;workflow.findChatAnalysis=origin=>{const run=unverified(origin);return run?{...run,read_only_research:{...run.read_only_research,requested_result_complete:true,acceptance_review:{complete:true},patch_applied:false,pending_reconciliation:false}}:null;};
 const reviewed=await api.lookup(input);assert.equal(reviewed.state,"READ_ONLY_RESULT_REVIEWED");assert.equal(reviewed.requested_result_complete,true);assert.equal(reviewed.followup_required,false);assert.equal(reviewed.complete,false);
 const oldReviewed=workflow.findChatAnalysis;
 for(const followup of [[{task_id:"scout",acceptance_id:"A1",phase:"independent_cove",reason:"AUXILIARY_DISAGREEMENT_UNASSESSED"}],null]){
  workflow.findChatAnalysis=origin=>{const run=oldReviewed(origin);return run?{...run,read_only_research:{...run.read_only_research,graph_reasoning_followup_required:followup}}:null;};
  const unresolved=await api.lookup(input);assert.equal(unresolved.requested_result_complete,false);assert.equal(unresolved.followup_required,true);assert.equal(unresolved.complete,false);assert.equal(unresolved.run_id,reviewed.run_id);
 }
 assert.equal(calls.length,1);
});
test("read-only test verdict is reported without granting mission or apply authority",async()=>{
 const {api,release,workflow}=fixture();await api.start(input);release();await new Promise(resolve=>setImmediate(resolve));
 const find=workflow.findChatAnalysis;let verdict="FAIL";
 workflow.findChatAnalysis=origin=>{const run=find(origin);return run?{...run,state:"RESOLVING",durable:{job_status:"DONE",active_in_process:false},read_only_verification:{schema:"debugai.chat-read-only-verification/v1",run_id:run.run_id,verification:{schema:"debugai.verify-result/v1",verdict}}}:null;};
 assert.equal((await api.lookup(input)).state,"READ_ONLY_VERIFICATION_FAILED");
 verdict="PASS";const out=await api.lookup(input);assert.equal(out.state,"READ_ONLY_VERIFICATION_PASSED");assert.equal(out.complete,false);assert.equal(out.execution_finished,true);
});

test("explicit reviewer delegation never invokes the planner and retains UUID role binding",async()=>{
 const {api,workflow,calls,makeApi,authority}=fixture();const direct={...input,role:"local_reviewer"};let accepted=null,n=0;
 workflow.startAnalysis=async (args,internal)=>{n++;assert.equal(args.rawRequest,input.request);assert.deepEqual(internal.researchRoles,["local_reviewer"]);assert.equal(internal.expectedRepositorySnapshotId,"git_fixture");accepted={origin:internal.chatOrigin,run_id:"review_a",state:"RUNNING"};return accepted;};
 workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?accepted:null;
 await api.start(direct);await new Promise(r=>setImmediate(r));assert.equal((await api.lookup(direct)).run_id,"review_a");assert.equal(n,1);assert.equal(calls.length,0);
 await assert.rejects(api.start(input),{code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});await assert.rejects(api.start({...direct,role:"patch_engineer"}),{code:"PERSONAL_PATCH_SCOPE_REQUIRED"});
 assert.equal(authority.personalDevelopmentRequests()[0].role,"local_reviewer");await makeApi().recoverPending();assert.equal(n,1);
});

test("explicit Code Scout delegation reuses the read-only analysis route without planner or reviewer",async()=>{
 const {api,workflow,calls,makeApi,authority}=fixture();
 const direct={...input,role:"code_scout"};let accepted=null,n=0;
 workflow.startAnalysis=async(args,internal)=>{n++;assert.equal(args.rawRequest,input.request);assert.deepEqual(internal.researchRoles,["code_scout"]);assert.deepEqual(internal.commandPlan.candidate.model_selection.roles,["code_scout"]);assert.equal(internal.expectedRepositorySnapshotId,"git_fixture");accepted={origin:internal.chatOrigin,run_id:"scout_a",state:"RUNNING"};return accepted;};
 workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?accepted:null;
 assert.deepEqual(api.capabilities().direct_roles,["local_reviewer","code_scout","patch_engineer","diagnoser","researcher","causal_scout"]);
 await api.start(direct);await new Promise(r=>setImmediate(r));assert.equal((await api.lookup(direct)).run_id,"scout_a");
 assert.equal(n,1);assert.equal(calls.length,0);
 await assert.rejects(api.lookup({...direct,role:"local_reviewer"}),{code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});
 assert.equal(authority.personalDevelopmentRequests()[0].role,"code_scout");
 await makeApi().recoverPending();assert.equal(n,1);
});


test("explicit Patch Engineer uses the existing candidate, Sandbox and R7 graph without planner or apply",async()=>{
 const {api,workflow,calls,makeApi,authority}=fixture();
 const direct={...input,role:"patch_engineer",request:JSON.stringify({task:"Correct the exported value; preserve the caller",paths:["src/index.cjs"],acceptance_catalog:[{acceptance_id:"export",requirement:"Correct the exported value",verification:"Check exported value"},{acceptance_id:"caller",requirement:"preserve the caller",verification:"Run existing caller"}]})};
 let accepted=null,n=0;
 workflow.startAnalysis=async(args,internal)=>{
   n++;assert.equal(args.rawRequest,direct.request);assert.equal(internal.researchRoles,undefined);
   assert.equal(internal.expectedRepositorySnapshotId,"git_fixture");
   assert.equal(internal.commandPlan.graph_execution,"DEVELOPMENT_V1");
   const plan=internal.commandPlan.candidate;
   assert.deepEqual(plan.model_selection.roles,["patch_engineer","local_reviewer"]);
   assert.deepEqual(plan.model_selection.work_graph.map(t=>[t.kind,t.role,t.depends_on]),[["candidate","patch_engineer",[]],["verification","tool",["candidate"]],["review","local_reviewer",["verify"]]]);
   assert.deepEqual(plan.model_selection.work_graph[0].paths,["src/index.cjs"]);assert.deepEqual(plan.model_selection.work_graph.map(x=>x.acceptance_ids),[["export","caller"],["export","caller"],["export","caller"]]);assert.equal(plan.model_selection.acceptance_catalog.length,2);
   assert.equal(require("../command-module/work-graph.js").supportsDevelopmentGraph(plan),true);
   assert.match(plan.correction,/never apply/);
   accepted={origin:internal.chatOrigin,run_id:"patch_a",state:"RUNNING"};return accepted;
 };
 workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?accepted:null;
 await api.start(direct);await new Promise(r=>setImmediate(r));
 assert.equal((await api.lookup(direct)).run_id,"patch_a");assert.equal(n,1);assert.equal(calls.length,0);
 await makeApi().recoverPending();assert.equal(n,1);
 assert.equal(authority.personalDevelopmentRequests()[0].request,direct.request);
 await assert.rejects(api.start({...direct,request:JSON.stringify({task:"Different",paths:["src/index.cjs"]})}),{code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});
 await assert.rejects(api.start({...direct,request:JSON.stringify({task:"Change",paths:["../outside"]})}),{code:"PERSONAL_WORK_TASK_INVALID"});
 await assert.rejects(api.start({...direct,request:JSON.stringify({task:"Change",paths:[]})}),{code:"PERSONAL_PATCH_SCOPE_REQUIRED"});
});


test("direct diagnosis reuses reproduction, Scout and independent R7 and cannot admit patch continuation",async()=>{
 const {api,workflow,calls,makeApi}=fixture();const direct={...input,role:"diagnoser"};let accepted=null,n=0,settled=false,reproduced=false;
 workflow.startAnalysis=async(args,internal)=>{n++;assert.equal(args.failure.message,input.request);assert.equal(args.rawRequest,input.request);assert.equal(internal.researchRoles,undefined);assert.deepEqual(internal.commandPlan.candidate.model_selection.roles,["code_scout","diagnoser","local_reviewer"]);assert.equal(require("../command-module/index.js").admitsDiagnosis(internal.commandPlan.candidate),true);assert.match(internal.commandPlan.candidate.correction,/without generating or applying a patch/);accepted={origin:internal.chatOrigin,run_id:"diagnosis_a",state:"RESOLVING"};return accepted;};
 workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?{...accepted,durable:{job_status:settled?"DONE":"RUNNING",active_in_process:!settled},diagnosis_result:settled?{run_id:accepted.run_id,state:"HYPOTHESIS_APPROVED",deterministic_verification:{checks:[{status:reproduced?"FAIL":"PASS",executed:true,sandbox:{backend:"sidecar+landlock+seccomp"}}]},local_hypothesis_review:{json:{verdict:"PASS"}}}:null}:null;
 await api.start(direct);await new Promise(r=>setImmediate(r));assert.equal((await api.lookup(direct)).run_id,"diagnosis_a");assert.equal(calls.length,0);
 settled=true;const unverified=await api.lookup(direct);assert.equal(unverified.state,"DIAGNOSIS_UNVERIFIED");assert.equal(unverified.requested_result_complete,false);assert.equal(unverified.followup_required,true);reproduced=true;
 const result=await api.lookup(direct);assert.equal(result.state,"DIAGNOSIS_REVIEWED");assert.equal(result.execution_finished,true);assert.equal(result.complete,false);assert.equal(result.requested_result_complete,true);assert.equal(result.followup_required,false);
 await makeApi().recoverPending();assert.equal(n,1);
});
for(const role of ["researcher","causal_scout"]){
 test("direct "+role+" uses only its existing read-only route and durable request identity",async()=>{
  const {api,workflow,calls,makeApi}=fixture();const direct={...input,role};let accepted=null,n=0;
  workflow.startAnalysis=async(args,internal)=>{n++;assert.deepEqual(internal.researchRoles,[role]);assert.deepEqual(internal.commandPlan.candidate.model_selection.roles,[role]);assert.equal(args.failure,undefined);assert.equal(internal.commandPlan.candidate.correction,"No mutation");accepted={origin:internal.chatOrigin,run_id:"read_a",state:"RUNNING"};return accepted;};
  workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?accepted:null;
  await api.start(direct);await new Promise(r=>setImmediate(r));assert.equal((await api.lookup(direct)).run_id,"read_a");assert.equal(calls.length,0);
  await makeApi().recoverPending();assert.equal(n,1);
 });
}

test("explicit R7 requests carry exact selected paths or a hash-bound existing candidate without invoking the planner",async()=>{
 const {api,workflow,calls}=fixture();
 const {parseDirectReviewRequest}=require("../control/sandbox-patch-candidate.js");
 const id="patch_"+"a".repeat(24),candidate_hash="b".repeat(64),request=JSON.stringify({task:"Review the exact candidate",candidate_id:id,candidate_hash,paths:["src/a.js"]});
 const direct={...input,role:"local_reviewer",request};let accepted=null;
 workflow.startAnalysis=async(args,internal)=>{assert.equal(args.rawRequest,request);assert.deepEqual(internal.researchRoles,["local_reviewer"]);accepted={origin:internal.chatOrigin,run_id:"candidate_review_a",state:"RUNNING"};return accepted;};
 workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?accepted:null;
 assert.deepEqual(parseDirectReviewRequest(request),{task:"Review the exact candidate",selectedPaths:["src/a.js"],candidateRef:{id,candidate_hash}});
 assert.deepEqual(parseDirectReviewRequest("Review current source"),{task:"Review current source",selectedPaths:[]});
 await api.start(direct);await new Promise(r=>setImmediate(r));assert.equal((await api.lookup(direct)).run_id,"candidate_review_a");assert.equal(calls.length,0);
 assert.equal(api.capabilities().direct_review_request.candidate_effect,"isolated verification only");
 for(const invalid of [{task:"review",candidate_id:id},{task:"review",candidate_id:"../other",candidate_hash},{task:"review",paths:["../outside"]},{task:"review",paths:["/etc/passwd"]},{task:"review",paths:["a\\b"]}]){
  await assert.rejects(api.start({...direct,request:JSON.stringify(invalid)}),{code:"PERSONAL_REVIEW_TARGET_INVALID"});
 }
});


test("R7 source-only request preserves explicit mode and never reports test verification passed",async()=>{
 const {api,workflow,calls}=fixture();
 const {parseDirectReviewRequest}=require("../control/sandbox-patch-candidate.js");
 const request=JSON.stringify({task:"Review source",paths:["src/a.js"],review_mode:"SOURCE_ONLY"});
 const direct={...input,role:"local_reviewer",request};let accepted=null;
 assert.deepEqual(parseDirectReviewRequest(request),{task:"Review source",selectedPaths:["src/a.js"],reviewMode:"SOURCE_ONLY"});
 assert.throws(()=>parseDirectReviewRequest(JSON.stringify({task:"review",review_mode:"OTHER"})),{code:"PERSONAL_REVIEW_TARGET_INVALID"});
 workflow.startAnalysis=async(args,internal)=>{assert.equal(args.rawRequest,request);assert.match(internal.commandPlan.candidate.verification,/no runtime verification/);accepted={origin:internal.chatOrigin,run_id:"source_only_review",state:"RUNNING"};return accepted;};
 workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?{...accepted,durable:{job_status:"DONE",active_in_process:false},read_only_verification:{schema:"debugai.chat-read-only-verification/v1",run_id:accepted.run_id,verification:{schema:"debugai.verify-result/v1",review_mode:"SOURCE_ONLY",source_review_verdict:"PASS",verdict:"INSUFFICIENT_EVIDENCE"}}}:null;
 await api.start(direct);await new Promise(r=>setImmediate(r));const out=await api.lookup(direct);
 assert.equal(out.state,"READ_ONLY_SOURCE_REVIEW_PASSED");assert.equal(out.execution_finished,true);assert.equal(out.complete,false);assert.equal(calls.length,0);
});

test("R2 API reports bounded source search insufficiency as a settled result rather than completed development",async()=>{
 const {api,workflow}=fixture();const direct={...input,role:"code_scout"};let accepted=null;
 workflow.startAnalysis=async(args,internal)=>{accepted={origin:internal.chatOrigin,run_id:"scout_unresolved",state:"RUNNING"};return accepted;};
 workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?{...accepted,durable:{job_status:"DONE",active_in_process:false},read_only_research:{schema:"debugai.read-only-research/v1",run_id:accepted.run_id,source_result_status:"INSUFFICIENT_EVIDENCE",source_evidence:[],scouts:[{relevant_files:[],unknowns:["Unresolved"]}]}}:null;
 await api.start(direct);await new Promise(r=>setImmediate(r));
 const out=await api.lookup(direct);assert.equal(out.state,"READ_ONLY_INSUFFICIENT_EVIDENCE");assert.equal(out.complete,false);assert.equal(out.execution_finished,true);
});

test("v1.1 exposes seven capabilities through the existing four responsibility groups and role IDs",()=>{
 const {api}=fixture();const caps=api.capabilities();const c=caps.capability_contracts;
 assert.deepEqual(Object.keys(c),["design","planning","internal_research","external_research","code_generation","debug","independent_review"]);
 assert.equal(new Set(Object.values(c).map(x=>x.responsibility)).size,4);
 assert.equal(c.internal_research.role,"code_scout");assert.equal(c.external_research.role,"researcher");assert.equal(c.code_generation.role,"patch_engineer");assert.equal(c.debug.role,"diagnoser");assert.deepEqual(c.debug.supporting_roles,["causal_scout","code_scout","patch_engineer"]);assert.equal(c.independent_review.role,"local_reviewer");
 assert.equal(c.design.route,c.planning.route);assert.equal(caps.direct_roles.length,6);assert.equal(caps.patch_apply,"existing_approval_required");
});
for(const capability of ["design","planning"]){
 test("explicit "+capability+" dispatches only an admitted deliverable graph and returns its durable completion",async()=>{
  const {runDevelopTurn}=require("../chat/develop-lane.js");const request=JSON.stringify({capability,task:"Design or plan a read-only inventory for this repository."});
  const t=(task_id,kind,role,depends_on=[])=>({task_id,kind,role,depends_on,paths:[],deliverable:kind,verification:"actual evidence",acceptance_ids:["A1"]});
  const proposed={disposition:"PLAN",expected_decision:"read-only inventory",action_plan:["Inspect source","Define interface"],model_selection:{roles:["code_scout","researcher","local_reviewer"],policy:"only necessary roles",work_graph:[t("research","research","code_scout"),t("design","design","researcher",["research"]),t("review","review","local_reviewer",["design"])]},tool_selection:"source tools",correction:"no mutation",verification:"independent evidence",completion_criteria:"requested deliverable",evidence_refs:[],unknowns:[]};
  const {api,workflow,makeApi}=fixture(runDevelopTurn);let calls=0,dispatch=0,accepted=null,settled=false,verified=false,blocked=false,auxiliaryGap=false;
  workflow.collectPlanningEvidence=async x=>{assert.equal(x.request,request);return [];};
  workflow.evaluateCommandModule=async ({packet,planningSelection})=>{calls++;assert.equal(planningSelection,true);assert.equal(packet.instruction,request);assert.match(packet.context,new RegExp("Explicit "+capability));return {state:"CANDIDATE_ONLY",selected_candidate:proposed,calls:[]};};
  workflow.startAnalysis=async(args,internal)=>{dispatch++;assert.equal(args.rawRequest,request);assert.equal(internal.commandPlan.graph_execution,"READ_ONLY_V1");assert.deepEqual(internal.researchRoles,proposed.model_selection.roles);assert.deepEqual(internal.commandPlan.candidate,proposed);accepted={origin:internal.chatOrigin,run_id:"plan_a",state:"RUNNING",schema:"debugai.run-accepted/v1"};return accepted;};
  workflow.findChatAnalysis=origin=>JSON.stringify(origin)===JSON.stringify(accepted?.origin)?{...accepted,...(settled?{durable:{job_status:blocked?"BLOCKED":"DONE",active_in_process:false},read_only_research:{schema:"debugai.read-only-research/v1",run_id:"plan_a",planning_capability:capability,mission_complete:verified,patch_applied:false,evidence_gap:auxiliaryGap,pending_reconciliation:false,graph_reasoning_followup_required:auxiliaryGap?[{task_id:"research",acceptance_id:"A1",phase:"self_check",reason:"AUXILIARY_CONTRADICTION_UNASSESSED"}]:[],planning_completion:{schema:"debugai.planning-completion/v1",capability,complete:verified}}}:{})}:null;
  const input2={...input,request};await api.start(input2);await new Promise(r=>setImmediate(r));assert.equal((await api.lookup(input2)).run_id,"plan_a");assert.equal((await api.lookup(input2)).complete,false);settled=true;assert.equal((await api.lookup(input2)).state,"PLANNING_DELIVERABLE_UNVERIFIED");blocked=true;const incomplete=await api.lookup(input2);assert.equal(incomplete.state,"PLANNING_DELIVERABLE_UNVERIFIED");assert.equal(incomplete.complete,false);assert.equal(incomplete.execution_finished,false);assert.equal(incomplete.followup_required,true);verified=true;assert.equal((await api.lookup(input2)).complete,false);blocked=false;assert.equal((await api.lookup(input2)).state,"PLANNING_DELIVERABLE_COMPLETE");assert.equal((await api.lookup(input2)).complete,true);auxiliaryGap=true;const stale=await api.lookup(input2);assert.equal(stale.complete,false);assert.equal(stale.requested_result_complete,false);assert.equal(stale.followup_required,true);assert.equal(stale.state,"PLANNING_DELIVERABLE_UNVERIFIED");assert.equal(calls,1);assert.equal(dispatch,1);await makeApi().recoverPending();assert.equal(calls,1);
 });
}

 test("explicit Debug repair binds scope and uses diagnosis-to-patch continuation, not diagnosis-only or auto-apply",async()=>{
 const {api,workflow,calls,makeApi}=fixture();const direct={...input,role:"diagnoser",request:JSON.stringify({capability:"debug",task:"Fix the reproduced defect",paths:["src/index.cjs"],acceptance_catalog:[{acceptance_id:"fix",requirement:"Fix the reproduced defect",verification:"Reproduce and retest"}]})};let accepted=null,n=0;
 workflow.startAnalysis=async(args,internal)=>{n++;assert.equal(args.rawRequest,direct.request);assert.equal(args.failure.message,direct.request);assert.equal(internal.researchRoles,undefined);const plan=internal.commandPlan.candidate;assert.equal(require("../command-module/index.js").admitsDiagnosis(plan),true);assert.deepEqual(require("../command-module/work-graph.js").declaredCandidatePaths(plan),["src/index.cjs"]);assert.equal(internal.commandPlan.graph_execution,undefined);accepted={origin:internal.chatOrigin,run_id:"debug_a",state:"WAITING_APPROVAL",durable:{job_status:"DONE",active_in_process:false},diagnosis_result:{run_id:"debug_a"},chat_execution:{patch_continuation:{mission_complete:false}}};return accepted;};
 workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?accepted:null;
 await api.start(direct);await new Promise(r=>setImmediate(r));const receipt=await api.lookup(direct);assert.equal(receipt.state,"WAITING_APPROVAL");assert.equal(receipt.complete,false);await makeApi().recoverPending();assert.equal(n,1);assert.equal(calls.length,0);
 await assert.rejects(api.start({...direct,request:JSON.stringify({capability:"debug",task:"Fix",paths:["../outside"]})}),{code:"PERSONAL_WORK_TASK_INVALID"});
 });

test("MCP stdio reaches the actual Lord HTTP API with stable role binding and honest read-only outcome", {timeout:30000},async()=>{
 const {Client}=await import("@modelcontextprotocol/client"),{StdioClientTransport}=await import("@modelcontextprotocol/client/stdio");
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
 const {api,workflow,calls,authority}=fixture();let accepted=null,starts=0;
 workflow.startAnalysis=async(args,internal)=>{starts++;assert.deepEqual(internal.researchRoles,["code_scout"]);assert.equal(internal.expectedRepositorySnapshotId,"git_fixture");accepted={origin:internal.chatOrigin,run_id:"scout_stdio",state:"RESOLVING",durable:{job_status:"DONE",active_in_process:false},read_only_research:{schema:"debugai.read-only-research/v1",run_id:"scout_stdio",evidence_gap:true,research:{research_status:"INSUFFICIENT_EVIDENCE"}}};return accepted;};
 workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?accepted:null;
 const server=createServer({workflow,personalDevelopmentApi:api});
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"lord-mcp-api-"));
 const client=new Client({name:"lord-http-regression",version:"1.0.0"});
 try{
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const url="http://127.0.0.1:"+server.address().port;
  const transport=new StdioClientTransport({command:process.execPath,args:[path.resolve("bin/debugai-mcp.mjs")],cwd:process.cwd(),env:{...Object.fromEntries(Object.entries(process.env).filter(([,v])=>typeof v==="string")),DEBUGAI_URL:url,DEBUGAI_STATE_FILE:path.join(temp,"session.json")}});
  await client.connect(transport);
  const direct={...input,role:"code_scout"};
  const call=async(operation,overrides={})=>client.callTool({name:"debugai_develop",arguments:{operation,...direct,...overrides}});
  const first=await call("start");assert.notEqual(first.isError,true);
  const lookup=await call("lookup");assert.notEqual(lookup.isError,true);
  const actual=await api.lookup(direct);assert.equal(actual.run_id,"scout_stdio");assert.equal(actual.state,"READ_ONLY_INSUFFICIENT_EVIDENCE");assert.equal(actual.complete,false);assert.equal(actual.execution_finished,true);
  accepted.read_only_research={...accepted.read_only_research,evidence_gap:false,research:{research_status:"SUPPORTED"},requested_result_complete:true,acceptance_review:{complete:true},patch_applied:false,pending_reconciliation:false,graph_reasoning_followup_required:[]};
  const reviewed=JSON.parse((await call("lookup",{compact:true})).content[0].text).result;assert.equal(reviewed.requested_result_complete,true);assert.equal(reviewed.followup_required,false);
  accepted.read_only_research.graph_reasoning_followup_required=[{task_id:"scout",acceptance_id:"A1",phase:"independent_cove",reason:"AUXILIARY_DISAGREEMENT_UNASSESSED"}];
  const unresolved=JSON.parse((await call("lookup",{compact:true})).content[0].text).result;assert.equal(unresolved.run_id,"scout_stdio");assert.equal(unresolved.requested_result_complete,false);assert.equal(unresolved.followup_required,true);assert.equal(unresolved.compact_view,undefined);assert.deepEqual(unresolved.run_status.read_only_research.graph_reasoning_followup_required,accepted.read_only_research.graph_reasoning_followup_required);
  const again=await call("start");assert.notEqual(again.isError,true);
  const conflict=await call("lookup",{request:"Different scope"});assert.equal(conflict.isError,true);
  assert.equal(starts,1);assert.equal(calls.length,0);assert.equal(authority.personalDevelopmentRequests().length,1);
 }finally{await client.close();if(server.listening)await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{recursive:true,force:true});}
});
test("same UUID exposes idle failed and blocked runs without fabricating a result or restarting",async()=>{
 const {api,calls,release,workflow}=fixture();
 await api.start(input);release();await new Promise(resolve=>setImmediate(resolve));
 const find=workflow.findChatAnalysis;let status="FAILED",active=false,legacyState="RESOLVING";
 workflow.findChatAnalysis=origin=>{const value=find(origin);return value?{...value,state:legacyState,durable:{job_status:status,active_in_process:active},...(legacyState==="COMPLETE"?{chat_execution:{patch_continuation:{mission_complete:true}}}:{})}:null;};
 const failed=await api.lookup(input);
 assert.equal(failed.run_id,"run_a");assert.equal(failed.state,"FAILED");assert.equal(failed.execution_finished,true);assert.equal(failed.followup_required,true);assert.equal(failed.complete,false);
 status="BLOCKED";const blocked=await api.start(input);
 assert.equal(blocked.run_id,"run_a");assert.equal(blocked.state,"BLOCKED");assert.equal(blocked.execution_finished,false);assert.equal(blocked.followup_required,true);assert.equal(blocked.complete,false);
 legacyState="COMPLETE";for(const actual of ["BLOCKED","FAILED"]){status=actual;const stale=await api.lookup(input);assert.equal(stale.state,actual);assert.equal(stale.complete,false);assert.equal(stale.requested_result_complete,false);assert.equal(stale.followup_required,true);}
 legacyState="RESOLVING";status="CANCELLED";active=true;const inFlight=await api.lookup(input);assert.equal(inFlight.state,"RESOLVING");assert.notEqual(inFlight.execution_finished,true);assert.equal(inFlight.complete,false);
 assert.equal(calls.length,1);
});

test("candidate-only API delivers exact graph evidence without granting mission completion or apply authority",async()=>{
 const {api,workflow,authority}=fixture(),direct={...input,role:"patch_engineer",request:JSON.stringify({task:"Correct the exported value",paths:["src/index.cjs"]})};
 // Historical accepted Run with its original immutable A1 graph, not a new admission.
 const origin={chat_id:direct.request_id,turn_id:require("node:crypto").createHash("sha256").update(JSON.stringify([direct.repo,direct.request,direct.role])).digest("hex").slice(0,36)};
 const task=(task_id,kind,role,depends_on)=>({task_id,kind,role,depends_on,paths:["src/index.cjs"],deliverable:task_id,verification:"verify",acceptance_ids:["A1"]});
 const accepted={origin,run_id:"patch_delivery",state:"RESOLVING",chat_execution:{selected_roles:["patch_engineer","local_reviewer"],admitted_work_graph:[task("candidate","candidate","patch_engineer",[]),task("verify","verification","tool",["candidate"]),task("review","review","local_reviewer",["verify"])]}};
 authority.bindPersonalDevelopmentRequest({requestId:direct.request_id,repo:direct.repo,rawRequest:direct.request,role:direct.role,claim:true});
 workflow.startAnalysis=async()=>assert.fail("accepted historical Run must not be readmitted");
 const id="patch_"+"a".repeat(24),hash="a".repeat(64),candidate={candidate_id:id,candidate_hash:hash,files:["src/index.cjs"],patch_applied:false};
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const [evidence]=registerEvidenceList("LOCAL_RUNTIME",[{kind:"isolated_candidate_change",value:{candidate_id:id,candidate_hash:hash,files:candidate.files,operations:[{type:"create",path:"src/index.cjs",content:"module.exports=1;"}]}}]);
 const receipt={initial_candidate_id:id,initial_candidate_hash:hash,candidate_id:id,candidate_hash:hash,verification:{status:"FINAL_VALID",checks:[{patch_candidate_id:id,patch_candidate_hash:hash,executed:true,status:"PASS",timed_out:false}]}};
 const review={verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"Candidate satisfies the requirement",evidence_refs:[evidence.evidence_id]}]};
 const graph={schema:"debugai.development-graph/v1",run_id:"patch_delivery",state:"CANDIDATE_TESTS_AND_REVIEW_OBSERVED",candidate,mission_complete:false,patch_applied:false,pending_reconciliation:false,result_evidence:[evidence],graph_results:[{task_id:"candidate",status:"RESULT",result:candidate},{task_id:"verify",status:"RESULT",result:receipt},{task_id:"review",status:"RESULT",result:review,review_coverage:{complete:true}}]};
 let current=graph,job="DONE";
 workflow.findChatAnalysis=origin=>JSON.stringify(accepted?.origin)===JSON.stringify(origin)?{...accepted,durable:{job_status:job,active_in_process:false},development_graph:current}:null;
 await api.start(direct);await new Promise(r=>setImmediate(r));
 const out=await api.lookup(direct);assert.equal(out.candidate_delivery.status,"VERIFIED_CANDIDATE_AVAILABLE");assert.deepEqual(out.candidate_delivery.candidate_evidence,evidence);assert.equal(out.candidate_delivery.apply_authority,"NONE");assert.equal(out.complete,false);assert.equal(out.requested_result_complete,true);assert.equal(out.followup_required,false);
 for(const bad of [
   {...graph,pending_reconciliation:true},
   {...graph,evidence_gap:true},
   {...graph,evidence_gap:false,graph_reasoning_followup_required:[{task_id:"candidate",acceptance_id:"A1",phase:"revision",reason:"AUXILIARY_REVISION_UNASSESSED"}]},
   {...graph,result_evidence:[]},
   {...graph,result_evidence:[{...evidence,payload:{...evidence.payload,value:{...evidence.payload.value,operations:[{type:"create",path:"src/index.cjs",content:"changed"}]}}}]},
   {...graph,graph_results:graph.graph_results.map(x=>x.task_id==="review"?{...x,review_coverage:{complete:false}}:x)},
   {...graph,graph_results:graph.graph_results.map(x=>x.task_id==="verify"?{...x,result:{...receipt,candidate_hash:"b".repeat(64)}}:x)},
 ]){current=bad;const got=await api.lookup(direct);assert.equal(got.candidate_delivery.status,"CANDIDATE_UNVERIFIED");assert.equal(got.complete,false);assert.equal(got.candidate_delivery.apply_authority,"NONE");assert.equal(got.requested_result_complete,false);assert.equal(got.followup_required,true);}
 current=graph;job="BLOCKED";assert.equal((await api.lookup(direct)).candidate_delivery.status,"CANDIDATE_UNVERIFIED");
});


test("new direct catalog binds decoded original requirements, rejects self-referential catalog and admits no catalog-less Run",async()=>{
 const {api,workflow}=fixture();let starts=0;
 const direct={...input,role:"patch_engineer",request:JSON.stringify({task:'日本語で "値" を返す; preserve caller',paths:["src/index.cjs"],acceptance_catalog:[{acceptance_id:"value",requirement:'日本語で "値" を返す',verification:"actual value"},{acceptance_id:"caller",requirement:"preserve caller",verification:"existing caller"}]})};
 const bad=JSON.parse(direct.request);bad.acceptance_catalog[0].requirement="invented requirement";
 await assert.rejects(api.start({...direct,request:JSON.stringify(bad)}),{code:"PERSONAL_WORK_GRAPH_ACCEPTANCE_CATALOG_INVALID"});
 workflow.startAnalysis=async(args,internal)=>{starts++;const p=internal.commandPlan.candidate;assert.equal(args.rawRequest,direct.request);assert.equal(p.model_selection.acceptance_catalog[0].requirement,'日本語で "値" を返す');assert.equal(p.model_selection.work_graph[2].acceptance_ids.length,2);return {run_id:"new",state:"RUNNING"};};
 await api.start(direct);await new Promise(r=>setImmediate(r));assert.equal(starts,1);
 const missing={...direct,request_id:"22222222-2222-4222-8222-222222222222",request:JSON.stringify({task:"Multiple independent requirements",paths:["src/index.cjs"]})};
 await api.start(missing);await new Promise(r=>setImmediate(r));assert.equal((await api.lookup(missing)).error_code,"PERSONAL_DIRECT_ACCEPTANCE_CATALOG_REQUIRED");assert.equal(starts,1);
});


test("catalog-less new direct request uses only existing semantic selection catalog, not its role or scope",async()=>{
 const {api,workflow}=fixture();const task="Export a callable value; preserve caller";const request=JSON.stringify({task,paths:["src/index.cjs"]}),direct={...input,role:"patch_engineer",request};let starts=0,extract=0;
 const reqs=[{acceptance_id:"value",requirement:"Export a callable value",verification:"callable export"},{acceptance_id:"caller",requirement:"preserve caller",verification:"existing caller"}];
 workflow.evaluateCommandModule=async({packet,developmentSelection})=>{extract++;assert.equal(packet.instruction,request);assert.equal(developmentSelection,true);return {selected_candidate:{disposition:"PLAN",expected_decision:task,action_plan:["Read caller"],model_selection:{roles:["code_scout"],policy:"selection",work_graph:[{task_id:"source",kind:"research",role:"code_scout",paths:["unrelated.cjs"],depends_on:[],deliverable:"Inspect source",verification:"Evidence",acceptance_ids:["value","caller"]}],acceptance_catalog:reqs},tool_selection:"read only",correction:"no apply",verification:"compare",completion_criteria:task,evidence_refs:[],unknowns:[]}};};
 workflow.startAnalysis=async(args,internal)=>{starts++;assert.equal(args.rawRequest,request);const p=internal.commandPlan.candidate;assert.deepEqual(p.model_selection.roles,["patch_engineer","local_reviewer"]);assert.deepEqual(p.model_selection.work_graph[0].paths,["src/index.cjs"]);assert.deepEqual(p.model_selection.acceptance_catalog,reqs);return {state:"RUNNING",run_id:"catalog_run"};};
 await api.start(direct);await new Promise(r=>setImmediate(r));assert.equal(extract,1);assert.equal(starts,1);
});

test("catalog-less direct debug preserves planner requirement assignment for intermediate work",async()=>{
 const {api,workflow}=fixture();const task="Reproduce the defect; diagnose the cause; fix the defect";
 const request=JSON.stringify({capability:"debug",task,paths:["src/index.cjs"]}),direct={...input,role:"diagnoser",request};
 const catalog=[
   {acceptance_id:"evidence",requirement:"Reproduce the defect",verification:"actual reproduction"},
   {acceptance_id:"cause",requirement:"diagnose the cause",verification:"falsifiable cause"},
   {acceptance_id:"fix",requirement:"fix the defect",verification:"retest the defect"}
 ];
 workflow.evaluateCommandModule=async()=>({selected_candidate:{
   disposition:"PLAN",expected_decision:task,action_plan:["debug"],tool_selection:"existing",
   model_selection:{roles:["code_scout","diagnoser","patch_engineer","local_reviewer"],policy:"selection",acceptance_catalog:catalog,work_graph:[
     {task_id:"research",kind:"research",role:"code_scout",paths:["src/index.cjs"],depends_on:[],deliverable:"reproduce",verification:"actual",acceptance_ids:["evidence"]},
     {task_id:"diagnose",kind:"diagnosis",role:"diagnoser",paths:["src/index.cjs"],depends_on:["research"],deliverable:"diagnose",verification:"cause",acceptance_ids:["cause"]},
     {task_id:"candidate",kind:"candidate",role:"patch_engineer",paths:["src/index.cjs"],depends_on:["diagnose"],deliverable:"fix",verification:"candidate",acceptance_ids:["fix"]},
     {task_id:"verify",kind:"verification",role:"tool",paths:["src/index.cjs"],depends_on:["candidate"],deliverable:"verify",verification:"checks",acceptance_ids:["fix"]},
     {task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["verify"],deliverable:"review",verification:"review",acceptance_ids:["evidence","cause","fix"]}
   ]},correction:"none",verification:"checks",completion_criteria:task,evidence_refs:[],unknowns:[]
 }});
 workflow.startAnalysis=async(args,internal)=>{
   const graph=internal.commandPlan.candidate.model_selection.work_graph;
   assert.deepEqual(graph.map(t=>t.acceptance_ids),[["evidence"],["cause"],["evidence","cause","fix"],["evidence","cause","fix"],["evidence","cause","fix"]]);
   return {state:"RUNNING",run_id:"debug_assignment"};
 };
 await api.start(direct);await new Promise(r=>setImmediate(r));
 assert.equal((await api.lookup(direct)).run_id,"debug_assignment");
});

test("actual MCP wait and Personal receipt agree on an idle cancelled accepted Run without replay", {timeout:20000},async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
 const {Client}=await import("@modelcontextprotocol/client"),{StdioClientTransport}=await import("@modelcontextprotocol/client/stdio");
 const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{createWorkflow}=require("../workflow.js");
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"lord-cancelled-receipt-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 fs.mkdirSync(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
 const repoPolicy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy,durableIo:new DurableFileIO({writerLock:lock})});
 const request={request_id:crypto.randomUUID(),repo,request:"Inspect the original source"};
 const origin={chat_id:request.request_id,turn_id:crypto.createHash("sha256").update(JSON.stringify([repo,request.request])).digest("hex").slice(0,36)};
 const effects=[];
 const forbidden=async()=>{effects.push("dispatch");throw Error("CANCELLED_RUN_REDISPATCH");};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:forbidden,callRoleModel:forbidden,callCommandModel:forbidden};
 const workflow=createWorkflow({authority,repoPolicy,aiCore,patchService:{apply:forbidden}});
 const api=createPersonalDevelopmentApi({authority,repoPolicy,aiCore,workflow,develop:forbidden});
 const server=createServer({workflow,personalDevelopmentApi:api}),client=new Client({name:"cancelled-authority-test",version:"1.0.0"});
 let listening=false;
 try{
   // Existing durable cancellation contract, original accepted identity preserved.
   authority.bindPersonalDevelopmentRequest({requestId:request.request_id,repo,rawRequest:request.request,claim:true});
   const run=authority.start({rawRequest:request.request,repo}),runId=run.run_id;
   for(const state of ["PARSED","CONTEXT_READY","VERIFYING","FAILED","RESOLVING"])authority.transition(run,state);
   await authority.initializeDurable(run,{initialAnalysisInput:makeDurableAnalysisInput({runId,rawRequest:request.request,chatOrigin:origin})});
   authority.retainChatOrigin(runId);
   await authority.commitDurable({runId,manifestPatch:{job:{status:"CANCELLED"},cancellation:{reason:"user"}},runStatePatch:{job_status:"CANCELLED"}});
   const before=authority.loadDurable(runId);assert.equal(before.state.job_status,"CANCELLED");
   const recovery=await workflow.recoverStartup({awaitCompletion:true});assert.deepEqual(recovery.claimed,[]);assert.deepEqual(recovery.terminal,[{run_id:runId,reason:"CANCELLED"}]);
   await api.recoverPending();
   server.listen(0,"127.0.0.1");await once(server,"listening");listening=true;
   await client.connect(new StdioClientTransport({command:process.execPath,args:["bin/debugai-mcp.mjs"],cwd:process.cwd(),env:{DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_STATE_FILE:path.join(root,"cli.json"),DEBUGAI_SERVER_WORKSPACE_ROOT:root,DEBUGAI_HTTP_TIMEOUT_MS:"3000"}}));
   const call=async(name,args)=>{const out=await client.callTool({name,arguments:args});assert.notEqual(out.isError,true,out.content[0].text);return JSON.parse(out.content[0].text).result;};
   const wait=await call("debugai_wait",{run_id:runId,interval_ms:10,timeout_ms:3000});
   assert.equal(wait.run_id,runId);assert.equal(wait.state,"RESOLVING");assert.equal(wait.durable.job_status,"CANCELLED");assert.equal(wait.durable.active_in_process,false);
   const lookup=await call("debugai_develop",{operation:"lookup",...request,compact:true});
   const repeated=await call("debugai_develop",{operation:"start",...request});
   assert.equal(lookup.run_id,runId);assert.deepEqual(repeated,lookup);
   assert.equal(lookup.run_status.state,"RESOLVING");assert.equal(lookup.run_status.durable.job_status,"CANCELLED");
   assert.equal(lookup.complete,false);assert.equal(lookup.compact_view,undefined);assert.deepEqual(effects,[]);
   assert.deepEqual(authority.loadDurable(runId),before);assert.equal(authority.listRunIds().length,1);
   console.log("cancelled receipt",JSON.stringify({state:lookup.state,finished:lookup.execution_finished,followup:lookup.followup_required}));
   assert.equal(lookup.state,"CANCELLED");assert.equal(lookup.execution_finished,true);
   assert.equal(lookup.requested_result_complete,false);assert.equal(lookup.followup_required,true);
 }finally{await client.close().catch(()=>{});if(listening)await new Promise(resolve=>server.close(resolve));lock.close();fs.rmSync(root,{recursive:true,force:true});}
});
