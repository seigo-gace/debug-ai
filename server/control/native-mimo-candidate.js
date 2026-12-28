"use strict";
// Thin candidate-only bridge: the existing AI Core public harness remains
// the one native agent loop. The caller supplies an already admitted, exact
// receipt and Git patch. No model dispatch, approval, source write, or new
// state authority is owned here.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createHash}=require("node:crypto");
const {execFileSync}=require("node:child_process");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {assertPatchPacket,assertPatchRequirements}=require("./runtime-packets.js");
const {repositorySnapshotId}=require("./repository-snapshot.js");
const {blockedReadPath}=require("./read-only-tool-runtime.js");
const {assertAbsentPatchPath}=require("../../orchestrator/patch-core.js");
const {isolatedOperations}=require("./sandbox-patch-candidate.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");
const SCHEMA="debugai.native-mimo-candidate-binding/v1",RECEIPT_SCHEMA="ai-core.mimo-harness-receipt/v1";
const PYDANTIC_ASSET=Object.freeze({name:"pydantic-ai-harness",revision:"1.0.0",wheel_sha256:"0d72357f0fb3be306de58aca3c9fd45720672e862366142f7944efc8e50c4136"});
const MIMO_REVISION="c3df8469f250b15e7906487a6d52be4c1827a509";
const MAX_RECEIPT=8*1024*1024,MAX_PATCH=2*1024*1024,MAX_SOURCE=2*1024*1024,MAX_TOTAL_SOURCE=16*1024*1024;
const digest=value=>createHash("sha256").update(value).digest("hex");
const isHash=value=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
const fail=code=>{throw Object.assign(Error(code),{code});};
function cleanGitRevision(repo){
  try{
    const env={...process.env,GIT_OPTIONAL_LOCKS:"0"};
    // Only read the admitted repository; native harness requires a clean HEAD.
    const revision=execFileSync("git",["-C",repo,"rev-parse","HEAD"],{encoding:"utf8",env,timeout:10000,stdio:["ignore","pipe","pipe"]}).trim();
    const status=execFileSync("git",["-C",repo,"status","--porcelain=v1", "--untracked-files=all"],{encoding:"utf8",env,timeout:10000,stdio:["ignore","pipe","pipe"]});
    if(!/^[a-f0-9]{40}$/.test(revision)||status.trim())fail("NATIVE_MIMO_SOURCE_NOT_CLEAN");
    return revision;
  }catch(error){if(error?.code==="NATIVE_MIMO_SOURCE_NOT_CLEAN")throw error;fail("NATIVE_MIMO_SOURCE_GIT_UNAVAILABLE");}
}
function safePath(rel){
  // Preserve exact repository-relative path bytes; no normalization aliases.
  if(typeof rel!=="string"||!rel||rel.includes("\\")||/[\x00-\x1f\x7f]/.test(rel)||path.posix.isAbsolute(rel)||rel.includes(":")||rel.split("/").some(x=>!x||x==="."||x==="..")||blockedReadPath(rel))fail("NATIVE_MIMO_PATH_NOT_ADMITTED");
  return rel;
}
function makeNativeMiMoCandidateBinding({runId,workId,attempt=1,graphBinding,packet,repo,nativeTask,ownerRouteBinding,publicAsset=null,repairBase=null}){
  assertPatchPacket(packet);
  if(publicAsset!==null&&contentHash(publicAsset)!==contentHash(PYDANTIC_ASSET))fail("NATIVE_HARNESS_ASSET_NOT_ADMITTED");
  if(packet.schema!=="debugai.patch-packet/v2"||packet.payload.run_id!==runId||typeof workId!=="string"||!workId.trim()||!Number.isSafeInteger(attempt)||attempt<1||
    !isHash(graphBinding)||!isHash(ownerRouteBinding)||typeof nativeTask!=="string"||!nativeTask.trim()||!Array.isArray(packet.payload.paths)||!packet.payload.paths.length)fail("NATIVE_MIMO_BINDING_INVALID");
  assertPatchRequirements(packet,{repositoryRevision:repositorySnapshotId(repo)});
  const selected=packet.payload.paths.map(safePath);
  if(new Set(selected).size!==selected.length)fail("NATIVE_MIMO_PATH_NOT_ADMITTED");
  if(repairBase!==null&&(!publicAsset||attempt<2||typeof repairBase!=="object"||Array.isArray(repairBase)||Object.keys(repairBase).sort().join(",")!=="candidate_hash,candidate_id"||!isHash(repairBase.candidate_hash)||repairBase.candidate_id!=="patch_"+repairBase.candidate_hash.slice(0,24)||workId!=="repair:"+repairBase.candidate_id))fail("NATIVE_MIMO_REPAIR_BASE_MISMATCH");
  const body={schema:SCHEMA,run_id:runId,work_id:workId,attempt,graph_binding:graphBinding,packet_digest:packet.packet_digest,owner_route_binding:ownerRouteBinding,
    repository_revision:packet.payload.repository_revision,source_revision:cleanGitRevision(repo),model:PERSONAL_MODEL_IDS.mimo9b,native_task_sha256:digest(nativeTask),selected_paths:selected,...(publicAsset?{public_asset:PYDANTIC_ASSET}:{}),...(repairBase?{repair_base:{candidate_id:repairBase.candidate_id,candidate_hash:repairBase.candidate_hash}}:{})};
  return Object.freeze({...body,binding_digest:contentHash(body)});
}
function checkBinding({binding,packet,repo,nativeTask}){
  if(!binding||typeof binding!=="object")fail("NATIVE_MIMO_BINDING_INVALID");
  const expected=makeNativeMiMoCandidateBinding({runId:binding.run_id,workId:binding.work_id,attempt:binding.attempt,graphBinding:binding.graph_binding,packet,repo,nativeTask,ownerRouteBinding:binding.owner_route_binding,publicAsset:binding.public_asset??null,repairBase:binding.repair_base??null});
  if(contentHash(expected)!==contentHash(binding))fail("NATIVE_MIMO_BINDING_MISMATCH");
}
function decodeUtf8(bytes,limit,code){
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>limit||bytes.includes(0))fail(code);
  try{return new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{fail(code);}
}
function verifiedNativeReceipt(envelope,binding,nativeTask){
  if(!envelope||envelope.binding_digest!==binding.binding_digest||!isHash(envelope.receipt_sha256)||!isHash(envelope.patch_sha256)||
    !Buffer.isBuffer(envelope.receipt_bytes)||!Buffer.isBuffer(envelope.patch_bytes)||envelope.receipt_bytes.length>MAX_RECEIPT||envelope.patch_bytes.length>MAX_PATCH||
    digest(envelope.receipt_bytes)!==envelope.receipt_sha256||digest(envelope.patch_bytes)!==envelope.patch_sha256)fail("NATIVE_MIMO_RECEIPT_DIGEST_MISMATCH");
  let receipt;
  try{receipt=JSON.parse(decodeUtf8(envelope.receipt_bytes,MAX_RECEIPT,"NATIVE_MIMO_RECEIPT_INVALID"));}catch{fail("NATIVE_MIMO_RECEIPT_INVALID");}
  const assetMatch=binding.public_asset?receipt?.schema==="ai-core.pydantic-coder-candidate-receipt/v1"&&contentHash(receipt.public_asset??null)===contentHash(binding.public_asset):receipt?.schema===RECEIPT_SCHEMA&&receipt.public_asset?.name==="mimoagent"&&receipt.public_asset.revision===MIMO_REVISION;
  if(!receipt||!assetMatch||
    receipt.task!==nativeTask||receipt.model!==binding.model||receipt.source_revision!==binding.source_revision||
    receipt.execution_identity?.model!==binding.model||receipt.execution_identity?.source_revision!==binding.source_revision||
    receipt.candidate?.revision!==binding.source_revision||receipt.candidate.patch_sha256!==envelope.patch_sha256||receipt.candidate.bytes!==envelope.patch_bytes.length)fail("NATIVE_MIMO_RECEIPT_BINDING_MISMATCH");
  // A restored prior candidate is an isolated workspace observation only.
  // Its identity must be present in the exact owner binding and receipt.
  const repairBase=binding.repair_base?{...binding.repair_base,authority:"PREVIOUS_CANDIDATE_LOCAL_OVERLAY"}:null;
  if(repairBase?contentHash(receipt.repair_base??null)!==contentHash(repairBase):receipt.repair_base!==undefined)fail("NATIVE_MIMO_REPAIR_BASE_MISMATCH");
  // An Idle native loop means a candidate may exist; never model or test acceptance.
  if(receipt.status!=="Idle"||receipt.failure!=null)fail("NATIVE_MIMO_CANDIDATE_NOT_COMPLETE");
  decodeUtf8(envelope.patch_bytes,MAX_PATCH,"NATIVE_MIMO_PATCH_NOT_TEXT");
  let supportSummary=null;
  // Only a validated production Coder receipt may carry Core observations.
  // Preserve count and audit status without exposing raw transcript, claiming
  // native settings applied, or qualifying the candidate.
  if(binding.public_asset&&receipt.support_receipts!==undefined){
    const rows=receipt.support_receipts,contract=require("../adapters/core-inference-support.js");
    if(!Array.isArray(rows)||rows.length!==receipt.model_calls||!rows.length||rows.length>128)fail("NATIVE_HARNESS_SUPPORT_RECEIPT_INVALID");
    const hasProvider=rows.some(row=>Object.hasOwn(row??{},"provider_observation"));
    const validated=rows.map(row=>{
      const support=contract.validateSupportReceipt(row?.support),audit=contract.validateAuditReceipt(row?.audit);
      return {support,audit,...(hasProvider?{provider_observation:support&&require("../adapters/provider-telemetry.js").validateNativeCoderObservation(row?.provider_observation,support)}:{})};
    });
    if(validated.some(r=>!r.support||!r.audit||r.support.model!==binding.model||r.support.gate_model!=="mimo9b"||hasProvider&&!r.provider_observation))fail("NATIVE_HARNESS_SUPPORT_RECEIPT_INVALID");
    supportSummary={requests:validated.length,auto_requests:validated.filter(r=>r.support.budget_mode==="auto").length,audit_statuses:validated.map(r=>r.audit.audit_status),settings_application_status:"UNCONFIRMED",semantic_verified:false,receipts_sha256:contentHash(validated),...(hasProvider?{provider_observations:validated.map(r=>r.provider_observation)}:{})};
  }
  let skillObservation=null;
  if(binding.public_asset&&receipt.skill_observation!==undefined){
    const o=receipt.skill_observation,{compileInvocation,taskEligibleSkills}=require("./invocation-compiler.js");
    const catalog=taskEligibleSkills("patch_engineer",nativeTask).map(s=>s.id),recommended=compileInvocation("patch_engineer",{task:nativeTask}).selected_skill_ids;
    if(!o||o.schema!=="debugai.pydantic-skill-observation/v1"||o.authority!=="PROCEDURE_ACTIVATION_ONLY"||contentHash(o.catalog)!==contentHash(catalog)||contentHash(o.recommended)!==contentHash(recommended)||!Array.isArray(o.active_on_model_request)||o.active_on_model_request.length!==receipt.model_calls||o.active_on_model_request.some(ids=>!Array.isArray(ids)||ids.some(id=>!catalog.includes(id))||new Set(ids).size!==ids.length))fail("NATIVE_HARNESS_SKILL_RECEIPT_INVALID");
    skillObservation={schema:o.schema,authority:o.authority,catalog,recommended,active_on_model_request:o.active_on_model_request,activated:[...new Set(o.active_on_model_request.flat())].sort(),semantic_verified:false};
  }
  let toolObservation=null;
  if(binding.public_asset&&receipt.tool_observation!==undefined){
    const o=receipt.tool_observation;
    const ids=new Set();
    if(!o||o.schema!=="debugai.pydantic-tool-observation/v1"||o.authority!=="SDK_EXECUTION_OBSERVATION_ONLY"||!Array.isArray(o.rows)||!Number.isSafeInteger(receipt.steps)||receipt.steps!==receipt.model_calls*2+o.rows.length||o.rows.length>100000||o.rows.some(row=>{
      const match=typeof row?.event_id==="string"&&/^sdk-(\d+)-tool-([A-Za-z0-9_]{1,40})-[a-f0-9]{24}$/.exec(row.event_id);
      if(!match||Number(match[1])<1||Number(match[1])>receipt.steps||ids.has(row.event_id)||row.tool!==match[2]||!["RETURNED","RETURNED_AFTER_ERROR","RAISED","NO_RETURN_OBSERVED"].includes(row.status)||(["RETURNED","RETURNED_AFTER_ERROR"].includes(row.status)?!isHash(row.result_sha256):row.result_sha256!==null)||Object.keys(row).sort().join(",")!=="event_id,result_sha256,status,tool")return true;
      ids.add(row.event_id);return false;
    }))fail("NATIVE_HARNESS_TOOL_RECEIPT_INVALID");
    toolObservation={schema:o.schema,authority:o.authority,rows:o.rows,semantic_verified:false};
  }
  let repairAssessment=null;
  if(binding.public_asset&&receipt.repair_assessment!==undefined){
    repairAssessment=require("./native-repair-assessment.js").validateAssessment(binding,nativeTask,receipt.repair_assessment);
    if(!repairAssessment)fail("NATIVE_MIMO_REPAIR_ASSESSMENT_INVALID");
  }
  const reportedWeight=receipt.execution_identity.model_weight_digest;
  return Object.freeze({schema:"debugai.native-mimo-candidate-observation/v1",authority:"CANDIDATE_ONLY_NOT_ACCEPTANCE",binding_digest:binding.binding_digest,
    receipt_sha256:envelope.receipt_sha256,patch_sha256:envelope.patch_sha256,source_revision:binding.source_revision,repository_revision:binding.repository_revision,model:binding.model,public_asset_revision:binding.public_asset?.revision??MIMO_REVISION,...(binding.public_asset?{public_asset:binding.public_asset}:{}),
    ...(repairBase?{repair_base:repairBase}:{}),...(repairAssessment?{repair_assessment:repairAssessment}:{}),...(supportSummary?{inference_support_observations:supportSummary}:{}),...(skillObservation?{skill_observation:skillObservation}:{}),...(toolObservation?{tool_observation:toolObservation}:{}),reported_model_weight_digest:isHash(reportedWeight)?reportedWeight:null,weight_identity_verified:false,steps:Number.isSafeInteger(receipt.steps)&&receipt.steps>=0?receipt.steps:null,model_calls:Number.isSafeInteger(receipt.model_calls)&&receipt.model_calls>=0?receipt.model_calls:null});
}
function safeFile(repo,rel){
  let current=repo;
  for(const [i,part] of rel.split("/").entries()){
    current=path.join(current,part);
    let info;try{info=fs.lstatSync(current);}catch(error){if(error?.code==="ENOENT")return null;throw error;}
    if(info.isSymbolicLink()||(i<rel.split("/").length-1?!info.isDirectory():!info.isFile()))fail("NATIVE_MIMO_SOURCE_PATH_UNSAFE");
  }
  const fd=fs.openSync(current,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try{
    const info=fs.fstatSync(fd);if(!info.isFile()||info.size>MAX_SOURCE)fail("NATIVE_MIMO_SOURCE_LIMIT");
    const bytes=fs.readFileSync(fd);
    if(bytes.length>MAX_SOURCE||bytes.includes(0))fail("NATIVE_MIMO_PATCH_NOT_TEXT");
    try{new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{fail("NATIVE_MIMO_PATCH_NOT_TEXT");}
    return {bytes,mode:info.mode&0o777};
  }finally{fs.closeSync(fd);}
}
function runGitApply(root,patch,args){
  try{
    // Local scratch only, no repository config, credentials or arbitrary shell.
    return execFileSync("git",["apply",...args,"-"],{cwd:root,input:patch,timeout:10000,maxBuffer:MAX_PATCH,stdio:["pipe","pipe","pipe"],
      env:{PATH:process.env.PATH,LC_ALL:"C",HOME:root,GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null"}});
  }catch{fail("NATIVE_MIMO_PATCH_INVALID");}
}
function nativePatchOperations({repo,packet,patch}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-native-mimo-candidate-"));
  try{
    // Use Git's own patch reader; do not create a second patch parser. Before
    // application, reject rename/binary/out-of-scope paths and duplicates.
    const stat=runGitApply(root,patch,["--numstat","-z"]).toString("utf8");
    if(!stat.endsWith("\0"))fail("NATIVE_MIMO_PATCH_INVALID");
    const rows=stat.slice(0,-1).split("\0"),allowed=new Set(packet.payload.paths);
    if(!rows.length||rows.length>allowed.size)fail("NATIVE_MIMO_PATH_NOT_ADMITTED");
    const paths=rows.map(row=>{
      const parts=row.split("\t");if(parts.length!==3||!/^\d+$/.test(parts[0])||!/^\d+$/.test(parts[1]))fail("NATIVE_MIMO_PATCH_UNSUPPORTED");
      const rel=safePath(parts[2]);if(!allowed.has(rel))fail("NATIVE_MIMO_PATH_NOT_ADMITTED");return rel;
    });
    if(new Set(paths).size!==paths.length)fail("NATIVE_MIMO_PATCH_UNSUPPORTED");
    // Git tracks only executable mode classes. Reject explicit mode-change
    // metadata using the same Git parser before materializing any operation.
    const summary=runGitApply(root,patch,["--summary"]).toString("utf8");
    if(/^\s*mode change\s/m.test(summary))fail("NATIVE_MIMO_PATCH_UNSUPPORTED");
    const original=new Map();let total=0;
    for(const rel of paths){
      const before=safeFile(repo,rel);original.set(rel,before);
      if(before===null){assertAbsentPatchPath(repo,rel);if(Object.hasOwn(packet.payload.precondition_hashes,rel))fail("NATIVE_MIMO_SOURCE_MISMATCH");continue;}
      if(digest(before.bytes)!==packet.payload.precondition_hashes[rel])fail("NATIVE_MIMO_SOURCE_MISMATCH");
      total+=before.bytes.length;if(total>MAX_TOTAL_SOURCE)fail("NATIVE_MIMO_SOURCE_LIMIT");
      const dest=path.join(root,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,before.bytes,{mode:before.mode});fs.chmodSync(dest,before.mode);
    }
    runGitApply(root,patch,["--check","--whitespace=nowarn"]);
    runGitApply(root,patch,["--whitespace=nowarn"]);
    const operations=[],expected=new Map();total=0;
    for(const rel of paths){
      const before=original.get(rel),after=safeFile(root,rel);
      if(after!==null){
        total+=after.bytes.length;if(total>MAX_TOTAL_SOURCE)fail("NATIVE_MIMO_SOURCE_LIMIT");
        // Existing canonical candidate operations have no mode-change authority.
        // git apply may recreate a regular file under the process umask (e.g.
        // original 0600 becomes scratch 0644) without a mode-change patch.
        // Preserve exact original permissions in the private scratch copy;
        // never accept an executable-class change or an executable new file.
        if(before!==null){
          if(Boolean(before.mode&0o111)!==Boolean(after.mode&0o111))fail("NATIVE_MIMO_PATCH_UNSUPPORTED");
          if(before.mode!==after.mode){
            fs.chmodSync(path.join(root,rel),before.mode);
            const restored=safeFile(root,rel);
            if(!restored||restored.mode!==before.mode||!restored.bytes.equals(after.bytes))fail("NATIVE_MIMO_PATCH_UNSUPPORTED");
          }
        }else if((after.mode&0o111)!==0)fail("NATIVE_MIMO_PATCH_UNSUPPORTED");
      }
      if(before===null&&after===null||before!==null&&after!==null&&before.bytes.equals(after.bytes))fail("NATIVE_MIMO_CANDIDATE_NO_DELTA");
      expected.set(rel,after===null?null:digest(after.bytes));
      if(before===null)operations.push({type:"create",path:rel,content:after.bytes.toString("utf8")});
      else if(after===null)operations.push({type:"delete",path:rel});
      else operations.push({type:"replace",path:rel,old:before.bytes.toString("utf8"),new:after.bytes.toString("utf8")});
    }
    // No unexpected files or symlinks even if Git changes its patch semantics.
    function walk(dir){
      for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
        const full=path.join(dir,entry.name);
        if(entry.isDirectory())walk(full);
        else if(!entry.isFile()||!expected.has(path.relative(root,full).split(path.sep).join("/")))fail("NATIVE_MIMO_PATH_NOT_ADMITTED");
      }
    }
    walk(root);
    return {operations,expected};
  }finally{fs.rmSync(root,{recursive:true,force:true});}
}
function prepareNativeMiMoCandidate({binding,packet,repo,nativeTask,envelope,patchService,task,stage="personal-development-graph"}){
  checkBinding({binding,packet,repo,nativeTask});
  const receipt=verifiedNativeReceipt(envelope,binding,nativeTask);
  const {operations,expected}=nativePatchOperations({repo,packet,patch:envelope.patch_bytes});
  assertPatchRequirements(packet,{operations,repositoryRevision:repositorySnapshotId(repo)});
  // Use the existing candidate service, and compare exact candidate bytes
  // after its normalization to the independently applied native patch.
  const candidate=patchService.create({repo,selectedPaths:binding.selected_paths,task,result:{operations,summary:binding.public_asset?"Native Pydantic Coder isolated candidate":"Native MiMo isolated candidate"},patchPacket:packet,stage,persist:false});
  const materialized=isolatedOperations(candidate).operations;
  if(materialized.length!==expected.size||materialized.some(op=>!expected.has(op.path)||(op.type==="delete"?null:digest(Buffer.from(op.content_utf8,"utf8")))!==expected.get(op.path)))fail("NATIVE_MIMO_PATCH_MATERIALIZATION_MISMATCH");
  checkBinding({binding,packet,repo,nativeTask});
  return {candidate,receipt};
}
module.exports={PYDANTIC_ASSET,makeNativeMiMoCandidateBinding,prepareNativeMiMoCandidate};
