"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {RepoPolicy}=require("../repo-policy.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{PatchService}=require("../patch-service.js");
const {createPydanticCandidatePort,projectNativeCandidateTask}=require("../control/pydantic-candidate-port.js"),{makeNativeMiMoCandidateBinding,prepareNativeMiMoCandidate,PYDANTIC_ASSET}=require("../control/native-mimo-candidate.js");
const {makePatchPacket,assertPatchPacket,graphPatchPromptView}=require("../control/runtime-packets.js"),{repositorySnapshotId}=require("../control/repository-snapshot.js"),{isolatedOperations}=require("../control/sandbox-patch-candidate.js");
const {stableStringify,contentHash}=require("../../orchestrator/durable-contracts.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
const rawTask="Create b.js exporting 43. A25_ORIGINAL_TASK_LITERAL_UNIQUE "+"Preserve original input, existing behavior and test oracle. ".repeat(35);
const rawRequest=JSON.stringify({task:rawTask,paths:["b.js"]});
const PREFIX="CANDIDATE_PHASE=DEVELOPMENT_PLAN\nGenerate the isolated candidate. A patch_packet prompt_projection only aliases repeated identical text; resolve it using verbatim_task.";
function make(revision="revision1"){
 const packet=makePatchPacket({runId:"run_a25_native_prompt",developmentRef:"development_fixture",repositoryRevision:revision,paths:["b.js"],preconditionHashes:{},requirementInput:{verbatim_request:rawRequest,verbatim_task:rawTask,verbatim_context:{graph_task:{deliverable:rawTask,paths:["b.js"]}},specification:null}});
 const task=PREFIX+"\n"+stableStringify({patch_packet:packet,caller_evidence:[]});
 const binding={work_id:"candidate",packet_digest:packet.packet_digest};
 return {packet,task,binding};
}
test("native projection applies existing exact graph prompt view only to the bound development task",()=>{
 const {packet,task,binding}=make(),canonical=contentHash(packet);
 const split=task.lastIndexOf("\n");
 const wire=projectNativeCandidateTask(task,packet,binding);
 assert.notEqual(wire,task);assert.ok(Buffer.byteLength(wire)<Buffer.byteLength(task));
 assert.equal(wire.slice(0,wire.lastIndexOf("\n")),task.slice(0,split));
 const view=JSON.parse(wire.slice(wire.lastIndexOf("\n")+1));
 assert.deepEqual(view.patch_packet,graphPatchPromptView(packet));
 const restored=structuredClone(view.patch_packet);delete restored.prompt_projection;
 const i=restored.payload.requirement_contract.input;
 i.verbatim_request.fields.task=i.verbatim_task;
 i.verbatim_request=JSON.stringify(i.verbatim_request.fields);
 i.verbatim_context.graph_task.deliverable=i.verbatim_task;
 assert.equal(i.verbatim_request,rawRequest);assertPatchPacket(restored);assert.deepEqual(restored,packet);
 assert.equal(contentHash(packet),canonical);
 for(const [candidate,p,b] of [
  [task,packet,{...binding,packet_digest:"0".repeat(64)}],
  [task,packet,{...binding,work_id:"repair:prior"}],
  [task.replace("CANDIDATE_PHASE=DEVELOPMENT_PLAN","CANDIDATE_PHASE=ISOLATED_REFIX"),packet,binding],
  [PREFIX+"\n"+JSON.stringify({patch_packet:packet,caller_evidence:[]}),packet,binding],
  [PREFIX+"\n"+stableStringify({patch_packet:packet,caller_evidence:[],unknown:true}),packet,binding],
  [PREFIX+"\n"+stableStringify({patch_packet:{...packet,packet_digest:"1".repeat(64)},caller_evidence:[]}),packet,binding],
  [task,undefined,binding],
  [rawTask,packet,binding]
 ])assert.equal(projectNativeCandidateTask(candidate,p,b),candidate);
});
test("actual native SDK projected task retains canonical owner receipt and exact candidate", {skip:process.env.PRODUCTION_PY_CANDIDATE_PROJECTION_FIXTURE!=="1"},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"pydantic-a25-test-")),repo=path.join(root,"repo"),runtime=path.join(root,"runtime");
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");
 const git=args=>cp.execFileSync("git",["-C",repo,...args],{stdio:["ignore","pipe","pipe"],env:{...process.env,GIT_AUTHOR_DATE:"2026-12-25T00:00:00Z",GIT_COMMITTER_DATE:"2026-12-25T00:00:00Z"}});
 git(["init","-q"]);git(["add","."]);git(["-c","user.name=Fixture","-c","user.email=fixture@localhost","commit","-qm","baseline"]);
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),evidence=new RuntimeEvidenceStore(runtime),patchService=new PatchService({runtimeRoot:runtime,repoPolicy:policy});
 const port=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:evidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:""},requestLimit:10,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}});
 const {packet,task}=make(repositorySnapshotId(repo)),canonical=contentHash(packet);
 const binding=makeNativeMiMoCandidateBinding({runId:"run_a25_native_prompt",workId:"candidate",attempt:1,graphBinding:"1".repeat(64),ownerRouteBinding:port.route_binding,publicAsset:PYDANTIC_ASSET,packet,repo,nativeTask:task});
 let settled=null;const loadEnvelope=()=>settled,settleEnvelope=async envelope=>{assert.equal(settled,null);settled=envelope;return settled;};
 const seen=new Map(),accountDispatch=async(id,event)=>{if(seen.has(id))return {authorized:false};seen.set(id,event);return {authorized:true};};
 const env=await port.dispatch({binding,repo,task,packet,accountDispatch,loadEnvelope,settleEnvelope});
 assert.deepEqual(port.reconcile({binding,loadEnvelope}),env);
 assert.equal(JSON.parse(env.receipt_bytes.toString("utf8")).task,task);
 assert.equal(binding.native_task_sha256,require("node:crypto").createHash("sha256").update(task).digest("hex"));
 assert.equal(contentHash(packet),canonical);assertPatchPacket(packet);
 const {candidate,receipt}=prepareNativeMiMoCandidate({binding,packet,repo,nativeTask:task,envelope:env,patchService,task:rawRequest});
 assert.equal(receipt.authority,"CANDIDATE_ONLY_NOT_ACCEPTANCE");assert.equal(receipt.model_calls,5);
 assert.equal([...seen.values()].filter(e=>e.kind==="MODEL_REQUEST").length,5);
 assert.deepEqual(isolatedOperations(candidate).operations.map(o=>[o.path,o.content_utf8]),[["b.js","module.exports=43;\n"]]);
 assert.equal(git(["status","--porcelain"]).toString(),"");assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
 await assert.rejects(()=>port.dispatch({binding,repo,task,packet,accountDispatch,loadEnvelope,settleEnvelope}),/PYDANTIC_OWNER_ALREADY_SETTLED/);
});
