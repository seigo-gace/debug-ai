"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {makeDurableAnalysisInput,loadDurableAnalysisInput}=require("../control/durable-workflow-input.js");
const {makeDurableWorkflowStage,loadDurableWorkflowStage}=require("../control/durable-workflow-stage.js");

function authorityFor(record){return{readDurableRecord(_path,{expectedSchema}={}){assert.equal(record.schema,expectedSchema);return structuredClone(record);}};}

test("durable workflow input is redacted, integrity-bound, and restorable",()=>{
  const made=makeDurableAnalysisInput({runId:"run_fixture",rawRequest:"inspect",failure:{message:"boom",authorization:"Bearer secret"},localEvidence:[{observation:"safe"}]});
  assert.equal(made.payload.failure.authorization,"[REDACTED]");
  const loaded=loadDurableAnalysisInput({authority:authorityFor(made.record),recordPath:made.path});
  assert.deepEqual(loaded.payload,made.payload);
  const corrupt=structuredClone(made.record);corrupt.payload.raw_request="changed";
  assert.throws(()=>loadDurableAnalysisInput({authority:authorityFor(corrupt),recordPath:made.path}),/DURABLE_ANALYSIS_INPUT_DIGEST_MISMATCH/);
});

test("durable workflow stage restores only the expected integrity-bound stage",()=>{
  const made=makeDurableWorkflowStage({runId:"run_fixture",key:"research_context",payload:{value:42,token:"secret"}});
  assert.equal(made.payload.token,"[REDACTED]");
  assert.deepEqual(loadDurableWorkflowStage({authority:authorityFor(made.record),recordPath:made.path,expectedKey:"research_context"}).payload,made.payload);
  assert.throws(()=>loadDurableWorkflowStage({authority:authorityFor(made.record),recordPath:made.path,expectedKey:"diagnosis"}),/DURABLE_STAGE_KEY_MISMATCH/);
  const corrupt=structuredClone(made.record);corrupt.payload.value=43;
  assert.throws(()=>loadDurableWorkflowStage({authority:authorityFor(corrupt),recordPath:made.path,expectedKey:"research_context"}),/DURABLE_STAGE_DIGEST_MISMATCH/);
});

test("Qwen Coder execution profile persists in the immutable analysis input without altering the legacy shape",()=>{
  const {executionModelForRole,ROLES}=require("../roles.js");
  const legacy=makeDurableAnalysisInput({runId:"run_legacy",rawRequest:"inspect"});
  assert.equal(Object.hasOwn(legacy.payload,"execution_profile"),false);
  for(const role of Object.keys(ROLES))assert.equal(executionModelForRole(role),"legacy");
  const made=makeDurableAnalysisInput({runId:"run_new",rawRequest:"inspect",executionProfile:"QWEN_CODER"});
  const restored=loadDurableAnalysisInput({authority:authorityFor(made.record),recordPath:made.path});
  assert.equal(restored.payload.execution_profile,"QWEN_CODER");
  assert.deepEqual(Object.fromEntries(Object.keys(ROLES).map(role=>[role,executionModelForRole(role,restored.payload.execution_profile)])),{
    code_scout:"coder",causal_scout:"qwen35",researcher:"qwen35",diagnoser:"qwen35",patch_engineer:"coder",local_reviewer:"qwen35"
  });
  assert.throws(()=>makeDurableAnalysisInput({runId:"run_invalid",executionProfile:"deepseek"}),/ROLE_EXECUTION_PROFILE_INVALID/);
  const corrupt=structuredClone(made.record);delete corrupt.payload.execution_profile;
  assert.throws(()=>loadDurableAnalysisInput({authority:authorityFor(corrupt),recordPath:made.path}),/DURABLE_ANALYSIS_INPUT_DIGEST_MISMATCH/);
});

test("execution route pin persists, rejects changed and missing bindings, preserves legacy",()=>{
  const {assertExecutionRouteBinding}=require("../control/durable-workflow-input.js");
  const pin="a".repeat(64);
  const made=makeDurableAnalysisInput({runId:"route-pin",rawRequest:"inspect",executionProfile:"QWEN_CODER",executionRouteBinding:pin});
  const restored=loadDurableAnalysisInput({authority:authorityFor(made.record),recordPath:made.path});
  assert.equal(restored.payload.execution_route_binding,pin);
  assert.equal(assertExecutionRouteBinding(restored.payload,pin),pin);
  assert.throws(()=>assertExecutionRouteBinding(restored.payload,"b".repeat(64)),/ROLE_EXECUTION_ROUTE_MISMATCH/);
  assert.throws(()=>assertExecutionRouteBinding({execution_profile:"QWEN_CODER"},pin),/ROLE_EXECUTION_ROUTE_UNPINNED/);
  assert.equal(assertExecutionRouteBinding({},null),null);
  assert.throws(()=>makeDurableAnalysisInput({runId:"invalid",executionRouteBinding:pin}),/ROLE_EXECUTION_ROUTE_BINDING_INVALID/);
  assert.throws(()=>makeDurableAnalysisInput({runId:"invalid",executionProfile:"QWEN_CODER",executionRouteBinding:"not-a-hash"}),/ROLE_EXECUTION_ROUTE_BINDING_INVALID/);
  const corrupt=structuredClone(made.record);corrupt.payload.execution_route_binding="b".repeat(64);
  assert.throws(()=>loadDurableAnalysisInput({authority:authorityFor(corrupt),recordPath:made.path}),/DURABLE_ANALYSIS_INPUT_DIGEST_MISMATCH/);
});

test("read-only research selection is canonical, durable, and cannot authorize a mutating role",()=>{
  const {normalizeAnalysisInput,makeDurableAnalysisInput,loadDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const crypto=require("node:crypto"),opts={rawRequest:"inspect",executionProfile:"QWEN_CODER",executionRouteBinding:"a".repeat(64),chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()}};
  const made=makeDurableAnalysisInput({...opts,runId:"read-only",researchRoles:["researcher","code_scout"]});
  const loaded=loadDurableAnalysisInput({authority:{readDurableRecord:()=>made.record},recordPath:made.path});
  assert.deepEqual(loaded.payload.research_roles,["code_scout","researcher"]);
  const all=makeDurableAnalysisInput({...opts,runId:"read-only-all",researchRoles:["researcher","causal_scout","code_scout"]});
  assert.deepEqual(loadDurableAnalysisInput({authority:{readDurableRecord:()=>all.record},recordPath:all.path}).payload.research_roles,["code_scout","causal_scout","researcher"]);
  for(const roles of [[],["patch_engineer"],["researcher","researcher"],["diagnoser"],["causal_scout","local_reviewer"],["causal_scout","patch_engineer"]])assert.throws(()=>normalizeAnalysisInput({...opts,researchRoles:roles}),/READ_ONLY_ROLE_SELECTION_INVALID/);
  assert.throws(()=>normalizeAnalysisInput({...opts,researchRoles:["researcher"],chatOrigin:null}),/READ_ONLY_ROLE_SELECTION_NOT_ADMITTED/);
  assert.throws(()=>normalizeAnalysisInput({...opts,researchRoles:["researcher"],failure:{message:"failure"}}),/READ_ONLY_ROLE_SELECTION_NOT_ADMITTED/);
});

 test("development profile pins Coder development and Qwen research/review without rewriting historical identity",()=>{
  const {executionRouteBindingForProfile,assertExecutionRouteBinding,makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const {executionModelForRole,ROLES}=require("../roles.js");
  const base="b".repeat(64),p="CODER_DEVELOPMENT",pin=executionRouteBindingForProfile(p,base);
  assert.equal(executionRouteBindingForProfile("QWEN_CODER",base),base);assert.notEqual(pin,base);
  assert.deepEqual(Object.fromEntries(Object.keys(ROLES).map(role=>[role,executionModelForRole(role,p)])),{code_scout:"coder",causal_scout:"coder",researcher:"qwen35",diagnoser:"coder",patch_engineer:"coder",local_reviewer:"qwen35"});
  const {payload}=makeDurableAnalysisInput({runId:"run_coder_development",rawRequest:"repair",executionProfile:p,executionRouteBinding:pin});
  assert.equal(assertExecutionRouteBinding(payload,base),pin);assert.throws(()=>assertExecutionRouteBinding(payload,"c".repeat(64)),/ROLE_EXECUTION_ROUTE_MISMATCH/);
  assert.throws(()=>assertExecutionRouteBinding({...payload,execution_profile:"QWEN_CODER"},base),/ROLE_EXECUTION_ROUTE_MISMATCH/);
 });

test("explicit Coder qualification routes every existing role to Coder and binds that route independently",()=>{
  const {executionModelForRole,ROLES}=require("../roles.js");
  const {executionRouteBindingForProfile,assertExecutionRouteBinding}=require("../control/durable-workflow-input.js");
  const base="d".repeat(64),profile="CODER_ROLE_QUALIFICATION";
  const pin=executionRouteBindingForProfile(profile,base);
  assert.notEqual(pin,base);
  assert.notEqual(pin,executionRouteBindingForProfile("CODER_DEVELOPMENT",base));
  for(const role of Object.keys(ROLES))assert.equal(executionModelForRole(role,profile),"coder");
  const made=makeDurableAnalysisInput({runId:"coder-role-qualification",rawRequest:"qualify existing role",executionProfile:profile,executionRouteBinding:pin});
  const restored=loadDurableAnalysisInput({authority:authorityFor(made.record),recordPath:made.path});
  assert.equal(assertExecutionRouteBinding(restored.payload,base),pin);
  assert.throws(()=>assertExecutionRouteBinding({...restored.payload,execution_profile:"QWEN_CODER"},base),/ROLE_EXECUTION_ROUTE_MISMATCH/);
  assert.equal(executionModelForRole("researcher","QWEN_CODER"),"qwen35");
  assert.equal(executionModelForRole("local_reviewer","CODER_DEVELOPMENT"),"qwen35");
  assert.equal(executionRouteBindingForProfile("QWEN_CODER",base),base);
});


test("read-only role checkpoint identity survives JSON key-order round trips without losing literal content",()=>{
 const {resolveStructuredRoleCheckpoint:resolve}=require("../control/durable-workflow-stage.js");
 const input={role:"code_scout",system:"inspect",user:'{"task":"keep  spaces","evidence":[{"z":2,"a":"source"}]}',route:{executionModel:"mimo9b"},baseEvidenceIds:["id"]};
 const a=resolve(input,()=>null),b=resolve({...input,user:'{"evidence":[{"a":"source","z":2}],"task":"keep  spaces"}'},()=>null);
 assert.equal(a.key,b.key);assert.equal(a.binding,b.binding);assert.equal(a.user,b.user);assert.deepEqual(JSON.parse(a.user),JSON.parse(input.user));
 assert.notEqual(resolve({...input,user:'{"task":"changed"}'},()=>null).key,a.key);
 assert.notEqual(resolve({...input,route:{executionModel:"qwen38"}},()=>null).key,a.key);
});

test("exact legacy read-only role binding is preserved and ambiguous or mismatched records fail closed",()=>{
 const {resolveStructuredRoleCheckpoint:resolve}=require("../control/durable-workflow-stage.js");
 const {contentHash}=require("../../orchestrator/durable-contracts.js");
 const input={role:"researcher",system:"inspect",user:'{"task":"original","evidence":[]}',route:{executionModel:"qwen38"}};
 const legacyBinding=contentHash(input),legacyKey="role_limit_"+legacyBinding.slice(0,40),old={payload:{binding:legacyBinding},path:"old"};
 const fresh=resolve(input,()=>null);assert.notEqual(fresh.key,legacyKey);
 const saved=resolve(input,k=>k===legacyKey?old:null);assert.equal(saved.user,input.user);assert.equal(saved.key,legacyKey);assert.equal(saved.checkpoint,old);
 assert.throws(()=>resolve(input,k=>k===legacyKey?old:k===fresh.key?{payload:{binding:fresh.binding},path:"new"}:null),/ROLE_CHECKPOINT_BINDING_AMBIGUOUS/);
 assert.throws(()=>resolve(input,k=>k===legacyKey?{payload:{binding:"changed"}}:null),/ROLE_CHECKPOINT_INPUT_BINDING_MISMATCH/);
});

test("already admitted pinned review may rebind after restart but never alter its effect",()=>{
 const {requalifyPinnedGraphReview}=require("../control/durable-workflow-stage.js");
 const original={status:"DISPATCHED",binding:"a".repeat(64)};
 const current={...original,binding:"b".repeat(64)},next="c".repeat(64);
 assert.deepEqual(requalifyPinnedGraphReview(original,current,next),{status:"DISPATCHED",binding:next});
 assert.deepEqual(current,{status:"DISPATCHED",binding:"b".repeat(64)});
 for(const bad of [{...current,status:"RESULT",observation:{verdict:"PASS"}},{...current,code:"DIFFERENT_EFFECT"},{...current,observation:{}},{...current,binding:"invalid"}])
  assert.equal(requalifyPinnedGraphReview(original,bad,next),null);
});

test("pinned binding-only recovery preserves completed effects and refuses changed artifacts",()=>{
 const {assertPinnedGraphBindingRecovery}=require("../control/durable-workflow-stage.js");
 const {contentHash}=require("../../orchestrator/durable-contracts.js");
 const graph=[{task_id:"candidate",kind:"candidate",depends_on:[]},{task_id:"verification",kind:"verification",depends_on:["candidate"]},{task_id:"review",kind:"review",role:"local_reviewer",depends_on:["verification"]}];
 const pin={review_task:"review",artifact_binding:"a".repeat(64)};
 const original=new Map([["candidate",{status:"RESULT",binding:"b".repeat(64),observation:{result:{candidate_id:"c"}}}],["verification",{status:"RESULT",binding:"c".repeat(64),observation:{result:{status:"PASS"}}}],["review",{status:"DISPATCHED",binding:"d".repeat(64)}]]);
 const current=new Map();
 for(const task of graph){const v=original.get(task.task_id);current.set(task.task_id,{...v,binding:task.kind==="review"?"e".repeat(64):contentHash({artifactBinding:pin.artifact_binding,task,dependencies:task.depends_on.map(id=>contentHash(current.get(id).observation))})});}
 assert.doesNotThrow(()=>assertPinnedGraphBindingRecovery(graph,pin,original,current));
 for(const [id,change] of [["candidate",{observation:{result:{candidate_id:"other"}}}],["verification",{binding:"f".repeat(64)}],["review",{status:"RESULT"}]]){
  const bad=new Map(current);bad.set(id,{...bad.get(id),...change});
  assert.throws(()=>assertPinnedGraphBindingRecovery(graph,pin,original,bad),/GRAPH_REVIEW_RECOVERY_EVIDENCE_DENIED/);
 }
});

test("second graph recovery requires the existing pinned local-review work item",()=>{
 const {pinnedGraphReviewWorkItem}=require("../control/durable-workflow-stage.js"),{createHash}=require("node:crypto");
 const runId="run_saved",pin={stage_index:"role_limit_"+"a".repeat(40),checkpoint_ref:"checkpoint"};
 const key=JSON.stringify([runId,"local_reviewer",pin.stage_index]),index="role_work_item_"+createHash("sha256").update(key).digest("hex");
 const manifest={workflow_input_refs:{[pin.stage_index]:pin.checkpoint_ref,[index]:"item"}},state={schema:"role-work-item-continuation/v1",key,input_binding:"b".repeat(64),status:"CONTINUE",revision:2,steps:2,progress:{completed_claims:[{}]}};
 const authority={readDurableRecord:ref=>{assert.equal(ref,"item");return state;}};
 assert.equal(pinnedGraphReviewWorkItem(authority,runId,manifest,pin),state);
 assert.equal(pinnedGraphReviewWorkItem(authority,runId,{workflow_input_refs:{[pin.stage_index]:"wrong",[index]:"item"}},pin),null);
 assert.equal(pinnedGraphReviewWorkItem(authority,runId,{workflow_input_refs:{[pin.stage_index]:"checkpoint"}},pin),null);
 state.status="BLOCKED";assert.equal(pinnedGraphReviewWorkItem(authority,runId,manifest,pin),null);
 state.status="CONTINUE";state.key="wrong";assert.equal(pinnedGraphReviewWorkItem(authority,runId,manifest,pin),null);
});

test("graph review claim correction is bound to the exact unfinished work item and prior recovery",()=>{
 const {graphReviewClaimRecoveryPin}=require("../control/durable-workflow-stage.js"),{contentHash}=require("../../orchestrator/durable-contracts.js"),{createHash}=require("node:crypto");
 const runId="run_saved",pin={stage_index:"role_limit_"+"a".repeat(40),checkpoint_ref:"checkpoint"};
 const key=JSON.stringify([runId,"local_reviewer",pin.stage_index]),index="role_work_item_"+createHash("sha256").update(key).digest("hex");
 const manifest={workflow_input_refs:{[pin.stage_index]:pin.checkpoint_ref,[index]:"item",graph_review_binding_recovery_failure:"old",last_execution_failure:"new"},policy_refs:{graph_review_binding_recovery:{pin_digest:contentHash(pin),failure_ref:"old"}}};
 const item={schema:"role-work-item-continuation/v1",key,input_binding:"b".repeat(64),status:"CONTINUE",revision:4,steps:4,progress:{completed_claims:[{}]}};
 const authority={readDurableRecord:ref=>{assert.equal(ref,"item");return item;}};
 const failure={path:"new",payload:{code:"ROLE_CLAIM_EVIDENCE_INVALID",claim_validation:{role:"local_reviewer",reasons:["INFERENCE_EVIDENCE_REQUIRED:4"]}}};
 const admitted=graphReviewClaimRecoveryPin(authority,runId,manifest,pin,failure);assert.equal(admitted.item_revision,4);assert.equal(admitted.item_digest,contentHash(item));
 assert.equal(graphReviewClaimRecoveryPin(authority,runId,manifest,pin,{...failure,path:"old"}),null);
 assert.equal(graphReviewClaimRecoveryPin(authority,runId,manifest,pin,{...failure,payload:{...failure.payload,claim_validation:{role:"code_scout",reasons:["INFERENCE_EVIDENCE_REQUIRED:4"]}}}),null);
 assert.equal(graphReviewClaimRecoveryPin(authority,runId,manifest,pin,{...failure,payload:{...failure.payload,claim_validation:{role:"local_reviewer",reasons:["OTHER"]}}}),null);
 item.status="COMPLETE";assert.equal(graphReviewClaimRecoveryPin(authority,runId,manifest,pin,failure),null);item.status="CONTINUE";
 manifest.policy_refs.graph_review_claim_recovery=admitted;assert.equal(graphReviewClaimRecoveryPin(authority,runId,manifest,pin,failure),null);
});
