"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const {contentHash} = require("../../orchestrator/durable-contracts.js");
const {createKnowledgeOwnerPort} = require("../control/knowledge-owner-port.js");
const {createDurableToolEffectHooks} = require("../control/durable-tool-effects.js");

function makeAuthority() {
  const records = new Map();
  const runId = "run-kb-integrated";
  const binding = {schema:"debugai.knowledge-owner-binding/v1",provider_id:"gace-dev-kb",route_binding:"a".repeat(64)};
  const state = {run_id:runId,execution_epoch:7,job_status:"RUNNING"};
  const manifest = {run_id:runId,job:{status:"RUNNING"},cancellation:null,policy_refs:{knowledge_owner_binding_v1:binding}};
  return {
    runId,
    records,
    state,
    manifest,
    durableEnabled:()=>true,
    loadDurable:id=>id===runId?{state,manifest}:null,
    readDurableRecord:(path)=>records.get(path)??null,
    async commitDurable({immutableRecords=[]}={}) {
      for (const {path,record} of immutableRecords) records.set(path,record);
      return {runId};
    },
    async accountPersonalDispatch(id,{max_response_bytes,max_run_bytes}={}) {
      assert.equal(id,runId);
      const policy={schema:"debugai.kb-transfer-budget/v1",max_response_bytes,max_run_bytes,reservations:1,reserved_bytes:max_response_bytes};
      manifest.policy_refs={...manifest.policy_refs,personal_control_policy:{schema:"debugai.personal-control-policy/v1"},kb_transfer_budget_v1:policy};
      return {manifest};
    }
  };
}

test("KB owner search and exact excerpt use one durable dispatch and preserve evidence identity", async()=>{
  const authority=makeAuthority();
  const unit="A bounded knowledge excerpt.";
  const unitSha=createHash("sha256").update(unit,"utf8").digest("hex");
  const owner={
    provider_id:"gace-dev-kb",
    route_binding:"b".repeat(64),
    exact_owner_source_sha256:"c".repeat(64),
    response_policy:{maxResponseBytes:64*1024,maxHits:10,maxHitBytes:8*1024,maxRunBytes:256*1024,timeoutMs:15000},
    async search(query,options){
      assert.equal(query,"owner-bound query");
      assert.equal(options.runId,authority.runId);
      assert.equal(options.dispatchBinding.operation_name,"knowledge.search");
      return [{schema:"gace.kb.search-locator/v1",knowledge_id:"ku-1",source_ref:"kb://unit/1",catalog_commit:"d".repeat(40),rank:1}];
    },
    async exact(locator,options){
      assert.equal(locator.knowledge_id,"ku-1");
      assert.equal(options.offset_chars,0);
      return {schema:"gace.kb.owner-exact-excerpt/v1",authority:"ACTIVE_CURRENT_READ_ONLY",scope:"KNOWLEDGE_UNIT_EXCERPT_ONLY",
        knowledge_id:locator.knowledge_id,source_ref:locator.source_ref,catalog_commit:locator.catalog_commit,
        origin_repository:null,origin_commit:null,unit_sha256:unitSha,unit_length_chars:unit.length,excerpt:unit,
        excerpt_sha256:unitSha,range:{unit:"UTF16_CODE_UNITS",offset_chars:0,end_offset_chars:unit.length,next_offset_chars:null},
        source_hashes:{knowledgeMetadataSha256:"e".repeat(64),relationshipsSha256:"f".repeat(64),casesSha256:"1".repeat(64)},
        owner_source_sha256:this.exact_owner_source_sha256};
    }
  };
  const kb=createKnowledgeOwnerPort({knowledgeOwner:owner,authority});
  authority.manifest.policy_refs.knowledge_owner_binding_v1=kb.binding;
  const hooks=createDurableToolEffectHooks({authority,runId:authority.runId,roleExecutionId:"researcher-1",attemptId:"attempt-1",workUnitId:"work-1",inputBindingDigest:contentHash("input"),repoSnapshotId:contentHash("repo"),guardDispatch:true});
  const searchArgs={query:"owner-bound query"};
  const searchCapability=await hooks.onKnowledgeOwnerDispatch({tool:"knowledge.search",arguments:searchArgs});
  const locators=await kb.search(searchArgs.query,{runId:authority.runId,ownerDispatchCapability:searchCapability,ownerDispatchArguments:searchArgs});
  assert.equal(locators.length,1);
  assert.equal(locators[0].evidence_scope,"LOCATOR_ONLY");
  assert.equal(locators[0].content_claim_support,false);
  assert.equal(locators[0].knowledge_id,"ku-1");

  const exactArgs={action:"exact",prior_evidence_id:"evidence-1",knowledge_id:"ku-1",offset_chars:0,max_chars:1200};
  const exactCapability=await hooks.onKnowledgeOwnerDispatch({tool:"knowledge.search",arguments:exactArgs});
  const excerpt=await kb.exact(locators[0],{runId:authority.runId,offset_chars:0,max_chars:1200,ownerDispatchCapability:exactCapability,ownerDispatchArguments:exactArgs});
  assert.equal(excerpt.evidence_scope,"KNOWLEDGE_UNIT_EXCERPT_ONLY");
  assert.equal(excerpt.excerpt,unit);
  assert.equal(excerpt.unit_sha256,unitSha);
  assert.equal(authority.records.size,2);
  await assert.rejects(hooks.onKnowledgeOwnerDispatch({tool:"knowledge.search",arguments:searchArgs}),/DURABLE_TOOL_OUTCOME_UNKNOWN/);
});

test("KB owner transport failures remain non-success and do not fabricate an evidence result", async()=>{
  const authority=makeAuthority();
  const owner={provider_id:"gace-dev-kb",route_binding:"b".repeat(64),exact_owner_source_sha256:"c".repeat(64),
    response_policy:{maxResponseBytes:64*1024,maxHits:10,maxHitBytes:8*1024,maxRunBytes:256*1024,timeoutMs:15000},
    async search(){throw Object.assign(new Error("upstream admission"),{code:"HTTP_429",outcome_unknown:true});}};
  const kb=createKnowledgeOwnerPort({knowledgeOwner:owner,authority});
  authority.manifest.policy_refs.knowledge_owner_binding_v1=kb.binding;
  const hooks=createDurableToolEffectHooks({authority,runId:authority.runId,roleExecutionId:"researcher-1",attemptId:"attempt-1",workUnitId:"work-1",inputBindingDigest:contentHash("input"),repoSnapshotId:contentHash("repo"),guardDispatch:true});
  const args={query:"overloaded"};
  const capability=await hooks.onKnowledgeOwnerDispatch({tool:"knowledge.search",arguments:args});
  await assert.rejects(kb.search(args.query,{runId:authority.runId,ownerDispatchCapability:capability,ownerDispatchArguments:args}),error=>error.code==="KB_PROVIDER_UNAVAILABLE"&&error.outcome_unknown===true);
});
