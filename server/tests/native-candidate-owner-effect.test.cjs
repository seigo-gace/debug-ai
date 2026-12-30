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
const {RunAuthority}=require("../run-authority.js");
const {createDurableCandidateScratchEffectHooks,candidateScratchEffectResultPath}=require("../control/durable-tool-effects.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");

const PYTHON=process.env.NATIVE_CANDIDATE_EFFECT_PYTHON||"/opt/lord-pydantic/bin/python";

function runGit(repo,args){
  const out=cp.spawnSync("git",["-C",repo,...args],{encoding:"utf8"});
  assert.equal(out.status,0,out.stderr);
}

class FakeDurableIo{
  constructor(){this.records=new Map();this.failPath=null;this.failReplace=null;}
  readRecord(key,{expectedSchema=null,allowMissing=false}={}){if(!this.records.has(key)){if(allowMissing)return null;throw new Error(`MISSING:${key}`);}const value=structuredClone(this.records.get(key));if(expectedSchema&&value.schema!==expectedSchema)throw new Error(`SCHEMA:${key}:${value.schema}`);return value;}
  writeImmutableRecord(key,record){if(this.failPath?.(key))throw Object.assign(Error("INJECTED_STORAGE_FAILURE"),{code:"INJECTED_STORAGE_FAILURE"});if(this.records.has(key)){const prior=JSON.stringify(this.records.get(key)),next=JSON.stringify(record);if(prior!==next)throw new Error(`IMMUTABLE_CONFLICT:${key}`);return;}this.records.set(key,structuredClone(record));}
  replaceRecord(key,record){if(this.failReplace?.(key))throw Object.assign(Error("INJECTED_STATE_CAS_FAILURE"),{code:"INJECTED_STATE_CAS_FAILURE"});this.records.set(key,structuredClone(record));}
  listFiles(prefix){return [...this.records].filter(([key])=>key.startsWith(prefix+"/")).map(([key,record])=>({relative:key,byte_length:Buffer.byteLength(JSON.stringify(record))}));}
  removeFile(key){return this.records.delete(key);}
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
  const scratchEffects=[];
  let envelope;
  envelope=await port.dispatch({
    binding,repo,task,packet,
    accountDispatch:async(eventId,event)=>{
      admissions.push({eventId,event});
      return {authorized:true};
    },
    effectRecorder:async effect=>{
      const effectId=contentHash({n:scratchEffects.length,operation:effect.operation,args:effect.args});
      const row={schema:"debugai.native-candidate-effect-observation/v1",authority:"RUN_AUTHORITY_EFFECT_LEDGER",effect_id:effectId,operation:effect.operation,tool_call_id:effect.toolCallId,args_hash:contentHash(effect.args),status:effect.ok?"SUCCEEDED":"FAILED",receipt_ref:candidateScratchEffectResultPath(effectId),receipt_digest:contentHash(effect.summary)};
      scratchEffects.push(row);return row;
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
  assert.equal(prepared.receipt.candidate_effect_observation.rows.length,1);
  assert.equal(prepared.receipt.candidate_effect_observation.rows[0].tool_call_id,"sdk-2-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa");
  assert.equal(prepared.receipt.candidate_effect_observation.rows[0].args_hash,contentHash({path:"target.txt",tool_call_id:"sdk-2-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa",sequence:1,data_sha256:crypto.createHash("sha256").update("after\n").digest("hex"),bytes:6}));
  assert.equal(prepared.receipt.skill_observation.active_on_model_request.length,1);
  assert.deepEqual(prepared.receipt.skill_observation.active_on_model_request,[["minimal-diff-planner","reproduce-before-fix"]]);

  const persisted=patchService.persistCandidate(candidate);
  const restored=patchService.load(persisted.id);
  assert.equal(restored.id,candidate.id);
  assert.equal(restored.candidate_hash,candidate.candidate_hash);
  assert.equal(contentHash(restored.operations),contentHash(candidate.operations));
  assert.equal(port.reconcile({binding,loadEnvelope:()=>settled}).patch_sha256,envelope.patch_sha256);
});

test("repair overlay uses the durable candidate effect hook before the model edit",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-repair-effect-"));
  const repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime"),worker=path.join(root,"worker.py"),launcher=path.join(root,"python-shim");
  fs.mkdirSync(repo,{recursive:true});fs.writeFileSync(path.join(repo,"package.json"),"{}\n");fs.writeFileSync(path.join(repo,"target.txt"),"before\n");
  fs.writeFileSync(worker,workerScript(),{mode:0o700});fs.writeFileSync(launcher,"#!/bin/sh\nexec "+PYTHON+" "+worker+"\n",{mode:0o700});
  runGit(repo,["init","-q"]);runGit(repo,["add","."]);runGit(repo,["-c","user.name=fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture"]);
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));

  const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),revision=repositorySnapshotId(repo),
    authority=new RunAuthority({runtimeRoot,durableIo:new FakeDurableIo()}),run=authority.start({rawRequest:"repair candidate",repo,projectId:"P"});
  await authority.initializeDurable(run);
  const beforeHash=crypto.createHash("sha256").update("before\n").digest("hex"),task="CANDIDATE_PHASE=ISOLATED_REFIX\nRepair target.txt to exactly after\\n.";
  const packet=makePatchPacket({runId:run.run_id,developmentRef:"development_repair_effect_fixture",repositoryRevision:revision,paths:["target.txt"],sourceExcerpts:[{path:"target.txt",exists:true,text:"before\n",sha256:beforeHash}],preconditionHashes:{"target.txt":beforeHash},requirementInput:{verbatim_request:"Repair target.txt to exactly after\\n.",verbatim_task:task,verbatim_context:{}}});
  const patchService=new PatchService({runtimeRoot,repoPolicy:policy});
  const previousCandidate=patchService.create({repo,selectedPaths:["target.txt"],task,result:{summary:"initial bad candidate",operations:[{type:"replace",path:"target.txt",old:"before\n",new:"bad\n"}]},stage:"personal-development-graph",patchPacket:packet,persist:false});
  const port=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:{write(){}},gate:{origin:"http://127.0.0.1:18189",model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:"fixture-only",python:launcher,workerEnv:{PYTHONPATH:""},requestLimit:2});
  const binding=makeNativeMiMoCandidateBinding({runId:run.run_id,workId:`repair:${previousCandidate.id}`,attempt:2,graphBinding:"d".repeat(64),packet,repo,nativeTask:task,ownerRouteBinding:port.route_binding,publicAsset:PYDANTIC_ASSET,repairBase:{candidate_id:previousCandidate.id,candidate_hash:previousCandidate.candidate_hash}});
  const effects=createDurableCandidateScratchEffectHooks({authority,runId:run.run_id,roleExecutionId:"repair-intent",attemptId:"native-candidate-repair",workUnitId:`repair:${previousCandidate.id}`,inputBindingDigest:binding.binding_digest,repoSnapshotId:revision});
  const admissions=[];let settled=null;
  const envelope=await port.dispatch({binding,repo,task,packet,previousCandidate,effectRecorder:effects,accountDispatch:async(eventId,event)=>{admissions.push({eventId,event});return {authorized:true};},loadEnvelope:()=>settled,settleEnvelope:async value=>{settled=value;return value;}});
  const prepared=prepareNativeMiMoCandidate({binding,packet,repo,nativeTask:task,envelope,patchService,task:"fixture task"});
  effects.verify(prepared.receipt.candidate_effect_observation);
  const rows=prepared.receipt.candidate_effect_observation.rows;
  assert.equal(rows.length,2,"repair overlay and model edit must both be durable effects");
  assert.match(rows[0].tool_call_id,/^repair-overlay-1-/);
  assert.equal(rows[1].tool_call_id,"sdk-2-tool-edit_file-aaaaaaaaaaaaaaaaaaaaaaaa");
  assert.deepEqual(admissions.map(x=>x.event.kind),["MODEL_REQUEST","TOOL_REQUEST","MODEL_USAGE"]);
  assert.equal(prepared.candidate.operations[0].type,"replace");
  assert.deepEqual(prepared.candidate.operations[0],{type:"replace",path:"target.txt",old:"before\n",new:"after\n"});
  assert.equal(fs.readFileSync(path.join(repo,"target.txt"),"utf8"),"before\n","repair owner must not mutate source repo");
});

// Real existing broker subprocess + RunAuthority effect adapter, synthetic
// SDK wire only: no model or real repository mutation.
async function partialFixture(t,{mode="budget",fail=null}={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-owner-partial-"));
  const repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime"),worker=path.join(root,"worker.py"),launcher=path.join(root,"python-shim");
  fs.mkdirSync(repo,{recursive:true});fs.writeFileSync(path.join(repo,"package.json"),"{}\n");fs.writeFileSync(path.join(repo,"target.txt"),"before\n");
  let script=workerScript();
  if(mode==="unknown")script=script.replace('send({"kind":"complete","model_calls":1,"tool_calls":1,"events":3})',"raise RuntimeError('fixture unknown terminal')");
  if(mode==="foreign")script=script.replace('"/repo/target.txt"','"/repo/package.json"');
  if(mode==="later_unknown")script=script.replace('send({"kind":"tool_outcome",','send({"kind":"fs","op":"write","path":"/repo/target.txt","data":base64.b64encode(b"later\\n").decode("ascii")})\nsend({"kind":"tool_outcome",');
  fs.writeFileSync(worker,script,{mode:0o700});fs.writeFileSync(launcher,"#!/bin/sh\nexec "+PYTHON+" "+worker+"\n",{mode:0o700});
  runGit(repo,["init","-q"]);runGit(repo,["add","."]);runGit(repo,["-c","user.name=fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture"]);
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),revision=repositorySnapshotId(repo),
    authority=new RunAuthority({runtimeRoot,durableIo:io}),run=authority.start({rawRequest:"edit target",repo,projectId:"P"});
  await authority.initializeDurable(run);
  const beforeHash=crypto.createHash("sha256").update("before\n").digest("hex"),task="CANDIDATE_PHASE=DEVELOPMENT_PLAN\nChange target.txt only.";
  const packet=makePatchPacket({runId:run.run_id,developmentRef:"development_partial_fixture",repositoryRevision:revision,paths:["target.txt"],sourceExcerpts:[{path:"target.txt",exists:true,text:"before\n",sha256:beforeHash}],preconditionHashes:{"target.txt":beforeHash},requirementInput:{verbatim_request:"Change target.txt only.",verbatim_task:task,verbatim_context:{}}});
  const telemetry=[],port=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:{write:(...args)=>telemetry.push(args)},gate:{origin:"http://127.0.0.1:18189",model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:"fixture-only",python:launcher,workerEnv:{PYTHONPATH:""},requestLimit:2});
  const binding=makeNativeMiMoCandidateBinding({runId:run.run_id,workId:"candidate",graphBinding:"c".repeat(64),packet,repo,nativeTask:task,ownerRouteBinding:port.route_binding,publicAsset:PYDANTIC_ASSET});
  const effects=createDurableCandidateScratchEffectHooks({authority,runId:run.run_id,roleExecutionId:"candidate-intent",attemptId:"native-candidate-"+binding.binding_digest.slice(0,40),workUnitId:"candidate",inputBindingDigest:binding.binding_digest,repoSnapshotId:revision});
  let settled=0,resultWrites=0;
  if(fail==="raw")io.failPath=p=>p.startsWith("private/candidate-scratch-partial/");
  if(fail==="metadata")io.failPath=p=>p.startsWith("durable/candidate-scratch-partial/");
  if(fail==="state_cas")io.failReplace=p=>p.startsWith("durable/run-state-v2/")&&[...io.records.keys()].some(x=>x.startsWith("durable/candidate-scratch-partial/"));
  if(fail==="full")for(let i=0;i<32;i++)io.records.set("private/candidate-scratch-partial/"+i.toString(16).padStart(64,"0")+".json",{schema:"fixture",i});
  if(mode==="later_unknown")io.failPath=p=>p.startsWith("durable/candidate-scratch-effect/")&&++resultWrites>1;
  let error=null;
  try{
    await port.dispatch({binding,repo,task,packet,effectRecorder:effects,accountDispatch:async(eventId,event)=>{
      if(event.kind==="MODEL_USAGE"&&["budget","revision"].includes(mode)){
        if(mode==="revision")fs.writeFileSync(path.join(repo,"target.txt"),"external\n");
        throw Object.assign(Error("RUN_BUDGET_TOKENS_EXHAUSTED"),{code:"RUN_BUDGET_TOKENS_EXHAUSTED"});
      }
      return{authorized:true};
    },loadEnvelope:()=>null,settleEnvelope:async()=>{settled++;}});
  }catch(e){error=e;}
  const partial=require("../control/native-candidate-partial.js"),raw=io.readRecord(partial.privatePath(binding.binding_digest),{allowMissing:true}),meta=io.readRecord(partial.receiptPath(binding.binding_digest),{allowMissing:true});
  const committed=authority.loadDurable(run.run_id).manifest.policy_refs?.[partial.policyRef(binding.binding_digest)]===partial.receiptPath(binding.binding_digest);
  return{raw,meta,committed,error,settled,io,authority,run,binding,packet,effects,telemetry,source:fs.readFileSync(path.join(repo,"target.txt"),"utf8")};
}
test("budget failure retains only owner-acknowledged private scratch bytes, never a candidate or archive body",async t=>{
  const f=await partialFixture(t);
  assert.equal(f.error?.code,"RUN_BUDGET_TOKENS_EXHAUSTED");assert.equal(f.settled,0);assert.equal(f.source,"before\n");
  assert.equal(f.raw.failure_class,"KNOWN_BUDGET_TERMINAL");assert.equal(f.raw.entries.length,1);
  const e=f.raw.entries[0];assert.equal(Buffer.from(e.chunks.join(""),"base64").toString(),"after\n");
  assert.equal(f.committed,true);assert.equal(f.meta.artifact_digest,f.raw.artifact_digest);assert.equal(f.meta.entries[0].chunks,undefined);
  const archiveRows=f.authority.listDurableRunRecords(f.run.run_id);
  assert.equal(archiveRows.some(x=>x.path.startsWith("private/")),false);
  assert.equal(archiveRows.filter(x=>x.record.schema===f.meta.schema).length,1);
  assert.equal(JSON.stringify(archiveRows).includes(e.chunks[0]),false);
  assert.equal(JSON.stringify(f.telemetry).includes(e.chunks[0]),false);
});
test("unknown terminal holds only confirmed edit diagnostic, not a complete result",async t=>{
  const f=await partialFixture(t,{mode:"unknown"});
  assert.equal(f.error?.code,"PYDANTIC_OWNER_OUTCOME_UNKNOWN");assert.equal(f.settled,0);assert.equal(f.source,"before\n");
  assert.equal(f.raw.failure_class,"UNKNOWN_OR_OTHER_TERMINAL");assert.equal(f.meta.authority,"DIAGNOSTIC_ONLY_NOT_ACCEPTED_NO_REPLAY");
});
test("foreign path never becomes a retained effect",async t=>{
  const f=await partialFixture(t,{mode:"foreign"});assert.ok(f.error);assert.equal(f.raw,null);assert.equal(f.meta,null);assert.equal(f.settled,0);assert.equal(f.source,"before\n");
});
test("later unknown edit invalidates earlier confirmed bytes as current partial",async t=>{
  const f=await partialFixture(t,{mode:"later_unknown"});assert.ok(f.error);assert.equal(f.raw,null);assert.equal(f.meta,null);assert.equal(f.settled,0);assert.equal(f.source,"before\n");
});
test("source revision drift prevents private partial publication",async t=>{
  const f=await partialFixture(t,{mode:"revision"});assert.equal(f.error?.code,"RUN_BUDGET_TOKENS_EXHAUSTED");assert.equal(f.raw,null);assert.equal(f.meta,null);assert.equal(f.source,"external\n");
});
test("private storage failure preserves the original error and no false receipt",async t=>{
  const f=await partialFixture(t,{fail:"raw"});assert.equal(f.error?.code,"RUN_BUDGET_TOKENS_EXHAUSTED");assert.equal(f.raw,null);assert.equal(f.meta,null);assert.equal(f.settled,0);assert.equal(f.source,"before\n");
});
test("metadata CAS/write failure retains bounded orphan but no completed receipt",async t=>{
  const f=await partialFixture(t,{fail:"metadata"});assert.equal(f.error?.code,"RUN_BUDGET_TOKENS_EXHAUSTED");assert.ok(f.raw);assert.equal(f.meta,null);assert.equal(f.settled,0);assert.equal(f.source,"before\n");
});

test("private hook refuses foreign attempt and mismatched packet before reading bytes",async t=>{
 const f=await partialFixture(t),{binding_digest,...body}=f.binding,foreign={...body,attempt:2};foreign.binding_digest=contentHash(foreign);
 await assert.rejects(()=>f.effects.retainPartial({binding:foreign,packet:f.packet,entries:[],failureCode:"RUN_BUDGET_TOKENS_EXHAUSTED"}),/CANDIDATE_PARTIAL_SCOPE_INVALID/);
 const badPacket={...f.packet,packet_digest:"f".repeat(64)};
 await assert.rejects(()=>f.effects.retainPartial({binding:f.binding,packet:badPacket,entries:[],failureCode:"RUN_BUDGET_TOKENS_EXHAUSTED"}));
 assert.equal(f.io.listFiles("private/candidate-scratch-partial").length,1);
});
test("global private artifact cap fails closed, never evicts existing records",async t=>{
 const f=await partialFixture(t,{fail:"full"});assert.equal(f.error?.code,"RUN_BUDGET_TOKENS_EXHAUSTED");assert.equal(f.raw,null);assert.equal(f.meta,null);assert.equal(f.io.listFiles("private/candidate-scratch-partial").length,32);assert.equal(f.source,"before\n");
});

test("pre-CAS metadata bytes are not a committed private receipt",async t=>{
 const f=await partialFixture(t,{fail:"state_cas"});assert.equal(f.error?.code,"RUN_BUDGET_TOKENS_EXHAUSTED");assert.ok(f.raw);assert.ok(f.meta);assert.equal(f.committed,false);assert.equal(f.settled,0);assert.equal(f.source,"before\n");
 assert.ok(f.telemetry.some(x=>x[1]==="native_candidate_partial_diagnostic"&&x[2]["status"]==="NOT_PRESERVED"));
});