"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {RepoPolicy}=require("../repo-policy.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{PatchService}=require("../patch-service.js");
const {createPydanticCandidatePort}=require("../control/pydantic-candidate-port.js"),{makeNativeMiMoCandidateBinding,prepareNativeMiMoCandidate,PYDANTIC_ASSET}=require("../control/native-mimo-candidate.js");
const {makePatchPacket}=require("../control/runtime-packets.js"),{repositorySnapshotId}=require("../control/repository-snapshot.js"),{isolatedOperations}=require("../control/sandbox-patch-candidate.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");
// Actual SDK+Gate fixture is run by the separate isolated harness command.
// The ordinary npm path exercises configuration guards without requiring Python.
test("Pydantic owner rejects non-loopback or non-MiMo route and unadmitted process",()=>{
 const params={repoPolicy:{},runtimeEvidence:{},apiKey:"synthetic",gate:{origin:"http://127.0.0.1:18189",model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512}};
 assert.throws(()=>createPydanticCandidatePort({...params,gate:{...params.gate,origin:"https://example.invalid"}}),/PYDANTIC_GATE_ORIGIN_INVALID/);
 assert.throws(()=>createPydanticCandidatePort({...params,gate:{...params.gate,model_id:"other"}}),/PYDANTIC_OWNER_CONFIGURATION_INVALID/);
 assert.throws(()=>createPydanticCandidatePort({...params,python:"python"}),/PYDANTIC_OWNER_CONFIGURATION_INVALID/);
});
test("native owner route includes the actual declared CP311 wheel hash lock",()=>{
 const crypto=require("node:crypto"),{contentHash}=require("../../orchestrator/durable-contracts.js");
 const hash=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
 const control=path.resolve(__dirname,"../control"),python=process.execPath,gate={origin:"http://127.0.0.1:18189",model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512};
 const port=createPydanticCandidatePort({repoPolicy:{},runtimeEvidence:{},apiKey:"fixture-only",gate,python});
 const legacy={asset:PYDANTIC_ASSET,worker_sha256:hash(path.join(control,"pydantic-coder-worker.py")),python_executable_sha256:hash(fs.realpathSync(python)),dependency_lock_sha256:hash(path.join(control,"requirements-pydantic-coder.txt")),worker_env_digest:contentHash({}),origin:gate.origin,model:gate.model_id,max_tokens:512,request_limit:64,support:null};
 const expected={...legacy,dependency_wheel_lock_sha256:hash(path.join(control,"requirements-pydantic-coder-cp311-hashes.txt"))};
 assert.equal(port.route_binding,contentHash(expected));
 assert.notEqual(port.route_binding,contentHash(legacy));
 assert.notEqual(port.route_binding,contentHash({...expected,dependency_wheel_lock_sha256:"f".repeat(64)}));
 assert.throws(()=>port.reconcile({binding:{owner_route_binding:contentHash(legacy)},loadEnvelope:()=>assert.fail("old identity cannot read receipt")}),/PYDANTIC_OWNER_BINDING_MISMATCH/);
});
test("immutable owner envelope codec rejects wrong binding, byte and encoding changes",()=>{
 const {makeOwnerEnvelopePayload,readOwnerEnvelopePayload}=require("../control/pydantic-candidate-port.js");
 const digest=b=>require("node:crypto").createHash("sha256").update(b).digest("hex");
 const binding={binding_digest:"1".repeat(64)},receipt_bytes=Buffer.from("receipt"),patch_bytes=Buffer.from("patch");
 const envelope={binding_digest:binding.binding_digest,receipt_bytes,patch_bytes,receipt_sha256:digest(receipt_bytes),patch_sha256:digest(patch_bytes)};
 const payload=makeOwnerEnvelopePayload(envelope,binding);
 assert.deepEqual(readOwnerEnvelopePayload(payload,binding),envelope);
 for(const bad of [{...payload,binding_digest:"2".repeat(64)},{...payload,receipt_b64:payload.receipt_b64.replace(/^./,"A")},{...payload,patch_b64:payload.patch_b64.replace(/=+$/,"")},{...payload,extra:true}])assert.throws(()=>readOwnerEnvelopePayload(bad,binding),/PYDANTIC_OWNER_RECEIPT_MISMATCH/);
});
if(process.env.PRODUCTION_PY_CANDIDATE_FIXTURE==="1")test("real native SDK owner, restricted virtual filesystem, exact produced artifact and read-only reconciliation",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"pydantic-owner-test-")),repo=path.join(root,"repo"),runtime=path.join(root,"runtime");
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");fs.writeFileSync(path.join(repo,".env"),"FIXTURE_PRIVATE=should-not-appear\n");fs.writeFileSync(path.join(repo,"other.js"),"module.exports=7;\n");
 const git=args=>cp.execFileSync("git",["-C",repo,...args],{stdio:["ignore","pipe","pipe"]});
 git(["init","-q"]);git(["add","."]);git(["-c","user.name=Fixture","-c","user.email=fixture@localhost","commit","-qm","baseline"]);
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),evidence=new RuntimeEvidenceStore(runtime),patchService=new PatchService({runtimeRoot:runtime,repoPolicy:policy});
 const port=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:evidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:process.env.PYTHONPATH},requestLimit:10,...(process.env.PRODUCTION_SUPPORT==="1"?{inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}}:{})});
 const raw="Create b.js exporting 43, candidate only, no unrelated changes.",packet=makePatchPacket({runId:"run_production_pydantic_fixture",developmentRef:"development_fixture",repositoryRevision:repositorySnapshotId(repo),paths:["b.js"],preconditionHashes:{},requirementInput:{verbatim_request:raw,verbatim_task:raw,verbatim_context:{},specification:null}});
 const binding=makeNativeMiMoCandidateBinding({runId:"run_production_pydantic_fixture",workId:"candidate",attempt:1,graphBinding:"1".repeat(64),ownerRouteBinding:port.route_binding,publicAsset:PYDANTIC_ASSET,packet,repo,nativeTask:raw});
 let settled=null;const loadEnvelope=()=>settled,settleEnvelope=async envelope=>{assert.equal(settled,null);settled=envelope;return settled;};
 const seen=new Map(),accountDispatch=async(id,event)=>{if(seen.has(id))return {authorized:false};seen.set(id,event);return {authorized:true};};
 assert.equal(port.reconcile({binding,loadEnvelope}),null);
 if(process.env.PRODUCTION_PY_DENY_FIXTURE==="1"){
  await assert.rejects(()=>port.dispatch({binding,repo,task:raw,accountDispatch,loadEnvelope,settleEnvelope}));
  assert.equal(port.reconcile({binding,loadEnvelope}),null);assert.equal(git(["status","--porcelain"]).toString(),"");return;
 }
 if(process.env.CODER_DROP_DONE==="1"){
  await assert.rejects(()=>port.dispatch({binding,repo,task:raw,accountDispatch,loadEnvelope,settleEnvelope}),/PYDANTIC_OWNER_OUTCOME_UNKNOWN/);
  assert.equal(loadEnvelope(),null);assert.equal(port.reconcile({binding,loadEnvelope}),null);
  assert.equal([...seen.values()].filter(e=>e.kind==="MODEL_REQUEST").length,5);
  assert.equal([...seen.values()].filter(e=>e.kind==="MODEL_USAGE").length,4);
  assert.equal(git(["status","--porcelain"]).toString(),"");assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
  console.log("CODER_TERMINAL_UNKNOWN",JSON.stringify({model_requests:5,model_usage:4,settled:false,reconcile:null,source_unchanged:true}));return;
 }
 const envelope=await port.dispatch({binding,repo,task:raw,accountDispatch,loadEnvelope,settleEnvelope});
 assert.deepEqual(port.reconcile({binding,loadEnvelope}),envelope);assert.ok([...seen.values()].some(e=>e.kind==="TOOL_REQUEST"));
 const {candidate,receipt}=prepareNativeMiMoCandidate({binding,packet,repo,nativeTask:raw,envelope,patchService,task:raw});
 if(process.env.NATIVE_PROVIDER_OBSERVATION_FIXTURE==="1"){
   const observations=receipt.inference_support_observations.provider_observations;
   assert.ok(Array.isArray(observations),"native cache and timing receipt missing from real Coder");
   assert.equal(observations.length,5);
   assert.deepEqual(observations.map(o=>o.backend_prefill_ms),[6,7,8,null,10]);
   assert.deepEqual(observations.map(o=>o.backend_decode_ms),[8,9,10,null,12]);
   assert.deepEqual(observations.map(o=>o.cache_observation_status),["PREFILL_PARTITION_MATCH_REPORTED","PREFILL_PARTITION_MATCH_REPORTED","CONTRADICTORY","INCOMPLETE","PREFILL_PARTITION_MATCH_REPORTED"]);
   assert.deepEqual(observations.map(o=>o.cache?.matched_cached_tokens??null),[0,100,null,null,100]);
   assert.ok(observations.every(o=>o.physical_cache_verified===false&&o.source==="SDK_PARSED_PROVIDER_OBSERVATION_ONLY"));
   assert.deepEqual(observations.map(o=>o.reasoning_tokens),[3,3,3,null,3]);
   const rawReceipt=JSON.parse(envelope.receipt_bytes.toString("utf8"));
   assert.deepEqual(rawReceipt.support_receipts.map(r=>r.provider_observation),observations);
   assert.ok(!JSON.stringify(observations).includes("module.exports"));
   for(const mutate of [o=>o.physical_cache_verified=true,o=>o.preflight_input_tokens++,o=>o.backend_prefill_ms="fake",o=>o.cache_observation_status="PREFILL_PARTITION_MATCH_REPORTED"]){
     const altered=structuredClone(rawReceipt);mutate(altered.support_receipts[2].provider_observation);
     const receipt_bytes=Buffer.from(JSON.stringify(altered)),receipt_sha256=require("node:crypto").createHash("sha256").update(receipt_bytes).digest("hex");
     assert.throws(()=>prepareNativeMiMoCandidate({binding,packet,repo,nativeTask:raw,envelope:{...envelope,receipt_bytes,receipt_sha256},patchService,task:raw}),/NATIVE_HARNESS_SUPPORT_RECEIPT_INVALID/);
   }

   console.log("NATIVE_PROVIDER_OBSERVATIONS",JSON.stringify(observations.map(o=>({prefill:o.backend_prefill_ms,decode:o.backend_decode_ms,status:o.cache_observation_status}))));
 }

 assert.equal(receipt.authority,"CANDIDATE_ONLY_NOT_ACCEPTANCE");
 if(process.env.NATIVE_TOOL_EVIDENCE_FIXTURE==="1"){
   const o=receipt.tool_observation;
   assert.ok(o,"actual Coder tool selection is absent from durable candidate evidence");
   assert.deepEqual(o.rows.map(r=>r.tool),["load_capability","list_files","grep","read_file","read_file","write_file","edit_file"]);
   assert.deepEqual(o.rows.filter(r=>r.status==="RETURNED").map(r=>r.tool),["load_capability","list_files","grep","read_file","read_file","write_file","edit_file"]);
   // The SDK itself returns a bounded missing-path message, not an exception.
   assert.equal(o.rows[3].result_sha256,require("node:crypto").createHash("sha256").update(JSON.stringify("Path not found: missing.js")).digest("hex"));
   assert.notEqual(o.rows[3].result_sha256,o.rows[4].result_sha256);
   assert.deepEqual(o.rows.map(r=>r.event_id),[...seen].filter(([id,e])=>e.kind==="TOOL_REQUEST").map(([id])=>id));
   const raw=JSON.parse(envelope.receipt_bytes.toString("utf8"));
   for(const mutate of [r=>r.rows.pop(),r=>r.rows[0].tool="shell",r=>r.rows[0].status="PASS",r=>r.rows[0].result_sha256="not-a-hash",r=>r.rows[1].event_id=r.rows[0].event_id]){
     const tampered=structuredClone(raw);mutate(tampered.tool_observation);
     const receipt_bytes=Buffer.from(JSON.stringify(tampered)),receipt_sha256=require("node:crypto").createHash("sha256").update(receipt_bytes).digest("hex");
     assert.throws(()=>prepareNativeMiMoCandidate({binding,packet,repo,nativeTask:raw.task,envelope:{...envelope,receipt_bytes,receipt_sha256},patchService,task:raw.task}),/NATIVE_HARNESS_TOOL_RECEIPT_INVALID/);
   }
   console.log("NATIVE_CODER_TOOL_OBSERVATION",JSON.stringify({tools:o.rows.map(r=>[r.tool,r.status]),semantic_verified:o.semantic_verified,all_budget_ids_match:true,no_authority_expansion:true}));
 }
if(process.env.NATIVE_SKILL_SELECTION_FIXTURE==="1"){
  const o=receipt.skill_observation;
  assert.ok(o.catalog.includes("rollback-plan-builder"));assert.ok(!o.recommended.includes("rollback-plan-builder"));assert.ok(o.activated.includes("rollback-plan-builder"));
  assert.ok(!o.catalog.includes("version-specific-research"));assert.ok(!o.activated.includes("version-specific-research"));assert.ok(!o.catalog.includes("python-edge-semantics"));
  assert.equal(o.semantic_verified,false);assert.deepEqual(o.active_on_model_request[0],[]);assert.ok(o.active_on_model_request.slice(1).some(ids=>ids.includes("rollback-plan-builder")));
  const tampered=JSON.parse(envelope.receipt_bytes.toString("utf8"));
  tampered.skill_observation.active_on_model_request[0]=["version-specific-research"];
  const receipt_bytes=Buffer.from(JSON.stringify(tampered)),receipt_sha256=require("node:crypto").createHash("sha256").update(receipt_bytes).digest("hex");
  assert.throws(()=>prepareNativeMiMoCandidate({binding,packet,repo,nativeTask:raw,envelope:{...envelope,receipt_bytes,receipt_sha256},patchService,task:raw}),/NATIVE_HARNESS_SKILL_RECEIPT_INVALID/);

 }if(process.env.PRODUCTION_SUPPORT==="1"){assert.equal(receipt.inference_support_observations.requests,receipt.model_calls);assert.equal(receipt.inference_support_observations.auto_requests,receipt.model_calls);assert.equal(receipt.inference_support_observations.semantic_verified,false);}assert.deepEqual(isolatedOperations(candidate).operations.map(o=>[o.path,o.content_utf8]),[["b.js","module.exports=43;\n"]]);
 assert.equal(git(["status","--porcelain"]).toString(),"");assert.equal(fs.existsSync(path.join(repo,"b.js")),false);assert.equal(fs.readFileSync(path.join(repo,"other.js"),"utf8"),"module.exports=7;\n");
 await assert.rejects(()=>port.dispatch({binding,repo,task:raw,accountDispatch,loadEnvelope,settleEnvelope}),/PYDANTIC_OWNER_ALREADY_SETTLED/);
});
