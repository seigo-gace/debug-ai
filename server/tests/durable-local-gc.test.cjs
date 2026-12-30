"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {runStatePath,manifestPath}=require("../../orchestrator/commit-protocol.js");
const {archiveReceiptPath}=require("../control/durable-run-archive.js");
const {GC_PLAN_SCHEMA,gcArchivedTerminalRuns}=require("../control/storage-retention.js");

function fixture({generation=6,epoch=2,eligibleAt=100,extraRecord=null,failRemoveAt=null}={}){
  const runId="run_done",manifestId="man_after_archive",sourceManifestId="man_before_archive",receiptRef=archiveReceiptPath(runId),statePath=runStatePath(runId),manifestRecordPath=manifestPath(manifestId),sourceManifestPath=manifestPath(sourceManifestId),archiveDigest="archive_digest_1";
  const state={schema:"run-state/v2",run_id:runId,job_status:"DONE",generation,execution_epoch:epoch,last_commit_id:"cmt_archive",execution_ref:{manifest_id:manifestId,digest:"manifest_digest"}};
  const manifest={schema:"execution-manifest/v1",manifest_id:manifestId,run_id:runId,job:{status:"DONE",finished_at:1},workflow_input_refs:{},role_execution_refs:{},policy_refs:{archive_receipt_ref:receiptRef,archive_digest:archiveDigest,archive_completed_at:10,archive_source_generation:5}};
  const sourceManifest={...manifest,manifest_id:sourceManifestId,policy_refs:{}};
  const receipt={schema:"debugai.durable-archive-receipt/v1",run_id:runId,archive_digest:archiveDigest,record_count:4,tgserver_status:"accepted",source_generation:5,source_execution_epoch:2,source_manifest_id:sourceManifestId,expected_post_archive_generation:6,archived_at:10,eligible_for_local_gc_at:eligibleAt,record_index:[statePath,sourceManifestPath,"durable/commit/cmt_before.json","durable/role-result/rr_done.json"]};
  const initial=[{path:statePath,record:state},{path:manifestRecordPath,record:manifest},{path:sourceManifestPath,record:sourceManifest},{path:"durable/commit/cmt_before.json",record:{schema:"debugai.commit/v1",run_id:runId,commit_id:"cmt_before",generation:5}},{path:"durable/role-result/rr_done.json",record:{schema:"debugai.role-result/v1",run_id:runId}},{path:receiptRef,record:receipt},{path:"durable/commit/cmt_archive.json",record:{schema:"debugai.commit/v1",run_id:runId,commit_id:"cmt_archive",generation:6}}];if(extraRecord)initial.push(extraRecord);
  const records=new Map(initial.map(entry=>[entry.path,entry.record])),removed=[],legacy=[],plans=new Map(),privateRecords=new Map();let removeCalls=0;const item={run_id:runId,reason:"DONE",state,manifest};
  const authority={_requireDurable:()=>({io:{listFiles:prefix=>[...privateRecords].filter(([key])=>key.startsWith(prefix+"/")).map(([key,record])=>({relative:key,byte_length:Buffer.byteLength(JSON.stringify(record))})),readRecord:(key,{allowMissing=false}={})=>{if(privateRecords.has(key))return structuredClone(privateRecords.get(key));if(allowMissing)return null;throw Error("PRIVATE_MISSING");},removeFile:key=>{if(!privateRecords.delete(key))return false;removed.push(key);return true;}}}),durableEnabled:()=>true,inspectDurableRuns:()=>({terminal:[item],recoverable:[],incompatible:[]}),readDurableRecord:(path,{allowMissing=false}={})=>{if(records.has(path))return records.get(path);if(allowMissing)return null;throw new Error(`MISSING:${path}`);},loadDurable:()=>({state,manifest}),listDurableRunRecords:()=>[...records].map(([path,record])=>({path,record})),removeDurableRecord:path=>{removeCalls++;if(failRemoveAt!==null&&removeCalls===failRemoveAt)throw new Error("INJECTED_DELETE_FAILURE");if(!records.has(path))return false;records.delete(path);removed.push(path);return true;},writeGcPlan:plan=>{if(plans.has(plan.run_id)&&JSON.stringify(plans.get(plan.run_id))!==JSON.stringify(plan))throw new Error("PLAN_CONFLICT");plans.set(plan.run_id,structuredClone(plan));return{written:true};},listGcPlans:()=>[...plans.values()].map(x=>structuredClone(x)),removeGcPlan:id=>plans.delete(id),removeLegacyRunIndex:id=>{legacy.push(id);return true;}};
  return{authority,records,privateRecords,removed,legacy,plans,runId,receiptRef,statePath,manifestRecordPath,sourceManifestPath,setFailRemoveAt:value=>{failRemoveAt=value;removeCalls=0;}};
}

test("durable local GC deletes only a fully archived terminal bundle after the 72h fence",()=>{const f=fixture();const report=gcArchivedTerminalRuns({authority:f.authority,maxRuns:4,now:100});assert.equal(report.errors.length,0);assert.equal(report.deleted.length,1);assert.equal(report.deleted[0].run_id,f.runId);assert.equal(report.deleted[0].records_removed,7);assert.equal(new Set(f.removed).size,7);assert.equal(f.removed.at(-1),f.statePath);assert.deepEqual(f.legacy,[f.runId]);assert.equal(f.plans.size,0);});

test("durable local GC preserves the bundle before the receipt safety window",()=>{const f=fixture({eligibleAt:101});const report=gcArchivedTerminalRuns({authority:f.authority,now:100});assert.deepEqual(report.deleted,[]);assert.ok(report.skipped.some(x=>x.run_id===f.runId&&x.reason==="SAFETY_WINDOW"));assert.deepEqual(f.removed,[]);assert.equal(f.plans.size,0);});

test("durable local GC fails closed when generation changed after archive",()=>{const f=fixture({generation:7});const report=gcArchivedTerminalRuns({authority:f.authority,now:100});assert.deepEqual(report.deleted,[]);assert.ok(report.skipped.some(x=>x.run_id===f.runId&&x.reason==="POST_ARCHIVE_GENERATION_CHANGED"));assert.deepEqual(f.removed,[]);assert.equal(f.plans.size,0);});

test("durable local GC rejects unarchived records added after the receipt",()=>{const f=fixture({extraRecord:{path:"durable/role-result/rr_unarchived.json",record:{schema:"debugai.role-result/v1",run_id:"run_done"}}});const report=gcArchivedTerminalRuns({authority:f.authority,now:100});assert.equal(report.deleted.length,0);assert.equal(report.errors.length,1);assert.match(report.errors[0].error,/DURABLE_GC_UNARCHIVED_RECORD_PRESENT/);assert.deepEqual(f.removed,[]);assert.equal(f.plans.size,0);});

test("durable local GC preserves all records on unrelated post-archive manifest mutation",()=>{const f=fixture();const item=f.authority.inspectDurableRuns().terminal[0];item.manifest.job={...item.manifest.job,status:"BLOCKED"};const report=gcArchivedTerminalRuns({authority:f.authority,now:100});assert.equal(report.deleted.length,0);assert.match(report.errors[0].error,/ARCHIVE_RECEIPT_MANIFEST_TRANSITION_INVALID/);assert.equal(f.removed.length,0);});

test("durable local GC never selects recoverable runs",()=>{const f=fixture();f.authority.inspectDurableRuns=()=>({terminal:[],recoverable:[{run_id:"run_live",state:{job_status:"RUNNING"}}],incompatible:[]});const report=gcArchivedTerminalRuns({authority:f.authority,now:100});assert.deepEqual(report.deleted,[]);assert.deepEqual(f.removed,[]);assert.equal(f.plans.size,0);});

test("durable local GC resumes interrupted bundle deletion from immutable plan",()=>{const f=fixture({failRemoveAt:3});const first=gcArchivedTerminalRuns({authority:f.authority,now:100});assert.equal(first.deleted.length,0);assert.equal(first.errors.length,1);assert.match(first.errors[0].error,/INJECTED_DELETE_FAILURE/);assert.equal(f.plans.size,1);assert.ok(f.records.size>0&&f.records.size<7);const plan=f.plans.get(f.runId);assert.equal(plan.schema,GC_PLAN_SCHEMA);assert.equal(plan.records.length,7);assert.ok(plan.records.every(entry=>/^[a-f0-9]{64}$/.test(entry.digest)));f.setFailRemoveAt(null);f.authority.inspectDurableRuns=()=>({terminal:[],recoverable:[],incompatible:[{run_id:f.runId,error:"PARTIAL_GC"}]});const second=gcArchivedTerminalRuns({authority:f.authority,now:100});assert.equal(second.errors.length,0);assert.equal(second.resumed.length,1);assert.equal(second.resumed[0].run_id,f.runId);assert.equal(f.records.size,0);assert.equal(f.plans.size,0);assert.ok(f.legacy.includes(f.runId));});

const {contentHash}=require("../../orchestrator/durable-contracts.js");
const partial=require("../control/native-candidate-partial.js");
const {CANDIDATE_RETENTION_MS}=require("../patch-service.js");
function privateFixture({unknown=false,orphan=false,failRemoveAt=null}={}){
 const f=fixture({failRemoveAt}),binding="2".repeat(64),bytes=Buffer.from("fixed\n"),hash=b=>require("node:crypto").createHash("sha256").update(b).digest("hex"),created_at=100;
 const body={schema:partial.SCHEMA,authority:"DIAGNOSTIC_ONLY_NOT_ACCEPTED_NO_REPLAY",owner:{run_id:f.runId,execution_epoch:2,role_execution_id:"intent",attempt_id:"attempt",work_id:"candidate",attempt:1,binding_digest:binding,packet_digest:"3".repeat(64),repository_revision:"snapshot",source_revision:"4".repeat(40),graph_binding:"6".repeat(64),owner_route_binding:"7".repeat(64),native_task_sha256:"8".repeat(64),repair_base:null,selected_paths:["target.txt"]},created_at,retain_until:created_at+CANDIDATE_RETENTION_MS,failure_class:unknown?"UNKNOWN_OR_OTHER_TERMINAL":"KNOWN_BUDGET_TERMINAL",entries:[{path:"target.txt",before_sha256:null,after_sha256:hash(bytes),bytes:bytes.length,chunks:[bytes.toString("base64")],effect_id:"5".repeat(64),effect_receipt_ref:"durable/candidate-scratch-effect/"+"5".repeat(64)+".json",effect_receipt_digest:"9".repeat(64)}]};
 const record={...body,artifact_digest:contentHash(body)},rawPath=partial.privatePath(binding),metaPath=partial.receiptPath(binding);
 f.privateRecords.set(rawPath,record);
 if(!orphan){f.records.set(metaPath,partial.metadataFor(record));const receipt=f.records.get(f.receiptRef);f.records.get(f.manifestRecordPath).policy_refs[partial.policyRef(binding)]=metaPath;f.records.get(f.sourceManifestPath).policy_refs[partial.policyRef(binding)]=metaPath;receipt.record_index.push(metaPath);receipt.record_count++;}
 return{...f,rawPath,metaPath,record};
}
test("private partial retention window protects metadata and bytes, then exact GC plan deletes bytes first",()=>{
 const f=privateFixture();
 const early=gcArchivedTerminalRuns({authority:f.authority,now:f.record.retain_until-1});assert.equal(early.deleted.length,0);assert.equal(early.skipped[0].reason,"CANDIDATE_PARTIAL_PROTECTED");assert.equal(f.removed.length,0);
 const out=gcArchivedTerminalRuns({authority:f.authority,now:f.record.retain_until});assert.equal(out.errors.length,0);assert.equal(out.deleted.length,1);assert.equal(f.removed[0],f.rawPath);assert.equal(f.records.size,0);assert.equal(f.privateRecords.size,0);
});
test("unknown partial never authorizes age-only terminal deletion",()=>{
 const f=privateFixture({unknown:true});const out=gcArchivedTerminalRuns({authority:f.authority,now:f.record.retain_until+10*CANDIDATE_RETENTION_MS});assert.equal(out.deleted.length,0);assert.equal(out.skipped[0].reason,"CANDIDATE_PARTIAL_PROTECTED");assert.equal(f.removed.length,0);
});
test("exact unreferenced orphan is collected only under the archived terminal owner",()=>{
 const f=privateFixture({orphan:true});const out=gcArchivedTerminalRuns({authority:f.authority,now:f.record.retain_until});assert.equal(out.errors.length,0);assert.equal(out.deleted.length,1);assert.equal(f.removed[0],f.rawPath);
});
test("interrupted durable deletion resumes after already-authorized private bytes removed",()=>{
 const f=privateFixture({failRemoveAt:1});const first=gcArchivedTerminalRuns({authority:f.authority,now:f.record.retain_until});assert.equal(first.deleted.length,0);assert.equal(first.errors.length,1);assert.equal(f.privateRecords.size,0);assert.equal(f.plans.get(f.runId).private_partials.length,1);
 f.setFailRemoveAt(null);f.authority.inspectDurableRuns=()=>({terminal:[],recoverable:[],incompatible:[]});const out=gcArchivedTerminalRuns({authority:f.authority,now:f.record.retain_until});assert.equal(out.errors.length,0);assert.equal(out.resumed.length,1);assert.equal(f.records.size,0);
});
test("tampered private artifact cannot be deleted or silently archived away",()=>{
 const f=privateFixture();f.privateRecords.get(f.rawPath).entries[0].chunks=["AA=="];const out=gcArchivedTerminalRuns({authority:f.authority,now:f.record.retain_until});assert.equal(out.errors.length,1);assert.equal(out.deleted.length,0);assert.equal(f.removed.length,0);
});
