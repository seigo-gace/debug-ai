"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {RepoPolicy}=require("../repo-policy.js"),{makePatchPacket}=require("../control/runtime-packets.js"),{repositorySnapshotId}=require("../control/repository-snapshot.js"),{createPydanticCandidatePort}=require("../control/pydantic-candidate-port.js"),{makeNativeMiMoCandidateBinding,PYDANTIC_ASSET}=require("../control/native-mimo-candidate.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
function runGit(repo,args){const out=cp.spawnSync("git",["-C",repo,...args],{encoding:"utf8"});assert.equal(out.status,0,out.stderr);}
function worker(){return String.raw`import base64,json,sys
config=json.loads(sys.stdin.readline())
eager=sorted(config.get("eager_skill_instructions",{}))
def send(value):
    print(json.dumps(value,separators=(",",":")),flush=True)
    reply=json.loads(sys.stdin.readline())
    if not reply.get("ok"): raise RuntimeError("owner rejected")
send({"kind":"skill_observation","ids":eager})
send({"kind":"account","event_id":"sdk-1-model-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"MODEL_REQUEST"}})
send({"kind":"account","event_id":"sdk-2-tool-load_capability-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"TOOL_REQUEST"}})
send({"kind":"tool_request_observation","event_id":"sdk-2-tool-load_capability-aaaaaaaaaaaaaaaaaaaaaaaa","argument_sha256":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","requested_capability_id":"regression-risk-map"})
send({"kind":"tool_outcome","event_id":"sdk-2-tool-load_capability-aaaaaaaaaaaaaaaaaaaaaaaa","status":"RETURNED","result_sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"})
send({"kind":"account","event_id":"sdk-3-model-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"MODEL_USAGE","total_tokens":1}})
send({"kind":"skill_observation","ids":eager+["regression-risk-map"]})
send({"kind":"account","event_id":"sdk-4-model-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"MODEL_REQUEST"}})
send({"kind":"account","event_id":"sdk-5-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"TOOL_REQUEST"}})
send({"kind":"tool_request_observation","event_id":"sdk-5-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa","argument_sha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"})
send({"kind":"fs","op":"write","path":"/repo/target.txt","data":base64.b64encode(b"after\n").decode("ascii")})
send({"kind":"tool_outcome","event_id":"sdk-5-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa","status":"RETURNED","result_sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"})
send({"kind":"account","event_id":"sdk-6-model-aaaaaaaaaaaaaaaaaaaaaaaa","event":{"kind":"MODEL_USAGE","total_tokens":1}})
send({"kind":"complete","model_calls":2,"tool_calls":2,"events":6})
`;}
test("successful JIT load is bound to the next active-skill observation",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-skill-activation-")),repo=path.join(root,"repo"),runtime=path.join(root,"runtime"),workerPath=path.join(root,"worker.py"),launcher=path.join(root,"python-shim");
  fs.mkdirSync(repo,{recursive:true});fs.mkdirSync(runtime,{recursive:true});fs.writeFileSync(path.join(repo,"package.json"),"{}\n");fs.writeFileSync(workerPath,worker(),{mode:0o700});fs.writeFileSync(launcher,"#!/bin/sh\nexec /opt/lord-pydantic/bin/python3 "+workerPath+"\n",{mode:0o700});
  runGit(repo,["init","-q"]);runGit(repo,["add","."]);runGit(repo,["-c","user.name=fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture"]);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),revision=repositorySnapshotId(repo),task="CANDIDATE_PHASE=DEVELOPMENT_PLAN\nCreate target.txt with exactly after.",packet=makePatchPacket({runId:"run_native_skill_activation",developmentRef:"development_skill_activation",repositoryRevision:revision,paths:["target.txt"],sourceExcerpts:[{path:"target.txt",exists:false,excerpt:""}],requirementInput:{verbatim_request:"Create target.txt with exactly after.",verbatim_task:task,verbatim_context:{}}});
  const port=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:{write(){}},gate:{origin:"http://127.0.0.1:18189",model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:"fixture-only",python:launcher,workerEnv:{PYTHONPATH:""},requestLimit:3});
  const binding=makeNativeMiMoCandidateBinding({runId:packet.payload.run_id,workId:"candidate",graphBinding:"c".repeat(64),packet,repo,nativeTask:task,ownerRouteBinding:port.route_binding,publicAsset:PYDANTIC_ASSET});let settled=null;
  const envelope=await port.dispatch({binding,repo,task,packet,accountDispatch:async()=>({authorized:true}),loadEnvelope:()=>settled,settleEnvelope:async value=>{settled=value;}});
  const receipt=JSON.parse(envelope.receipt_bytes.toString("utf8"));
  assert.deepEqual(receipt.skill_observation.active_on_model_request,[["minimal-diff-planner","reproduce-before-fix"],["minimal-diff-planner","regression-risk-map","reproduce-before-fix"]]);
  assert.equal(receipt.tool_observation.rows.find(row=>row.tool==="load_capability").requested_capability_id,"regression-risk-map");
  assert.equal(receipt.tool_observation.rows.every(row=>row.status==="RETURNED"),true);
});
