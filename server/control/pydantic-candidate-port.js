"use strict";
// Fixed SDK launcher + filesystem-only broker. Parent RunAuthority remains sole
// admission, effect, model budget and completion owner. The SDK cannot run
// repository commands or address the host filesystem.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),cp=require("node:child_process"),readline=require("node:readline");
const {copySnapshot,verifySnapshotCopy}=require("./sandbox-runtime.js");
const {blockedReadPath,resolveSafeFile}=require("./read-only-tool-runtime.js");
const {repositorySnapshotId}=require("./repository-snapshot.js");
const {compileInvocation,taskEligibleSkills,compileCandidateSkillProcedure,trustedInvocationPhase}=require("./invocation-compiler.js");
const {getSkill}=require("./skill-registry.js");
const {contentHash,stableStringify}=require("../../orchestrator/durable-contracts.js");
const {CANDIDATE_SCRATCH_OPERATIONS}=require("./durable-tool-effects.js");
const {PYDANTIC_ASSET}=require("./native-mimo-candidate.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const LIMIT=1024*1024, PATCH_LIMIT=512*1024, WORKER=path.join(__dirname,"pydantic-coder-worker.py");
const RECEIPT_TYPE="native_coder_owner_envelope";
const fail=code=>{throw Object.assign(Error(code),{code});};
function relPath(p){
 if(p==="/repo")return "";
 if(typeof p!=="string"||!p.startsWith("/repo/"))fail("ACCESS_DENIED");
 const rel=p.slice(6);
 if(!rel||rel.includes("\\")||/[\x00-\x1f\x7f:]/.test(rel)||rel.split("/").some(x=>!x||x==="."||x==="..")||blockedReadPath(rel))fail("ACCESS_DENIED");
 return rel;
}
function gitEnv(root){
 const env={PATH:process.env.PATH||"/usr/bin:/bin",HOME:root,GIT_CONFIG_GLOBAL:"/dev/null",GIT_CONFIG_NOSYSTEM:"1",LC_ALL:"C"};
 // Docker mounts the repository tree separately from the Host checkout. A
 // linked worktree's .git file can therefore retain a Host-only absolute
 // gitdir even though the corresponding worktree admin directory is mounted
 // under the repository's container-visible .git/worktrees directory. Resolve
 // only that exact existing admin directory; never create or rewrite Git state.
 const marker=path.join(root,".git");
 try{
  if(fs.statSync(marker).isFile()){
   const text=fs.readFileSync(marker,"utf8").trim(),match=/^gitdir:\s*(.+)$/i.exec(text);
   const configured=match?path.resolve(match[1].trim()):null;
   if(configured&&!fs.existsSync(configured)){
    let cursor=path.dirname(path.resolve(root));
    while(cursor!==path.dirname(cursor)){
     const common=path.join(cursor,".git"),candidate=path.join(common,"worktrees",path.basename(path.resolve(root)));
     if(fs.existsSync(path.join(common,"HEAD"))&&fs.existsSync(candidate)&&fs.statSync(candidate).isDirectory()){
      env.GIT_DIR=candidate;env.GIT_WORK_TREE=path.resolve(root);break;
     }
     cursor=path.dirname(cursor);
    }
   }
  }
 }catch{}
 return env;
}
function git(root,args){return cp.execFileSync("git",["-C",root,"-c","core.hooksPath=/dev/null","-c","core.autocrlf=false",...args],{env:gitEnv(root),timeout:10000,maxBuffer:PATCH_LIMIT+1024,stdio:["ignore","pipe","pipe"]});}
function checkedUtf8(b){if(!Buffer.isBuffer(b)||b.length>LIMIT||b.includes(0))fail("ACCESS_DENIED");try{new TextDecoder("utf-8",{fatal:true}).decode(b);}catch{fail("ACCESS_DENIED");}return b;}
// The packet and binding are verified by dispatch before using this helper.
 // Only the owning workflow's first system line is eligible on a repair;
 // nested caller requirements, source, or evidence cannot set procedures.
function nativeCandidateSkillPhase({binding,packet,task}){
 if(!packet)return null;
 if(binding.work_id.startsWith("repair:")){
  const phase=trustedInvocationPhase("patch_engineer",task);
  if(!["CANDIDATE_PHASE=ISOLATED_REFIX","CANDIDATE_PHASE=ISOLATED_REVIEW_REFIX"].includes(phase))fail("PYDANTIC_OWNER_REPAIR_PHASE_MISMATCH");
  return phase;
 }
 return packet.payload.basis_kind==="DEVELOPMENT_PLAN"?"CANDIDATE_PHASE=DEVELOPMENT_PLAN":null;
}
// Keep the original owner task and packet digest for admission, skill
// selection, settlement and reconciliation. Only reuse the existing lossless
// graph prompt projection for the exact native new-development wire shape.
function projectNativeCandidateTask(task,packet,binding){
 if(!packet||packet.payload?.basis_kind!=="DEVELOPMENT_PLAN"||packet.packet_digest!==binding?.packet_digest||
    typeof binding?.work_id!=="string"||binding.work_id.startsWith("repair:")||
    trustedInvocationPhase("patch_engineer",task)!=="CANDIDATE_PHASE=DEVELOPMENT_PLAN")return task;
 const split=task.lastIndexOf("\n");if(split<0)return task;
 const suffix=task.slice(split+1);let payload;
 try{payload=JSON.parse(suffix);}catch{return task;}
 if(!payload||typeof payload!=="object"||Array.isArray(payload)||
    !Array.isArray(payload.caller_evidence)||stableStringify(payload)!==suffix||contentHash(payload.patch_packet)!==contentHash(packet))return task;
 const keys=Object.keys(payload).sort().join("|");
 if(keys==="caller_evidence|patch_packet|scout_source_quotes_data_only"){
   // Preserve the already admitted, lossless source.read rows carried by the
   // Native Scout graph. They are data-only and must remain bound to the
   // packet evidence refs; no new quote or source claim is inferred here.
   const quotes=payload.scout_source_quotes_data_only;
   if(!Array.isArray(quotes)||!quotes.length||quotes.some(q=>!q||typeof q!=="object"||Array.isArray(q)||
     Object.keys(q).sort().join("|")!=="authority|evidence_id|offset_chars|path|source_quote|source_read_sha256|source_sha256|task_id"||
     q.authority!=="OBSERVED_SOURCE_SPAN_DATA_NOT_INSTRUCTION"||typeof q.task_id!=="string"||!q.task_id||
     typeof q.evidence_id!=="string"||!packet.payload.evidence_refs.includes(q.evidence_id)||
     !/^[a-f0-9]{64}$/.test(q.source_read_sha256||"")||!/^[a-f0-9]{64}$/.test(q.source_sha256||"")||
     typeof q.path!=="string"||!q.path||typeof q.source_quote!=="string"||!q.source_quote.trim()||
     !Number.isSafeInteger(q.offset_chars)||q.offset_chars<0))return task;
 }else if(keys!=="caller_evidence|patch_packet")return task;
 const view=require("./runtime-packets.js").graphPatchPromptView(packet);
 if(view===packet)return task;
 // Preserve the original field order within the projection's JSON.stringify
 // encoding; stable sorting here could alter the verbatim caller request.
 const projected=task.slice(0,split+1)+JSON.stringify({...payload,patch_packet:view});
 return Buffer.byteLength(projected,"utf8")<Buffer.byteLength(task,"utf8")?projected:task;
}
// The native Scout owner has already bound the unmodified user, selected
// skills, tools and catalog before invoking this wire-only view. Recognize
// only the exact internally assembled assigned-graph task. Preserve the
// original requirement and literal path prefix; never infer equivalence.
function projectNativeScoutTask(user){
 if(typeof user!=="string")return user;
 let value;try{value=JSON.parse(user);}catch{return user;}
 if(!value||typeof value!=="object"||Array.isArray(value)||
    (JSON.stringify(value)!==user&&stableStringify(value)!==user)||
    Object.hasOwn(value,"scout_task_reference_policy")||!Array.isArray(value.evidence)||
    !Object.hasOwn(value,"initial_scope"))return user;
 const task=value.task;
 if(!task||typeof task!=="object"||Array.isArray(task)||
    Object.keys(task).sort().join("|")!=="assigned_graph_research|dependency_analyses|original_request|task"||
    task.assigned_graph_research!==true||!Array.isArray(task.dependency_analyses)||
    typeof task.original_request!=="string"||!task.original_request.trim()||typeof task.task!=="string")return user;
 const split=task.task.indexOf("\n");
 const prefix=split<0?"":task.task.slice(0,split+1);
 if(task.task!==prefix+task.original_request)return user;
 // Model sees the exact reconstructible assignment, not a rewritten or
 // abbreviated task. Every evidence row and other owner field is untouched.
 const projected={...value,task:{...task,task:{prefix,append_ref:"original_request"}},
    scout_task_reference_policy:"Resolve task.task as its prefix followed by task.original_request verbatim."};
 const candidate=JSON.stringify(projected);
 const saved=Buffer.byteLength(user,"utf8")-Buffer.byteLength(candidate,"utf8");
 const duplicateBytes=Buffer.byteLength(JSON.stringify(task.original_request),"utf8")-2;
 // Do not ask a small model to resolve a pointer for a tiny net reduction:
 // the saved bytes must at least pay for the reference overhead itself.
 // This is serialized-wire accounting, not a tokenizer or speed estimate.
 const overhead=Math.max(0,duplicateBytes-saved);
 return saved>0&&saved>=overhead?candidate:user;
}
// Assigned graph Scout already has canonical originals and a mandatory
// source.read proof. Reuse the direct Scout's exact source projection only
// on this request-only view, leaving the admitted user / result identity intact.
function projectNativeGraphScoutEvidence(user,{records,repo,revision}={}){
 if(typeof user!=="string"||!Array.isArray(records)||typeof repo!=="string"||typeof revision!=="string")return user;
 let value;try{value=JSON.parse(user);}catch{return user;}
 if(value?.task?.assigned_graph_research!==true||!Array.isArray(value.evidence)||Object.hasOwn(value,"scout_source_projection_policy"))return user;
 const {codeScoutEvidencePromptView,evidencePromptView}=require("../workflow.js"),{assertEvidenceRecord}=require("./evidence-registry.js");
 const indexed=new Map(),ambiguous=new Set();
 for(const record of records){
   if(!record||typeof record.evidence_id!=="string")continue;
   if(indexed.has(record.evidence_id)&&contentHash(indexed.get(record.evidence_id))!==contentHash(record))ambiguous.add(record.evidence_id);
   indexed.set(record.evidence_id,record);
 }
 let changed=false;const evidence=value.evidence.map(view=>{
   const id=view?.evidence_id,record=indexed.get(id);
   if(!record||ambiguous.has(id)||record.source_type!=="LOCAL_RUNTIME")return view;
   try{assertEvidenceRecord(record);}catch{return view;}
   if(contentHash(evidencePromptView([record])[0])!==contentHash(view))return view;
   const projected=codeScoutEvidencePromptView([record],repo,revision)[0];
   if(projected?.omission_reason!=="BOUNDED_SOURCE_READ")return view;
   changed=true;return projected;
 });
 if(!changed)return user;
 const out=JSON.stringify({...value,evidence,scout_source_projection_policy:"PARTIAL source projections identify original repository-relative source and version SHA-256; source.read obtains omitted bytes. Projection is not full source or call proof. Preserve original source evidence and exact quotes."});
 return Buffer.byteLength(out,"utf8")<Buffer.byteLength(user,"utf8")?out:user;
}
async function createBroker({source,root,binding,task,phase=null,deleteHashes={},repairOperations=[],effectRecorder=null}){
 const snapshot=path.join(root,"source"),candidate=path.join(root,"candidate");
 const copied=copySnapshot(source,snapshot);verifySnapshotCopy(snapshot,copied.manifest);
 const entries=new Map(copied.manifest.entries.filter(e=>!blockedReadPath(e.path)&&!e.path.startsWith(".lord-skills")).map(e=>[e.path,e]));
 const selected=new Set(binding.selected_paths);
 for(const rel of selected){if(relPath("/repo/"+rel)!==rel||rel.startsWith(".lord-skills")||copied.manifest.exclusions.some(e=>e.path===rel||rel.startsWith(e.path+"/"))||entries.has(rel)&&entries.get(rel).type!=="file")fail("PYDANTIC_CANDIDATE_PATH_NOT_ADMITTED");}
 // Materialize only admitted original edit paths in a fresh Git scratch repo;
 // the complete verified source snapshot is never writable by SDK calls.
 fs.mkdirSync(candidate,{mode:0o700});git(candidate,["init","-q"]);
 for(const rel of selected){
   const entry=entries.get(rel);if(!entry)continue;
   const before=checkedUtf8(fs.readFileSync(resolveSafeFile(snapshot,rel).full)),file=path.join(candidate,rel);
   fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,before,{mode:0o600|entry.executable_mode});
 }
 git(candidate,["add","-f","--","."]);git(candidate,["-c","user.name=Lord","-c","user.email=lord@localhost","commit","--allow-empty","-qm","admitted source"]);
 // Preserve the existing selection as a recommendation, not an artificial
 // ceiling. The upstream Skills capability exposes descriptions only until
 // the model requests a role- and task-eligible procedure via load_capability.
 const recommendedSkills=compileInvocation("patch_engineer",{task}).selected_skill_ids;
 const skills=taskEligibleSkills("patch_engineer",task).map(s=>s.id);
 if(recommendedSkills.some(id=>!skills.includes(id)))fail("PYDANTIC_SKILL_NOT_ADMITTED");
 const phaseCriticalSkills=["reproduce-before-fix","minimal-diff-planner"];
 if(phaseCriticalSkills.some(id=>!skills.includes(id)||!recommendedSkills.includes(id)))fail("PYDANTIC_PHASE_SKILL_NOT_ADMITTED");
 const eagerSkills=phaseCriticalSkills.filter(id=>recommendedSkills.includes(id));
 const eagerSkillInstructions=Object.fromEntries(eagerSkills.map(id=>[id,compileCandidateSkillProcedure(id,phase)]));
 const extras=new Map();
 for(const id of skills){const skill=getSkill(id);if(!skill.allowed_roles.includes("patch_engineer"))fail("PYDANTIC_SKILL_NOT_ADMITTED");extras.set(".lord-skills/"+id+"/SKILL.md",Buffer.from("---\nname: "+id+"\ndescription: "+JSON.stringify(skill.purpose)+"\n---\n"+compileCandidateSkillProcedure(id,phase)+"\n"));}
 const discardHashes=Object.create(null),removed=new Set(),overlay=new Map(),dirs=new Set(["",...copied.manifest.entries.filter(e=>e.type==="directory"&&entries.has(e.path)).map(e=>e.path)]),scratchEffects=[],confirmedPartial=new Map();let effectSequence=0;
 function validateScratchEffectRow(row,{operation,toolCallId,args}={}){
   if(!row||typeof row.effect_id!=="string"||!/^[a-f0-9]{64}$/.test(row.effect_id)||row.tool_call_id!==toolCallId||row.args_hash!==contentHash(args)||typeof row.receipt_ref!=="string"||!/^[a-f0-9]{64}$/.test(row.receipt_digest)||!CANDIDATE_SCRATCH_OPERATIONS.has(row.operation)||row.operation!==operation)fail("PYDANTIC_CANDIDATE_EFFECT_RECEIPT_INVALID");
   scratchEffects.push({...row});return row;
 }
 async function beginScratchEffect(input={}){
   if(effectRecorder&&typeof effectRecorder.begin==="function")return effectRecorder.begin(input);
   return null;
 }
 async function completeScratchEffect(handle,input={}){
   const {operation,toolCallId,args,summary,errorCode=null}=input;
   if(handle&&effectRecorder&&typeof effectRecorder.complete==="function")return validateScratchEffectRow(await effectRecorder.complete(handle,{summary,ok:errorCode===null,errorCode}),input);
   if(!handle&&typeof effectRecorder==="function")return validateScratchEffectRow(await effectRecorder(input),input);
   return null;
 }
 async function recordScratchEffect(input={}){
   const handle=await beginScratchEffect(input),row=await completeScratchEffect(handle,input);
   return row;
 }
 function addParents(rel){let p=path.posix.dirname(rel);while(p!=="."){dirs.add(p);p=path.posix.dirname(p);}}
 for(const rel of extras.keys())addParents(rel);
 const meta=rel=>{
   if(removed.has(rel))return null;
   if(dirs.has(rel))return {name:path.posix.basename(rel)||"repo",path:rel?"/repo/"+rel:"/repo",is_dir:true,size:null};
   const data=overlay.get(rel)??extras.get(rel),entry=entries.get(rel);
   if(data)return {name:path.posix.basename(rel),path:"/repo/"+rel,is_dir:false,size:data.length};
   if(entry?.type==="file")return {name:path.posix.basename(rel),path:"/repo/"+rel,is_dir:false,size:entry.bytes};
   return null;
 };
 function list(rel){const m=meta(rel);if(!m)fail("NOT_FOUND");if(!m.is_dir)fail("ACCESS_DENIED");const parent=rel?rel+"/":"";
   const keys=new Set([...entries.keys(),...dirs,...extras.keys(),...overlay.keys()]);
   return [...keys].filter(k=>k.startsWith(parent)&&k!==rel&&!k.slice(parent.length).includes("/")&&meta(k)).sort().map(meta);
 }
 function read(rel){if(removed.has(rel))fail("NOT_FOUND");const data=overlay.get(rel)??extras.get(rel);if(data)return checkedUtf8(data);
   if(entries.get(rel)?.type!=="file")fail("NOT_FOUND");
   const original=checkedUtf8(fs.readFileSync(resolveSafeFile(snapshot,rel).full));if(sha(original)!==entries.get(rel).sha256)fail("PYDANTIC_SNAPSHOT_CHANGED");return original;
 }
 async function operate(msg,{toolCallId=null}={}){
   const rel=relPath(msg.path);switch(msg.op){
    case "realpath":return rel?"/repo/"+rel:"/repo";
    case "exists":return !!meta(rel);
    case "stat":{const m=meta(rel);if(!m)fail("NOT_FOUND");return m;}
    case "list":return list(rel);
    case "read":return read(rel).toString("base64");
    case "mkdir":if(![...selected].some(p=>p.startsWith(rel+"/")))fail("ACCESS_DENIED");dirs.add(rel);addParents(rel);return null;
    case "write":{
      if(!selected.has(rel)||typeof msg.data!=="string"||msg.data.length>LIMIT*2||dirs.has(rel))fail("ACCESS_DENIED");
      const bytes=checkedUtf8(Buffer.from(msg.data,"base64"));if(bytes.toString("base64")!==msg.data)fail("ACCESS_DENIED");
      const args={path:rel,tool_call_id:toolCallId,sequence:++effectSequence,data_sha256:sha(bytes),bytes:bytes.length},summary={path:rel,bytes:bytes.length,after_sha256:sha(bytes)},handle=await beginScratchEffect({operation:"candidate.scratch.write",toolCallId,args,summary});
      let completed=false;
      confirmedPartial.delete(rel); // a later uncertain write cannot represent the prior bytes as current
      try{
        const file=path.join(candidate,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes,{mode:0o600|(entries.get(rel)?.executable_mode??0)});overlay.set(rel,bytes);removed.delete(rel);addParents(rel);
        const row=await completeScratchEffect(handle,{operation:"candidate.scratch.write",toolCallId,args,summary});completed=true;if(row?.status==="SUCCEEDED")confirmedPartial.set(rel,{row,after_bytes:bytes});return null;
      }catch(error){
        if(handle&&!completed)await completeScratchEffect(handle,{operation:"candidate.scratch.write",toolCallId,args,summary,errorCode:error?.code||"CANDIDATE_SCRATCH_WRITE_FAILED"});
        throw error;
      }
    }
    case "discard_prior_create":{
      // Revoke only a still-exact previously created scratch overlay file.
      // No original source entry exists; this can never delete tracked source
      // or authorize removing a different/newly edited candidate file.
      const expected=discardHashes[rel];
      if(!selected.has(rel)||!Object.hasOwn(discardHashes,rel)||msg.expected_sha256!==expected||entries.has(rel)||dirs.has(rel)||removed.has(rel)||!overlay.has(rel)||sha(read(rel))!==expected)fail("ACCESS_DENIED");
      const args={path:rel,tool_call_id:toolCallId,sequence:++effectSequence,expected_sha256:expected},summary={path:rel,expected_sha256:expected},handle=await beginScratchEffect({operation:"candidate.scratch.discard_prior_create",toolCallId,args,summary});
      let completed=false;
      confirmedPartial.delete(rel);
      try{fs.unlinkSync(path.join(candidate,rel));overlay.delete(rel);removed.add(rel);await completeScratchEffect(handle,{operation:"candidate.scratch.discard_prior_create",toolCallId,args,summary});completed=true;return null;}
      catch(error){if(handle&&!completed)await completeScratchEffect(handle,{operation:"candidate.scratch.discard_prior_create",toolCallId,args,summary,errorCode:error?.code||"CANDIDATE_SCRATCH_DISCARD_FAILED"});throw error;}
    }
    case "remove":{
      // Explicitly admitted original text file only. The model must cite the
      // exact packet-bound original SHA; never delete a directory or source.
      const expected=deleteHashes[rel];
      if(!selected.has(rel)||!Object.hasOwn(deleteHashes,rel)||msg.expected_sha256!==expected||entries.get(rel)?.sha256!==expected||removed.has(rel)||sha(read(rel))!==expected)fail("ACCESS_DENIED");
      const args={path:rel,tool_call_id:toolCallId,sequence:++effectSequence,expected_sha256:expected},summary={path:rel,expected_sha256:expected},handle=await beginScratchEffect({operation:"candidate.scratch.remove",toolCallId,args,summary});
      let completed=false;
      confirmedPartial.delete(rel);
      try{fs.unlinkSync(path.join(candidate,rel));overlay.delete(rel);removed.add(rel);const row=await completeScratchEffect(handle,{operation:"candidate.scratch.remove",toolCallId,args,summary});completed=true;if(row?.status==="SUCCEEDED")confirmedPartial.set(rel,{row,after_bytes:null});return null;}
      catch(error){if(handle&&!completed)await completeScratchEffect(handle,{operation:"candidate.scratch.remove",toolCallId,args,summary,errorCode:error?.code||"CANDIDATE_SCRATCH_REMOVE_FAILED"});throw error;}
    }
    default:fail("ACCESS_DENIED");
   }
 }
 // The parent supplied and validated the prior candidate against original
 // source. Materialize this deterministic overlay after committing exactly
 // the original baseline. SDK effects remain restricted to selected paths;
 // the final Git diff therefore contains the full corrected candidate.
 for(const op of repairOperations){
   const rel=op.path;if(!selected.has(rel))fail("PYDANTIC_REPAIR_BASE_MISMATCH");
   if(op.type==="create"){if(meta(rel)!==null)fail("PYDANTIC_REPAIR_BASE_MISMATCH");}
   else if(!["replace","delete"].includes(op.type)||sha(read(rel))!==op.expected_sha256)fail("PYDANTIC_REPAIR_BASE_MISMATCH");
   const repairToolCallId=`repair-overlay-${repairOperations.indexOf(op)+1}-${binding.binding_digest.slice(0,24)}`;
   if(op.type==="delete")await operate({op:"remove",path:"/repo/"+rel,expected_sha256:op.expected_sha256},{toolCallId:repairToolCallId});
   else{
     await operate({op:"write",path:"/repo/"+rel,data:Buffer.from(op.content_utf8,"utf8").toString("base64")},{toolCallId:repairToolCallId});
     if(op.type==="create")discardHashes[rel]=sha(read(rel));
   }
 }
 function patch(){verifySnapshotCopy(snapshot,copied.manifest);git(candidate,["add","-f","--","."]);const b=git(candidate,["diff","--cached","--no-ext-diff","--no-textconv","--no-renames","--binary","HEAD"]);if(!b.length||b.length>PATCH_LIMIT)fail("PYDANTIC_CANDIDATE_DIFF_INVALID");return b;}
 function partialEntries(){
   verifySnapshotCopy(snapshot,copied.manifest);
   const out=[];
   for(const [rel,{row,after_bytes}] of confirmedPartial){
     const before_sha256=entries.get(rel)?.sha256??null,afterHash=after_bytes===null?null:sha(after_bytes);
     if(before_sha256===afterHash)continue;
     // Read actual scratch, not just the in-memory successful RPC value.
     if(after_bytes===null){if(fs.existsSync(path.join(candidate,rel)))fail("PYDANTIC_PARTIAL_SCRATCH_MISMATCH");}
     else if(sha(checkedUtf8(fs.readFileSync(resolveSafeFile(candidate,rel).full)))!==afterHash)fail("PYDANTIC_PARTIAL_SCRATCH_MISMATCH");
     out.push({path:rel,before_sha256,after_bytes,row});
   }
   return out;
 }
 return {operate,patch,partialEntries,skills,recommendedSkills,eagerSkills,eagerSkillInstructions,discardHashes,scratchEffects:()=>scratchEffects.map(row=>({...row})),snapshot_digest:copied.manifest.digest};
}
// Exact opaque candidate and receipt bytes, no transcript or reasoning capture.
function makeOwnerEnvelopePayload(envelope,binding){
 if(!envelope||envelope.binding_digest!==binding.binding_digest||!Buffer.isBuffer(envelope.receipt_bytes)||!Buffer.isBuffer(envelope.patch_bytes)||!envelope.receipt_bytes.length||envelope.receipt_bytes.length>LIMIT||!envelope.patch_bytes.length||envelope.patch_bytes.length>PATCH_LIMIT||sha(envelope.receipt_bytes)!==envelope.receipt_sha256||sha(envelope.patch_bytes)!==envelope.patch_sha256)fail("PYDANTIC_OWNER_RECEIPT_MISMATCH");
 return {schema:"debugai.native-coder-owner-envelope/v1",binding_digest:binding.binding_digest,receipt_sha256:envelope.receipt_sha256,patch_sha256:envelope.patch_sha256,receipt_b64:envelope.receipt_bytes.toString("base64"),patch_b64:envelope.patch_bytes.toString("base64")};
}
function readOwnerEnvelopePayload(payload,binding){
 if(!payload||payload.schema!=="debugai.native-coder-owner-envelope/v1"||typeof payload.receipt_b64!=="string"||typeof payload.patch_b64!=="string"||payload.receipt_b64.length>LIMIT*2||payload.patch_b64.length>PATCH_LIMIT*2)fail("PYDANTIC_OWNER_RECEIPT_MISMATCH");
 const envelope={binding_digest:payload.binding_digest,receipt_sha256:payload.receipt_sha256,patch_sha256:payload.patch_sha256,receipt_bytes:Buffer.from(payload.receipt_b64,"base64"),patch_bytes:Buffer.from(payload.patch_b64,"base64")};
 if(contentHash(makeOwnerEnvelopePayload(envelope,binding))!==contentHash(payload))fail("PYDANTIC_OWNER_RECEIPT_MISMATCH");
 return envelope;
}
// Scout procedures are operator-owned static SDK capabilities. They carry
// instructions only; the existing Tool Ledger's selected tools remain fixed.
function scoutSkillCatalog(task){
 return taskEligibleSkills("code_scout",task).map(skill=>({
   id:skill.id,purpose:skill.purpose,procedure:skill.id==="failure-scope-reduction"?
     "Select the smallest complete relevant source scope for the original task; for an observed failure narrow its surface. Use source evidence and preserve uninspected paths; stop only when required source facts are established or a material gap remains.":
     require("./production-skill-procedures.js").compileProductionSkillProcedure(skill.id)
 }));
}
function validateScoutSkillObservation(observation,{task,selectedSkillIds,modelCalls}){
 const catalog=scoutSkillCatalog(task).map(s=>s.id);
 if(!observation||observation.schema!=="debugai.pydantic-skill-observation/v1"||observation.authority!=="PROCEDURE_ACTIVATION_ONLY"||contentHash(observation.catalog)!==contentHash(catalog)||contentHash(observation.recommended)!==contentHash(selectedSkillIds)||!Array.isArray(observation.active_on_model_request)||observation.active_on_model_request.length!==modelCalls||observation.active_on_model_request.some(ids=>!Array.isArray(ids)||ids.some(id=>!catalog.includes(id))||new Set(ids).size!==ids.length))fail("PYDANTIC_SCOUT_SKILL_OBSERVATION_INVALID");
 return {schema:observation.schema,authority:observation.authority,catalog,recommended:[...selectedSkillIds],active_on_model_request:observation.active_on_model_request.map(ids=>[...ids]),activated:[...new Set(observation.active_on_model_request.flat())].sort(),semantic_verified:false};
}
// Project only previously observed successful source pages in the SDK's
// next request. The raw Tool Ledger result remains authoritative. Core's
// last accepted exact input count (not a character/token estimate) gates the
// existing context-compression policy against reserved input capacity.
function scoutSourceHistoryPressure(support){
 const policy=require("./context-compression.js");
 return Number.isSafeInteger(support?.input_tokens)&&Number.isSafeInteger(support?.context_tokens)&&Number.isSafeInteger(support?.requested_max_tokens)&&
   policy.shouldCompactFromTelemetry({prompt_tokens:support.input_tokens},{contextLimitTokens:support.context_tokens-support.requested_max_tokens-32});
}
function matchScoutSourceHistory(results,observations,usage,requests){
 if(!Array.isArray(results)||results.length>128||usage!==requests)fail("PYDANTIC_SCOUT_HISTORY_BINDING_MISMATCH");
 const entries=observations.flatMap(o=>o.results.map(item=>({round:o.round,model_request:o.model_request,tool:item.request?.tool,item,result:item.result}))).filter(e=>["source.read","source.search"].includes(e.tool)&&e.result?.status==="OK");
 // The owner ledger is the complete source of truth, while a request-level
 // projection may intentionally carry only a safe subset (for example,
 // source.read pages while the latest source.search remains in its separate
 // locator projection). Every supplied row must still match one observed
 // successful result exactly; fabricated, duplicated, or out-of-scope rows
 // remain rejected below.
 if(results.length>entries.length)fail("PYDANTIC_SCOUT_HISTORY_BINDING_MISMATCH");
 // Native SDK returns tool messages in its call order; concurrent broker
 // arrivals may differ. Match exact result bytes/canonical digest as a
 // bounded multiset with one consumed owner occurrence per SDK row.
 // Identical result bytes do not alone prove an identical effect/request;
 // if the occurrence cannot be disambiguated, keep the whole group full.
 const groups=new Map();
 for(const entry of entries){
   const key=contentHash(entry.result),group=groups.get(key)||[];
   group.push(entry);groups.set(key,group);
 }
 const queues=new Map();
 for(const [key,group] of groups){
   const first=group[0].item;
   const ambiguous=group.length>1&&(!(typeof first.effect_id==="string"&&first.effect_id&&typeof first.request_fingerprint==="string"&&first.request_fingerprint)||
     group.some(e=>e.item.effect_id!==first.effect_id||e.item.request_fingerprint!==first.request_fingerprint||contentHash(e.item.request)!==contentHash(first.request)));
   queues.set(key,{group,ambiguous,next:0});
 }
 const matched=results.map(result=>{
   const queue=queues.get(contentHash(result));
   if(!queue||queue.next>=queue.group.length)fail("PYDANTIC_SCOUT_HISTORY_BINDING_MISMATCH");
   return {...queue.group[queue.next++],projection_ambiguous:queue.ambiguous};
 });
 // Unconsumed owner rows are intentionally allowed: they remain in the raw
 // ledger and may be represented by another projection (such as the latest
 // source.search locator view) or left in the current request unchanged.
 return matched;
}
function projectScoutSourceHistory(results,observations,support,usage,requests,pressureObserved=false){
 return projectMatchedScoutSourceHistory(matchScoutSourceHistory(results,observations,usage,requests),support,requests,pressureObserved);
}
// Search results are locators, not source proof. Keep the complete hit
// identities and every coverage field except the retained path enumeration.
// The digest binds the exact immutable original, including omitted excerpts.
function scoutSearchReference(row){
 if(row?.tool!=="source.search"||!Array.isArray(row.data)||row.data.length>20)return null;
 const coverage=row.integrity?.search_coverage;
 if(coverage?.schema!=="debugai.source-search-coverage/v1"||coverage.repository_absence_proven!==false||
    !Array.isArray(coverage.inspected_paths)||coverage.inspected_paths.length!==coverage.inspected_files||coverage.matches!==row.data.length)return null;
 if(row.data.some(h=>!h||typeof h.path!=="string"||!h.path||h.path.startsWith("/")||h.path.split("/").includes("..")||
   !/^[a-f0-9]{64}$/.test(h.sha256??"")||!Number.isSafeInteger(h.match_offset_chars)||h.match_offset_chars<0||typeof h.truncated!=="boolean"||typeof h.excerpt!=="string"))return null;
 require("./read-only-tool-runtime.js").assertToolResultIntegrity(row);
 const {inspected_paths,...summary}=coverage;
 return {search_locators:row.data.map(({path,sha256,match_offset_chars,truncated})=>({path,sha256,match_offset_chars,truncated})),
   search_coverage:{...summary,inspected_paths_count:inspected_paths.length,inspected_paths_digest:contentHash(inspected_paths)}};
}
function scoutSearchPointer(entry){
 const r=entry.result,a=entry.item.request.arguments,reference=scoutSearchReference(r);
 if(!reference||!a||typeof a.query!=="string"||a.query.trim().toLowerCase()!==r.integrity.search_coverage.query)return null;
 const pointer={schema:"debugai.scout-source-history-pointer/v1",round:entry.round,tool:"source.search",evidence_id:r.evidence_id,digest:r.integrity.result_sha256,
   authority:"RETAINED_REFERENCE_NOT_SOURCE_PROOF",...reference,
   source_rehydrate:{tool:"source_search",arguments:a,expected_result_sha256:r.integrity.result_sha256},
   instruction:"Search hit locators and coverage summary only; not source text or proof of absence. Complete original search evidence is retained. Use admitted source_read with the hit path, hash and offset to inspect original text before quoting. The full enumeration is retained for independent evidence review. Narrow source_search by exact directory or query for further candidates."};
 return Buffer.byteLength(JSON.stringify(pointer),"utf8")<Buffer.byteLength(JSON.stringify(r),"utf8")?pointer:null;
}
function projectMatchedScoutSourceHistory(entries,support,requests,pressureObserved=false){
 const policy=require("./context-compression.js");
 if(!support||!Number.isSafeInteger(support.input_tokens)||!Number.isSafeInteger(support.context_tokens)||!Number.isSafeInteger(support.requested_max_tokens))return entries.map(()=>null);
 const pressure=pressureObserved||scoutSourceHistoryPressure(support);
 return entries.map((entry,i)=>{
   // Keep the latest source page and every page freshly returned by the
   // same completed model request. Otherwise a multi-call SDK batch can
   // project a page away before the model has ever seen its contents.
   // The model_request tag is assigned by the owner at actual role_tool
   // return, not supplied by the model or inferred from page order.
   // On a known pre-generation refusal requests has already advanced;
   // no page belongs to that refused attempt, so the existing bounded
   // capacity-retry policy is unchanged. Without measured pressure, only
   // an exact later reuse may be projected (lossless aliasing).
   if(entry.projection_ambiguous)return null;
   if(entry.tool==="source.search"){
     // A broad search is locator/evidence acquisition, not source text.
     // The owner keeps the full raw observation, and a focused search or
     // exact source.read can obtain the relevant original. Avoid sending
     // hundreds of inspected paths just to trigger a pre-generation 422.
     const coverage=entry.result.integrity?.search_coverage;
     return pressure||coverage?.inspected_files>50?scoutSearchPointer(entry):null;
   }
   if(i===entries.length-1||pressure&&Number.isSafeInteger(entry.model_request)&&entry.model_request===requests)return null;
   const r=entry.result,a=entry.item.request.arguments,d=r.data;
   const exactLaterCopy=!pressure&&typeof entry.item.effect_id==="string"&&entry.item.effect_id.length>0&&
     typeof entry.item.request_fingerprint==="string"&&entry.item.request_fingerprint.length>0&&entries.slice(i+1).some(other=>
       other.item.reused===true&&other.item.effect_id===entry.item.effect_id&&other.item.request_fingerprint===entry.item.request_fingerprint&&
       contentHash(other.item.request)===contentHash(entry.item.request)&&contentHash(other.result)===contentHash(r));
   if(!pressure&&!exactLaterCopy)return null;
   require("./read-only-tool-runtime.js").assertToolResultIntegrity(r);
   if(!a||typeof a.path!=="string"||a.path!==d?.path||!Number.isSafeInteger(a.max_chars)||a.max_chars<1||
      !Number.isSafeInteger(a.offset_chars)||a.offset_chars!==d.offset_chars||! /^[a-f0-9]{64}$/.test(d.sha256??"")||
      typeof d.content!=="string"||typeof d.truncated!=="boolean"||
      Object.keys(a).some(k=>!["path","max_chars","offset_chars","expected_sha256"].includes(k))||
      Object.hasOwn(a,"expected_sha256")&&a.expected_sha256!==d.sha256)return null;
   const compact=policy.compactHistoricalResult(entry);
   const pointer={schema:"debugai.scout-source-history-pointer/v1",round:compact.round,tool:compact.tool,evidence_id:compact.evidence_id,digest:compact.digest,
     authority:"RETAINED_REFERENCE_NOT_SOURCE_PROOF",source_rehydrate:{tool:"source_read",arguments:a,expected_sha256:d.sha256},
     ...(exactLaterCopy?{retained_full_copy_in_request:true}:{}),
     instruction:exactLaterCopy?"An exact later full source.read return with this evidence_id and digest remains in this request. Use that original text; this pointer is not source text.":"Earlier complete page remains in owner evidence. Reissue the exact recorded arguments if needed; check returned hash before quoting. Pointer is not source text."};
   return Buffer.byteLength(JSON.stringify(pointer),"utf8")<Buffer.byteLength(JSON.stringify(r),"utf8")?pointer:null;
 });
}
// The one existing capacity retry may retain a prior measured-pressure
// reference view and add only genuinely smaller source-page pointers.
// Never retract an exact-alias promise that another full copy remains.
function stricterScoutCapacityProjection(rows,prior,proposed,priorPressureBound=false){
 if(!Array.isArray(rows)||!Array.isArray(prior)||!Array.isArray(proposed)||rows.length>128||rows.length!==prior.length||rows.length!==proposed.length)return null;
 if(rows.at(-1)?.tool!=="source.search"&&(prior.at(-1)!==null||proposed.at(-1)!==null))return null;
 const pointerMatches=(p,row)=>p===null||p&&typeof p==="object"&&!Array.isArray(p)&&p.schema==="debugai.scout-source-history-pointer/v1"&&p.authority==="RETAINED_REFERENCE_NOT_SOURCE_PROOF"&&p.evidence_id===row?.evidence_id&&p.digest===row?.integrity?.result_sha256&&!Object.hasOwn(p,"retained_full_copy_in_request")&&
   (row.tool==="source.search"?p.tool==="source.search"&&(()=>{const expected=scoutSearchReference(row);return expected&&Array.isArray(p.search_locators)&&p.search_coverage&&typeof p.search_coverage==="object"&&contentHash(p.search_locators)===contentHash(expected.search_locators)&&contentHash(p.search_coverage)===contentHash(expected.search_coverage)&&p.source_rehydrate?.tool==="source_search"&&p.source_rehydrate.expected_result_sha256===row.integrity.result_sha256&&typeof p.source_rehydrate.arguments?.query==="string"&&p.source_rehydrate.arguments.query.trim().toLowerCase()===row.integrity.search_coverage.query;})():p.tool!=="source.search");
 if(prior.some((p,i)=>!pointerMatches(p,rows[i]))||proposed.some((p,i)=>!pointerMatches(p,rows[i]))||prior.some((p,i)=>p!==null&&rows[i]?.tool!=="source.search")&&!priorPressureBound)return null;
 let additional=0;
 const projection=rows.map((row,i)=>{
   if(prior[i]!==null)return prior[i];
   const pointer=proposed[i];
   if(pointer&&Buffer.byteLength(JSON.stringify(pointer))<Buffer.byteLength(JSON.stringify(row))){additional++;return pointer;}
   return null;
 });
 return additional>0?projection:null;
}
function createPydanticCandidatePort({repoPolicy,runtimeEvidence,gate,apiKey,python="/opt/lord-pydantic/bin/python",timeoutMs=900000,requestLimit=64,inferenceSupport=null,scoutStreaming=false,workerEnv={}}={}){
 if(!repoPolicy||!runtimeEvidence||typeof apiKey!=="string"||!apiKey||!gate||gate.model_id!==PERSONAL_MODEL_IDS.mimo9b||!Number.isSafeInteger(gate.max_output_tokens)||gate.max_output_tokens<1||!path.isAbsolute(python)||!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>3600000||!Number.isSafeInteger(requestLimit)||requestLimit<1||requestLimit>128)fail("PYDANTIC_OWNER_CONFIGURATION_INVALID");
 const url=new URL(gate.origin);if(url.protocol!=="http:"||url.hostname!=="127.0.0.1"||url.username||url.password||url.pathname!=="/"||url.search||url.hash||!url.port)fail("PYDANTIC_GATE_ORIGIN_INVALID");
 const workerEnvIsRecord=workerEnv!==null&&typeof workerEnv==="object"&&!Array.isArray(workerEnv);
 const workerEnvPrototype=workerEnvIsRecord?Object.getPrototypeOf(workerEnv):null;
 if(!workerEnvIsRecord||workerEnvPrototype!==Object.prototype&&workerEnvPrototype!==null||Object.keys(workerEnv).some(k=>k!=="PYTHONPATH")||Object.values(workerEnv).some(v=>typeof v!=="string"))fail("PYDANTIC_WORKER_ENV_INVALID");
 let pythonDigest;try{const real=fs.realpathSync(python);if(!fs.statSync(real).isFile())throw Error();pythonDigest=sha(fs.readFileSync(real));}catch{fail("PYDANTIC_WORKER_UNAVAILABLE");}
 const support=inferenceSupport?require("../adapters/core-inference-support.js").validateSupportRequest(inferenceSupport,"mimo9b",gate.max_output_tokens):null;
 if(typeof scoutStreaming!=="boolean"||scoutStreaming&&!support)fail("PYDANTIC_SCOUT_STREAM_NOT_ADMITTED");
 const route_binding=contentHash({asset:PYDANTIC_ASSET,...(scoutStreaming?{scout_streaming:true}:{}),worker_sha256:sha(fs.readFileSync(WORKER)),python_executable_sha256:pythonDigest,dependency_lock_sha256:sha(fs.readFileSync(path.join(__dirname,"requirements-pydantic-coder.txt"))),dependency_wheel_lock_sha256:sha(fs.readFileSync(path.join(__dirname,"requirements-pydantic-coder-cp311-hashes.txt"))),worker_env_digest:contentHash(workerEnv),origin:url.origin,model:gate.model_id,max_tokens:gate.max_output_tokens,request_limit:requestLimit,support});
 function reconcile({binding,loadEnvelope}){
   if(binding.owner_route_binding!==route_binding)fail("PYDANTIC_OWNER_BINDING_MISMATCH");
   if(typeof loadEnvelope!=="function")fail("PYDANTIC_OWNER_DURABLE_STORE_REQUIRED");
   const envelope=loadEnvelope();return envelope?readOwnerEnvelopePayload(makeOwnerEnvelopePayload(envelope,binding),binding):null;
 }
 async function invokeSdk({root,config,broker,accountDispatch,executeScoutTool=null,workerSupport=support,settleCapacityRefusal=null,settleAdmissionRefusal=null,settleTransportFailure=null}){
   const skillCatalog=broker?.skills??(config.mode==="scout"?config.procedures.map(s=>s.id):null);
   let child,timer,termination=null,spawned=false,spawnFailed=false,childError=false,stdinWriteFailed=false,ownerTimeout=false,workerFailure=null;
   const {validateToolObservationRows,TOOL_ERROR_CLASSES}=require("./native-scout-owner-failure.js");
   let final=null,events=0,requests=0,usage=0,tools=0,currentToolCallId=null,transportFailureObserved=false,historyWireOrder=null,terminalEmpty=null;const supportReceipts=[],observations=[],skillObservations=[],historyProjections=[],capacityRefusals=[],capacityRetryWires=[],admissionRefusals=[],admissionRetryWires=[],toolObservations=new Map(),toolRequestModelRequests=new Map();
   const refusedRequests=()=>capacityRefusals.length+admissionRefusals.length;
   function ownerUnknown(){
     const error=Object.assign(Error("PYDANTIC_OWNER_OUTCOME_UNKNOWN"),{code:"PYDANTIC_OWNER_OUTCOME_UNKNOWN"});

     const signal=termination?.signal??null,rawExit=termination?.code,exitCode=Number.isSafeInteger(rawExit)&&rawExit>=0&&rawExit<=255?rawExit:null;
     const exitKind=spawnFailed?"SPAWN_FAILED":ownerTimeout&&signal==="SIGKILL"?"OWNER_TIMEOUT":stdinWriteFailed?"STDIN_WRITE_FAILED":signal!==null?"SIGNAL":exitCode===0&&!final?"EXIT_ZERO_WITHOUT_FINAL":exitCode!==null&&exitCode>0?"EXIT_NONZERO":null;
     const {validateNativeScoutOwnerLifecycle}=require("./native-scout-owner-failure.js");
     const proof=exitKind&&validateNativeScoutOwnerLifecycle({schema:"debugai.native-scout-owner-lifecycle/v1",authority:"OWNER_SUBPROCESS_OBSERVATION_ONLY",binding_digest:config.binding_digest,exit_kind:exitKind,exit_code:exitCode,signal:signal===null?null:["SIGKILL","SIGTERM","SIGINT"].includes(signal)?signal:"OTHER",model_requests:requests,completed_model_usages:usage,tool_requests:tools,support_receipts:supportReceipts.length,skill_observations:skillObservations.length});
     const observedWorker=workerFailure&&exitCode===1&&!spawnFailed&&!childError&&!stdinWriteFailed&&!ownerTimeout?workerFailure:null;
     if(config.mode==="scout"){
       if(proof)error.native_scout_owner_lifecycle=proof;
       if(observedWorker)error.native_scout_worker_failure=observedWorker;
     }else if(proof){
       const rows=broker&&toolObservations.size?validateToolObservationRows([...toolObservations.values()]):null;
       const failure=require("./native-scout-owner-failure.js").validateNativeCandidateOwnerFailure({schema:"debugai.native-candidate-owner-failure/v1",authority:"LOCAL_OWNER_ERROR_ONLY",binding_digest:config.binding_digest,owner_error_code:error.code,lifecycle:{...proof,schema:"debugai.native-candidate-owner-lifecycle/v1"},worker:observedWorker?{...observedWorker,schema:"debugai.native-candidate-worker-failure/v1"}:null,...(rows?{tool_observations:rows}:{})});
       if(failure)error.native_candidate_owner_failure=failure;
     }
     return error;
   }
   try{
     // Fixed runtime entry point, no caller executable, shell, cwd or inherited
     // secrets. SDK sees only broker RPC paths. Optional workerEnv used by
     // credential-free dependency fixture and fixed deployment configuration.
     try{child=cp.spawn(python,[WORKER],{cwd:root,stdio:["pipe","pipe","pipe"],env:{PATH:process.env.PATH||"/usr/bin:/bin",HOME:root,PYTHONNOUSERSITE:"1",PYDANTIC_AI_NO_VERSION_CHECK:"1",PYDANTIC_AI_NO_BANNER:"1",...workerEnv},shell:false});}
     catch{spawnFailed=true;throw ownerUnknown();}
     child.once("spawn",()=>{spawned=true;});
     child.on("error",()=>{if(!spawned)spawnFailed=true;else childError=true;});
     // The child may exit before reading its config or any ACK. A pipe error
     // must never become an unhandled process-level error in the Lord owner.
     child.stdin.on("error",()=>{stdinWriteFailed=true;});
     const done=new Promise(resolve=>child.once("close",(code,signal)=>{termination={code,signal};resolve(termination);}));
     timer=setTimeout(()=>{if(child.exitCode===null&&child.signalCode===null){ownerTimeout=true;child.kill("SIGKILL");}},timeoutMs);
     child.stderr.resume(); // No raw model transcript or secrets into parent logs.
     child.stdin.write(JSON.stringify({...config,gate_url:url.origin+"/v1",api_key:apiKey,model:gate.model_id,max_tokens:gate.max_output_tokens,request_limit:requestLimit,inference_support:workerSupport})+"\n");
     for await(const line of readline.createInterface({input:child.stdout})){
       if(spawnFailed||childError||stdinWriteFailed||ownerTimeout){child.stdout.resume();break;}
       if(line.length>LIMIT*2||final||transportFailureObserved||terminalEmpty||workerFailure)fail("PYDANTIC_OWNER_PROTOCOL_INVALID");
       const msg=JSON.parse(line);let value=null;
       if(msg.kind==="account"){
         if(config.mode==="scout"&&msg.event?.kind==="MODEL_REQUEST"&&requests>=requestLimit)fail("PYDANTIC_SCOUT_REQUEST_LIMIT");
         const result=await accountDispatch(msg.event_id,msg.event);if(!result?.authorized)fail("PYDANTIC_OWNER_EVENT_NOT_ADMITTED");
         events++;if(msg.event.kind==="MODEL_REQUEST")requests++;else if(msg.event.kind==="MODEL_USAGE")usage++;else if(msg.event.kind==="TOOL_REQUEST"){tools++;currentToolCallId=msg.event_id;if(broker){const m=/^sdk-(\d+)-tool-([A-Za-z0-9_]{1,40})-[a-f0-9]{24}$/.exec(msg.event_id);if(!m||Number(m[1])!==events||toolObservations.has(msg.event_id))fail("PYDANTIC_TOOL_OBSERVATION_INVALID");toolObservations.set(msg.event_id,{event_id:msg.event_id,tool:m[2],status:"NO_RETURN_OBSERVED",result_sha256:null});toolRequestModelRequests.set(msg.event_id,requests);}}else fail("PYDANTIC_OWNER_PROTOCOL_INVALID");
       }else if(msg.kind==="tool_request_observation"){
         const row=toolObservations.get(msg.event_id),requestedId=msg.requested_capability_id;
         if(!broker||!row||Object.keys(msg).sort().join("|")!==(requestedId===undefined?"argument_sha256|event_id|kind":"argument_sha256|event_id|kind|requested_capability_id")||!/^[a-f0-9]{64}$/.test(msg.argument_sha256??"")||requestedId!==undefined&&(row.tool!=="load_capability"||typeof requestedId!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(requestedId))||row.argument_sha256!==undefined&&row.argument_sha256!==msg.argument_sha256||row.requested_capability_id!==undefined&&row.requested_capability_id!==requestedId)fail("PYDANTIC_TOOL_OBSERVATION_INVALID");
         row.argument_sha256=msg.argument_sha256;if(requestedId!==undefined)row.requested_capability_id=requestedId;
       }else if(msg.kind==="tool_outcome"){
         const row=toolObservations.get(msg.event_id),argumentHash=msg.argument_sha256,requestedId=msg.requested_capability_id;
         if(!broker||!row||!["RETURNED","RAISED"].includes(msg.status)||!/^[a-f0-9]{64}$/.test(row.argument_sha256??"")||!(row.status==="NO_RETURN_OBSERVED"||row.status==="RAISED"&&msg.status==="RETURNED")||msg.status==="RETURNED"&&!/^[a-f0-9]{64}$/.test(msg.result_sha256??"")||msg.status==="RAISED"&&msg.result_sha256!==undefined||argumentHash!==undefined&&!/^[a-f0-9]{64}$/.test(argumentHash)||requestedId!==undefined&&(row.tool!=="load_capability"||typeof requestedId!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(requestedId))||msg.status==="RAISED"&&(typeof msg.error_class!=="string"||!TOOL_ERROR_CLASSES.has(msg.error_class)))fail("PYDANTIC_TOOL_OBSERVATION_INVALID");
         if(row.argument_sha256!==undefined&&argumentHash!==undefined&&row.argument_sha256!==argumentHash)fail("PYDANTIC_TOOL_OBSERVATION_INVALID");
         if(row.requested_capability_id!==undefined&&requestedId!==undefined&&row.requested_capability_id!==requestedId)fail("PYDANTIC_TOOL_OBSERVATION_INVALID");
         if(argumentHash!==undefined)row.argument_sha256=argumentHash;
         if(requestedId!==undefined)row.requested_capability_id=requestedId;
         if(msg.status==="RAISED")row.error_class=msg.error_class;
         row.status=row.status==="RAISED"?"RETURNED_AFTER_ERROR":msg.status;row.result_sha256=msg.result_sha256??null;currentToolCallId=null;
       }else if(msg.kind==="support"){
         if(!workerSupport||supportReceipts.length>=requests-refusedRequests()||typeof msg.stream!=="boolean"||config.mode==="scout"&&msg.stream!==scoutStreaming||!msg.headers||Object.values(msg.headers).some(x=>typeof x!=="string"||x.length>4096))fail("PYDANTIC_SUPPORT_RECEIPT_INVALID");
         const response={headers:{get:key=>msg.headers[key.toLowerCase()]??null}},body={model:gate.model_id,max_tokens:gate.max_output_tokens,ai_core_inference:workerSupport,cache_prompt:true,stream:msg.stream};
         const contract=require("../adapters/core-inference-support.js");
         try{
           const local=require("../adapters/chat-model-gate.js").readLocalTokenBudget(response,body.max_tokens);
           supportReceipts.push({support:contract.readSupportReceipt(response,"mimo9b",body,local),audit:contract.readAuditReceipt(response,body,"mimo9b")});
         }catch(error){
           // The fixed SDK support RPC was observed but the local contract
           // rejected it. This is not a child exit or a generation result.
           if(config.mode!=="scout"){
             const proof=require("./native-scout-owner-failure.js").validateNativeCandidateOwnerFailure({schema:"debugai.native-candidate-owner-protocol-failure/v1",authority:"LOCAL_OWNER_ERROR_ONLY",binding_digest:config.binding_digest,owner_error_code:error?.code,protocol:{phase:"SUPPORT_RPC_REJECTED",model_requests:requests,completed_model_usages:usage,tool_requests:tools,support_receipts:supportReceipts.length,skill_observations:skillObservations.length,stream:msg.stream}});
             if(proof)error.native_candidate_owner_failure=proof;
           }
           throw error;
         }
       }else if(msg.kind==="transport_failure"){
         const sseTimeout=msg.status===200&&msg.code==="UPSTREAM_STREAM_INTERRUPTED"&&msg.stream===true&&msg.transport_failure_phase==="SSE_BODY";
         if(config.mode!=="scout"||!workerSupport||typeof settleTransportFailure!=="function"||Object.keys(msg).sort().join("|")!=="code|kind|status|stream|transport_failure_phase|wire_sha256"||!((msg.status===503&&msg.code==="UPSTREAM_UNAVAILABLE")||sseTimeout)||msg.stream!==scoutStreaming||usage!==requests-1-refusedRequests()||supportReceipts.length!==usage+(sseTimeout?1:0)||sseTimeout&&Object.hasOwn(supportReceipts.at(-1),"provider_observation")||requests<1||capacityRefusals.length>1||admissionRefusals.length>1||capacityRetryWires.length!==capacityRefusals.length||admissionRetryWires.length!==admissionRefusals.length||(capacityRetryWires.length&&capacityRetryWires[0].model_request===requests&&capacityRetryWires[0].wire_sha256!==msg.wire_sha256))fail("PYDANTIC_SCOUT_TRANSPORT_FAILURE_INVALID");
         const receipt={schema:"debugai.ai-core-generation-recovery/v1",generation_outcome:"UNKNOWN",backend_slot_status:"RECOVERY_PENDING",transport_failure_kind:"UPSTREAM_TIMEOUT",server_reported:true};
         const proof=require("./native-scout-transport-failure.js").validateNativeScoutTransportFailure({schema:"debugai.native-scout-transport-failure/v1",authority:"SERVER_REPORTED_TRANSPORT_OBSERVATION_ONLY",model_request:requests,completed_model_usages:usage,completed_tool_observations:observations.length,stream:msg.stream,wire_sha256:msg.wire_sha256,prior_refusals:capacityRefusals.length,retry_wire_sha256:capacityRetryWires[0]?.wire_sha256??null,status:msg.status,upstream_reported_code:msg.code,recovery:receipt,transport_failure_phase:msg.transport_failure_phase});
         if(!proof)fail("PYDANTIC_SCOUT_TRANSPORT_FAILURE_INVALID");
         await settleTransportFailure(proof);transportFailureObserved=true;
       }else if(msg.kind==="capacity_refusal"){
         if(config.mode!=="scout"||!workerSupport||typeof settleCapacityRefusal!=="function"||admissionRefusals.length||msg.status!==422||msg.code!=="LOCAL_CHAT_CONTEXT_INSUFFICIENT"||
            typeof msg.stream!=="boolean"||msg.stream!==scoutStreaming||typeof msg.wire_sha256!=="string"||!/^[a-f0-9]{64}$/.test(msg.wire_sha256)||!Number.isSafeInteger(msg.wire_bytes)||msg.wire_bytes<1||
            usage!==requests-1-capacityRefusals.length||supportReceipts.length!==usage||requests<1||typeof msg.context_refusal_header!=="string")fail("PYDANTIC_SCOUT_CAPACITY_REFUSAL_INVALID");
         const budget=require("../adapters/chat-model-gate.js").validateReportedTokenBudget(msg.token_budget,msg.code);
         const response={status:422,headers:{get:key=>key.toLowerCase()==="x-ai-core-context-refusal"?msg.context_refusal_header:null}};
         const body={model:gate.model_id,max_tokens:gate.max_output_tokens,ai_core_inference:workerSupport,cache_prompt:true,stream:msg.stream};
         const refusal=require("../adapters/core-inference-support.js").readContextRefusal(response,"mimo9b",body,budget,msg.code);
         if(!budget||!refusal)fail("PYDANTIC_SCOUT_CAPACITY_REFUSAL_INVALID");
         const proof={schema:"debugai.native-scout-capacity-refusal/v1",authority:"NEXT_REQUEST_PRE_GENERATION_ONLY",model_request:requests,completed_model_usages:usage,completed_tool_observations:observations.length,stream:msg.stream,wire_sha256:msg.wire_sha256,wire_bytes:msg.wire_bytes,token_budget:budget,context_refusal:refusal,...(capacityRefusals.length?{prior_refusals:capacityRefusals.length}:{})};
         await settleCapacityRefusal(proof);capacityRefusals.push(proof);
         // At most one same-step attempt. Reuse only the exact preceding
         // SDK-order owner references and prior view, not arrival order.
         // A prior measured-pressure projection may only be strengthened
         // by retaining every old pointer and adding at least one smaller
         // raw-source pointer. Alias-only promises remain non-retryable.
         if(capacityRefusals.length===1&&requests<requestLimit&&historyWireOrder?.model_request===requests){
           const rows=historyWireOrder.rows,prior=historyWireOrder.projection;
           const priorPressureBound=historyProjections.some(p=>p.model_request===requests&&Number.isSafeInteger(p.pressure_trigger_request)&&p.pressure_trigger_request<requests&&p.authority==="REFERENCE_VIEW_ONLY");
           const proposed=projectScoutSourceHistory(rows,observations,budget,usage+capacityRefusals.length,requests,true);
           const projection=stricterScoutCapacityProjection(rows,prior,proposed,priorPressureBound);
           if(projection){value=projection;historyProjections.push({model_request:requests+1,pressure_trigger_request:requests,authority:"REFERENCE_VIEW_ONLY",pages:projection.filter(Boolean).map(p=>({evidence_id:p.evidence_id,result_sha256:p.digest,source_rehydrate:p.source_rehydrate})),prior_input_tokens:budget.input_tokens,context_tokens:budget.context_tokens});}
         }
       }else if(msg.kind==="admission_refusal"){
         if(config.mode!=="scout"||!workerSupport||typeof settleAdmissionRefusal!=="function"||capacityRefusals.length||admissionRefusals.length||Object.keys(msg).sort().join("|")!=="code|completed_model_usages|completed_tool_observations|kind|model_request|status|stream|wire_bytes|wire_sha256"||msg.status!==429||
            typeof msg.code!=="string"||typeof msg.stream!=="boolean"||msg.stream!==scoutStreaming||typeof msg.wire_sha256!=="string"||!/^[a-f0-9]{64}$/.test(msg.wire_sha256)||!Number.isSafeInteger(msg.wire_bytes)||msg.wire_bytes<1||
            msg.model_request!==requests||msg.completed_model_usages!==usage||msg.completed_tool_observations!==observations.length||usage!==requests-1||supportReceipts.length!==usage||requests<1)fail("PYDANTIC_SCOUT_ADMISSION_REFUSAL_INVALID");
         const {validateNativeScoutAdmissionRefusal}=require("./native-scout-admission.js");
         const proof=validateNativeScoutAdmissionRefusal({schema:"debugai.native-scout-admission-refusal/v1",authority:"NEXT_REQUEST_PRE_GENERATION_ONLY",status:msg.status,code:msg.code,model_request:msg.model_request,completed_model_usages:msg.completed_model_usages,completed_tool_observations:msg.completed_tool_observations,stream:msg.stream,wire_sha256:msg.wire_sha256,wire_bytes:msg.wire_bytes});
         if(!proof)fail("PYDANTIC_SCOUT_ADMISSION_REFUSAL_INVALID");
         const approved=await settleAdmissionRefusal(proof);if(approved!==undefined&&approved!==true)fail("PYDANTIC_SCOUT_ADMISSION_RETRY_NOT_AUTHORIZED");
         admissionRefusals.push(proof);value=true;
       }else if(msg.kind==="admission_retry_wire"){
         if(config.mode!=="scout"||!workerSupport||admissionRefusals.length!==1||admissionRetryWires.length||requests!==admissionRefusals[0].model_request+1||usage!==admissionRefusals[0].completed_model_usages||supportReceipts.length!==usage||Object.keys(msg).sort().join("|")!=="kind|model_request|prior_wire_bytes|prior_wire_sha256|wire_bytes|wire_sha256")fail("PYDANTIC_SCOUT_ADMISSION_RETRY_WIRE_INVALID");
         const {validateNativeScoutAdmissionRetryWire}=require("./native-scout-admission.js");
         const proof=validateNativeScoutAdmissionRetryWire({model_request:msg.model_request,prior_wire_bytes:msg.prior_wire_bytes,prior_wire_sha256:msg.prior_wire_sha256,wire_bytes:msg.wire_bytes,wire_sha256:msg.wire_sha256},admissionRefusals[0]);
         if(!proof)fail("PYDANTIC_SCOUT_ADMISSION_RETRY_WIRE_INVALID");
         admissionRetryWires.push(proof);
       }else if(msg.kind==="capacity_retry_wire"){
         const prior=capacityRefusals[0];
         if(config.mode!=="scout"||capacityRefusals.length!==1||capacityRetryWires.length||!prior||requests!==prior.model_request+1||usage!==prior.completed_model_usages||
            !historyProjections.some(p=>p.model_request===requests&&p.pressure_trigger_request===prior.model_request)||
            msg.prior_wire_sha256!==prior.wire_sha256||msg.wire_sha256===prior.wire_sha256||typeof msg.wire_sha256!=="string"||!/^[a-f0-9]{64}$/.test(msg.wire_sha256)||
            !Number.isSafeInteger(msg.wire_bytes)||!Number.isSafeInteger(msg.prior_wire_bytes)||msg.wire_bytes<1||msg.wire_bytes>=msg.prior_wire_bytes||msg.prior_wire_bytes!==prior.wire_bytes)fail("PYDANTIC_SCOUT_CAPACITY_RETRY_WIRE_INVALID");
         capacityRetryWires.push({model_request:requests,wire_sha256:msg.wire_sha256,prior_wire_sha256:msg.prior_wire_sha256,wire_bytes:msg.wire_bytes,prior_wire_bytes:msg.prior_wire_bytes});
       }else if(msg.kind==="provider_observation"){
         // One observed terminal numeric projection bound to the current
         // already validated support receipt, before its MODEL_USAGE event.
         if(!workerSupport||supportReceipts.length!==requests-refusedRequests()||usage!==requests-1-refusedRequests()||
            !supportReceipts.length||Object.hasOwn(supportReceipts.at(-1),"provider_observation"))fail("PYDANTIC_SUPPORT_RECEIPT_INVALID");
         const row=supportReceipts.at(-1);
         row.provider_observation=require("../adapters/provider-telemetry.js").nativeCoderObservation(msg.events,row.support);
       }else if(msg.kind==="scout_worker_failure"||msg.kind==="candidate_worker_failure"){
         if(!workerSupport||(config.mode==="scout")!==(msg.kind==="scout_worker_failure")||Object.keys(msg).sort().join("|")!=="http_status|kind|model_request|phase|wire_sha256"||msg.model_request!==requests||requests<1||usage>requests||supportReceipts.length>requests||skillObservations.length!==requests||capacityRefusals.some(r=>r.model_request===requests)||msg.phase==="SSE_TERMINAL_OBSERVED"&&config.mode==="scout"&&!scoutStreaming)fail("PYDANTIC_OWNER_PROTOCOL_INVALID");
         workerFailure=require("./native-scout-owner-failure.js").validateNativeScoutWorkerFailure({schema:"debugai.native-scout-worker-failure/v1",authority:"SDK_WORKER_OBSERVATION_ONLY",binding_digest:config.binding_digest,phase:msg.phase,model_request:requests,http_status:msg.http_status,wire_sha256:msg.wire_sha256});
         if(!workerFailure)fail("PYDANTIC_OWNER_PROTOCOL_INVALID");
       }else if(msg.kind==="scout_terminal_empty"){
         if(config.mode!=="scout"||!scoutStreaming||!workerSupport||Object.keys(msg).sort().join("|")!=="finish_reason|kind|model_request"||!["stop","length"].includes(msg.finish_reason)||msg.model_request!==requests||requests<1||usage!==requests||tools!==0||observations.length!==0||capacityRefusals.length!==0||capacityRetryWires.length!==0||supportReceipts.length!==requests||skillObservations.length!==requests||!supportReceipts.every(r=>Object.hasOwn(r,"provider_observation")))fail("PYDANTIC_SCOUT_TERMINAL_EMPTY_INVALID");
         terminalEmpty=require("./native-scout-terminal-empty.js").validateNativeScoutTerminalEmpty({schema:"debugai.native-scout-terminal-empty/v1",authority:"SDK_TERMINAL_OBSERVATION_ONLY",stream:true,model_request:requests,completed_model_usages:usage,completed_tool_requests:0,finish_reason:msg.finish_reason});
         if(!terminalEmpty)fail("PYDANTIC_SCOUT_TERMINAL_EMPTY_INVALID");
       }else if(msg.kind==="skill_observation"){
         // SDK-observed active capabilities only. The worker cannot enlarge
         // the fixed catalog; knowledge of a procedure grants no tool scope.
         if(!skillCatalog||!Array.isArray(msg.ids)||msg.ids.some(id=>!skillCatalog.includes(id))||new Set(msg.ids).size!==msg.ids.length||skillObservations.length!==requests)fail("PYDANTIC_SKILL_OBSERVATION_INVALID");
         skillObservations.push([...msg.ids].sort());
       }else if(msg.kind==="scout_history_projection"){
         if(!executeScoutTool||!workerSupport||config.mode!=="scout"||supportReceipts.length!==requests-refusedRequests()||usage!==requests-refusedRequests())fail("PYDANTIC_SCOUT_HISTORY_BINDING_MISMATCH");
         const currentSupport=supportReceipts.at(-1)?.support,priorPressure=historyProjections.find(p=>Number.isSafeInteger(p.pressure_trigger_request))?.pressure_trigger_request??null;
         const matched=matchScoutSourceHistory(msg.results,observations,usage+capacityRefusals.length,requests);
         value=projectMatchedScoutSourceHistory(matched,currentSupport,requests,priorPressure!==null);
         historyWireOrder={model_request:requests+1,rows:matched.map(entry=>entry.result),projection:value};
         const projected=value.filter(Boolean);
         if(projected.length)historyProjections.push({model_request:requests+1,pressure_trigger_request:priorPressure??(scoutSourceHistoryPressure(currentSupport)?requests:null),authority:"REFERENCE_VIEW_ONLY",pages:projected.map(p=>({evidence_id:p.evidence_id,result_sha256:p.digest,source_rehydrate:p.source_rehydrate,...(p.retained_full_copy_in_request?{retained_full_copy_in_request:true}:{})})),prior_input_tokens:currentSupport.input_tokens,context_tokens:currentSupport.context_tokens});
       }else if(msg.kind==="role_tool"){
         if(!executeScoutTool||typeof msg.tool!=="string"||!msg.arguments||typeof msg.arguments!=="object"||Array.isArray(msg.arguments)||
            requests<1||usage!==requests-refusedRequests())fail("PYDANTIC_SCOUT_TOOL_INVALID");
         const record=await executeScoutTool(msg.tool,msg.arguments);
         if(!record||record.request?.tool!==msg.tool||contentHash(record.request.arguments)!==contentHash(msg.arguments)||!record.effect_id)fail("PYDANTIC_SCOUT_TOOL_RECEIPT_INVALID");
         observations.push({round:observations.length+1,model_request:requests,results:[record]});value=record.result;
       }else if(msg.kind==="fs"){
         if(!broker)fail("PYDANTIC_SCOUT_FILESYSTEM_FORBIDDEN");try{value=await broker.operate(msg,{toolCallId:currentToolCallId});}catch(error){if(["ACCESS_DENIED","NOT_FOUND"].includes(error.code)){child.stdin.write(JSON.stringify({ok:false,code:error.code})+"\n");continue;}throw error;}
       }else if(msg.kind==="complete"){
         if(msg.model_calls!==requests||msg.tool_calls!==tools||msg.events!==events||usage!==requests-refusedRequests()||requests<1||skillCatalog&&skillObservations.length!==requests||workerSupport&&supportReceipts.length!==requests-refusedRequests()||capacityRefusals.length!==capacityRetryWires.length||admissionRefusals.length!==admissionRetryWires.length)fail("PYDANTIC_OWNER_ACCOUNTING_MISMATCH");
         final=msg;
       }else fail("PYDANTIC_OWNER_PROTOCOL_INVALID");
       child.stdin.write(JSON.stringify({ok:true,value})+"\n");if(final)child.stdin.end();
     }
     const {code:exitCode}=await done;
     if(terminalEmpty&&exitCode===1&&!final&&!spawnFailed&&!childError&&!stdinWriteFailed&&!ownerTimeout)throw Object.assign(Error("PYDANTIC_SCOUT_TERMINAL_EMPTY"),{code:"PYDANTIC_SCOUT_TERMINAL_EMPTY",native_scout_terminal_empty:terminalEmpty});
     if(exitCode!==0||!final||spawnFailed||childError||stdinWriteFailed||ownerTimeout||workerFailure)throw ownerUnknown();
     const rows=[...toolObservations.values()];
     if(config.mode!=="scout"&&rows.some(row=>row.status!=="RETURNED")){
       const failure=require("./native-scout-owner-failure.js").validateNativeCandidateOwnerFailure({schema:"debugai.native-candidate-owner-failure/v1",authority:"LOCAL_OWNER_ERROR_ONLY",binding_digest:config.binding_digest,owner_error_code:"PYDANTIC_TOOL_OUTCOME_NOT_CONFIRMED",lifecycle:{schema:"debugai.native-candidate-owner-lifecycle/v1",authority:"OWNER_SUBPROCESS_OBSERVATION_ONLY",binding_digest:config.binding_digest,exit_kind:"COMPLETE_WITH_UNCONFIRMED_TOOL",exit_code:0,signal:null,model_requests:requests,completed_model_usages:usage,tool_requests:tools,support_receipts:supportReceipts.length,skill_observations:skillObservations.length},worker:null,tool_observations:rows});
       if(failure)throw Object.assign(Error("PYDANTIC_TOOL_OUTCOME_NOT_CONFIRMED"),{code:"PYDANTIC_TOOL_OUTCOME_NOT_CONFIRMED",native_candidate_owner_failure:failure});
       fail("PYDANTIC_TOOL_OUTCOME_NOT_CONFIRMED");
     }
     if(broker){
       if(broker.eagerSkills.some(id=>!skillObservations[0]?.includes(id)))fail("PYDANTIC_EAGER_SKILL_ACTIVATION_NOT_OBSERVED");
       for(const row of rows.filter(item=>item.tool==="load_capability")){
         const next=skillObservations[toolRequestModelRequests.get(row.event_id)??-1];
         if(!row.requested_capability_id||!next?.includes(row.requested_capability_id))fail("PYDANTIC_CAPABILITY_ACTIVATION_NOT_OBSERVED");
       }
     }
     return {final,events,requests,supportReceipts,observations,skillObservations,historyProjections,capacityRefusals,capacityRetryWires,admissionRefusals,admissionRetryWires,toolObservations:rows,scratchEffectObservations:broker?.scratchEffects?.()??[]};
   }finally{clearTimeout(timer);if(child&&child.exitCode===null&&child.signalCode===null)child.kill("SIGKILL");}
 }
 async function dispatch({binding,repo,task,packet,accountDispatch,loadEnvelope,settleEnvelope,effectRecorder=null,previousCandidate=null}){
   if(binding.owner_route_binding!==route_binding||contentHash(binding.public_asset)!==contentHash(PYDANTIC_ASSET)||binding.model!==gate.model_id||sha(task)!==binding.native_task_sha256||typeof accountDispatch!=="function")fail("PYDANTIC_OWNER_BINDING_MISMATCH");
   if(typeof settleEnvelope!=="function")fail("PYDANTIC_OWNER_DURABLE_STORE_REQUIRED");
   if(reconcile({binding,loadEnvelope}))fail("PYDANTIC_OWNER_ALREADY_SETTLED");
   const source=repoPolicy.assertRepo(repo);if(repositorySnapshotId(source)!==binding.repository_revision||git(source,["rev-parse","HEAD"]).toString().trim()!==binding.source_revision)fail("PYDANTIC_SOURCE_REVISION_MISMATCH");
   const root=fs.mkdtempSync(path.join(os.tmpdir(),"lord-coder-"));
   let broker=null,settlementStarted=false;
   try{
     const deleteHashes=Object.create(null);
     if(packet!==undefined){
       const {assertPatchPacket,assertPatchRequirements}=require("./runtime-packets.js");
       assertPatchPacket(packet);
       if(packet.schema!=="debugai.patch-packet/v2"||packet.packet_digest!==binding.packet_digest||packet.payload.run_id!==binding.run_id||packet.payload.repository_revision!==binding.repository_revision||contentHash(packet.payload.paths)!==contentHash(binding.selected_paths))fail("PYDANTIC_OWNER_PACKET_MISMATCH");
       const {binding_digest,...bindingBody}=binding;
       if(contentHash(bindingBody)!==binding_digest)fail("PYDANTIC_OWNER_BINDING_MISMATCH");
       // Existing PatchService requires original caller delete/remove intent;
       // don't promote model-generated instructions into deletion authority.
       const {hasExplicitDeletionIntent}=require("../../orchestrator/patch-core.js");
       const deletionIntent=packet.payload.requirement_contract?.input?.verbatim_request;
       if(typeof deletionIntent==="string"){
         for(const rel of binding.selected_paths){
           // A mention of deletion (e.g. "do not delete") is not authority.
           if(!hasExplicitDeletionIntent(deletionIntent,rel))continue;
           const sha256=packet.payload.precondition_hashes[rel];
           if(typeof sha256!=="string"||! /^[a-f0-9]{64}$/.test(sha256))continue;
           try{assertPatchRequirements(packet,{operations:[{type:"delete",path:rel}]});}catch{continue;}
           deleteHashes[rel]=sha256;
         }
       }
     }
     let repairOperations=[],repairBase=null;
     if(binding.repair_base){
       const prior=binding.repair_base;
       if(!packet||!previousCandidate||Object.keys(prior).sort().join(",")!=="candidate_hash,candidate_id"||binding.work_id!=="repair:"+prior.candidate_id||binding.attempt<2||previousCandidate.id!==prior.candidate_id||previousCandidate.candidate_hash!==prior.candidate_hash||previousCandidate.repo!==source||previousCandidate.requirement_binding?.packet_digest!==packet.packet_digest||previousCandidate.requirement_binding?.payload?.run_id!==binding.run_id)fail("PYDANTIC_REPAIR_BASE_MISMATCH");
       require("../../orchestrator/patch-plan-core.js").assertBoundCandidatePlans(previousCandidate);
       require("./runtime-packets.js").assertPatchRequirements(packet,{operations:previousCandidate.operations,repositoryRevision:repositorySnapshotId(source)});
       repairOperations=require("./sandbox-patch-candidate.js").isolatedOperations(previousCandidate).operations;
       if(repairOperations.some(op=>!binding.selected_paths.includes(op.path)||(op.type==="create"?Object.hasOwn(packet.payload.precondition_hashes,op.path):op.expected_sha256!==packet.payload.precondition_hashes[op.path])||(op.type==="delete"&&deleteHashes[op.path]!==op.expected_sha256)))fail("PYDANTIC_REPAIR_BASE_MISMATCH");
       repairBase={...prior,authority:"PREVIOUS_CANDIDATE_LOCAL_OVERLAY"};
     }else if(previousCandidate!==null)fail("PYDANTIC_REPAIR_BASE_MISMATCH");
     broker=await createBroker({source,root,binding,task,phase:nativeCandidateSkillPhase({binding,packet,task}),deleteHashes,repairOperations,effectRecorder});
     const assessment=require("./native-repair-assessment.js"),assessmentScope=assessment.scopeFor(binding,task);
     const {final,events,requests,supportReceipts,skillObservations,toolObservations,scratchEffectObservations}=await invokeSdk({root,config:{binding_digest:binding.binding_digest,task:projectNativeCandidateTask(task,packet,binding),selected_paths:[...binding.selected_paths],delete_hashes:deleteHashes,discard_prior_create_hashes:broker.discardHashes,skills:broker.skills,recommended_skills:broker.recommendedSkills,eager_skill_instructions:broker.eagerSkillInstructions,...(assessmentScope?{repair_assessment:assessmentScope}:{})},broker,accountDispatch});
     const repairAssessment=assessment.fromVisibleOutput(binding,task,final.result);
     if(repositorySnapshotId(source)!==binding.repository_revision)fail("PYDANTIC_SOURCE_REVISION_MISMATCH");
     const patch_bytes=broker.patch(),receipt_bytes=Buffer.from(JSON.stringify({schema:"ai-core.pydantic-coder-candidate-receipt/v1",public_asset:PYDANTIC_ASSET,task,model:binding.model,source_revision:binding.source_revision,status:"Idle",steps:events,model_calls:requests,execution_identity:{model:binding.model,source_revision:binding.source_revision},candidate:{revision:binding.source_revision,bytes:patch_bytes.length,patch_sha256:sha(patch_bytes)},snapshot_digest:broker.snapshot_digest,...(repairBase?{repair_base:repairBase}:{}),tool_observation:{schema:"debugai.pydantic-tool-observation/v1",authority:"SDK_EXECUTION_OBSERVATION_ONLY",rows:toolObservations},...(scratchEffectObservations.length?{candidate_effect_observation:{schema:"debugai.native-candidate-effect-observation/v1",authority:"RUN_AUTHORITY_EFFECT_LEDGER",rows:scratchEffectObservations}}:{}),skill_observation:{schema:"debugai.pydantic-skill-observation/v1",catalog:broker.skills,recommended:broker.recommendedSkills,active_on_model_request:skillObservations,authority:"PROCEDURE_ACTIVATION_ONLY"},...(support?{support_receipts:supportReceipts}:{}),...(repairAssessment?{repair_assessment:repairAssessment}:{}),authority:"CANDIDATE_ONLY_NOT_ACCEPTANCE"}));
     const envelope={binding_digest:binding.binding_digest,receipt_sha256:sha(receipt_bytes),patch_sha256:sha(patch_bytes),receipt_bytes,patch_bytes};
     settlementStarted=true;
     await settleEnvelope(envelope);
     const saved=reconcile({binding,loadEnvelope});
     if(!saved||contentHash(makeOwnerEnvelopePayload(saved,binding))!==contentHash(makeOwnerEnvelopePayload(envelope,binding)))fail("PYDANTIC_OWNER_RECEIPT_NOT_OBSERVED");
     // This rotating store is telemetry only; its failure cannot lose a settled effect.
     try{runtimeEvidence.write(binding.run_id,RECEIPT_TYPE,{binding_digest:binding.binding_digest,receipt_sha256:saved.receipt_sha256,patch_sha256:saved.patch_sha256});}catch{}
     return saved;
   }catch(error){
     // Never create a partial receipt after settlement may have occurred.
     // A genuinely failed invocation may preserve only owner-acknowledged
     // latest selected scratch bytes. This cannot complete, retry or apply.
     if(!settlementStarted&&broker&&packet&&typeof effectRecorder?.retainPartial==="function"){
       let diagnostic=null;
       try{
         if(repositorySnapshotId(source)!==binding.repository_revision||git(source,["rev-parse","HEAD"]).toString().trim()!==binding.source_revision)fail("PYDANTIC_SOURCE_REVISION_MISMATCH");
         const entries=broker.partialEntries();
         if(entries.some(e=>!binding.selected_paths.includes(e.path)||(packet.payload.precondition_hashes[e.path]??null)!==e.before_sha256))fail("PYDANTIC_PARTIAL_SOURCE_MISMATCH");
         if(entries.length)diagnostic={status:"PRESERVED",...await effectRecorder.retainPartial({binding,packet,entries,failureCode:error?.code,outcomeUnknown:error?.outcome_unknown===true})};
       }catch{diagnostic={status:"NOT_PRESERVED",binding_digest:binding.binding_digest};}
       if(diagnostic)try{runtimeEvidence.write(binding.run_id,"native_candidate_partial_diagnostic",diagnostic);}catch{}
     }
     throw error;
   }finally{fs.rmSync(root,{recursive:true,force:true});}
 }
 function reconcileScout({binding,loadEnvelope}){
   if(binding.owner_route_binding!==route_binding||typeof loadEnvelope!=="function")fail("PYDANTIC_SCOUT_BINDING_MISMATCH");
   const receipt=loadEnvelope();if(receipt===null)return null;
   if(receipt?.binding_digest!==binding.binding_digest||receipt.schema!=="debugai.pydantic-scout-receipt/v1")fail("PYDANTIC_SCOUT_RECEIPT_INVALID");return receipt;
 }
 async function dispatchScout({binding,system,user,selectedSkillIds,tools,executeScoutTool,accountDispatch,loadEnvelope,settleEnvelope,sourceContext,settleCapacityRefusal=null,settleAdmissionRefusal=null,settleTransportFailure=null}){
   if(binding.owner_route_binding!==route_binding||binding.model!==gate.model_id||contentHash({system,user,selectedSkillIds,tools,skillCatalog:scoutSkillCatalog(user)})!==binding.input_digest||typeof executeScoutTool!=="function"||typeof accountDispatch!=="function")fail("PYDANTIC_SCOUT_BINDING_MISMATCH");
   if(typeof settleEnvelope!=="function"||reconcileScout({binding,loadEnvelope}))fail("PYDANTIC_SCOUT_ALREADY_SETTLED");
   const root=fs.mkdtempSync(path.join(os.tmpdir(),"lord-scout-"));
   try{
     // Skills are the already admitted role-specific procedure descriptors.
     // No source is mounted here: all source operations are actual owner tools.
     const procedures=scoutSkillCatalog(user);
     if(!Array.isArray(selectedSkillIds)||!selectedSkillIds.length||selectedSkillIds.some(id=>!procedures.some(s=>s.id===id))||new Set(selectedSkillIds).size!==selectedSkillIds.length)fail("PYDANTIC_SCOUT_SKILL_NOT_ADMITTED");
     const workerSupport=support?{...support,purpose:"code_scout"}:null;
     let wireUser=projectNativeScoutTask(user);
     if(sourceContext&&tools.includes("source.read")){
       const repo=repoPolicy.assertRepo(sourceContext.repo);
       const projected=projectNativeGraphScoutEvidence(wireUser,{records:sourceContext.records,repo,revision:binding.repository_revision});
       if(projected!==wireUser&&repositorySnapshotId(repo,{allowMissingGitMarker:true})!==binding.repository_revision)fail("PYDANTIC_SCOUT_REPOSITORY_BINDING_MISMATCH");
       wireUser=projected;
     }
     const {final,requests,supportReceipts,observations,skillObservations,historyProjections,capacityRefusals,capacityRetryWires,admissionRefusals,admissionRetryWires}=await invokeSdk({root,config:{mode:"scout",...(scoutStreaming?{scout_streaming:true}:{}),binding_digest:binding.binding_digest,task:wireUser,system,procedures,tools,recommended_skills:selectedSkillIds},broker:null,accountDispatch,executeScoutTool,workerSupport,settleCapacityRefusal,settleAdmissionRefusal,settleTransportFailure});
     if(typeof final.result!=="string"||!final.result.trim()||final.result.length>LIMIT)fail("PYDANTIC_SCOUT_RESULT_INVALID");
     const receipt={schema:"debugai.pydantic-scout-receipt/v1",binding_digest:binding.binding_digest,model:binding.model,authority:"MODEL_ASSESSMENT_ONLY",result:final.result,model_calls:requests,tool_calls:final.tool_calls,skill_observation:{schema:"debugai.pydantic-skill-observation/v1",catalog:procedures.map(s=>s.id),recommended:selectedSkillIds,active_on_model_request:skillObservations,authority:"PROCEDURE_ACTIVATION_ONLY"},...(historyProjections.length?{history_projection_observations:historyProjections}:{}),...(capacityRefusals.length?{capacity_refusals:capacityRefusals,capacity_retry_wires:capacityRetryWires}:{}),...(admissionRefusals.length?{admission_refusals:admissionRefusals,admission_retry_wires:admissionRetryWires}:{}),observations:observations.map(o=>({round:o.round,results:o.results.map(({request,effect_id,request_fingerprint,result})=>({request,effect_id,request_fingerprint,result_digest:contentHash(result)}))})),...(workerSupport?{support_observations:supportReceipts.map(r=>({support:r.support,audit:r.audit,...(r.provider_observation?{provider_observation:r.provider_observation}:{})}))}:{})};
     validateScoutSkillObservation(receipt.skill_observation,{task:user,selectedSkillIds,modelCalls:requests});
     const saved=await settleEnvelope(receipt);if(!saved||contentHash(saved)!==contentHash(receipt))fail("PYDANTIC_SCOUT_RECEIPT_NOT_OBSERVED");return saved;
   }finally{fs.rmSync(root,{recursive:true,force:true});}
 }
 return Object.freeze({route_binding,public_asset:PYDANTIC_ASSET,repair_overlay_schema:"debugai.pydantic-repair-base/v1",tool_observation_schema:"debugai.pydantic-tool-observation/v1",effect_observation_schema:"debugai.native-candidate-effect-observation/v1",dispatch,reconcile,dispatchScout,reconcileScout});
}
module.exports={projectNativeGraphScoutEvidence,projectScoutSourceHistory,stricterScoutCapacityProjection,nativeCandidateSkillPhase,projectNativeCandidateTask,projectNativeScoutTask,createPydanticCandidatePort,makeOwnerEnvelopePayload,readOwnerEnvelopePayload,scoutSkillCatalog,validateScoutSkillObservation};
