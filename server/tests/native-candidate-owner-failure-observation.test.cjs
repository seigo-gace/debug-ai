"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {RepoPolicy}=require("../repo-policy.js");
const {makePatchPacket}=require("../control/runtime-packets.js");
const {repositorySnapshotId}=require("../control/repository-snapshot.js");
const {createPydanticCandidatePort}=require("../control/pydantic-candidate-port.js");
const {makeNativeMiMoCandidateBinding,PYDANTIC_ASSET}=require("../control/native-mimo-candidate.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");

function runGit(repo,args){const out=cp.spawnSync("git",["-C",repo,...args],{encoding:"utf8"});assert.equal(out.status,0,out.stderr);}
function failingWorker(){return String.raw`import json,sys
json.loads(sys.stdin.readline())
def send(value):
    print(json.dumps(value,separators=(",",":")),flush=True)
    reply=json.loads(sys.stdin.readline())
    if not reply.get("ok"): raise RuntimeError("owner rejected")
send({"kind":"skill_observation","ids":[]})
send({"kind":"account","event_id":"sdk-1-model-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"MODEL_REQUEST"}})
send({"kind":"account","event_id":"sdk-2-tool-load_capability-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"TOOL_REQUEST"}})
send({"kind":"tool_request_observation","event_id":"sdk-2-tool-load_capability-aaaaaaaaaaaaaaaaaaaaaaaa","argument_sha256":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","requested_capability_id":"missing-skill"})
raise SystemExit(1)
`;}
function completingUnconfirmedWorker(){return String.raw`import json,sys
json.loads(sys.stdin.readline())
def send(value):
    print(json.dumps(value,separators=(",",":")),flush=True)
    reply=json.loads(sys.stdin.readline())
    if not reply.get("ok"): raise RuntimeError("owner rejected")
send({"kind":"skill_observation","ids":[]})
send({"kind":"account","event_id":"sdk-1-model-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"MODEL_REQUEST"}})
send({"kind":"account","event_id":"sdk-2-tool-load_capability-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"TOOL_REQUEST"}})
send({"kind":"tool_request_observation","event_id":"sdk-2-tool-load_capability-aaaaaaaaaaaaaaaaaaaaaaaa","argument_sha256":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","requested_capability_id":"missing-skill"})
send({"kind":"account","event_id":"sdk-3-model-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"MODEL_USAGE","total_tokens":1}})
send({"kind":"complete","model_calls":1,"tool_calls":1,"events":3})
`;}
function returnedWithoutObservationWorker(){return String.raw`import json,sys
json.loads(sys.stdin.readline())
def send(value):
    print(json.dumps(value,separators=(",",":")),flush=True)
    reply=json.loads(sys.stdin.readline())
    if not reply.get("ok"): raise RuntimeError("owner rejected")
send({"kind":"skill_observation","ids":[]})
send({"kind":"account","event_id":"sdk-1-model-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"MODEL_REQUEST"}})
send({"kind":"account","event_id":"sdk-2-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"TOOL_REQUEST"}})
send({"kind":"tool_outcome","event_id":"sdk-2-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa","status":"RETURNED","result_sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"})
`;}

test("owner failure preserves an unconfirmed capability result in the same Run",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-owner-failure-observation-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime"),worker=path.join(root,"worker.py"),launcher=path.join(root,"python-shim");
  fs.mkdirSync(repo,{recursive:true});fs.mkdirSync(runtimeRoot,{recursive:true});fs.writeFileSync(path.join(repo,"package.json"),"{}\n");
  fs.writeFileSync(worker,failingWorker(),{mode:0o700});fs.writeFileSync(launcher,"#!/bin/sh\nexec /opt/lord-pydantic/bin/python3 "+worker+"\n",{mode:0o700});
  runGit(repo,["init","-q"]);runGit(repo,["add","."]);runGit(repo,["-c","user.name=fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture"]);
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),revision=repositorySnapshotId(repo),task="CANDIDATE_PHASE=DEVELOPMENT_PLAN\nInspect selected source and preserve the original.",packet=makePatchPacket({runId:"run_native_owner_failure_observation",developmentRef:"development_owner_failure_observation",repositoryRevision:revision,paths:["package.json"],sourceExcerpts:[{path:"package.json",exists:true,excerpt:"{}\n"}],requirementInput:{verbatim_request:"Inspect selected source",verbatim_task:task,verbatim_context:{}}});
  const port=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:{write(){}},gate:{origin:"http://127.0.0.1:18189",model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:"fixture-only",python:launcher,workerEnv:{PYTHONPATH:""},requestLimit:2});
  const binding=makeNativeMiMoCandidateBinding({runId:packet.payload.run_id,workId:"candidate",graphBinding:"c".repeat(64),packet,repo,nativeTask:task,ownerRouteBinding:port.route_binding,publicAsset:PYDANTIC_ASSET});
  let settled=null;
  await assert.rejects(()=>port.dispatch({binding,repo,task,packet,accountDispatch:async()=>({authorized:true}),loadEnvelope:()=>settled,settleEnvelope:async value=>{settled=value;}}),error=>{
    assert.equal(error.code,"PYDANTIC_OWNER_OUTCOME_UNKNOWN");
    const proof=error.native_candidate_owner_failure;assert.ok(proof);assert.equal(proof.lifecycle.model_requests,1);assert.equal(proof.lifecycle.tool_requests,1);assert.equal(proof.tool_observations.length,1);
    assert.deepEqual(proof.tool_observations[0],{event_id:"sdk-2-tool-load_capability-aaaaaaaaaaaaaaaaaaaaaaaa",tool:"load_capability",status:"NO_RETURN_OBSERVED",result_sha256:null,argument_sha256:"d".repeat(64),requested_capability_id:"missing-skill"});
    assert.doesNotMatch(JSON.stringify(proof),/owner rejected|raw|message/);return true;
  });
  assert.equal(settled,null);
});

test("candidate completion rejects a tool with no confirmed result",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-owner-unconfirmed-complete-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime"),worker=path.join(root,"worker.py"),launcher=path.join(root,"python-shim");
  fs.mkdirSync(repo,{recursive:true});fs.mkdirSync(runtimeRoot,{recursive:true});fs.writeFileSync(path.join(repo,"package.json"),"{}\n");
  fs.writeFileSync(worker,completingUnconfirmedWorker(),{mode:0o700});fs.writeFileSync(launcher,"#!/bin/sh\nexec /opt/lord-pydantic/bin/python3 "+worker+"\n",{mode:0o700});
  runGit(repo,["init","-q"]);runGit(repo,["add","."]);runGit(repo,["-c","user.name=fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture"]);
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),revision=repositorySnapshotId(repo),task="CANDIDATE_PHASE=DEVELOPMENT_PLAN\nInspect selected source and preserve the original.",packet=makePatchPacket({runId:"run_native_owner_unconfirmed_complete",developmentRef:"development_owner_unconfirmed_complete",repositoryRevision:revision,paths:["package.json"],sourceExcerpts:[{path:"package.json",exists:true,excerpt:"{}\n"}],requirementInput:{verbatim_request:"Inspect selected source",verbatim_task:task,verbatim_context:{}}});
  const port=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:{write(){}},gate:{origin:"http://127.0.0.1:18189",model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:"fixture-only",python:launcher,workerEnv:{PYTHONPATH:""},requestLimit:2});
  const binding=makeNativeMiMoCandidateBinding({runId:packet.payload.run_id,workId:"candidate",graphBinding:"c".repeat(64),packet,repo,nativeTask:task,ownerRouteBinding:port.route_binding,publicAsset:PYDANTIC_ASSET});
  let settled=null;
  await assert.rejects(()=>port.dispatch({binding,repo,task,packet,accountDispatch:async()=>({authorized:true}),loadEnvelope:()=>settled,settleEnvelope:async value=>{settled=value;}}),error=>{
    assert.equal(error.code,"PYDANTIC_TOOL_OUTCOME_NOT_CONFIRMED");
    assert.equal(error.native_candidate_owner_failure.owner_error_code,"PYDANTIC_TOOL_OUTCOME_NOT_CONFIRMED");
    assert.equal(error.native_candidate_owner_failure.lifecycle.exit_kind,"COMPLETE_WITH_UNCONFIRMED_TOOL");return true;
  });
  assert.equal(settled,null);
});

test("candidate rejects a returned tool without request observation",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-owner-missing-observation-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime"),worker=path.join(root,"worker.py"),launcher=path.join(root,"python-shim");
  fs.mkdirSync(repo,{recursive:true});fs.mkdirSync(runtimeRoot,{recursive:true});fs.writeFileSync(path.join(repo,"package.json"),"{}\n");
  fs.writeFileSync(worker,returnedWithoutObservationWorker(),{mode:0o700});fs.writeFileSync(launcher,"#!/bin/sh\nexec /opt/lord-pydantic/bin/python3 "+worker+"\n",{mode:0o700});
  runGit(repo,["init","-q"]);runGit(repo,["add","."]);runGit(repo,["-c","user.name=fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture"]);
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),revision=repositorySnapshotId(repo),task="CANDIDATE_PHASE=DEVELOPMENT_PLAN\nInspect selected source and preserve the original.",packet=makePatchPacket({runId:"run_native_owner_missing_observation",developmentRef:"development_owner_missing_observation",repositoryRevision:revision,paths:["package.json"],sourceExcerpts:[{path:"package.json",exists:true,excerpt:"{}\n"}],requirementInput:{verbatim_request:"Inspect selected source",verbatim_task:task,verbatim_context:{}}});
  const port=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:{write(){}},gate:{origin:"http://127.0.0.1:18189",model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:"fixture-only",python:launcher,workerEnv:{PYTHONPATH:""},requestLimit:2});
  const binding=makeNativeMiMoCandidateBinding({runId:packet.payload.run_id,workId:"candidate",graphBinding:"c".repeat(64),packet,repo,nativeTask:task,ownerRouteBinding:port.route_binding,publicAsset:PYDANTIC_ASSET});
  await assert.rejects(()=>port.dispatch({binding,repo,task,packet,accountDispatch:async()=>({authorized:true}),loadEnvelope:()=>null,settleEnvelope:async()=>{}}),error=>error.code==="PYDANTIC_TOOL_OBSERVATION_INVALID");
});
