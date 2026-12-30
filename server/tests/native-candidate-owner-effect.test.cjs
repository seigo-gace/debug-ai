"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");
const cp=require("node:child_process");
const {RepoPolicy}=require("../repo-policy.js");
const {PatchService}=require("../patch-service.js");
const {makePatchPacket}=require("../control/runtime-packets.js");
const {repositorySnapshotId}=require("../control/repository-snapshot.js");
const {createPydanticCandidatePort}=require("../control/pydantic-candidate-port.js");
const {makeNativeMiMoCandidateBinding,prepareNativeMiMoCandidate,PYDANTIC_ASSET}=require("../control/native-mimo-candidate.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");

const PYTHON=process.env.NATIVE_CANDIDATE_EFFECT_PYTHON||"/opt/lord-pydantic/bin/python";

function runGit(repo,args){
  const out=cp.spawnSync("git",["-C",repo,...args],{encoding:"utf8"});
  assert.equal(out.status,0,out.stderr);
}

function workerScript(){
  return String.raw`import base64,json,sys
config=json.loads(sys.stdin.readline())
assert set(config.get("eager_skill_instructions",{}))=={"reproduce-before-fix","minimal-diff-planner"}
assert set(config.get("eager_skill_instructions",{})).issubset(set(config.get("skills",[])))

def send(value):
    print(json.dumps(value,separators=(",",":")),flush=True)
    reply=sys.stdin.readline()
    if not reply:
        raise SystemExit(4)
    value=json.loads(reply)
    if not value.get("ok"):
        raise RuntimeError("owner rejected")

send({"kind":"skill_observation","ids":sorted(config.get("eager_skill_instructions",{}))})
send({"kind":"account","event_id":"sdk-1-model-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"MODEL_REQUEST"}})
send({"kind":"account","event_id":"sdk-2-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"TOOL_REQUEST"}})
send({"kind":"tool_request_observation","event_id":"sdk-2-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa","argument_sha256":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"})
send({"kind":"fs","op":"write","path":"/repo/target.txt","data":base64.b64encode(b"after\n").decode("ascii")})
send({"kind":"tool_outcome","event_id":"sdk-2-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa","status":"RETURNED","result_sha256":"`+"b".repeat(64)+`"})
send({"kind":"account","event_id":"sdk-3-model-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"MODEL_USAGE","total_tokens":1}})
send({"kind":"complete","model_calls":1,"tool_calls":1,"events":3})
`;
}

test("native owner effect persists edit, envelope, candidate identity and tool receipt",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-owner-effect-"));
  const repo=path.join(root,"repo");
  const runtimeRoot=path.join(root,"runtime");
  const worker=path.join(root,"worker.py");
  const launcher=path.join(root,"python-shim");
  fs.mkdirSync(repo,{recursive:true});
  fs.writeFileSync(path.join(repo,"package.json"),"{}\n");
  fs.writeFileSync(worker,workerScript(),{mode:0o700});
  fs.writeFileSync(launcher,"#!/bin/sh\nexec "+PYTHON+" "+worker+"\n",{mode:0o700});
  runGit(repo,["init","-q"]);
  runGit(repo,["add","."]);
  runGit(repo,["-c","user.name=fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture"]);
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));

  const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"});
  const revision=repositorySnapshotId(repo);
  const task="CANDIDATE_PHASE=DEVELOPMENT_PLAN\nCreate target.txt with exactly after\\n.";
  const packet=makePatchPacket({
    runId:"run_native_owner_effect_fixture",
    developmentRef:"development_owner_effect_fixture",
    repositoryRevision:revision,
    paths:["target.txt"],
    sourceExcerpts:[{path:"target.txt",exists:false,excerpt:""}],
    requirementInput:{verbatim_request:"Create target.txt with exactly after\\n.",verbatim_task:task,verbatim_context:{}}
  });
  const evidence=[];
  const runtimeEvidence={write:(runId,type,payload)=>evidence.push({runId,type,payload})};
  const port=createPydanticCandidatePort({
    repoPolicy:policy,
    runtimeEvidence,
    gate:{origin:"http://127.0.0.1:18189",model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},
    apiKey:"fixture-only",
    python:launcher,
    workerEnv:{PYTHONPATH:""},
    requestLimit:2
  });
  const binding=makeNativeMiMoCandidateBinding({
    runId:packet.payload.run_id,
    workId:"candidate",
    graphBinding:"c".repeat(64),
    packet,
    repo,
    nativeTask:task,
    ownerRouteBinding:port.route_binding,
    publicAsset:PYDANTIC_ASSET
  });
  const patchService=new PatchService({runtimeRoot,repoPolicy:policy});
  let settled=null;
  const admissions=[];
  let envelope;
  envelope=await port.dispatch({
    binding,repo,task,packet,
    accountDispatch:async(eventId,event)=>{
      admissions.push({eventId,event});
      return {authorized:true};
    },
    loadEnvelope:()=>settled,
    settleEnvelope:async value=>{settled=value;return value;}
  });

  assert.ok(envelope.patch_bytes.length>0);
  assert.equal(envelope.binding_digest,binding.binding_digest);
  assert.equal(envelope.patch_sha256,crypto.createHash("sha256").update(envelope.patch_bytes).digest("hex"));
  assert.equal(settled.patch_sha256,envelope.patch_sha256);
  assert.deepEqual(admissions.map(x=>x.event.kind),["MODEL_REQUEST","TOOL_REQUEST","MODEL_USAGE"]);
  assert.equal(evidence.at(-1).type,"native_coder_owner_envelope");
  assert.equal(evidence.at(-1).payload.binding_digest,binding.binding_digest);
  assert.equal(fs.existsSync(path.join(repo,"target.txt")),false,"owner effect must not mutate the source repo");

  const missingSkillReceipt=JSON.parse(envelope.receipt_bytes.toString("utf8"));
  delete missingSkillReceipt.skill_observation;
  const missingSkillBytes=Buffer.from(JSON.stringify(missingSkillReceipt));
  assert.throws(()=>prepareNativeMiMoCandidate({binding,packet,repo,nativeTask:task,envelope:{...envelope,receipt_bytes:missingSkillBytes,receipt_sha256:crypto.createHash("sha256").update(missingSkillBytes).digest("hex")},patchService:new PatchService({runtimeRoot,repoPolicy:policy}),task:"fixture task"}),error=>error.code==="NATIVE_HARNESS_SKILL_RECEIPT_INVALID");

  const prepared=prepareNativeMiMoCandidate({binding,packet,repo,nativeTask:task,envelope,patchService,task:"fixture task"});
  const candidate=prepared.candidate;
  assert.match(candidate.id,/^patch_[a-f0-9]{24}$/);
  assert.match(candidate.candidate_hash,/^[a-f0-9]{64}$/);
  assert.deepEqual(candidate.operations,[{type:"create",path:"target.txt",content:"after\n"}]);
  assert.equal(prepared.receipt.tool_observation.rows.length,1);
  assert.equal(prepared.receipt.tool_observation.rows[0].tool,"edit_file");
  assert.equal(prepared.receipt.tool_observation.rows[0].status,"RETURNED");
  assert.equal(prepared.receipt.tool_observation.rows[0].argument_sha256,"d".repeat(64));
  assert.equal(prepared.receipt.skill_observation.active_on_model_request.length,1);
  assert.deepEqual(prepared.receipt.skill_observation.active_on_model_request,[["minimal-diff-planner","reproduce-before-fix"]]);

  const persisted=patchService.persistCandidate(candidate);
  const restored=patchService.load(persisted.id);
  assert.equal(restored.id,candidate.id);
  assert.equal(restored.candidate_hash,candidate.candidate_hash);
  assert.equal(contentHash(restored.operations),contentHash(candidate.operations));
  assert.equal(port.reconcile({binding,loadEnvelope:()=>settled}).patch_sha256,envelope.patch_sha256);
});
