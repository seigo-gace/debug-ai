"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {RunAuthority}=require("../run-authority.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {makeInitialManifest,evolveManifest,applyPersonalBudgetEvent}=require("../../orchestrator/execution-manifest.js");
const {makeEvidenceRecord,assertEvidenceRecord,stableStringify,assertNoKbLocatorContentSupport}=require("../control/evidence-registry.js");
const binding=Object.freeze({schema:"debugai.knowledge-owner-binding/v1",provider_id:"gace-dev-kb",route_binding:"a".repeat(64)});
const event=Object.freeze({kind:"KB_TRANSFER_RESERVE",max_response_bytes:32,max_run_bytes:64});
const run={run_id:"run_kb_fixture",request_hash:"b".repeat(64),project_dir:"/workspace/fixture",project_id:"P"};
const initial=(opts={})=>makeInitialManifest({run_id:run.run_id,request_digest:run.request_hash,...opts,policy_refs:{personal_control_policy:{fixture:true},...(opts.policy_refs||{})}});
const running=m=>evolveManifest(m,{job:{status:"RUNNING",started_at:1000}});
test("KB reserve uses already-owned immutable manifest, does not consume a model/tool counter",()=>{
 const base=running(initial({policy_refs:{knowledge_owner_binding_v1:binding}}));
 const a=applyPersonalBudgetEvent(base,event,1001),b=applyPersonalBudgetEvent(a,event,1002);
 assert.equal(a.policy_refs.kb_transfer_budget_v1.reserved_bytes,32);
 assert.equal(b.policy_refs.kb_transfer_budget_v1.reserved_bytes,64);assert.equal(b.policy_refs.kb_transfer_budget_v1.reservations,2);
 assert.equal(base.policy_refs.kb_transfer_budget_v1,undefined);
 assert.equal(b.job.tool_dispatches,base.job.tool_dispatches);assert.equal(b.job.model_dispatches,base.job.model_dispatches);
 assert.deepEqual(b.policy_refs.knowledge_owner_binding_v1,binding);
 assert.throws(()=>applyPersonalBudgetEvent(b,event,1003),/KB_TRANSFER_BUDGET_EXHAUSTED/);
 assert.throws(()=>applyPersonalBudgetEvent(a,{...event,max_response_bytes:16},1003),/KB_TRANSFER_BUDGET_BINDING_MISMATCH/);
});
test("KB reserve fails closed on unbound/cancelled/inactive/invalid/tampered policy and retains ordinary dispatch",()=>{
 const base=running(initial({policy_refs:{knowledge_owner_binding_v1:binding}}));
 assert.throws(()=>applyPersonalBudgetEvent(running(initial({})),event,1001),/KB_OWNER_BINDING_REQUIRED/);
 assert.throws(()=>applyPersonalBudgetEvent(initial({policy_refs:{knowledge_owner_binding_v1:binding}}),event,1001),/KB_TRANSFER_BUDGET_RUN_NOT_ACTIVE/);
 assert.throws(()=>applyPersonalBudgetEvent(evolveManifest(base,{cancellation:{reason:"user"}}),event,1001),/RUN_BUDGET_CANCELLED/);
 assert.throws(()=>applyPersonalBudgetEvent(base,{...event,untrusted:"extra"},1001),/KB_TRANSFER_BUDGET_EVENT_INVALID/);
 const a=applyPersonalBudgetEvent(base,event,1001);
 const corrupt=evolveManifest(a,{policy_refs:{kb_transfer_budget_v1:{...a.policy_refs.kb_transfer_budget_v1,reserved_bytes:1}}});
 assert.throws(()=>applyPersonalBudgetEvent(corrupt,event,1001),/KB_TRANSFER_BUDGET_BINDING_MISMATCH/);
 const model=applyPersonalBudgetEvent(base,{kind:"MODEL_REQUEST"},1001);
 assert.equal(model.job.model_dispatches,base.job.model_dispatches+1);
});
function harness(){
 const protocol={state:null,manifest:null,writes:0,
 loadRunState(){return this.state;},loadManifest(id){assert.equal(id,this.manifest.manifest_id);return this.manifest;},
 async commit(args){const before=this.state;this.manifest=args.manifest;this.state={...(before||args.initialState),...args.runStatePatch,generation:before?before.generation+1:0,execution_ref:{manifest_id:args.manifest.manifest_id,digest:args.manifest.digest}};this.writes++;return{state:this.state};}};
 const owner=Object.assign(Object.create(RunAuthority.prototype),{commitProtocol:protocol,durableCommitTails:new Map(),repoPolicy:null,pendingChatOrigins:new Set()});
 return {owner,protocol};
}
test("RunAuthority initial owner binding is immutable and does not retroactively grant an old Run",async()=>{
 const {owner,protocol}=harness();
 const first=await owner.initializeDurable(run,{repositorySnapshotId:"fixture-rev",knowledgeOwnerBinding:binding});
 assert.deepEqual(first.manifest.policy_refs.knowledge_owner_binding_v1,binding);assert.equal(protocol.writes,1);
 await assert.rejects(()=>owner.initializeDurable(run,{repositorySnapshotId:"fixture-rev",knowledgeOwnerBinding:binding}),/KB_OWNER_INITIAL_STATE_EXISTS/);
 assert.equal((await owner.initializeDurable(run,{repositorySnapshotId:"fixture-rev"})).created,false);
 await assert.rejects(()=>owner.commitDurable({runId:run.run_id,manifestPatch:{policy_refs:{knowledge_owner_binding_v1:{...binding,route_binding:"c".repeat(64)}}}}),/KB_OWNER_BINDING_IMMUTABLE/);
 await assert.rejects(()=>owner.commitDurable({runId:run.run_id,manifestPatch:{policy_refs:{knowledge_owner_binding_v1:null}}}),/KB_OWNER_BINDING_IMMUTABLE/);
 assert.equal(protocol.writes,1);
 const other=harness();await other.owner.initializeDurable(run,{repositorySnapshotId:"fixture-rev"});
 await assert.rejects(()=>other.owner.commitDurable({runId:run.run_id,manifestPatch:{policy_refs:{knowledge_owner_binding_v1:binding}}}),/KB_OWNER_BINDING_IMMUTABLE/);
 const invalid=harness();await assert.rejects(()=>invalid.owner.initializeDurable(run,{repositorySnapshotId:"fixture-rev",knowledgeOwnerBinding:{...binding,provider_id:"other"}}),/KB_OWNER_BINDING_INVALID/);
 assert.equal(invalid.protocol.writes,0);
});
test("RunAuthority serial budget reservation cannot be bypassed by a manifest patch",async()=>{
 const {owner,protocol}=harness();
 await owner.initializeDurable(run,{repositorySnapshotId:"fixture-rev",knowledgeOwnerBinding:binding});
 // This synthetic protocol represents the already admitted PERSONAL_DEVELOPMENT policy.
 const pin={input_ref:"fixture-input",repository_revision:"fixture-rev",budget_policy_digest:contentHash(protocol.manifest.budget_policy)};
 protocol.manifest=evolveManifest(protocol.manifest,{job:{status:"RUNNING"},workflow_input_refs:{analysis_input:pin.input_ref},policy_refs:{personal_control_policy:pin}});
 protocol.state={...protocol.state,execution_ref:{manifest_id:protocol.manifest.manifest_id,digest:protocol.manifest.digest}};
 const results=await Promise.allSettled([1,2,3].map(()=>owner.commitDurable({runId:run.run_id,budgetEvent:event})));
 assert.equal(results.filter(r=>r.status==="fulfilled").length,2);
 assert.match(String(results.find(r=>r.status==="rejected").reason),/KB_TRANSFER_BUDGET_EXHAUSTED/);
 assert.equal(protocol.manifest.policy_refs.kb_transfer_budget_v1.reserved_bytes,64);
 const writes=protocol.writes;
 await assert.rejects(()=>owner.commitDurable({runId:run.run_id,manifestPatch:{policy_refs:{kb_transfer_budget_v1:null}}}),/KB_TRANSFER_BUDGET_BINDING_MISMATCH/);
 assert.equal(protocol.writes,writes);
});
test("Researcher recovered final uses registered KB locator only as locator, not supported content",()=>{
 const source=fs.readFileSync(path.join(__dirname,"../control/role-work-item/adapters/researcher-work-item-adapter.js"),"utf8");
 const scopeSrc=source.slice(source.indexOf("function recoveryScope("),source.indexOf("const pick="));
 const hash=v=>crypto.createHash("sha256").update(stableStringify(v),"utf8").digest("hex");
 // No public/private source tool call: this fixture supplies one already registered
 // locator and tests the actual existing recovery helper and final admission boundary.
 const unused=()=>{throw Error("UNEXERCISED_FIXTURE_DEPENDENCY");};
 const scopeFn=new Function("hash","ContinuationError","assertToolResultIntegrity","collectionPrimarySource","verifiedPublicSourceReceipt",scopeSrc+";return recoveryScope;")(hash,Error,unused,r=>{assertEvidenceRecord(r);return null;},unused);
 const record=makeEvidenceRecord("INTERNAL_KB",{schema:"gace.kb.search-locator/v1",kb_provider_id:"gace-dev-kb",evidence_scope:"LOCATOR_ONLY",content_claim_support:false,source_ref:"fixture",knowledge_id:"ku_fixture"},{sourceRef:"fixture"});
 const task={original_system:"fixture",original_user:{task:"original research",knownKnowledge:[record]},completed_tool_observations:[],registered_tool_evidence:[record]};
 const scope=scopeFn({user:JSON.stringify({task})},[record.evidence_id]);
 assert.ok(scope.kbLocatorRecords.some(x=>x.evidence_id===record.evidence_id));
 const marker="const complete=result=>{",start=source.indexOf(marker),end=source.indexOf("\n    };",start)+7;
 assert.ok(start>=0&&end>start);
 const complete=new Function("scope","assertNoKbLocatorContentSupport",source.slice(start,end)+";return complete;")(scope,assertNoKbLocatorContentSupport);
 const answer={research_status:"SUPPORTED",answer:"claim",evidence_refs:[record.evidence_id],rejected_source_refs:[]};
 assert.throws(()=>complete(answer),/RESEARCH_KB_LOCATOR_NOT_CONTENT_EVIDENCE/);
 assert.throws(()=>complete({...answer,research_status:"CONTRADICTORY_EVIDENCE"}),/RESEARCH_KB_LOCATOR_NOT_CONTENT_EVIDENCE/);
 assert.equal(complete({...answer,research_status:"INSUFFICIENT_EVIDENCE"}).status,"COMPLETE");
 assert.throws(()=>scopeFn({user:JSON.stringify({task})},[]),/RESEARCH_RECOVERY_EVIDENCE_NOT_ADMITTED/);
});
