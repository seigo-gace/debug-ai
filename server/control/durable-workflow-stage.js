"use strict";

const {contentHash,stableStringify,makeWorkflowData}=require("../../orchestrator/durable-contracts.js");
const {scrub}=require("../runtime-evidence.js");
const fs=require("node:fs"),path=require("node:path");
const {sourceTreeSnapshotId}=require("./repository-snapshot.js");
const {ROLE_CONTRACT_VERSION}=require("./role-contracts.js");
const {TOOL_CONTRACT_VERSION}=require("./durable-tool-effects.js");

const LOCAL_STAGE_MAX_AGE_MS=30*60*1000;
function localStageBinding({repo,repoSnapshotId,inputDigest,runtimeContextTokens=null,runtimeRouteBinding=null,workflowPolicy=null}={}){
  // The existing Git identity omits untracked files. Bind the existing source
  // tree hash as well, including test/package bytes; UNKNOWN disables reuse.
  let tree;try{tree=sourceTreeSnapshotId(repo,{requireGitMarker:false});}catch{return null;}
  const implementations=["../adapters/ai-core.js","../roles.js","../role-modules/index.js","../workflow.js","role-contracts.js","role-output-validator.js","invocation-compiler.js","skill-registry.js","skill-procedures.js","production-skill-procedures.js","run-observation-context.js","tool-loop.js","role-runtime-budgets.js","role-disposition.js","read-only-tool-runtime.js","read-only-tool-runtime-base.js","sandbox-verification.js","source-verifier.js","../adapters/public-github-source.js","work-graph-execution.js","../adapters/command-model-gate.js","../command-module/index.js","../command-module/work-graph.js","durable-workflow-stage.js"];
  return contentHash({repo_snapshot_id:repoSnapshotId,source_tree_id:tree,input_digest:inputDigest,role_contract:ROLE_CONTRACT_VERSION,tool_contract:TOOL_CONTRACT_VERSION,runtime_context_tokens:runtimeContextTokens,...(workflowPolicy?{workflow_policy:workflowPolicy}:{}),...(runtimeRouteBinding?{core_route_binding:runtimeRouteBinding}:{}),node:process.version,platform:process.platform,arch:process.arch,implementations:implementations.map(file=>contentHash(fs.readFileSync(path.join(__dirname,file),"utf8")))});
}
// Exact historical implementation fingerprints, from b70f97acb7c39ba80a109601e407cccd2a119c02.
// This is an explicit compatibility profile for recovering verified artifacts,
// not an alternate execution implementation or a permission to trust old results.
const LEGACY_GRAPH_V1_IMPLEMENTATIONS=Object.freeze(["08dc726205b8d3f370a5ce910bd80b9f00bbeab1d5382bef67ab51b522e27ba5","e9330b9c9ca7ba9f67b0cc2e7c672b082add88f83f15e7d1718970a7e367b325","b63b9a8f95cec9da44df6fb6e4d959a5d99bda16499100c4529add665dfd8741","b915bfe2db4f621e0ec8b63ce4bad9198157c14ce48083e63bdda46d272333f6","1a8cbe6301eb25c9bdaaf9e780bfabaf0fee77fa726d23ec6ecd99d04fe04c0b","5ed50b9d7eca382acd228fe29403d714c1c71c96458aca5e1aec4c4af2fb84ee","e1c716cf714e8545365f4325b56ce7107fc8eb878bc7c2d7f46ca59d20940641","ed3f5f6d1084faa7c3ce0f83d8d65ccaa2c6567979b123baf27ab49234c45436","74d14a86cf6802495c592a48032893f82c99de67656c6b397ea24eae4f2c07db","d22d65adfbd8357be0bb5e77ed1e6fca6e7fca1c480b88bb18aabe0245bda18c","c3b7ad7b430c7cd656ecaaa82cfac4eeddfab972a561994563a73afb89a01904","529f84f692ee9dde4353566efcf103abe607877b1beb5d242e5c27b7eea991ce","fa00df22367427e515da6848c4d16d9843955c696d69b56c75f9591cc6dd59b2","d6ca9d33d21c289603d2ffe9a44f7d932ab0515220572db09cff8b3af28fe0db","52bdf744c5c706d2333a9e63a8654c7e721555f31917b628ae448355b90ce346","8490853f4bee9910c7d16e7a54c535f48962f40ced2ccb84e0ceabff447943f1","4e571a68e26f9eb6d1b8ebbb120b47ebbf04745e1d74a0cad8cccebc82075973","475c6ee145fd3c256f0728d321aa84cb0d653053087a7de0797a2cf9d5d88519"]);
const ARTIFACT_VALIDATORS=Object.freeze(["../../orchestrator/patch-core.js","runtime-packets.js","sandbox-patch-candidate.js","sandbox-verification.js","sandbox-runtime.js","repository-snapshot.js","evidence-registry.js"]);
function graphArtifactBinding({repo,repoSnapshotId,inputDigest,route,workflowPolicy}={}){
  const tree=sourceTreeSnapshotId(repo,{requireGitMarker:false});
  return contentHash({schema:"debugai.graph-artifact-binding/v1",repo_snapshot_id:repoSnapshotId,source_tree_id:tree,input_digest:inputDigest,route:route??null,workflow_policy:workflowPolicy,node:process.version,platform:process.platform,arch:process.arch,validators:ARTIFACT_VALIDATORS.map(file=>contentHash(fs.readFileSync(path.join(__dirname,file),"utf8")))});
}
function legacyDevelopmentGraphBinding({repo,repoSnapshotId,inputDigest,route}={}){
  // Require the candidate/verification implementation itself to be identical
  // to the known historical one before allowing its proof to be requalified.
  const required={"sandbox-verification.js":"4e571a68e26f9eb6d1b8ebbb120b47ebbf04745e1d74a0cad8cccebc82075973","sandbox-runtime.js":"774f8c58068ec65e2fc38b6ebc84ed83950cd944d6c804a02250cd427b17891e","sandbox-patch-candidate.js":"49f0dbf0c97a257e685938030195382e8b16654bc51db8057ac6b03676f745b0","../../orchestrator/patch-core.js":"8f2c1504263d6d1114ff9d2036969e61718401a216083114b213c4bb430046fc","runtime-packets.js":"6e017ad4299f0e71264754e8f0ac07eaacce550f1046f0c61efe64a6b0ce6ab3"};
  if(Object.entries(required).some(([file,digest])=>contentHash(fs.readFileSync(path.join(__dirname,file),"utf8"))!==digest))return null;
  const tree=sourceTreeSnapshotId(repo,{requireGitMarker:false});
  const implementation=contentHash({repo_snapshot_id:repoSnapshotId,source_tree_id:tree,input_digest:inputDigest,role_contract:"debugai.role-contract/v2",tool_contract:"debugai.read-only-tool-runtime/v1",runtime_context_tokens:null,workflow_policy:"DEVELOPMENT_V1",node:process.version,platform:process.platform,arch:process.arch,implementations:LEGACY_GRAPH_V1_IMPLEMENTATIONS});
  return contentHash({input:inputDigest,revision:repoSnapshotId,route:route??null,implementation});
}
function reusableLocalStage(stage,binding,{now=Date.now()}={}){
  const p=stage?.payload;
  return Boolean(binding&&p?.reuse_binding===binding&&Number.isSafeInteger(p.saved_at)&&now>=p.saved_at&&now-p.saved_at<=LOCAL_STAGE_MAX_AGE_MS);
}

function safeId(value,label){const v=String(value||"");if(!/^[A-Za-z0-9_-]{1,200}$/.test(v))throw new Error(`${label}_INVALID`);return v;}
function stageKey(value){const key=String(value||"");if(!/^[a-z][a-z0-9_]{0,63}$/.test(key))throw new Error("DURABLE_STAGE_KEY_INVALID");return key;}
function workflowStagePath(runId,workflowDataId){return `durable/workflow-data/${safeId(runId,"RUN_ID")}/${safeId(workflowDataId,"WORKFLOW_DATA_ID")}.json`;}
function normalizeStagePayload(payload){const normalized=scrub(payload);if(!normalized||typeof normalized!=="object"||Array.isArray(normalized))throw new Error("DURABLE_STAGE_PAYLOAD_INVALID");return normalized;}
function makeDurableWorkflowStage({runId,key,payload}={}){
  const normalized=normalizeStagePayload(payload),name=stageKey(key);
  const record=makeWorkflowData({run_id:safeId(runId,"RUN_ID"),kind:"STAGE_RESULT",payload:normalized,refs:{stage:name}});
  return{record,path:workflowStagePath(runId,record.workflow_data_id),payload:normalized,key:name};
}
function loadDurableWorkflowStage({authority,recordPath,expectedKey}={}){
  if(!authority||typeof authority.readDurableRecord!=="function")throw new Error("DURABLE_RUN_AUTHORITY_REQUIRED");
  if(typeof recordPath!=="string"||!recordPath)throw new Error("DURABLE_STAGE_REF_REQUIRED");
  const record=authority.readDurableRecord(recordPath,{expectedSchema:"workflow-data/v1"});
  if(record.kind!=="STAGE_RESULT")throw new Error("DURABLE_STAGE_KIND_INVALID");
  if(expectedKey!==undefined&&record.refs?.stage!==stageKey(expectedKey))throw new Error("DURABLE_STAGE_KEY_MISMATCH");
  if(contentHash(record.payload)!==record.payload_digest)throw new Error("DURABLE_STAGE_DIGEST_MISMATCH");
  return{record,payload:normalizeStagePayload(record.payload),key:record.refs?.stage||null};
}

// Structured read-only role input must have the same identity after a durable
// JSON round trip. Preserve any exact historical key; never rebind a legacy
// checkpoint or prefer one of two ambiguous stored records.
function resolveStructuredRoleCheckpoint(input,loadCheckpoint){
  const raw={...input};
  let normalized=raw.user;
  try{const p=JSON.parse(raw.user);if(p&&typeof p==="object"&&!Array.isArray(p))normalized=stableStringify(p);}catch{}
  const bind=user=>{const binding=contentHash({...raw,user});const key="role_limit_"+binding.slice(0,40);const checkpoint=loadCheckpoint(key);
    if(checkpoint&&checkpoint.payload?.binding!==binding)throw new Error("ROLE_CHECKPOINT_INPUT_BINDING_MISMATCH");
    return {user,binding,key,checkpoint};};
  const canonical=bind(normalized);
  if(normalized===raw.user)return canonical;
  const legacy=bind(raw.user);
  if(canonical.checkpoint&&legacy.checkpoint)throw new Error("ROLE_CHECKPOINT_BINDING_AMBIGUOUS");
  return legacy.checkpoint?legacy:canonical;
}

// A pinned review may have been rebound on a previous recovery attempt.
// Preserve the admitted DISPATCHED effect and never promote it to RESULT.
// The caller has authenticated the original immutable stage and current Run.
function requalifyPinnedGraphReview(original,current,binding){
  if(!original||!current||original.status!=="DISPATCHED"||current.status!=="DISPATCHED"||
     original.observation!=null||current.observation!=null||
     !/^[a-f0-9]{64}$/.test(original.binding||"")||
     !/^[a-f0-9]{64}$/.test(current.binding||"")||
     !/^[a-f0-9]{64}$/.test(binding||""))return null;
  const {binding:originalBinding,...originalEffect}=original;
  const {binding:currentBinding,...currentEffect}=current;
  return contentHash(originalEffect)===contentHash(currentEffect)?{...current,binding}:null;
}

// Re-arm only a previously admitted graph whose immutable effects have not
// changed. Artifact bindings must already be valid under the current policy.
function assertPinnedGraphBindingRecovery(graph,pin,original,current){
  const deny=()=>{throw Error("GRAPH_REVIEW_RECOVERY_EVIDENCE_DENIED");};
  if(!Array.isArray(graph)||!pin||!original||!current)deny();
  for(const task of graph){
    const a=original.get(task.task_id),b=current.get(task.task_id);
    if(task.task_id===pin.review_task&&task.kind==="review"&&task.role==="local_reviewer"){
      if(!requalifyPinnedGraphReview(a,b,b?.binding))deny();
    }else{
      if(!["candidate","verification"].includes(task.kind)||a?.status!=="RESULT"||b?.status!=="RESULT"||!a.observation||!b.observation)deny();
      const {binding:ab,...ae}=a,{binding:bb,...be}=b;
      const deps=task.depends_on.map(id=>current.get(id));
      if(deps.some(d=>d?.status!=="RESULT")||contentHash(ae)!==contentHash(be)||
         bb!==contentHash({artifactBinding:pin.artifact_binding,task,dependencies:deps.map(d=>contentHash(d.observation))}))deny();
    }
  }
}
// A second graph restore may only resume the exact already admitted review
// work item. The normal continuation module still validates its input binding
// and result/progress before any further step.
function pinnedGraphReviewWorkItem(authority,runId,manifest,pin){
  if(!pin||!/^role_limit_[a-f0-9]{40}$/.test(pin.stage_index||"")||manifest.workflow_input_refs?.[pin.stage_index]!==pin.checkpoint_ref)return null;
  const key=JSON.stringify([runId,"local_reviewer",pin.stage_index]);
  const index="role_work_item_"+require("node:crypto").createHash("sha256").update(key).digest("hex");
  const ref=manifest.workflow_input_refs?.[index];if(!ref)return null;
  const state=authority.readDurableRecord(ref);
  if(state?.schema!=="role-work-item-continuation/v1"||state.key!==key||!["CONTINUE","COMPLETE"].includes(state.status)||
     !/^[a-f0-9]{64}$/.test(state.input_binding||"")||!Number.isSafeInteger(state.revision)||!Number.isSafeInteger(state.steps)||state.steps<1||state.revision<state.steps||
     !state.progress||typeof state.progress!=="object"||Array.isArray(state.progress))return null;
  return state;
}
// A corrected claim validator can re-arm only the unfinished, already
// admitted review. This is not a new candidate, test or application effect.
function graphReviewClaimRecoveryPin(authority,runId,manifest,pin,failure){
  const refs=manifest.workflow_input_refs||{},policy=manifest.policy_refs||{},previous=policy.graph_review_binding_recovery;
  if(!previous||previous.pin_digest!==contentHash(pin)||previous.failure_ref!==refs.graph_review_binding_recovery_failure||
     policy.graph_review_claim_recovery||!failure||failure.path!==refs.last_execution_failure||
     failure.path===previous.failure_ref||failure.payload?.code!=="ROLE_CLAIM_EVIDENCE_INVALID"||
     failure.payload.claim_validation?.role!=="local_reviewer")return null;
  const reasons=failure.payload.claim_validation.reasons;
  if(!Array.isArray(reasons)||!reasons.length||reasons.some(r=>! /^(?:INFERENCE|FACT)_EVIDENCE_REQUIRED:[0-9]+$/.test(r)))return null;
  const item=pinnedGraphReviewWorkItem(authority,runId,manifest,pin);
  if(item?.status!=="CONTINUE")return null;
  return {pin_digest:contentHash(pin),failure_ref:failure.path,item_digest:contentHash(item),item_revision:item.revision};
}
// Execution and observation must resolve the same admitted revision from one manifest.
function loadEffectiveGraphRevision({authority,runId,inputRecord,manifest}){
  const ref=manifest.workflow_input_refs?.graph_plan_revision;
  if(!ref)return null;
  const original=inputRecord.payload.command_plan;
  const fail=()=>{throw Error("GRAPH_PLAN_REVISION_BINDING_MISMATCH");};
  const same=(a,b)=>contentHash(a)===contentHash(b);
  const read=(path)=>{
    const stage=loadDurableWorkflowStage({authority,recordPath:path,expectedKey:"graph_plan_revision"}),p=stage.payload;
    if(stage.record.run_id!==runId||path!==workflowStagePath(runId,stage.record.workflow_data_id)||
       !["DEVELOPMENT_V1","READ_ONLY_V1"].includes(original?.graph_execution)||p.input_digest!==inputRecord.payload_digest||
       p.repository_revision!==manifest.snapshot_refs?.repository_snapshot_id||
       !Number.isSafeInteger(p.ordinal)||p.ordinal<1||!Array.isArray(p.retired)||!p.context_refs||typeof p.context_refs!=="object"||Array.isArray(p.context_refs)||!Array.isArray(p.candidate?.model_selection?.work_graph))fail();
    return {...stage,path};
  };
  // Reuse the actual admission predicate on each saved revision. A valid
  // digest alone cannot qualify an older, weaker graph. Never re-run a
  // planner or rewrite old records. Historical dispatch-at-admission facts
  // not carried by this receipt remain checked by the existing effect owner.
  const latest=read(ref),chain=[latest],seen=new Set([ref]);
  let cursor=latest;
  while(cursor.payload.ordinal>1){
    const priorRef=cursor.payload.prior_plan_ref;
    if(typeof priorRef!=="string"||seen.has(priorRef))fail();
    const prior=read(priorRef);
    if(prior.payload.ordinal!==cursor.payload.ordinal-1)fail();
    seen.add(priorRef);chain.push(prior);cursor=prior;
  }
  if(cursor.payload.prior_plan_ref!==null)fail();
  const {validateDevelopmentGraphRevision}=require("../command-module/work-graph.js");
  const {graphDispatchPolicy}=require("./work-graph-execution.js");
  const retiredPreviously=[];let previous=original.candidate;
  for(const node of chain.reverse()){
    const p=node.payload,old=previous?.model_selection?.work_graph;
    if(!Array.isArray(old)||p.retired.length<=retiredPreviously.length||!same(p.retired.slice(0,retiredPreviously.length),retiredPreviously))fail();
    const added=p.retired.slice(retiredPreviously.length),ids=added.map(x=>x?.task?.task_id);
    const reserved=retiredPreviously.map(x=>x.task.task_id);
    if(new Set([...reserved,...ids]).size!==reserved.length+ids.length||
       !validateDevelopmentGraphRevision({previous,next:p.candidate,request:inputRecord.payload.raw_request,retirableIds:ids,reservedIds:reserved}))fail();
    const {researchQualified}=graphDispatchPolicy({...original,candidate:previous},inputRecord.payload.raw_request);
    for(const item of added){
      const task=old.find(t=>t.task_id===item?.task?.task_id);
      if(!task||!["code_scout","researcher"].includes(task.role)||!same(task,item.task)||typeof item.ref!=="string"||p.retired.filter(x=>x.ref===item.ref).length!==1)fail();
      const stage=loadDurableWorkflowStage({authority,recordPath:item.ref,expectedKey:"graph_task_"+contentHash(task.task_id).slice(0,32)});
      if(stage.record.run_id!==runId||item.ref!==workflowStagePath(runId,stage.record.workflow_data_id)||
         !(stage.payload.status==="RESULT"&&stage.payload.observation&&!researchQualified(task,stage.payload.observation)||stage.payload.status==="FAILED"&&typeof stage.payload.code==="string"))fail();
    }
    const taskIds=new Set(p.candidate.model_selection.work_graph.map(t=>t.task_id)),refs=new Set(p.retired.map(x=>x.ref));
    if(Object.entries(p.context_refs).some(([id,list])=>!taskIds.has(id)||!Array.isArray(list)||!list.length||new Set(list).size!==list.length||list.some(x=>!refs.has(x))))fail();
    retiredPreviously.push(...added);previous=p.candidate;
  }
  return latest;
}
// A single admitted view, projected from the existing immutable input and revision.
function effectiveGraphView({authority,runId,inputRecord,manifest}){
  const original=inputRecord.payload.command_plan,revision=loadEffectiveGraphRevision({authority,runId,inputRecord,manifest});
  const plan=revision?{...original,candidate:revision.payload.candidate,resolved_roles:revision.payload.candidate.model_selection.roles}:original;
  const selection=plan?.candidate?.model_selection;
  const goal=selection?{original_request:inputRecord.payload.raw_request,plan_digest:contentHash(plan.candidate),repository_revision:manifest.snapshot_refs?.repository_snapshot_id??null,acceptance_catalog:selection.acceptance_catalog??null}:null;
  return {plan,revision,goal};
}
// Field authority is read from the same immutable task binding by both
// execution and observation. The model cannot promote a directive.
function loadBoundFieldDirective({authority,runId,manifest,task,inputDigest,revision}){
  const key="field_task_"+contentHash(task.task_id).slice(0,32),ref=manifest.workflow_input_refs?.[key];
  if(!ref)return null;
  const stage=loadDurableWorkflowStage({authority,recordPath:ref,expectedKey:key}),d=stage.payload;
  if(stage.record.run_id!==runId||ref!==workflowStagePath(runId,stage.record.workflow_data_id)||d.schema!=="debugai.field-directive/v1"||d.source!=="PERSONAL_LOOPBACK"||d.original_input_digest!==inputDigest||d.repository_revision!==revision||d.task_hash!==contentHash(task)||d.directive?.task_id!==task.task_id||d.directive_hash!==contentHash(d.directive))throw Object.assign(Error("FIELD_DIRECTIVE_BINDING_MISMATCH"),{code:"FIELD_DIRECTIVE_BINDING_MISMATCH"});
  return {...stage,path:ref};
}
module.exports={loadBoundFieldDirective,effectiveGraphView,loadEffectiveGraphRevision,graphReviewClaimRecoveryPin,pinnedGraphReviewWorkItem,assertPinnedGraphBindingRecovery,requalifyPinnedGraphReview,resolveStructuredRoleCheckpoint,workflowStagePath,normalizeStagePayload,makeDurableWorkflowStage,loadDurableWorkflowStage,LOCAL_STAGE_MAX_AGE_MS,localStageBinding,reusableLocalStage,graphArtifactBinding,legacyDevelopmentGraphBinding};
