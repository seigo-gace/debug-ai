"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {executeWorkGraph,graphJobStatus}=require("../control/work-graph-execution.js");
const task=(task_id,depends_on=[])=>({task_id,depends_on});
function fixture(graph,dispatch,records=new Map()){
 return {graph,dispatch,load:async t=>records.get(t.task_id)||null,save:async(t,r)=>{records.set(t.task_id,r);return r;},bindingFor:(t,ds)=>JSON.stringify([t,ds]),concurrency:2};
}
test("first result refills a free slot without waiting for slow independent work",async()=>{
 let release;const slow=new Promise(r=>release=r),events=[];
 const graph=[task("slow"),task("fast"),task("next",["fast"])];
 const out=await executeWorkGraph(fixture(graph,async t=>{events.push(t.task_id);if(t.task_id==="slow")await slow;if(t.task_id==="next")release();return t.task_id;}));
 assert.deepEqual(events,["slow","fast","next"]);assert.ok(out.every(r=>r.status==="RESULT"));
});
test("failed branch does not stop independent work; dependency is not falsely accepted",async()=>{
 const calls=[],graph=[task("bad"),task("good"),task("dependent",["bad"]),task("next",["good"])];
 const out=await executeWorkGraph(fixture(graph,async t=>{calls.push(t.task_id);if(t.task_id==="bad")throw Object.assign(Error("failed"),{code:"FAILED"});return t.task_id;}));
 assert.deepEqual(calls,["bad","good","next"]);assert.deepEqual(out.map(r=>r.status),["FAILED","RESULT","DEPENDENCY_PENDING","RESULT"]);
});
test("restore exact results and never redispatch an unresolved effect",async()=>{
 const graph=[task("known"),task("pending"),task("next",["known"]),task("blocked",["pending"])],calls=[],records=new Map();
 const f=fixture(graph,async t=>{calls.push(t.task_id);return t.task_id;},records);
 records.set("known",{status:"RESULT",binding:f.bindingFor(graph[0],[]),observation:"prior"});
 records.set("pending",{status:"DISPATCHED",binding:f.bindingFor(graph[1],[])});
 const out=await executeWorkGraph(f);
 assert.deepEqual(calls,["next"]);assert.deepEqual(out.map(r=>r.status),["RESULT","DISPATCHED","RESULT","DEPENDENCY_PENDING"]);
});
test("durable commit failure never produces a result or dispatches dependents",async()=>{
 const graph=[task("a"),task("b",["a"])],calls=[];const f=fixture(graph,async t=>{calls.push(t.task_id);return 1;});
 const save=f.save;f.save=async(t,r)=>{if(r.status==="RESULT")throw Error("uncertain commit");return save(t,r);};
 await assert.rejects(executeWorkGraph(f),/uncertain commit/);assert.deepEqual(calls,["a"]);
});
test("graph adapter excludes candidate, design and test tasks",()=>{
 const {supportsReadOnlyGraph}=require("../command-module/work-graph.js");
 const t={task_id:"a",kind:"research",role:"code_scout",depends_on:[]};const p=work_graph=>({disposition:"PLAN",unknowns:[],model_selection:{work_graph,roles:["code_scout"]}});
 assert.equal(supportsReadOnlyGraph(p([t])),true);
 for(const kind of ["candidate","design","verification","tool"])assert.equal(supportsReadOnlyGraph(p([t,{...t,kind}])),false);
});

test("unknown effect remains pending while independent work continues",async()=>{
 const graph=[task("unknown"),task("ok"),task("dependent",["unknown"])],calls=[];
 const f=fixture(graph,async t=>{calls.push(t.task_id);if(t.task_id==="unknown")throw Object.assign(Error("timeout"),{outcome_unknown:true});return 1;});
 const out=await executeWorkGraph(f);assert.deepEqual(calls,["unknown","ok"]);assert.deepEqual(out.map(r=>r.status),["DISPATCHED","RESULT","DEPENDENCY_PENDING"]);
 await executeWorkGraph(f);assert.deepEqual(calls,["unknown","ok"]);
});

test("general graph connects candidate and actual verification without manufacturing a diagnosis",()=>{
 const {supportsDevelopmentGraph}=require("../command-module/work-graph.js");
 const task=(task_id,kind,role,depends_on=[],paths=[])=>({task_id,kind,role,depends_on,paths,deliverable:`${task_id} result`,verification:`verify ${task_id}`,acceptance_ids:["E01"]});
 const graph=[task("design","design","researcher"),task("build","candidate","patch_engineer",["design"],["src/new.cjs"]),task("verify","verification","tool",["build"]),task("review","review","local_reviewer",["verify"])];
 const p=work_graph=>({disposition:"PLAN",unknowns:[],model_selection:{roles:["researcher","patch_engineer","local_reviewer"],work_graph}});
 assert.equal(supportsDevelopmentGraph(p(graph)),true);
 assert.equal(supportsDevelopmentGraph(p([graph[0],graph[1],{...graph[2],depends_on:[]},graph[3]])),false);
 assert.equal(supportsDevelopmentGraph(p([graph[0],{...graph[1],paths:[]},graph[2],graph[3]])),false);
 assert.equal(supportsDevelopmentGraph(p([{...graph[0],kind:"diagnosis",role:"diagnoser"},...graph.slice(1)])),false);
 const {makePatchPacket,assertPatchPacket}=require("../control/runtime-packets.js");
 const packet=makePatchPacket({runId:"run",developmentRef:"plan",repositoryRevision:"revision",paths:["src/new.cjs"],requirementInput:{verbatim_request:"Create CLI",specification:null}});
 assert.equal(packet.payload.basis_kind,"DEVELOPMENT_PLAN");assert.equal(packet.payload.diagnosis_ref,undefined);assert.equal(assertPatchPacket(packet),true);
 assert.throws(()=>makePatchPacket({runId:"run",developmentRef:"plan",diagnosisRef:"fake",repositoryRevision:"revision",paths:["src/new.cjs"]}),/BASIS_CONFLICT/);
});


test("graph retains known plain candidate validation failures but not arbitrary messages",async()=>{
 const graph=[task("candidate"),task("independent"),task("verify",["candidate"]),task("unknown")];
 const out=await executeWorkGraph(fixture(graph,async t=>{if(t.task_id==="candidate")throw Error("PATCH_REPLACE_MATCH_COUNT:src/private.cjs:0");if(t.task_id==="unknown")throw Error("private free-form detail");return "ok";}));
 assert.equal(out[0].code,"PATCH_REPLACE_MATCH_COUNT");assert.equal(out[1].status,"RESULT");assert.equal(out[2].status,"DEPENDENCY_PENDING");assert.equal(out[3].code,"TASK_EXECUTION_FAILED");assert.ok(!JSON.stringify(out).includes("private"));
});


test("confirmed candidate preflight rejection is corrected by the same model port before persistence",async()=>{
 const {prepareGraphCandidate}=require("../control/work-graph-execution.js");let generated=0,prepared=0;const events=[];
 const out=await prepareGraphCandidate({maxCorrections:2,generate:async feedback=>{generated++;if(generated===1)assert.equal(feedback,null);else{assert.equal(feedback.code,"PATCH_REPLACE_MATCH_COUNT");assert.deepEqual(feedback.previous_operations,[{type:"replace",path:"src/a",old:"wrong",new:"new"}]);}return {validated_output:{operations:[{type:"replace",path:"src/a",old:generated===1?"wrong":"exact",new:"new"}]}};},prepare:o=>{prepared++;if(o.validated_output.operations[0].old==="wrong")throw Error("PATCH_REPLACE_MATCH_COUNT:src/a:0");return {id:"candidate"};},observeRejected:r=>events.push(r)});
 assert.equal(generated,2);assert.equal(prepared,2);assert.equal(out.candidate.id,"candidate");assert.deepEqual(out.history,events);assert.equal(events[0].accepted,false);
});
test("candidate correction never replays unknown effects, authority changes or raw exception messages",async()=>{
 const {prepareGraphCandidate}=require("../control/work-graph-execution.js");
 for(const error of [Error("REQUIREMENT_SOURCE_MISMATCH"),Error("PATCH_PATH_ESCAPE:private"),Object.assign(Error("PATCH_REPLACE_MATCH_COUNT:src/a:0"),{outcome_unknown:true}),Error("transport unknown")]){
  let calls=0;await assert.rejects(()=>prepareGraphCandidate({maxCorrections:2,generate:()=>{calls++;return {};},prepare:()=>{throw error;},observeRejected:()=>assert.fail("unconfirmed correction")}),e=>e===error);assert.equal(calls,1);
 }
 let calls=0;await assert.rejects(()=>prepareGraphCandidate({maxCorrections:1,generate:()=>{calls++;throw Error("ROLE_CLAIM_BINDING_INVALID:patch_engineer:EVIDENCE_REF_UNKNOWN");},prepare:()=>assert.fail("invalid output"),observeRejected:()=>{}}),/ROLE_CLAIM_BINDING_INVALID/);assert.equal(calls,2);
});

test("known candidate plan and snapshot rejections retain only categories and do not auto retry",async()=>{
 const {prepareGraphCandidate}=require("../control/work-graph-execution.js");
 const codes=["ROLLBACK_PLAN_PRECONDITION_MISSING","PATCH_PLAN_BINDING_TAMPERED","REPOSITORY_SNAPSHOT_SYMLINK_TRAVERSAL"];
 const graph=codes.map(task_id=>task(task_id));
 const out=await executeWorkGraph(fixture(graph,async t=>{throw Error(t.task_id+":private-detail");}));
 assert.deepEqual(out.map(r=>r.code),codes);assert.ok(!JSON.stringify(out).includes("private-detail"));
 for(const code of codes){
  let calls=0;
  await assert.rejects(()=>prepareGraphCandidate({maxCorrections:2,generate:()=>{calls++;return {};},prepare:()=>{throw Error(code+":private-detail");},observeRejected:()=>assert.fail("unsafe retry")}),new RegExp(code));
  assert.equal(calls,1);
 }
});

test("candidate repair recognizes absent canonical shape without accepting authority violations",async()=>{
 const {prepareGraphCandidate}=require("../control/work-graph-execution.js");
 let calls=0,observed=[];
 const result=await prepareGraphCandidate({maxCorrections:1,generate:async feedback=>{
  if(++calls===1)throw Error("ROLE_SEMANTIC_INVALID:patch_engineer:EXPECTED_SHAPE_MISSING:operations|candidate_changes|patch_status|claims|ROLE_FIELD_REQUIRED:operations");
  assert.deepEqual(feedback.violations,["EXPECTED_PATCH_SHAPE_MISSING","ROLE_FIELD_REQUIRED:operations"]);
  return {validated_output:{operations:[{type:"create",path:"src/a.js",content:"module.exports=1"}]}};
 },prepare:out=>out.validated_output,observeRejected:e=>observed.push(e)});
 assert.equal(calls,2);assert.equal(observed.length,1);assert.equal(result.candidate.operations.length,1);
 calls=0;
 await assert.rejects(prepareGraphCandidate({maxCorrections:1,generate:async()=>{calls++;throw Error("ROLE_SEMANTIC_INVALID:patch_engineer:PATCH_ENGINEER_SELF_APPLY_FORBIDDEN|ROLE_FIELD_REQUIRED:operations");},prepare:()=>null,observeRejected:()=>assert.fail("must not repair forbidden self-apply")}),/PATCH_ENGINEER_SELF_APPLY_FORBIDDEN/);
 assert.equal(calls,1);
});

test("explicit missing candidate is not replayed as malformed JSON or treated as a candidate",async()=>{
 const {parseAndValidateRoleOutput}=require("../control/role-output-validator.js");
 const {prepareGraphCandidate}=require("../control/work-graph-execution.js");
 for(const status of ["INSUFFICIENT_EVIDENCE","BLOCKED"]){
  let calls=0;const code="PATCH_CANDIDATE_"+status;
  await assert.rejects(prepareGraphCandidate({maxCorrections:2,generate:()=>{calls++;return parseAndValidateRoleOutput("patch_engineer",{patch_status:status,reason:"source evidence absent"},{roleSemantics:"enforce"});},prepare:()=>assert.fail("no candidate"),observeRejected:()=>assert.fail("not a structural correction")}),e=>e.code===code);
  assert.equal(calls,1);
 }
});

test("explicit planning graph accepts necessary reads, deliverable and independent review only",()=>{
 const {supportsPlanningGraph,supportsReadOnlyGraph,supportsDevelopmentGraph}=require("../command-module/work-graph.js");
 const t=(task_id,kind,role,depends_on=[])=>({task_id,kind,role,depends_on,paths:[],deliverable:kind,verification:"actual",acceptance_ids:["A1"]});
 const graph=[t("read","research","code_scout"),t("design","design","researcher",["read"]),t("review","review","local_reviewer",["design"])];const p=g=>({disposition:"PLAN",unknowns:[],model_selection:{roles:["code_scout","researcher","local_reviewer"],work_graph:g}});
 assert.equal(supportsPlanningGraph(p(graph)),true);assert.equal(supportsReadOnlyGraph(p(graph)),false);assert.equal(supportsDevelopmentGraph(p(graph)),false);
 for(const g of [[graph[0],{...graph[1],depends_on:[]},graph[2]],[graph[0],graph[1],{...graph[2],depends_on:["read"]}],[...graph,t("write","candidate","patch_engineer")],[graph[0],graph[1]], [graph[0],graph[1],{...graph[2],depends_on:["review"]}]])assert.equal(supportsPlanningGraph(p(g)),false);
});

test("reconcile an existing exact verification receipt without re-dispatching unknown effects",async()=>{
 const graph=[task("candidate"),task("first",["candidate"]),task("sibling",["candidate"]),task("review",["first","sibling"])],records=new Map(),calls=[];
 const f=fixture(graph,async t=>{calls.push(t.task_id);return t.task_id;},records);
 const candidate={status:"RESULT",binding:f.bindingFor(graph[0],[]),observation:{candidate_hash:"same"}};
 records.set("candidate",candidate);
 records.set("first",{status:"DISPATCHED",binding:f.bindingFor(graph[1],[candidate])});
 const receipt={status:"RESULT",binding:f.bindingFor(graph[2],[candidate]),observation:{candidate_hash:"same",checks:["observed"]}};
 records.set("sibling",receipt);
 const out=await executeWorkGraph({...f,reconcile:async(t,deps)=>t.task_id==="first"&&deps[0].observation.candidate_hash===receipt.observation.candidate_hash?receipt.observation:null});
 assert.deepEqual(calls,["review"]);assert.equal(out[1].status,"RESULT");assert.deepEqual(out[1].observation,receipt.observation);
});
test("no reconciled result leaves original effect unresolved without a replacement dispatch",async()=>{
 const graph=[task("a"),task("b",["a"])],records=new Map(),calls=[],f=fixture(graph,async t=>{calls.push(t.task_id);return 1;},records);
 records.set("a",{status:"DISPATCHED",binding:f.bindingFor(graph[0],[])});
 const out=await executeWorkGraph({...f,reconcile:async()=>null});assert.deepEqual(calls,[]);assert.deepEqual(out.map(x=>x.status),["DISPATCHED","DEPENDENCY_PENDING"]);
});

test("existing graph prioritizes independent model lanes and deterministic work without reserving model slots",async()=>{
 const graph=[task("same-first"),task("same-second"),task("same-third"),task("other-a"),task("other-b"),task("tool")],starts=[],releases=new Map();
 const pending=new Promise(resolve=>{const f=fixture(graph,async t=>{starts.push(t.task_id);await new Promise(r=>releases.set(t.task_id,r));return t.task_id;});
  const done=executeWorkGraph({...f,concurrency:4,resourceFor:t=>t.task_id.startsWith("same")?"mimo9b":t.task_id==="other-a"?"qwen38":t.task_id==="other-b"?"deepseek4b":null});
  resolve(done);
 });
 for(let i=0;i<100&&starts.length<4;i++)await new Promise(r=>setImmediate(r));
 assert.deepEqual(starts,["same-first","other-a","other-b","tool"]);
 releases.get("tool")();releases.get("other-a")();
 for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
 assert.equal(starts.length,4);
 releases.get("same-first")();
 for(let i=0;i<100&&starts.length<5;i++)await new Promise(r=>setImmediate(r));
 assert.equal(starts[4],"same-second");
 releases.get("same-second")();
 for(let i=0;i<100&&starts.length<6;i++)await new Promise(r=>setImmediate(r));
 assert.equal(starts[5],"same-third");
 for(const release of releases.values())release();
 assert.ok((await pending).every(r=>r.status==="RESULT"));
});


test("requalify only a bound prior observation and continue missing review without regeneration",async()=>{
 const graph=[task("candidate"),task("verification",["candidate"]),task("review",["verification"])],records=new Map(),calls=[];
 const f=fixture(graph,async()=>assert.fail("must not replay"),records);
 records.set("candidate",{status:"RESULT",binding:"previous-candidate",observation:{hash:"candidate"}});
 records.set("verification",{status:"RESULT",binding:"previous-checks",observation:{checks:["actual"]}});
 records.set("review",{status:"DISPATCHED",binding:"previous-review"});
 f.restore=async(t,deps,old,binding)=>({...old,binding});
 f.recover=async(t,deps,old)=>{calls.push(t.task_id);assert.equal(old.status,"DISPATCHED");assert.deepEqual(deps[0].observation.checks,["actual"]);return {verdict:"PASS"};};
 const out=await executeWorkGraph(f);assert.deepEqual(calls,["review"]);assert.ok(out.every(r=>r.status==="RESULT"));
 await executeWorkGraph(f);assert.deepEqual(calls,["review"]);
});
test("migration cannot replace an existing observation or turn an unknown effect into success",async()=>{
 const graph=[task("a")],records=new Map([["a",{status:"DISPATCHED",binding:"previous"}]]),f=fixture(graph,async()=>assert.fail("unknown replay"),records);
 f.restore=async(t,deps,old,binding)=>({status:"RESULT",binding,observation:"invented"});
 await assert.rejects(executeWorkGraph(f),/WORK_GRAPH_RESTORE_BINDING_MISMATCH/);
});

test("reconciled prerequisite restores a saved downstream result before any new dispatch",async()=>{
 const graph=[task("review",["verify"]),task("verify",["candidate"]),task("candidate")],records=new Map(),calls=[];
 const f=fixture(graph,async t=>{calls.push(t.task_id);return t.task_id;},records);
 const candidate={status:"RESULT",binding:f.bindingFor(graph[2],[]),observation:{hash:"same"}};
 records.set("candidate",{status:"DISPATCHED",binding:candidate.binding});
 records.set("verify",{status:"RESULT",binding:f.bindingFor(graph[1],[candidate]),observation:{checks:["actual"]}});
 const out=await executeWorkGraph({...f,reconcile:async t=>t.task_id==="candidate"?candidate.observation:null});
 assert.deepEqual(calls,["review"]);assert.equal(out[1].status,"RESULT");assert.deepEqual(out[1].observation,{checks:["actual"]});
});
test("recovery reveals previously dispatched downstream work without repeating its effect",async()=>{
 const graph=[task("review",["verify"]),task("verify",["candidate"]),task("candidate")],records=new Map(),calls=[],recoveries=[];
 const f=fixture(graph,async t=>{calls.push(t.task_id);return t.task_id;},records);
 const candidate={status:"RESULT",binding:f.bindingFor(graph[2],[]),observation:{hash:"same"}};
 records.set("candidate",{status:"FAILED",binding:candidate.binding,code:"INTERRUPTED"});
 records.set("verify",{status:"DISPATCHED",binding:f.bindingFor(graph[1],[candidate])});
 const out=await executeWorkGraph({...f,recover:async t=>{recoveries.push(t.task_id);return t.task_id==="candidate"?candidate.observation:null;}});
 assert.deepEqual(recoveries,["candidate","verify"]);assert.deepEqual(calls,[]);assert.deepEqual(out.map(x=>x.status),["DEPENDENCY_PENDING","DISPATCHED","RESULT"]);
});
test("a newly visible downstream result with incompatible binding fails closed",async()=>{
 const graph=[task("candidate"),task("verify",["candidate"])],records=new Map(),f=fixture(graph,async()=>assert.fail("must not replay"),records);
 records.set("candidate",{status:"DISPATCHED",binding:f.bindingFor(graph[0],[])});
 records.set("verify",{status:"RESULT",binding:"wrong",observation:"stale"});
 await assert.rejects(executeWorkGraph({...f,reconcile:async()=>({hash:"same"})}),/WORK_GRAPH_RESTORE_BINDING_MISMATCH/);
});


for(const fault of ["restore","binding"])test("graph settles independent active work before returning "+fault+" failure",async()=>{
 let releaseSlow,signalFault;const slow=new Promise(r=>releaseSlow=r),faultSeen=new Promise(r=>signalFault=r),calls=[],records=new Map();
 const graph=[task("slow"),task("fast"),task("bad",["fast"]),task("after",["slow"])];
 const expected=Error("invalid recovered graph binding");
 const opts={graph,concurrency:2,load:async t=>{if(t.task_id==="bad"&&fault==="restore"){signalFault();throw expected;}return null;},save:async(t,r)=>{records.set(t.task_id,r);return r;},bindingFor:(t,ds)=>{if(t.task_id==="bad"&&fault==="binding"){signalFault();throw expected;}return JSON.stringify([t,ds]);},dispatch:async t=>{calls.push(t.task_id);if(t.task_id==="slow")await slow;return t.task_id;}};
 let settled=false;const outcome=executeWorkGraph(opts).then(()=>null,e=>e).finally(()=>settled=true);
 await faultSeen;await new Promise(setImmediate);
 const early=settled;releaseSlow();const error=await outcome;
 assert.equal(early,false,"failure returned before admitted sibling settled");assert.equal(error,expected);assert.equal(records.get("slow").status,"RESULT");assert.deepEqual(calls,["slow","fast"]);
});

test("execution rejects malformed or cyclic recovered graphs before any effects",async()=>{
 const badGraphs=[[null],[{task_id:"a",depends_on:null}],[{task_id:"",depends_on:[]}],
  [task("a"),task("b",["a","a"])],[task("a",["a"])],
  [task("independent"),task("a",["b"]),task("b",["a"])]];
 for(const graph of badGraphs){
  const effects=[];
  const f={graph,load:async()=>{effects.push("load");return null;},save:async()=>{effects.push("save");},
   dispatch:async()=>{effects.push("dispatch");},bindingFor:()=>{effects.push("binding");return "binding";},
   resourceFor:()=>{effects.push("resource");return null;}};
  await assert.rejects(executeWorkGraph(f),{message:"WORK_GRAPH_INVALID"});
  assert.deepEqual(effects,[]);
 }
});

test("long pinned recovery shares existing slots and does not delay independent delivery",async()=>{
 const graph=[task("review"),task("independent"),task("next",["independent"]),task("after",["review"])],records=new Map(),events=[];
 let releaseRecovery;const waiting=new Promise(r=>releaseRecovery=r);
 const f=fixture(graph,async t=>{events.push(t.task_id);return t.task_id;},records);
 records.set("review",{status:"DISPATCHED",binding:f.bindingFor(graph[0],[])});
 let recoveryCalls=0;
 const pending=executeWorkGraph({...f,resourceFor:t=>t.task_id==="review"?"qwen38":"mimo9b",recover:async(t,deps,old)=>{
  recoveryCalls++;events.push("recover:"+t.task_id);assert.equal(old.status,"DISPATCHED");await waiting;return {verdict:"PASS"};
 }});
 for(let i=0;i<100&&!events.includes("next");i++)await new Promise(setImmediate);
 const overlapped=events.includes("next"),earlyDependent=events.includes("after");
 releaseRecovery();const result=await pending;
 assert.equal(overlapped,true,"independent work was serialized behind recovery");
 assert.equal(earlyDependent,false);assert.equal(recoveryCalls,1);
 assert.deepEqual(events,["recover:review","independent","next","after"]);
 assert.ok(result.every(r=>r.status==="RESULT"));
});
test("unresolved pinned recovery keeps its original receipt and consumes only one slot",async()=>{
 const graph=[task("pending"),task("independent"),task("dependent",["pending"])],records=new Map(),events=[];
 const f=fixture(graph,async t=>{events.push(t.task_id);return 1;},records);
 const receipt={status:"DISPATCHED",binding:f.bindingFor(graph[0],[])};
 records.set("pending",receipt);let recoveries=0;
 const result=await executeWorkGraph({...f,concurrency:1,recover:async()=>{recoveries++;events.push("recover");return null;}});
 assert.deepEqual(events,["recover","independent"]);assert.equal(recoveries,1);
 assert.deepEqual(records.get("pending"),receipt);
 assert.deepEqual(result.map(r=>r.status),["DISPATCHED","RESULT","DEPENDENCY_PENDING"]);
});

test("labelled graph prefers the chain that unlocks downstream delivery, without changing legacy order",async()=>{
 const graph=[task("isolated"),task("root"),task("middle",["root"]),task("final",["middle"])],calls=[];
 const f=fixture(graph,async t=>{calls.push(t.task_id);return t.task_id;});
 await executeWorkGraph({...f,concurrency:1,resourceFor:()=> "qwen38"});
 assert.deepEqual(calls,["root","middle","isolated","final"]);
 calls.length=0;
 await executeWorkGraph({...fixture(graph,async t=>{calls.push(t.task_id);return t.task_id;}),concurrency:1});
 assert.deepEqual(calls,["isolated","root","middle","final"]);
});
test("same-lane queued work cannot consume the slot needed by an imminent independent successor",async()=>{
 const graph=[task("slow"),task("predecessor"),task("queued"),task("successor",["predecessor"])],starts=[],release=new Map();
 const f=fixture(graph,async t=>{starts.push(t.task_id);await new Promise(r=>release.set(t.task_id,r));return t.task_id;});
 const run=executeWorkGraph({...f,concurrency:3,resourceFor:t=>t.task_id==="predecessor"?"qwen38":t.task_id==="successor"?"deepseek4b":"mimo9b"});
 const tick=()=>new Promise(r=>setImmediate(r));
 for(let i=0;i<100&&starts.length<2;i++)await tick();
 assert.deepEqual(starts,["predecessor","slow"]);assert.equal(release.has("queued"),false);
 release.get("predecessor")();
 for(let i=0;i<100&&starts.length<3;i++)await tick();
 assert.deepEqual(starts,["predecessor","slow","successor"]);
 assert.equal(release.has("queued"),false);
 release.get("slow")();
 for(let i=0;i<100&&starts.length<4;i++)await tick();
 assert.deepEqual(starts,["predecessor","slow","successor","queued"]);
 for(const r of release.values())r();
 assert.ok((await run).every(x=>x.status==="RESULT"));
});

test("personal graph admits at most two independent 4B tasks and runs 9B exclusively without blocking tool work",async()=>{
 const {personalGraphResourceAvailable}=require("../roles.js");
 const graph=[task("first"),task("second"),task("nine"),task("third"),task("tool")],labels={first:"deepseek4b",second:"qwen38",nine:"mimo9b",third:"dasd4b",tool:null},starts=[],release=new Map(),live=new Set();
 const f=fixture(graph,async t=>{const model=labels[t.task_id];if(model){assert.equal(personalGraphResourceAvailable(model,[...live]),true);live.add(model);}
  starts.push(t.task_id);await new Promise(r=>release.set(t.task_id,r));if(model)live.delete(model);return t.task_id;});
 const run=executeWorkGraph({...f,concurrency:4,resourceFor:t=>labels[t.task_id],resourceAvailable:personalGraphResourceAvailable});
 const tick=()=>new Promise(r=>setImmediate(r));
 for(let i=0;i<100&&starts.length<3;i++)await tick();
 assert.deepEqual(starts,["first","second","tool"]);
 release.get("first")();
 for(let i=0;i<100&&starts.length<4;i++)await tick();
 assert.deepEqual(starts,["first","second","tool","third"]);
 release.get("second")();for(let i=0;i<10;i++)await tick();assert.equal(release.has("nine"),false);
 release.get("third")();
 for(let i=0;i<100&&starts.length<5;i++)await tick();
 assert.deepEqual(starts,["first","second","tool","third","nine"]);
 assert.equal(live.size,1);release.get("nine")();release.get("tool")();
 assert.ok((await run).every(r=>r.status==="RESULT"));assert.equal(live.size,0);
 assert.equal(personalGraphResourceAvailable(null,["mimo9b"]),true);
 assert.throws(()=>personalGraphResourceAvailable("unregistered",[]),/PERSONAL_GRAPH_RESOURCE_INVALID/);
 await assert.rejects(executeWorkGraph({...fixture([task("a")],async()=>1),resourceAvailable:()=>false}),/WORK_GRAPH_RESOURCE_ADMISSION_DEADLOCK/);
});

test("missing dispatch observation preserves the original effect and waits for a correlated receipt",async()=>{
 for(const missing of [null,undefined]){
  const graph=[task("unknown"),task("independent"),task("dependent",["unknown"])],calls=[],records=new Map();
  const f=fixture(graph,async t=>{calls.push(t.task_id);return t.task_id==="unknown"?missing:{result:t.task_id};},records);
  const first=await executeWorkGraph(f);
  assert.deepEqual(first.map(r=>r.status),["DISPATCHED","RESULT","DEPENDENCY_PENDING"]);
  assert.deepEqual(calls,["unknown","independent"]);
  const original=records.get("unknown");
  const unresolved=await executeWorkGraph({...f,reconcile:async()=>null});
  assert.deepEqual(unresolved.map(r=>r.status),["DISPATCHED","RESULT","DEPENDENCY_PENDING"]);
  assert.deepEqual(records.get("unknown"),original);
  assert.deepEqual(calls,["unknown","independent"]);
  const settled=await executeWorkGraph({...f,reconcile:async(t,deps,old)=>{
   if(t.task_id!=="unknown")return null;
   assert.deepEqual(old,original);
   return {result:"original receipt"};
  }});
  assert.deepEqual(settled.map(r=>r.status),["RESULT","RESULT","RESULT"]);
  assert.deepEqual(calls,["unknown","independent","dependent"]);
  assert.equal(settled[0].binding,original.binding);
 }
});

test("compound development connects separate design and plan artifacts, their reviews and final candidate verification",()=>{
 const {supportsDevelopmentGraph,supportsDevelopmentPlanning,developmentPlanningReviewTarget,developmentPlanningReady}=require("../command-module/work-graph.js");
 const node=(task_id,kind,role,depends_on=[],paths=[])=>({task_id,kind,role,depends_on,paths,deliverable:task_id,verification:"actual evidence",acceptance_ids:["A1"]});
 const graph=[node("source","research","code_scout"),node("external","research","researcher"),node("design","design","researcher",["source","external"]),node("design_review","review","local_reviewer",["design"]),node("plan","planning","researcher",["design_review"]),node("plan_review","review","local_reviewer",["plan"]),node("build","candidate","patch_engineer",["plan_review"],["src/new.cjs"]),node("test","verification","tool",["build"]),node("review","review","local_reviewer",["test"])];
 const decision=work_graph=>({disposition:"PLAN",unknowns:[],model_selection:{roles:["code_scout","researcher","local_reviewer","patch_engineer"],work_graph}});
 assert.equal(supportsDevelopmentGraph(decision(graph)),true);
 assert.equal(supportsDevelopmentPlanning(decision(graph)),true);
 assert.equal(developmentPlanningReviewTarget(graph,graph[3]),"design");
 assert.equal(developmentPlanningReviewTarget(graph,graph[8]),null);
 assert.equal(supportsDevelopmentPlanning(decision(graph.map(t=>t.task_id==="plan"?{...t,depends_on:["design"]}:t))),false);
 assert.equal(supportsDevelopmentPlanning(decision(graph.map(t=>t.task_id==="build"?{...t,depends_on:["plan"]}:t))),false);
 assert.equal(supportsDevelopmentGraph(decision(graph.map(t=>t.task_id==="review"?{...t,depends_on:["plan"]}:t))),false);
 const ancestors=new Map([["design",{result:{capability:"design",deliverable_ref:"D"}}],["plan",{result:{capability:"planning",deliverable_ref:"P"}}],["design_review",{planning_review_target:"design",planning_deliverable_ref:"D",planning_completion:{complete:true}}],["plan_review",{planning_review_target:"plan",planning_deliverable_ref:"P",planning_completion:{complete:true}}]]);
 assert.equal(developmentPlanningReady(graph,ancestors),true);
 for(const invalid of [{planning_review_target:"design",planning_deliverable_ref:"OTHER",planning_completion:{complete:true}},{planning_review_target:"design",planning_deliverable_ref:"D",planning_completion:{complete:false}},undefined]){
  const changed=new Map(ancestors);changed.set("design_review",invalid);assert.equal(developmentPlanningReady(graph,changed),false);
 }
});

test("unknown recovery response preserves the old receipt and refills independent work",async()=>{
 const graph=[task("old"),task("new"),task("dependent",["old"]),task("next",["new"])],calls=[],records=new Map();
 const f=fixture(graph,async t=>{calls.push(t.task_id);return {result:t.task_id};},records);
 const old={status:"DISPATCHED",binding:f.bindingFor(graph[0],[])};
 records.set("old",old);
 const out=await executeWorkGraph({...f,recover:async t=>{assert.equal(t.task_id,"old");throw Object.assign(Error("lost response"),{outcome_unknown:true});}});
 assert.deepEqual(out.map(r=>r.status),["DISPATCHED","RESULT","DEPENDENCY_PENDING","RESULT"]);
 assert.deepEqual(records.get("old"),old);assert.deepEqual(calls,["new","next"]);
 const finished=await executeWorkGraph({...f,reconcile:async t=>t.task_id==="old"?{result:"original"}:null});
 assert.ok(finished.every(r=>r.status==="RESULT"));assert.deepEqual(calls,["new","next","dependent"]);
});

test("graph uses the actual binding committed at the safe dispatch boundary",async()=>{
 const records=new Map();let directive=null,calls=0;
 const graph=[task("first")],f=fixture(graph,async(t,deps,binding)=>{calls++;assert.equal(binding,"directed");return "actual";},records);
 f.bindingFor=()=>directive?"directed":"old";
 f.save=async(t,r,context)=>{if(context){assert.equal(r.status,"DISPATCHED");directive="accepted";r={...r,binding:f.bindingFor(t,context.dependencies)};}records.set(t.task_id,r);return r;};
 const out=await executeWorkGraph(f);assert.equal(out[0].binding,"directed");assert.equal(out[0].status,"RESULT");
 await executeWorkGraph(f);assert.equal(calls,1);
});


test("compound acceptance linkage requires each original declared ID on its actual downstream verification and independent review",()=>{
 const {developmentAcceptanceCoverage}=require("../command-module/work-graph.js");
 const n=(task_id,kind,depends_on,acceptance_ids)=>({task_id,kind,depends_on,acceptance_ids});
 const graph=[n("design","design",[],["D"]),n("design_review","review",["design"],["D"]),n("build","candidate",["design_review"],["C1","C2"]),n("test","verification",["build"],["C1","C2","T"]),n("review","review",["test"],["C1","C2","T"])];
 assert.deepEqual(developmentAcceptanceCoverage(graph),{complete:true,missing:[]});
 const broken=graph.map(t=>t.task_id==="design_review"?{...t,acceptance_ids:["OTHER"]}:t.task_id==="test"?{...t,acceptance_ids:["C1","T"]}:t.task_id==="review"?{...t,acceptance_ids:["C1"]}:t);
 const result=developmentAcceptanceCoverage(broken);assert.equal(result.complete,false);assert.deepEqual(result.missing,[{task_id:"design",acceptance_id:"D",required:"review"},{task_id:"build",acceptance_id:"C2",required:"verification"},{task_id:"build",acceptance_id:"C2",required:"review"},{task_id:"test",acceptance_id:"T",required:"review"}]);
});

test("graph job settlement distinguishes pending, unverified delivery and observed read-only results",()=>{
 const base={pending:false,general:false,verified:false,planningCompletion:null};
 assert.equal(graphJobStatus(base),"DONE");
 assert.equal(graphJobStatus({...base,pending:true}),"BLOCKED");
 assert.equal(graphJobStatus({...base,general:true}),"BLOCKED");
 assert.equal(graphJobStatus({...base,general:true,verified:true}),"DONE");
 assert.equal(graphJobStatus({...base,general:true,verified:true,pending:true}),"BLOCKED");
 assert.equal(graphJobStatus({...base,planningCompletion:{complete:false}}),"BLOCKED");
 assert.equal(graphJobStatus({...base,planningCompletion:{complete:true}}),"DONE");
 assert.equal(graphJobStatus({...base,requestedResultComplete:false}),"BLOCKED");
 assert.equal(graphJobStatus({...base,requestedResultComplete:true}),"DONE");
});

test("semantic dependency gating preserves observed failure and leaves unrelated work eligible",async()=>{
 const graph=[{task_id:"review",depends_on:[]},{task_id:"dependent",depends_on:["review"]},{task_id:"independent",depends_on:[]}],saved=new Map(),calls=[];
 const result=await executeWorkGraph({graph,load:t=>saved.get(t.task_id),save:async(t,r)=>{saved.set(t.task_id,r);return r;},bindingFor:t=>t.task_id,dispatch:async t=>{calls.push(t.task_id);return {verdict:t.task_id==="review"?"FAIL":"PASS"};},canDispatch:(t,records)=>t.task_id!=="dependent"||records.get("review")?.observation?.verdict==="PASS"});
 assert.deepEqual(calls.sort(),["independent","review"]);assert.equal(result.find(r=>r.task_id==="review").status,"RESULT");assert.equal(result.find(r=>r.task_id==="dependent").status,"DEPENDENCY_PENDING");assert.equal(saved.has("dependent"),false);
});

test("unknown graph result write reconciles original child receipt while independent work continues",async()=>{const graph=[task("child"),task("independent"),task("next",["child"])],calls=[],observed=new Map();const f=fixture(graph,async t=>{calls.push(t.task_id);const result={value:t.task_id};observed.set(t.task_id,result);return result;});const save=f.save;let interrupted=false;f.save=async(t,r)=>{if(t.task_id==="child"&&r.status==="RESULT"&&!interrupted){interrupted=true;throw Object.assign(Error("NETWORK_TIMEOUT"),{outcome_unknown:true});}return save(t,r);};f.reconcile=async t=>observed.get(t.task_id)||null;const out=await executeWorkGraph(f);assert.ok(out.every(r=>r.status==="RESULT"));assert.deepEqual(calls.sort(),["child","independent","next"]);assert.equal(interrupted,true);});

test("saved diagnosis review RESULT cannot unblock new work on unrelated confirmed evidence or forged artifact, but valid saved review resumes without replay",async()=>{
 const {graphDispatchPolicy}=require("../control/work-graph-execution.js"),{makeEvidenceRecord}=require("../control/evidence-registry.js");
 const node=(task_id,kind,role,depends_on=[])=>({task_id,kind,role,depends_on,paths:[],deliverable:kind,verification:"proof"});
 const graph=[node("diagnosis","diagnosis","diagnoser"),node("review","review","local_reviewer",["diagnosis"]),node("candidate","candidate","patch_engineer",["review"])];
 const plan={graph_execution:"DEVELOPMENT_V1",candidate:{model_selection:{work_graph:graph}}};
 const failure1="EVI_failure1",failure2="EVI_failure2",hypotheses=[{id:"H1",status:"HYPOTHESIS",statement:"Alternate failure",evidence_refs:[failure1],counter_evidence_refs:[],falsification_condition:"Alternate passes"},{id:"H2",status:"HYPOTHESIS",statement:"Selected causal failure",evidence_refs:[failure2],counter_evidence_refs:[],falsification_condition:"Selected control passes"}];
 for(const mode of ["wrong-hypothesis","wrong-artifact","malformed","missing-bound-diagnosis","correct","unconfirmed"]){
  const diagnosis={diagnosis_status:"HYPOTHESES_RETAINED",hypotheses,confirmed_root_cause:mode==="unconfirmed"?null:{statement:hypotheses[1].statement,evidence_refs:[failure2]},unsupported_claims:[]};
  const artifact=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"graph_diagnosis_model_output",value:{diagnosis,authority:"MODEL_ASSESSMENT_NOT_RUNTIME_OBSERVATION"}}),ref=mode==="malformed"?"EVI_forged":artifact.evidence_id;
  const source={result:diagnosis,diagnosis_performed:true,diagnosis_ref:"EVI_diagnosis",failure_evidence_ids:[failure1,failure2]};
  const refs=mode==="wrong-hypothesis"?[failure1,ref]:mode==="wrong-artifact"?[failure2,"EVI_prior"]:mode==="unconfirmed"?[failure1]:[failure2,ref];
  const reviewed={result:{verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"Causal comparison",evidence_refs:refs}]},diagnosis_ref:source.diagnosis_ref,reviewed_diagnosis:mode==="missing-bound-diagnosis"?null:diagnosis,reviewed_diagnosis_ref:ref,diagnosis_review_complete:true,evidence_refs:[failure1,failure2,ref,"EVI_prior"]};
  const records=new Map(),calls=[],f=fixture(graph,async t=>{calls.push(t.task_id);return {candidate:"isolated"};},records);
  const first={status:"RESULT",binding:f.bindingFor(graph[0],[]),observation:source};records.set("diagnosis",first);records.set("review",{status:"RESULT",binding:f.bindingFor(graph[1],[first]),observation:reviewed});
  const previous=JSON.stringify([...records]),out=await executeWorkGraph({...f,canDispatch:graphDispatchPolicy(plan,"diagnose and prepare candidate").canDispatch});
  const allowed=["correct","unconfirmed"].includes(mode);assert.deepEqual(calls,allowed?["candidate"]:[],mode);assert.equal(out.find(r=>r.task_id==="candidate").status,allowed?"RESULT":"DEPENDENCY_PENDING",mode);assert.equal(JSON.stringify([...records].slice(0,2)),previous,"old RESULT must not change or replay");
 }
});
