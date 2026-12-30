"use strict";
// Private, local diagnostic bytes; never a PatchService candidate, approval,
// completed native envelope, model input or replay authority. The existing
// RunAuthority writer owns both this sidecar and its metadata-only receipt.
const crypto=require("node:crypto");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {encodeEnvelope}=require("../../orchestrator/durable-primitives.js");
const {CANDIDATE_RETENTION_MS}=require("../patch-service.js");
const ROOT="private/candidate-scratch-partial", META="durable/candidate-scratch-partial";
const SCHEMA="debugai.native-candidate-partial-private/v1", RECEIPT="debugai.native-candidate-partial-receipt/v1";
const PURPOSE="DIAGNOSTIC_ONLY_NOT_ACCEPTED_NO_REPLAY";
const RAW_LIMIT=512*1024, STORE_LIMIT=16*1024*1024, FILE_LIMIT=32, CHUNK=48*1024;
const hash=b=>crypto.createHash("sha256").update(b).digest("hex");
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const err=code=>Object.assign(Error(code),{code});
function privatePath(binding){if(!digest(binding))throw err("CANDIDATE_PARTIAL_BINDING_INVALID");return ROOT+"/"+binding+".json";}
function receiptPath(binding){return META+"/"+privatePath(binding).split("/").pop();}
function policyRef(binding){privatePath(binding);return "native_partial_"+binding.slice(0,40);}
function ioFor(authority){const io=authority._requireDurable().io;if(!io||typeof io.listFiles!=="function")throw err("CANDIDATE_PARTIAL_DURABLE_IO_REQUIRED");return io;}
function privateFiles(authority){
 const files=ioFor(authority).listFiles(ROOT,{allowMissing:true,maxEntries:FILE_LIMIT+1,includeTemporary:true});
 if(files.length>FILE_LIMIT||files.some(f=>!/^private\/candidate-scratch-partial\/[a-f0-9]{64}\.json$/.test(f.relative)||!Number.isSafeInteger(f.byte_length)||f.byte_length<1))throw err("CANDIDATE_PARTIAL_STORE_LIMIT");
 return files;
}
function safeRel(rel){return typeof rel==="string"&&rel.length<=512&&!rel.includes("\\")&&!/[\x00-\x1f\x7f:]/.test(rel)&&!rel.split("/").some(p=>!p||p==="."||p==="..");}
function decodeChunks(chunks){
 if(!Array.isArray(chunks)||chunks.length<1||chunks.length>Math.ceil(RAW_LIMIT/CHUNK))throw err("CANDIDATE_PARTIAL_BYTES_INVALID");
 const bufs=chunks.map((v,i)=>{if(typeof v!=="string"||v.length>CHUNK*2)throw err("CANDIDATE_PARTIAL_BYTES_INVALID");const b=Buffer.from(v,"base64");if(b.toString("base64")!==v||b.length>CHUNK||(i<chunks.length-1&&b.length!==CHUNK))throw err("CANDIDATE_PARTIAL_BYTES_INVALID");return b;});
 const b=Buffer.concat(bufs);if(b.length>RAW_LIMIT||b.includes(0))throw err("CANDIDATE_PARTIAL_BYTES_INVALID");try{new TextDecoder("utf-8",{fatal:true}).decode(b);}catch{throw err("CANDIDATE_PARTIAL_BYTES_INVALID");}return b;
}
function chunksOf(bytes){if(!Buffer.isBuffer(bytes)||bytes.length>RAW_LIMIT)throw err("CANDIDATE_PARTIAL_BYTES_INVALID");const chunks=[];for(let i=0;i<bytes.length;i+=CHUNK)chunks.push(bytes.subarray(i,i+CHUNK).toString("base64"));return chunks.length?chunks:[""];}
function validatePrivate(record,path){
 if(!record||record.schema!==SCHEMA||record.authority!==PURPOSE||!record.owner||path!==privatePath(record.owner.binding_digest)||!Array.isArray(record.entries)||record.entries.length<1||record.entries.length>128||!Number.isSafeInteger(record.created_at)||record.created_at<0||record.retain_until!==record.created_at+CANDIDATE_RETENTION_MS||!["KNOWN_BUDGET_TERMINAL","UNKNOWN_OR_OTHER_TERMINAL"].includes(record.failure_class)||!digest(record.artifact_digest))throw err("CANDIDATE_PARTIAL_RECORD_INVALID");
 const {artifact_digest,...body}=record;if(contentHash(body)!==artifact_digest)throw err("CANDIDATE_PARTIAL_DIGEST_MISMATCH");
 const o=record.owner;if(typeof o.run_id!=="string"||!/^run_[A-Za-z0-9_-]+$/.test(o.run_id)||!Number.isSafeInteger(o.execution_epoch)||o.execution_epoch<0||typeof o.role_execution_id!=="string"||typeof o.attempt_id!=="string"||typeof o.work_id!=="string"||!Number.isSafeInteger(o.attempt)||o.attempt<1||!digest(o.packet_digest)||typeof o.repository_revision!=="string"||typeof o.source_revision!=="string"||!digest(o.graph_binding)||!digest(o.owner_route_binding)||!digest(o.native_task_sha256)||(o.repair_base!==null&&(!o.repair_base||!digest(o.repair_base.candidate_hash)||o.repair_base.candidate_id!=="patch_"+o.repair_base.candidate_hash.slice(0,24)))||!Array.isArray(o.selected_paths)||o.selected_paths.some(p=>!safeRel(p))||new Set(o.selected_paths).size!==o.selected_paths.length)throw err("CANDIDATE_PARTIAL_SCOPE_INVALID");
 let count=0;const paths=new Set();
 for(const e of record.entries){
   if(!e||!safeRel(e.path)||!o.selected_paths.includes(e.path)||paths.has(e.path)||!(e.before_sha256===null||digest(e.before_sha256))||!(e.after_sha256===null||digest(e.after_sha256))||e.before_sha256===e.after_sha256||!digest(e.effect_id)||!digest(e.effect_receipt_digest)||e.effect_receipt_ref!=="durable/candidate-scratch-effect/"+e.effect_id+".json")throw err("CANDIDATE_PARTIAL_ENTRY_INVALID");
   paths.add(e.path);
   if(e.after_sha256===null){if(e.chunks!==null||e.before_sha256===null||e.bytes!==0)throw err("CANDIDATE_PARTIAL_DELETE_INVALID");}
   else{const b=decodeChunks(e.chunks);if(b.length!==e.bytes||hash(b)!==e.after_sha256)throw err("CANDIDATE_PARTIAL_BYTES_MISMATCH");count+=b.length;}
 }
 if(count>RAW_LIMIT)throw err("CANDIDATE_PARTIAL_BYTES_LIMIT");
 return record;
}
function metadataFor(record){
 const {owner,entries,artifact_digest,created_at,retain_until,failure_class}=record;
 return {schema:RECEIPT,authority:PURPOSE,run_id:owner.run_id,owner,artifact_ref:privatePath(owner.binding_digest),policy_ref:policyRef(owner.binding_digest),artifact_digest,created_at,retain_until,failure_class,entries:entries.map(({chunks,...e})=>e)};
}
function assertEffectScope({authority,owner,row,entry}){
 const {effectRecordPath,candidateScratchEffectResultPath}=require("./durable-tool-effects.js");
 if(!row||row.status!=="SUCCEEDED"||!digest(row.effect_id)||row.receipt_ref!==candidateScratchEffectResultPath(row.effect_id)||!digest(row.receipt_digest))throw err("CANDIDATE_PARTIAL_EFFECT_INVALID");
 const effect=authority.readDurableRecord(effectRecordPath(row.effect_id),{expectedSchema:"effect-record/v1",allowMissing:true});
 const result=authority.readDurableRecord(row.receipt_ref,{expectedSchema:"debugai.native-candidate-scratch-result/v1",allowMissing:true});
 if(!effect||!result||effect.run_id!==owner.run_id||effect.role_execution_id!==owner.role_execution_id||effect.work_unit_id!==owner.work_id||effect.producing_attempt_id!==owner.attempt_id||effect.input_binding_digest!==owner.binding_digest||effect.repo_snapshot_id!==owner.repository_revision||effect.status!=="SUCCEEDED"||effect.result_ref!==row.receipt_ref||effect.result_digest!==row.receipt_digest||contentHash(result)!==row.receipt_digest||result.summary?.path!==entry.path||result.status!=="SUCCEEDED")throw err("CANDIDATE_PARTIAL_EFFECT_SCOPE_MISMATCH");
 if(entry.after_sha256===null){
   if(row.operation!=="candidate.scratch.remove"||result.summary.expected_sha256!==entry.before_sha256)throw err("CANDIDATE_PARTIAL_EFFECT_SCOPE_MISMATCH");
 }else if(row.operation!=="candidate.scratch.write"||result.summary.after_sha256!==entry.after_sha256||result.summary.bytes!==entry.bytes)throw err("CANDIDATE_PARTIAL_EFFECT_SCOPE_MISMATCH");
}
async function retainPrivatePartial({authority,scope,binding,packet,entries,failureCode,outcomeUnknown,verify}){
 const {binding_digest,...bindingBody}=binding||{};
 if(!digest(binding_digest)||contentHash(bindingBody)!==binding_digest||binding.run_id!==scope.runId||binding.work_id!==scope.workUnitId||binding.repository_revision!==scope.repoSnapshotId||binding_digest!==scope.inputBindingDigest)throw err("CANDIDATE_PARTIAL_SCOPE_INVALID");
 const {assertPatchPacket,assertPatchRequirements}=require("./runtime-packets.js");
 assertPatchPacket(packet);
 if(packet.schema!=="debugai.patch-packet/v2"||packet.packet_digest!==binding.packet_digest||packet.payload.run_id!==scope.runId||packet.payload.repository_revision!==scope.repoSnapshotId||contentHash(packet.payload.paths)!==contentHash(binding.selected_paths))throw err("CANDIDATE_PARTIAL_PACKET_MISMATCH");
 const previous=authority.loadDurable(scope.runId);
 if(previous.state.execution_epoch!==scope.executionEpoch||previous.state.job_status==="CANCELLED")throw err("CANDIDATE_PARTIAL_EPOCH_FENCED");
 if(!Array.isArray(entries)||entries.length<1||entries.length>128)throw err("CANDIDATE_PARTIAL_ENTRY_INVALID");
 const owner={run_id:scope.runId,execution_epoch:scope.executionEpoch,role_execution_id:scope.roleExecutionId,attempt_id:scope.attemptId,work_id:scope.workUnitId,attempt:binding.attempt,binding_digest,packet_digest:binding.packet_digest,repository_revision:binding.repository_revision,source_revision:binding.source_revision,graph_binding:binding.graph_binding,owner_route_binding:binding.owner_route_binding,native_task_sha256:binding.native_task_sha256,repair_base:binding.repair_base??null,selected_paths:[...binding.selected_paths]};
 verify({schema:"debugai.native-candidate-effect-observation/v1",authority:"RUN_AUTHORITY_EFFECT_LEDGER",rows:entries.map(e=>e.row)});
 let rawBytes=0;for(const e of entries){if(!e||e.after_bytes!==null&&!Buffer.isBuffer(e.after_bytes))throw err("CANDIDATE_PARTIAL_BYTES_INVALID");rawBytes+=e.after_bytes?.length||0;if(rawBytes>RAW_LIMIT)throw err("CANDIDATE_PARTIAL_BYTES_LIMIT");}
 const encoded=entries.map(e=>{
   const b=e.after_bytes;if(b!==null&&!Buffer.isBuffer(b))throw err("CANDIDATE_PARTIAL_BYTES_INVALID");
   if(!binding.selected_paths.includes(e.path)||(packet.payload.precondition_hashes[e.path]??null)!==e.before_sha256)throw err("CANDIDATE_PARTIAL_SOURCE_MISMATCH");
   assertPatchRequirements(packet,{operations:[{type:b===null?"delete":e.before_sha256===null?"create":"replace",path:e.path}],repositoryRevision:scope.repoSnapshotId});
   if(b===null&&!require("../../orchestrator/patch-core.js").hasExplicitDeletionIntent(packet.payload.requirement_contract?.input?.verbatim_request||"",e.path))throw err("CANDIDATE_PARTIAL_DELETE_NOT_ADMITTED");
   const entry={path:e.path,before_sha256:e.before_sha256,after_sha256:b===null?null:hash(b),bytes:b===null?0:b.length,chunks:b===null?null:chunksOf(b),effect_id:e.row.effect_id,effect_receipt_ref:e.row.receipt_ref,effect_receipt_digest:e.row.receipt_digest};
   assertEffectScope({authority,owner,row:e.row,entry});
   return entry;
 });
 const now=Date.now(),body={schema:SCHEMA,authority:PURPOSE,owner,created_at:now,retain_until:now+CANDIDATE_RETENTION_MS,failure_class:!outcomeUnknown&&/^RUN_BUDGET_[A-Z0-9_]+$/.test(failureCode||"")?"KNOWN_BUDGET_TERMINAL":"UNKNOWN_OR_OTHER_TERMINAL",entries:encoded};
 const record=validatePrivate({...body,artifact_digest:contentHash(body)},privatePath(binding_digest)),meta=metadataFor(record);
 const io=ioFor(authority),files=privateFiles(authority),size=Buffer.byteLength(encodeEnvelope(record),"utf8");
 if(files.length>=FILE_LIMIT||files.reduce((n,f)=>n+f.byte_length,0)+size>STORE_LIMIT||files.some(f=>f.relative===meta.artifact_ref)||previous.manifest.policy_refs?.[meta.policy_ref]!==undefined||authority.readDurableRecord(receiptPath(binding_digest),{allowMissing:true})!==null)throw err("CANDIDATE_PARTIAL_STORE_LIMIT_OR_EXISTS");
 // Local private data is written and authenticated before publishing its
 // metadata. A failed CAS leaves only a bounded orphan, never a receipt.
 io.writeImmutableRecord(meta.artifact_ref,record);
 const saved=io.readRecord(meta.artifact_ref,{expectedSchema:SCHEMA});
 if(contentHash(validatePrivate(saved,meta.artifact_ref))!==contentHash(record))throw err("CANDIDATE_PARTIAL_READBACK_MISMATCH");
 const current=authority.loadDurable(scope.runId);
 if(current.state.execution_epoch!==scope.executionEpoch||current.state.generation!==previous.state.generation||current.state.job_status==="CANCELLED")throw err("CANDIDATE_PARTIAL_EPOCH_FENCED");
 await authority.commitDurable({runId:scope.runId,expectedGeneration:previous.state.generation,manifestPatch:{policy_refs:{[meta.policy_ref]:receiptPath(binding_digest)}},immutableRecords:[{path:receiptPath(binding_digest),record:meta}]});
 const observed=authority.readDurableRecord(receiptPath(binding_digest),{expectedSchema:RECEIPT});
 if(contentHash(observed)!==contentHash(meta)||authority.loadDurable(scope.runId).manifest.policy_refs?.[meta.policy_ref]!==receiptPath(binding_digest))throw err("CANDIDATE_PARTIAL_RECEIPT_NOT_OBSERVED");
 return {artifact_digest:record.artifact_digest,binding_digest,authority:PURPOSE,entries:encoded.length};
}
// Collection runs only inside the existing archive-authorized durable GC path.
// No unknown, active, protected, age-only or owner-absent removal.
function privatePartialsForGc({authority,item,current,gate,records,now}){
 const files=privateFiles(authority),io=ioFor(authority),out=[];
 const metadata=records.filter(x=>x.record?.schema===RECEIPT);
 for(const file of files){
   const record=validatePrivate(io.readRecord(file.relative,{expectedSchema:SCHEMA}),file.relative);
   if(record.owner.run_id!==item.run_id)continue;
   const meta=metadata.find(x=>x.path===receiptPath(record.owner.binding_digest));
   if(record.owner.repair_base!==null&&records.some(x=>x.path!==meta?.path&&JSON.stringify(x.record).includes(record.owner.repair_base.candidate_id)))return {eligible:false,reason:"CANDIDATE_PARTIAL_ROLLBACK_REFERENCE_PROTECTED"};
   if(record.owner.execution_epoch!==current.state.execution_epoch||record.failure_class!=="KNOWN_BUDGET_TERMINAL"||now<record.retain_until||
      !["DONE","BLOCKED","FAILED"].includes(current.state.job_status)||current.manifest.job?.status!==current.state.job_status||
      require("./durable-run-archive.js").personalContinuationArchiveHold(authority,current)||
      Object.values(current.manifest.workflow_input_refs||{}).includes(file.relative)||
      Object.values(current.manifest.snapshot_refs||{}).includes(file.relative)||
      Object.values(current.manifest.policy_refs||{}).includes(file.relative))return {eligible:false,reason:"CANDIDATE_PARTIAL_PROTECTED"};
   for(const ref of Object.values(current.manifest.role_execution_refs||{})){
     if(!ref?.latest_checkpoint_ref)return {eligible:false,reason:"CANDIDATE_PARTIAL_PROTECTED"};
     const checkpoint=authority.readDurableRecord(ref.latest_checkpoint_ref,{expectedSchema:"role-checkpoint/v1",allowMissing:true});
     if(!checkpoint||checkpoint.run_id!==item.run_id||!["ROLE_DONE","STOPPED"].includes(checkpoint.role_status))return {eligible:false,reason:"CANDIDATE_PARTIAL_PROTECTED"};
   }
   // A committed receipt must be included in the exact acknowledged archive;
   // an orphan has no receipt and no matching RunAuthority reference.
   if(meta){if(!gate.archivedPaths.has(meta.path)||contentHash(meta.record)!==contentHash(metadataFor(record)))throw err("CANDIDATE_PARTIAL_GC_RECEIPT_MISMATCH");const ref=current.manifest.policy_refs?.[meta.record.policy_ref];if(ref!==undefined&&ref!==meta.path)throw err("CANDIDATE_PARTIAL_GC_RECEIPT_MISMATCH");}
   else if(current.manifest.policy_refs?.[policyRef(record.owner.binding_digest)]!==undefined||Object.values(current.manifest.policy_refs||{}).includes(receiptPath(record.owner.binding_digest))||records.some(x=>x.path===receiptPath(record.owner.binding_digest)||x.record?.artifact_ref===file.relative))return {eligible:false,reason:"CANDIDATE_PARTIAL_ORPHAN_REFERENCED"};
   out.push({path:file.relative,digest:contentHash(record)});
 }
 for(const meta of metadata)if(!out.some(x=>x.path===meta.record.artifact_ref))throw err("CANDIDATE_PARTIAL_GC_ARTIFACT_MISSING");
 return {eligible:true,records:out};
}
function validatePrivateGcRows(rows){
 if(!Array.isArray(rows)||rows.length>FILE_LIMIT)throw err("CANDIDATE_PARTIAL_GC_PLAN_INVALID");
 const seen=new Set();for(const x of rows)if(!x||typeof x.path!=="string"||!/^private\/candidate-scratch-partial\/[a-f0-9]{64}\.json$/.test(x.path)||!digest(x.digest)||seen.has(x.path))throw err("CANDIDATE_PARTIAL_GC_PLAN_INVALID");else seen.add(x.path);
 return rows;
}
function removePlannedPrivatePartials(authority,plan){
 const rows=validatePrivateGcRows(plan.private_partials||[]);if(!rows.length)return;
 const io=ioFor(authority);
 for(const x of rows){
   const record=io.readRecord(x.path,{expectedSchema:SCHEMA,allowMissing:true});
   if(record===null)continue; // the persisted GC plan already authorized this exact deletion
   if(validatePrivate(record,x.path).owner.run_id!==plan.run_id||record.owner.execution_epoch!==plan.expected_execution_epoch||record.failure_class!=="KNOWN_BUDGET_TERMINAL"||record.retain_until>plan.created_at||contentHash(record)!==x.digest)throw err("CANDIDATE_PARTIAL_GC_RECORD_CHANGED");
   if(io.removeFile(x.path)!==true)throw err("CANDIDATE_PARTIAL_GC_REMOVE_FAILED");
 }
}
module.exports={retainPrivatePartial,privatePartialsForGc,validatePrivateGcRows,removePlannedPrivatePartials,privatePath,receiptPath,policyRef,validatePrivate,metadataFor,SCHEMA,RECEIPT};
