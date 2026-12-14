"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validateChat,executeChat}=require("../adapters/chat-model-gate.js");
const spec={origin:"http://127.0.0.1:18185",model_id:"test-model",max_output_tokens:512,runtime_context_tokens:4096};
const opts=()=>({messages:[{role:"user",content:"hello"},{role:"assistant",content:"hi"},{role:"user",content:"continue"}],maxTokens:128,deadlineAt:Date.now()+10000});
test("chat uses genuine multi-turn messages and no JSON output requirement",async()=>{let calls=[];const fetchImpl=async(url,req)=>{calls.push([url,req]);return Response.json(calls.length===1?{object:"list",data:[{id:"test-model"}]}:{model:"test-model",choices:[{message:{content:"answer"},finish_reason:"stop"}]});};const result=await executeChat({spec,options:opts(),fetchImpl,apiKey:"test",timeoutMs:10000});assert.equal(result.content,"answer");const payload=JSON.parse(calls[1][1].body);assert.equal(payload.messages.length,4);assert.equal(payload.response_format,undefined);assert.equal(payload.messages[2].role,"assistant");});
test("chat blocks invalid roles and over-budget context",()=>{const o=opts();o.messages[1].role="system";assert.throws(()=>validateChat(spec,o),/CHAT_MESSAGES_INVALID/);const p=opts();p.messages[0].content="x".repeat(5000);assert.throws(()=>validateChat(spec,p),/CHAT_CONTEXT_LIMIT/);});
test("chat rejects wrong model before generation",async()=>{let count=0;await assert.rejects(executeChat({spec,options:opts(),fetchImpl:async()=>{count++;return Response.json({object:"list",data:[{id:"wrong"}]});},apiKey:"test",timeoutMs:10000}),/CHAT_MODEL_IDENTITY_MISMATCH/);assert.equal(count,1);});
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http"),crypto=require("node:crypto");
const {createChatHandler}=require("../chat/index.js");
test("authenticated chat persists actual turns, rejects duplicate mutation and permits history readback",async t=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-chat-"));const token=crypto.randomBytes(24).toString("hex");let calls=0;const handler=createChatHandler({runtimeRoot:root,token,aiCore:{commandModelStatus:()=>({configured_models:["qwen35"]}),callChatModel:async({messages})=>{calls++;assert.equal(messages.at(-1).role,"user");return {content:"answer",model_id:"test",finish_reason:"stop"};}}});const server=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.end();});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(async()=>{await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});});const base="http://127.0.0.1:"+server.address().port;const headers={authorization:"Bearer "+token,"content-type":"application/json"};assert.equal((await fetch(base+"/chat/api")).status,401);assert.equal((await fetch(base+"/chat")).status,200);const turn_id=crypto.randomUUID(),payload={turn_id,text:"question"};const post=()=>fetch(base+"/chat/api",{method:"POST",headers,body:JSON.stringify(payload)});const first=await(await post()).json();assert.equal(first.turns[0].answer,"answer");assert.equal((await(await post()).json()).id,first.id);assert.equal(calls,1);assert.equal((await(await fetch(base+"/chat/api/"+first.id,{headers})).json()).turns.length,1);});

test("stream is incremental and requires a verified terminal marker",async()=>{const chunks=[{model:"test-model",choices:[{delta:{content:"日"},finish_reason:null}]},{model:"test-model",choices:[{delta:{content:"本"},finish_reason:null}]},{model:"test-model",choices:[{delta:{},finish_reason:"stop"}]}];const data=chunks.map(x=>"data: "+JSON.stringify(x)+"\n\n").join("")+"data: [DONE]\n\n";let n=0,seen=[];const fetchImpl=async()=>++n===1?Response.json({object:"list",data:[{id:"test-model"}]}):new Response(data,{headers:{"content-type":"text/event-stream"}});const r=await executeChat({spec,options:{...opts(),onDelta:x=>seen.push(x)},fetchImpl,apiKey:"test",timeoutMs:10000});assert.deepEqual(seen,["日","本"]);assert.equal(r.content,"日本");n=0;await assert.rejects(executeChat({spec,options:{...opts(),onDelta:()=>{}},fetchImpl:async()=>++n===1?Response.json({object:"list",data:[{id:"test-model"}]}):new Response(data.replace("data: [DONE]\n\n",""),{headers:{"content-type":"text/event-stream"}}),apiKey:"test",timeoutMs:10000}),/CHAT_STREAM_INCOMPLETE/);});

test("development chat links one admitted diagnosis run",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-chat-link-"));const token=crypto.randomBytes(24).toString("hex");
  const repo=path.join(root,"allowed");fs.mkdirSync(repo);
  const {RepoPolicy}=require("../repo-policy.js");
  const repoPolicy=new RepoPolicy({workspaceRoot:root,allowlist:"allowed"});
  const roles=["code_scout","causal_scout","researcher","diagnoser","local_reviewer"];let calls=0,plannedRoles=roles,coderReads=0;
  const workflow={
    evaluateCommandModule:async({packet})=>{assert.equal(packet.data_class,"LOCAL_ONLY");return {state:"CANDIDATE_ONLY",selected_candidate:{disposition:"PLAN",expected_decision:"diagnosis",action_plan:["inspect"],model_selection:{roles:plannedRoles,policy:"necessary"},tool_selection:"existing",correction:"none",verification:"tests",completion_criteria:"verified",evidence_refs:packet.evidence.map(item=>item.evidence_id),unknowns:[]}};},
    startAnalysis:async(input,internal)=>{calls++;assert.equal(internal.chatOrigin.chat_id,internal.chatOrigin.turn_id);assert.match(internal.chatOrigin.turn_id,/^[a-f0-9-]{36}$/);assert.equal(input.repo,repo);assert.equal(input.rawRequest,"inspect failure");assert.equal(input.executionProfile,"QWEN_CODER");assert.deepEqual(input.localEvidence.map(item=>item.value.evidence_id),["host_health","host_runtime","host_pwd","host_inventory"]);assert.deepEqual(internal.commandPlan.candidate.model_selection.roles,plannedRoles);assert.equal(internal.commandPlan.candidate.completion_criteria,"verified");assert.ok(Number.isSafeInteger(internal.commandPlan.planning_deadline_at));assert.equal(internal.commandPlan.planning_weight_identity,null);const {resolveDiagnosisRoles,selectResearchRoles}=require("../command-module/index.js");const selected=internal.commandPlan.candidate;const resolved=resolveDiagnosisRoles(selected);const actual=resolved||selectResearchRoles(selected);assert.deepEqual(internal.commandPlan.resolved_roles,resolved&&JSON.stringify(resolved)!==JSON.stringify(plannedRoles)?resolved:undefined);assert.equal(Object.hasOwn(internal.commandPlan,"coder_weight_binding"),actual.some(role=>["code_scout","patch_engineer"].includes(role)));if(actual.some(role=>["code_scout","patch_engineer"].includes(role)))assert.equal(internal.commandPlan.coder_weight_binding,null);assert.deepEqual(internal.researchRoles,selectResearchRoles(selected)||undefined);return{schema:"debugai.run-accepted/v1",run_id:"run-test-only",state:"RUNNING"};},
    status:async id=>{assert.equal(id,"run-test-only");return{state:"RESOLVING",durable:{job_status:"RUNNING"}};}
  };
  const handler=createChatHandler({runtimeRoot:root,token,repoPolicy,workflow,serverCommand:{execute:async()=>({status:"PASS"})},aiCore:{commandModelStatus:()=>({configured_models:["qwen35"]}),readWeightStatus:async model=>{assert.equal(model,"coder");coderReads++;return {schema:"debugai.teaching-weight-status/v2",weight_status:"NO_PROMOTED_ROUTE",weight_identity:null,stages:Object.fromEntries(["TRAINED","HOLDOUT_PASSED","LOADED","ACTIVE","PROMOTED"].map(s=>[s,"NOT_VERIFIED"]))};}}});
  const server=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.writeHead(404).end();});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(async()=>{await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});});
  const base="http://127.0.0.1:"+server.address().port,headers={authorization:"Bearer "+token,"content-type":"application/json"};
  const post=payload=>fetch(base+"/chat/api",{method:"POST",headers,body:JSON.stringify(payload)});
  const list=await(await fetch(base+"/chat/api",{headers})).json();assert.deepEqual(list.development.targets,["allowed"]);
  const payload={text:"inspect failure",turn_id:crypto.randomUUID(),mode:"develop",development_target:"allowed"};
  assert.equal((await post({...payload,development_target:"../outside"})).status,403);
  const first=await(await post(payload)).json();assert.equal(first.turns[0].develop_meta.run_id,"run-test-only");assert.equal(first.turns[0].develop_meta.workflow_state,"RUNNING");
  assert.equal((await post({...payload,development_target:null})).status,409);
  assert.equal((await(await post(payload)).json()).id,first.id);assert.equal(calls,1);
  const linked=await(await fetch(base+"/chat/api/"+first.id,{headers})).json();assert.equal(linked.turns[0].develop_meta.job_status,"RUNNING");
  plannedRoles=["researcher"];const partial=await(await post({...payload,turn_id:crypto.randomUUID()})).json();assert.equal(partial.turns[0].develop_meta.run_id,"run-test-only");assert.equal(partial.turns[0].develop_meta.execution_stage,"READ_ONLY_RESEARCH");assert.equal(calls,2);
  plannedRoles=["local_reviewer"];const verification=await(await post({...payload,turn_id:crypto.randomUUID()})).json();assert.equal(verification.turns[0].develop_meta.execution_stage,"READ_ONLY_VERIFICATION");assert.equal(calls,3);
  plannedRoles=["causal_scout"];const causal=await(await post({...payload,turn_id:crypto.randomUUID()})).json();assert.equal(causal.turns[0].develop_meta.execution_stage,"READ_ONLY_RESEARCH");assert.equal(calls,4);
  plannedRoles=["causal_scout","researcher"];const mixed=await(await post({...payload,turn_id:crypto.randomUUID()})).json();assert.equal(mixed.turns[0].develop_meta.execution_stage,"READ_ONLY_RESEARCH");assert.equal(calls,5);
  plannedRoles=["causal_scout","diagnoser","local_reviewer"];const selectedDiagnosis=await(await post({...payload,turn_id:crypto.randomUUID()})).json();assert.equal(selectedDiagnosis.turns[0].develop_meta.execution_stage,"DIAGNOSIS");assert.equal(calls,6);
  for(const selected of [["patch_engineer"],["code_scout","diagnoser","patch_engineer"],["causal_scout","local_reviewer","patch_engineer"],["diagnoser","local_reviewer","patch_engineer"]]){plannedRoles=selected;const admitted=await(await post({...payload,turn_id:crypto.randomUUID()})).json();assert.equal(admitted.turns[0].develop_meta.execution_stage,"DIAGNOSIS");assert.equal(admitted.turns[0].develop_meta.run_id,"run-test-only");}
  assert.equal(calls,10);assert.equal(coderReads,5);
});

test("durable chat origin is included in immutable analysis input",()=>{
 const {makeDurableAnalysisInput,loadDurableAnalysisInput}=require("../control/durable-workflow-input.js");
 const origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()};
 const made=makeDurableAnalysisInput({runId:"run-test",rawRequest:"inspect",executionProfile:"QWEN_CODER",chatOrigin:origin});
 assert.deepEqual(made.payload.chat_origin,origin);
 const loaded=loadDurableAnalysisInput({authority:{readDurableRecord:()=>made.record},recordPath:made.path});
 assert.deepEqual(loaded.payload.chat_origin,origin);
 assert.throws(()=>makeDurableAnalysisInput({runId:"run-test",chatOrigin:{chat_id:"bad",turn_id:origin.turn_id}}),/DURABLE_CHAT_ORIGIN_INVALID/);
});

test("durable command plan binds actual evidence, roles and acceptance without overriding legacy inputs",()=>{
 const {makeDurableAnalysisInput,loadDurableAnalysisInput}=require("../control/durable-workflow-input.js");
 const origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()};
 const candidate={disposition:"PLAN",expected_decision:"inspect",action_plan:["inspect"],model_selection:{roles:["researcher"],policy:"necessary"},tool_selection:"existing",correction:"none",verification:"tests",completion_criteria:"verified",evidence_refs:["host_health"],unknowns:[]};
 const commandPlan={case_id:"chat_dev_0123456789abcdef",planning_deadline_at:Date.now()+60000,candidate};
 const input={runId:"run-plan",rawRequest:"inspect",executionProfile:"QWEN_CODER",executionRouteBinding:"a".repeat(64),chatOrigin:origin,commandMode:"QWEN_ONLY",researchRoles:["researcher"],localEvidence:[{kind:"chat_host_observation",value:{evidence_id:"host_health",observation:"PASS"}}],commandPlan};
 const made=makeDurableAnalysisInput(input);
 assert.deepEqual(made.payload.command_plan,commandPlan);
 const loaded=loadDurableAnalysisInput({authority:{readDurableRecord:()=>made.record},recordPath:made.path});
 assert.deepEqual(loaded.payload,made.payload);
 assert.throws(()=>makeDurableAnalysisInput({...input,researchRoles:["code_scout"]}),/DURABLE_COMMAND_ROLE_PLAN_MISMATCH/);
 assert.throws(()=>makeDurableAnalysisInput({...input,researchRoles:null}),/DURABLE_COMMAND_ROLE_PLAN_MISMATCH/);
 assert.throws(()=>makeDurableAnalysisInput({...input,chatOrigin:null}),/NOT_ADMITTED|DURABLE_COMMAND_PLAN_INVALID/);
 assert.throws(()=>makeDurableAnalysisInput({...input,commandPlan:{...commandPlan,candidate:{...candidate,evidence_refs:["fabricated"]}}}));
 const identity={schema:"gace.ai-core.inference-weight/v1",gate_model:"qwen35",model_id:"Qwen/Qwen3.5-4B",status:"PROMOTED_VERIFIED",binding_digest:"1".repeat(64),gguf_sha256:"2".repeat(64),base_gguf_sha256:"3".repeat(64),promotion_receipt_digest:"4".repeat(64),backend_instance_sha256:"5".repeat(64)};
 const bound=makeDurableAnalysisInput({...input,commandPlan:{...commandPlan,planning_weight_identity:identity}});
 assert.deepEqual(bound.payload.command_plan.planning_weight_identity,identity);
 assert.notEqual(bound.record.payload_digest,made.record.payload_digest);
 assert.deepEqual(loadDurableAnalysisInput({authority:{readDurableRecord:()=>bound.record},recordPath:bound.path}).payload.command_plan.planning_weight_identity,identity);
 for(const bad of [{...identity,gate_model:"coder"},{...identity,binding_digest:"bad"},{...identity,status:"NOT_VERIFIED"},{...identity,model_id:""}]){
   assert.throws(()=>makeDurableAnalysisInput({...input,commandPlan:{...commandPlan,planning_weight_identity:bad}}),/DURABLE_COMMAND_WEIGHT_IDENTITY_INVALID/);
 }
 const unverified=makeDurableAnalysisInput({...input,commandPlan:{...commandPlan,planning_weight_identity:null}});
 assert.equal(unverified.payload.command_plan.planning_weight_identity,null);
 assert.equal(Object.hasOwn(made.payload.command_plan,"planning_weight_identity"),false);
 assert.equal(makeDurableAnalysisInput({runId:"legacy",rawRequest:"inspect"}).payload.command_plan,undefined);
});

test("interrupted chat recovers exact research stage without starting or fetching another run",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-chat-recovery-")),token=crypto.randomBytes(24).toString("hex"),id=crypto.randomUUID(),turn=crypto.randomUUID();
  const dir=path.join(root,"chat");fs.mkdirSync(dir,{mode:0o700});
  fs.writeFileSync(path.join(dir,id+".json"),JSON.stringify({id,title:"inspect",updated_at:new Date().toISOString(),turns:[{id:turn,user:"inspect",state:"interrupted",interaction_mode:"develop",development_target:"allowed"}]}));
  let starts=0,reads=0,lookups=0,available=true;
  const workflow={startAnalysis:async()=>{starts++;throw Error("duplicate");},status:async()=>{reads++;throw Error("duplicate status");},findChatAnalysis:async origin=>{lookups++;assert.deepEqual(origin,{chat_id:id,turn_id:turn});return available?{run_id:"read-run",state:"DONE",durable:{job_status:"DONE"},chat_execution:{execution_stage:"READ_ONLY_RESEARCH",execution_profile:"QWEN_CODER",command_mode:"AUTO",selected_roles:["researcher"]},read_only_research:{mission_complete:false}}:{run_id:"read-run",state:"ACCEPTED_STATUS_UNAVAILABLE",durable:null};}};
  const handler=createChatHandler({runtimeRoot:root,token,workflow,aiCore:{commandModelStatus:()=>({configured_models:["qwen35"]})}});
  const server=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.writeHead(404).end();});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(async()=>{await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});});
  const fetchMeta=async()=>{const res=await fetch("http://127.0.0.1:"+server.address().port+"/chat/api/"+id,{headers:{authorization:"Bearer "+token}});assert.equal(res.status,200);return (await res.json()).turns[0].develop_meta;};
  const recovered=await fetchMeta();assert.equal(recovered.execution_stage,"READ_ONLY_RESEARCH");assert.deepEqual(recovered.selected_roles,["researcher"]);assert.equal(recovered.read_only_research.mission_complete,false);
  available=false;const unknown=await fetchMeta();assert.equal(unknown.execution_stage,null);assert.equal(unknown.execution_profile,null);assert.equal(unknown.workflow_state,"ACCEPTED_STATUS_UNAVAILABLE");
  assert.equal(starts,0);assert.equal(reads,0);assert.equal(lookups,2);
});

test("review-only plan is immutable and cannot be mixed with research or mutation",()=>{
 const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
 const candidate={disposition:"PLAN",expected_decision:"verify",action_plan:["test","review"],model_selection:{roles:["local_reviewer"],policy:"necessary"},tool_selection:"existing",correction:"none",verification:"tests",completion_criteria:"verified",evidence_refs:[],unknowns:[]};
 const input={runId:"run-review",rawRequest:"verify",executionProfile:"QWEN_CODER",executionRouteBinding:"a".repeat(64),chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:Date.now()+60000,candidate}};
 assert.deepEqual(makeDurableAnalysisInput(input).payload.research_roles,["local_reviewer"]);
 assert.throws(()=>makeDurableAnalysisInput({...input,commandPlan:null}),/READ_ONLY_VERIFICATION_PLAN_REQUIRED/);
 assert.throws(()=>makeDurableAnalysisInput({...input,researchRoles:["local_reviewer","code_scout"]}),/READ_ONLY_ROLE_SELECTION_INVALID/);
 assert.throws(()=>makeDurableAnalysisInput({...input,commandPlan:{...input.commandPlan,candidate:{...candidate,model_selection:{roles:["patch_engineer"],policy:"necessary"}}}}),/DURABLE_COMMAND_ROLE_PLAN_MISMATCH/);
});

test("durable Coder promotion binding is distinct from Qwen and cannot be attached to unused roles",()=>{
 const {makeDurableAnalysisInput,loadDurableAnalysisInput}=require("../control/durable-workflow-input.js");
 const candidate={disposition:"PLAN",expected_decision:"inspect",action_plan:["inspect"],model_selection:{roles:["code_scout"],policy:"necessary"},tool_selection:"existing",correction:"none",verification:"tests",completion_criteria:"verified",evidence_refs:[],unknowns:[]};
 const binding={model_id:"coder-test",binding_digest:"a".repeat(64),promotion_receipt_digest:"b".repeat(64)};
 const commandPlan={case_id:"chat_dev_0123456789abcdef",planning_deadline_at:Date.now()+60000,candidate,planning_weight_identity:null,coder_weight_binding:binding};
 const input={runId:"run-coder",rawRequest:"inspect",executionProfile:"QWEN_CODER",executionRouteBinding:"c".repeat(64),chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout"],commandPlan};
 const made=makeDurableAnalysisInput(input);
 assert.deepEqual(loadDurableAnalysisInput({authority:{readDurableRecord:()=>made.record},recordPath:made.path}).payload.command_plan.coder_weight_binding,binding);
 assert.throws(()=>makeDurableAnalysisInput({...input,commandPlan:{...commandPlan,coder_weight_binding:{...binding,binding_digest:"wrong"}}}),/CODER_WEIGHT_BINDING_INVALID/);
 assert.throws(()=>makeDurableAnalysisInput({...input,researchRoles:["researcher"],commandPlan:{...commandPlan,candidate:{...candidate,model_selection:{roles:["researcher"],policy:"necessary"}}}}),/CODER_WEIGHT_ROLE_NOT_ADMITTED/);
});

// ORCH-03/04/09: expiration and cancellation must not admit a new effect.
const {runDevelopTurn,collectBaselineEvidence}=require("../chat/develop-lane.js");
test("development observation recovers the same timed-out request without dispatch replay",async()=>{
 const id="cmd_"+"a".repeat(24),dispatched=[],lookups=[];
 const serverCommand={
   execute:async spec=>{dispatched.push(spec.command_id);if(dispatched.length===1)throw Object.assign(new Error("timeout"),{code:"SERVER_COMMAND_TIMEOUT",request_id:id});return {status:"PASS"};},
   status:async request=>{lookups.push(request);return {schema:"debugai.server-command-status/v1",id:request,state:"PASS",result:{status:"PASS",marker:"recovered"}};}
 };
 const evidence=await collectBaselineEvidence(serverCommand,null,Date.now()+10000);
 assert.equal(dispatched.length,4);assert.equal(new Set(dispatched).size,4);
 assert.deepEqual(lookups,[id]);
 assert.deepEqual(JSON.parse(evidence[0].observation),{status:"PASS",marker:"recovered",request_id:id});
});
test("development observation leaves running and mismatched receipts unknown without replay",async()=>{
 const id="cmd_"+"b".repeat(24);
 for(const outcome of [
   {schema:"debugai.server-command-status/v1",id,state:"RUNNING"},
   {schema:"debugai.server-command-status/v1",id:"cmd_"+"c".repeat(24),state:"PASS",result:{status:"PASS"}},
   null
 ]){
  let dispatches=0,lookups=0;
  const serverCommand={execute:async()=>{if(++dispatches===1)throw Object.assign(new Error("timeout"),{code:"SERVER_COMMAND_TIMEOUT",request_id:id});return {status:"PASS"};},
   status:async()=>{lookups++;if(!outcome)throw Error("read unavailable");return outcome;}};
  const evidence=await collectBaselineEvidence(serverCommand,null,Date.now()+10000);
  assert.deepEqual(JSON.parse(evidence[0].observation),{status:"UNKNOWN",code:"SERVER_COMMAND_TIMEOUT",command_id:"service.debug_ai_health",request_id:id});
  assert.equal(dispatches,4);assert.equal(lookups,1);
 }
});
test("development timeout at deadline never triggers status lookup or additional dispatch",async t=>{
 let now=500;t.mock.method(Date,"now",()=>now);
 let dispatches=0,lookups=0;
 const serverCommand={execute:async()=>{dispatches++;now=1000;throw Object.assign(new Error("timeout"),{code:"SERVER_COMMAND_TIMEOUT",request_id:"cmd_"+"d".repeat(24)});},
  status:()=>{lookups++;throw Error("must not read");}};
 await assert.rejects(collectBaselineEvidence(serverCommand,null,1000),{code:"CHAT_DEADLINE_EXPIRED"});
 assert.equal(dispatches,1);assert.equal(lookups,0);
});
function developDeadlineFixture(){
 const controller=new AbortController();
 const calls={observations:0,plans:0,starts:0,fallback:0,coder:0,accepted:0};
 const plan={state:"CANDIDATE_ONLY",selected_candidate:{disposition:"PLAN",expected_decision:"inspect",action_plan:["inspect"],model_selection:{roles:["researcher"],policy:"necessary"},tool_selection:"existing",correction:"none",verification:"tests",completion_criteria:"verified",unknowns:[]}};
 const args={instruction:"inspect",targetRepo:"allowed",signal:controller.signal,deadlineAt:1000,serverCommand:{execute:async()=>{calls.observations++;return {status:"PASS"};}},workflow:{evaluateCommandModule:async()=>{calls.plans++;return plan;},startAnalysis:async()=>{calls.starts++;return {schema:"debugai.run-accepted/v1",run_id:"accepted-run",state:"RUNNING"};}},aiCore:{callChatModel:async()=>{calls.fallback++;return {content:"fallback",model_id:"local",finish_reason:"stop"};},readWeightStatus:async()=>{calls.coder++;return {schema:"debugai.teaching-weight-status/v2",weight_status:"NO_PROMOTED_ROUTE",weight_identity:null,stages:{TRAINED:"NOT_VERIFIED",HOLDOUT_PASSED:"NOT_VERIFIED",LOADED:"NOT_VERIFIED",ACTIVE:"NOT_VERIFIED",PROMOTED:"NOT_VERIFIED"}};}},onAccepted:async()=>{calls.accepted++;}};
 return {args,calls,plan,controller};
}
test("develop deadline stops further observations before planning",async t=>{
 let now=500;t.mock.method(Date,"now",()=>now);
 const {args,calls}=developDeadlineFixture();
 args.serverCommand.execute=async()=>{calls.observations++;now=1000;return {status:"PASS"};};
 await assert.rejects(runDevelopTurn(args),{code:"CHAT_DEADLINE_EXPIRED"});
 assert.deepEqual(calls,{observations:1,plans:0,starts:0,fallback:0,coder:0,accepted:0});
});
test("develop expired non-Coder plan cannot start Workflow",async t=>{
 let now=500;t.mock.method(Date,"now",()=>now);
 const {args,calls,plan}=developDeadlineFixture();
 args.workflow.evaluateCommandModule=async()=>{calls.plans++;now=1000;return plan;};
 await assert.rejects(runDevelopTurn(args),{code:"CHAT_DEADLINE_EXPIRED"});
 assert.equal(calls.starts,0);assert.equal(calls.coder,0);assert.equal(calls.fallback,0);
});
test("develop cancelled planning result cannot trigger fallback inference",async t=>{
 t.mock.method(Date,"now",()=>500);
 const {args,calls,controller}=developDeadlineFixture();
 args.workflow.evaluateCommandModule=async()=>{calls.plans++;controller.abort();return {state:"BLOCKED",reason:"COMMAND_CANCELLED"};};
 await assert.rejects(runDevelopTurn(args),{code:"CHAT_CANCELLED"});
 assert.equal(calls.fallback,0);assert.equal(calls.starts,0);
});
test("develop expired fallback output is not presented as completed",async t=>{
 let now=500;t.mock.method(Date,"now",()=>now);
 const {args,calls}=developDeadlineFixture();
 args.workflow.evaluateCommandModule=async()=>({state:"BLOCKED",reason:"NO_PLAN"});
 args.aiCore.callChatModel=async()=>{calls.fallback++;now=1000;return {content:"late",model_id:"local",finish_reason:"stop"};};
 await assert.rejects(runDevelopTurn(args),{code:"CHAT_DEADLINE_EXPIRED"});
 assert.equal(calls.fallback,1);assert.equal(calls.starts,0);
});
test("develop preserves an already admitted run receipt even if planning deadline passes",async t=>{
 let now=500;t.mock.method(Date,"now",()=>now);
 const {args,calls}=developDeadlineFixture();
 args.workflow.startAnalysis=async()=>{calls.starts++;now=1000;return {schema:"debugai.run-accepted/v1",run_id:"accepted-run",state:"RUNNING"};};
 const result=await runDevelopTurn(args);
 assert.equal(result.develop.run_id,"accepted-run");assert.equal(calls.accepted,1);assert.equal(calls.starts,1);
});

test("linked chat never exposes stale completion or approval on unavailable or mismatched run readback",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-chat-status-")),token=crypto.randomBytes(24).toString("hex"),id=crypto.randomUUID(),turn=crypto.randomUUID();
  const dir=path.join(root,"chat");fs.mkdirSync(dir,{mode:0o700});
  const stored={id,title:"inspect",updated_at:new Date().toISOString(),turns:[{id:turn,user:"inspect",state:"complete",interaction_mode:"develop",development_target:"allowed",develop_meta:{run_id:"bound-run",workflow_state:"DONE",job_status:"DONE",execution_profile:"QWEN_CODER",patch_continuation:{mission_complete:true,approval_available:true},auto_assessment:{decision:"OLD"},read_only_research:{mission_complete:true},read_only_verification:{mission_complete:true}}}]};
  const file=path.join(dir,id+".json");fs.writeFileSync(file,JSON.stringify(stored));
  let mode="throw",starts=0;
  const workflow={startAnalysis:async()=>{starts++;throw Error("unexpected admission");},status:async()=>{if(mode==="throw")throw Error("unavailable");if(mode==="wrong")return {run_id:"another-run",state:"DONE",chat_execution:{patch_continuation:{mission_complete:true}}};if(mode==="empty")return {};if(mode==="archived")return {run_id:"bound-run",state:"ACCEPTED_STATUS_UNAVAILABLE",durable:null,chat_execution:{patch_continuation:{mission_complete:true}}};return {run_id:"bound-run",state:"RESOLVING",durable:{job_status:"RUNNING"},chat_execution:{patch_continuation:{status:"CANDIDATE_GENERATING",mission_complete:false}}};}};
  const handler=createChatHandler({runtimeRoot:root,token,workflow,aiCore:{commandModelStatus:()=>({configured_models:["qwen35"]})}});
  const server=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.writeHead(404).end();});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(async()=>{await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});});
  const get=async()=>{const res=await fetch("http://127.0.0.1:"+server.address().port+"/chat/api/"+id,{headers:{authorization:"Bearer "+token}});assert.equal(res.status,200);return (await res.json()).turns[0].develop_meta;};
  for(const value of ["throw","wrong","empty","archived"]){mode=value;const meta=await get();assert.equal(meta.run_id,"bound-run");assert.equal(meta.workflow_state,value==="archived"?"ACCEPTED_STATUS_UNAVAILABLE":"STATUS_UNAVAILABLE");assert.equal(meta.job_status,null);for(const k of ["patch_continuation","auto_assessment","read_only_research","read_only_verification"])assert.equal(Object.hasOwn(meta,k),false);}
  const original=workflow.status;delete workflow.status;assert.equal((await get()).patch_continuation,undefined);workflow.status=original;
  mode="healthy";const current=await get();assert.equal(current.job_status,"RUNNING");assert.equal(current.patch_continuation.mission_complete,false);assert.equal(current.patch_continuation.status,"CANDIDATE_GENERATING");assert.equal(starts,0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file,"utf8")),stored);
});

test("automatic linked status projection reads only selected turns; full refresh remains explicit",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-watch-")),token=crypto.randomBytes(24).toString("hex"),id=crypto.randomUUID();
 const dir=path.join(root,"chat");fs.mkdirSync(dir,{mode:0o700});
 const file=path.join(dir,id+".json"),turns=[],reads=[];let starts=0;
 const workflow={startAnalysis:async()=>{starts++;throw Error("unexpected start");},status:async run=>{reads.push(run);return {run_id:run,state:"RESOLVING",durable:{job_status:"RUNNING"},chat_execution:{execution_stage:"DIAGNOSIS"}};}};
 const handler=createChatHandler({runtimeRoot:root,token,workflow,aiCore:{commandModelStatus:()=>({configured_models:["qwen35"]})}});
 const server=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.writeHead(404).end();});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(async()=>{await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});});
 const get=async query=>{const start=performance.now(),res=await fetch("http://127.0.0.1:"+server.address().port+"/chat/api/"+id+query,{headers:{authorization:"Bearer "+token}});const raw=await res.text();return {status:res.status,bytes:Buffer.byteLength(raw),body:JSON.parse(raw),ms:performance.now()-start};};
 const p95=a=>a.sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1];
 for(const count of [1,10,100,1000]){
  while(turns.length<count)turns.push({id:crypto.randomUUID(),user:"inspect",answer:"historical answer",state:"complete",interaction_mode:"develop",development_target:"allowed",develop_meta:{run_id:"run-"+turns.length,workflow_state:"RUNNING"}});
  const stored={id,title:"history",updated_at:new Date().toISOString(),turns};fs.writeFileSync(file,JSON.stringify(stored));
  const fullMs=[],watchMs=[];let fullBytes=0,watchBytes=0;
  for(let trial=0;trial<5;trial++){
   reads.length=0;const full=await get("");assert.equal(full.status,200);assert.equal(reads.length,count);fullMs.push(full.ms);fullBytes=full.bytes;
   reads.length=0;const watch=await get("?watch_turn="+turns[0].id);assert.equal(watch.status,200);assert.deepEqual(reads,["run-0"]);watchMs.push(watch.ms);watchBytes=watch.bytes;
   assert.deepEqual(watch.body,{schema:"debugai.chat-linked-run-status/v1",id,turns:[{id:turns[0].id,develop_meta:full.body.turns[0].develop_meta}]});
   assert.ok(watchBytes<fullBytes);
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(file,"utf8")),stored);
  t.diagnostic(JSON.stringify({history_turns:count,full_status_reads:count,watch_status_reads:1,full_response_bytes:fullBytes,watch_response_bytes:watchBytes,full_p95_ms:p95(fullMs),watch_p95_ms:p95(watchMs),trials:5}));
 }
 reads.length=0;
 for(const q of ["?watch_turn=bad","?watch_turn="+crypto.randomUUID(),"?watch_turn="+turns[0].id+"&watch_turn="+turns[0].id])assert.equal((await get(q)).status,400);
 assert.equal(reads.length,0);assert.equal(starts,0);
});

test("browser watches newly accepted and previously active unavailable runs without replacing historical messages",async()=>{
 const vm=require("node:vm"),nodes=new Map();let tick;
 const node=()=>({append(){},replaceChildren(){},addEventListener(){},scrollHeight:0});
 const sandbox={document:{hidden:false,getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);},createElement:node},fetch:async()=>{throw Error("offline");},setInterval(fn){tick=fn;},console};
 vm.createContext(sandbox);
 vm.runInContext(fs.readFileSync(path.join(__dirname,"../chat/ui.js"),"utf8"),sandbox);
 await new Promise(resolve=>setImmediate(resolve));
 const active=crypto.randomUUID(),old=crypto.randomUUID(),chat=crypto.randomUUID(),requests=[];
 sandbox.fixture={id:chat,turns:[{id:active,answer:"accepted answer",develop_meta:{run_id:"active-run",workflow_state:"RUNNING"}},{id:old,answer:"history",develop_meta:{run_id:"old-run",workflow_state:"DONE",job_status:"DONE"}}]};
 let phase=0;
 sandbox.mockApi=async request=>{requests.push(request);return {schema:"debugai.chat-linked-run-status/v1",id:chat,turns:[{id:active,develop_meta:phase===0?null:{run_id:"active-run",workflow_state:"DONE",job_status:"DONE"}}]};};
 vm.runInContext("current=fixture;connected=true;api=mockApi;render=()=>{};",sandbox);
 await tick();
 assert.equal(sandbox.fixture.turns[0].develop_meta.workflow_state,"STATUS_UNAVAILABLE");assert.equal(sandbox.fixture.turns[0].develop_meta.run_id,"active-run");
 phase=1;await tick();await tick();
 assert.equal(sandbox.fixture.turns[0].develop_meta.job_status,"DONE");assert.equal(sandbox.fixture.turns[0].answer,"accepted answer");assert.equal(sandbox.fixture.turns[1].answer,"history");
 assert.deepEqual(requests,["/"+chat+"?watch_turn="+active,"/"+chat+"?watch_turn="+active]);
});

test("expanded diagnosis dependencies are immutable and never grant patch application",()=>{
 const {makeDurableAnalysisInput,loadDurableAnalysisInput}=require("../control/durable-workflow-input.js");
 const {resolveDiagnosisRoles}=require("../command-module/index.js");
 const candidate={disposition:"PLAN",expected_decision:"fix",action_plan:["inspect","candidate"],model_selection:{roles:["patch_engineer"],policy:"necessary"},tool_selection:"existing",correction:"candidate",verification:"tests",completion_criteria:"verified",evidence_refs:[],unknowns:[]};
 const resolved=resolveDiagnosisRoles(candidate);
 assert.deepEqual(resolved,["code_scout","diagnoser","local_reviewer","patch_engineer"]);
 const input={runId:"run-closure",rawRequest:"fix",executionProfile:"QWEN_CODER",executionRouteBinding:"a".repeat(64),chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate,planning_weight_identity:null,resolved_roles:resolved,coder_weight_binding:null}};
 const made=makeDurableAnalysisInput(input);
 assert.deepEqual(made.payload.command_plan.candidate,candidate);
 assert.deepEqual(loadDurableAnalysisInput({authority:{readDurableRecord:()=>made.record},recordPath:made.path}).payload.command_plan.resolved_roles,resolved);
 assert.throws(()=>makeDurableAnalysisInput({...input,commandPlan:{...input.commandPlan,resolved_roles:["patch_engineer"]}}),/DURABLE_COMMAND_ROLE_PLAN_MISMATCH/);
 assert.equal(resolveDiagnosisRoles({...candidate,unknowns:["missing evidence"]}),null);
});

test("chat explicitly requests local thinking without changing default",async()=>{
  const bodies=[];const fetchImpl=async(url,req)=>{if(req.method==="GET")return Response.json({object:"list",data:[{id:"test-model"}]});bodies.push(JSON.parse(req.body));return Response.json({model:"test-model",choices:[{message:{content:"answer"},finish_reason:"stop"}]});};
  for(const thinkingOverride of [undefined,true,false])await executeChat({spec,options:{...opts(),thinkingOverride},fetchImpl,apiKey:"test",timeoutMs:10000});
  assert.deepEqual(bodies.map(b=>b.chat_template_kwargs.enable_thinking),[false,true,false]);
});

test("standalone conversation persists length and resumes same checkpoint",async()=>{
 const {runConversation}=require("../chat/conversation-continuation.js");
 const turn={id:"turn",state:"running"};let calls=0,snapshots=[];
 const args={turn,chatId:"chat",messages:[{role:"user",content:"original"}],maxTokens:32,deadlineAt:Date.now()+10000,signal:new AbortController().signal,save:()=>snapshots.push(JSON.parse(JSON.stringify(turn))),preview:()=>{},aiCore:{callChatModel:async o=>{calls++;assert.equal(o.chatMode,"converse");assert.equal(o.messages[0].content,"original");if(calls===1)return {content:"first segment ",model_id:"qwen",finish_reason:"length"};if(calls===2)throw new Error("interrupted");assert.equal(o.messages.at(-2).content,"first segment ");return {content:"second segment",model_id:"qwen",finish_reason:"stop"};}}};
 await assert.rejects(runConversation(args),/interrupted/);assert.equal(turn.answer,"first segment ");assert.equal(snapshots[0].continuation.status,"CONTINUE");
 await runConversation(args);assert.equal(turn.answer,"first segment second segment");assert.equal(turn.state,"complete");assert.equal(turn.continuation.status,"COMPLETE");assert.equal(calls,3);await runConversation(args);assert.equal(calls,3);
});
test("continuation rejects repeat and model switch",async()=>{
 const {runConversation}=require("../chat/conversation-continuation.js");
 for(const changed of [false,true]){
  const turn={id:"turn",state:"running"};let n=0;
  await assert.rejects(runConversation({turn,chatId:"chat",messages:[{role:"user",content:"original"}],maxTokens:32,deadlineAt:Date.now()+10000,save:()=>{},preview:()=>{},aiCore:{callChatModel:async()=>++n===1?{content:"first segment",model_id:"qwen",finish_reason:"length"}:{content:changed?"new":"first segment",model_id:changed?"other":"qwen",finish_reason:"stop"}}}),/CHAT_CONTINUATION_(NO_PROGRESS|MODEL_CHANGED)/);
  assert.equal(turn.answer,"first segment");assert.equal(turn.continuation.status,"CONTINUE");
 }
});

test("standalone continuation reframes a repeated structured prefix once without committing it",async()=>{
 const {runConversation}=require("../chat/conversation-continuation.js");
 const turn={id:"turn",state:"running"},prefix='{"a":1,"b"',suffix=':2}';let calls=0,snapshots=[];
 const original="Return exactly one valid JSON object.";
 await runConversation({turn,chatId:"chat",messages:[{role:"user",content:original}],maxTokens:20,deadlineAt:Date.now()+10000,save:()=>snapshots.push(JSON.parse(JSON.stringify(turn))),preview:()=>{},aiCore:{callChatModel:async o=>{calls++;if(calls===3){assert.ok(o.messages.at(-1).content.includes(original));assert.ok(o.messages.at(-1).content.includes(prefix));assert.ok(o.messages.at(-1).content.includes("only the missing suffix"));}return {content:calls===3?suffix:prefix,model_id:"qwen",finish_reason:calls===3?"stop":"length",elapsed_ms:2,queue_wait_ms:1};}}});
 assert.equal(calls,3);assert.equal(snapshots.length,2);assert.deepEqual(JSON.parse(turn.answer),{a:1,b:2});assert.equal(turn.state,"complete");assert.equal(turn.elapsed_ms,6);assert.equal(turn.queue_wait_ms,3);
});

test("continuation accepts only a structurally proven repeated JSON closing delimiter",async()=>{
 const {runConversation,mergeAnswer}=require("../chat/conversation-continuation.js");
 const prefix='{"outer":{"inner":1}',suffix='}';
 assert.equal(mergeAnswer(prefix,suffix),prefix+suffix);
 assert.throws(()=>mergeAnswer('{"outer":{"inner":1}}',suffix),/CHAT_CONTINUATION_NO_PROGRESS/);
 assert.throws(()=>mergeAnswer('{"outer":1,"broken":}',suffix),/CHAT_CONTINUATION_NO_PROGRESS/);
 assert.throws(()=>mergeAnswer("ordinary repeated } text",suffix),/CHAT_CONTINUATION_NO_PROGRESS/);
 const turn={id:"turn",state:"running"};let calls=0,snapshots=[];
 await runConversation({turn,chatId:"chat",messages:[{role:"user",content:"Return a nested JSON object."}],maxTokens:20,deadlineAt:Date.now()+10000,save:()=>snapshots.push(JSON.parse(JSON.stringify(turn))),preview:()=>{},aiCore:{callChatModel:async()=>++calls===1?{content:prefix,model_id:"qwen",finish_reason:"length"}:{content:suffix,model_id:"qwen",finish_reason:"stop"}}});
 assert.equal(calls,2);assert.equal(turn.state,"complete");assert.deepEqual(JSON.parse(turn.answer),{outer:{inner:1}});assert.equal(snapshots.length,2);
});

test("actual nested JSON stop with only one of two closers continues until complete",async()=>{
 const {runConversation,mergeAnswer}=require("../chat/conversation-continuation.js");
 const prefix='{"a":{"b":1},"c":{"d":2';
 const turn={id:"turn",state:"running"},snapshots=[];let calls=0;
 assert.equal(mergeAnswer(prefix,'}'),prefix+'}');
 const chunks=[{content:prefix,finish_reason:"length"},{content:prefix,finish_reason:"length"},{content:"}",finish_reason:"stop"},{content:"}",finish_reason:"stop"}];
 await runConversation({turn,chatId:"chat",messages:[{role:"user",content:"Return exact nested JSON."}],maxTokens:12,deadlineAt:Date.now()+10000,save:()=>snapshots.push(JSON.parse(JSON.stringify(turn))),preview:()=>{},aiCore:{callChatModel:async()=>({...chunks[calls++],model_id:"qwen"})}});
 assert.equal(calls,4);assert.equal(snapshots[1].continuation.status,"CONTINUE");assert.equal(snapshots[1].answer,prefix+"}");assert.deepEqual(JSON.parse(turn.answer),{a:{b:1},c:{d:2}});assert.equal(turn.state,"complete");
 assert.throws(()=>mergeAnswer('{"a":[],"b":{"c":1',']'),/CHAT_CONTINUATION_NO_PROGRESS/);
 assert.throws(()=>mergeAnswer('{"a":"unterminated }','}'),/CHAT_CONTINUATION_NO_PROGRESS/);
});

test("stream preserves the authoritative native budget receipt and rejects malformed receipt before deltas",async()=>{
 const data=[{model:"test-model",choices:[{delta:{content:"ok"},finish_reason:null}]},{model:"test-model",choices:[{delta:{},finish_reason:"stop"}]}].map(x=>"data: "+JSON.stringify(x)+"\n\n").join("")+"data: [DONE]\n\n";
 for(const budget of [null,{context_tokens:4096,effective_max_tokens:1},{context_tokens:4096,effective_max_tokens:0}]){
  let n=0,seen=[];const headers={"content-type":"text/event-stream"};if(budget)headers["X-AI-Core-Local-Token-Budget"]=JSON.stringify(budget);
  const run=()=>executeChat({spec,options:{...opts(),onDelta:x=>seen.push(x)},fetchImpl:async()=>++n===1?Response.json({object:"list",data:[{id:"test-model"}]}):new Response(data,{headers}),apiKey:"test",timeoutMs:10000});
  if(budget?.effective_max_tokens===0){await assert.rejects(run,/AI_CORE_LOCAL_BUDGET_INVALID/);assert.deepEqual(seen,[]);}
  else{const result=await run();assert.deepEqual(result.local_context_budget,budget??undefined);assert.deepEqual(seen,["ok"]);}
 }
});


test("Coder uses its authenticated model identity rather than Qwen identity",async()=>{
 const identity={schema:"gace.ai-core.inference-weight/v1",gate_model:"coder",model_id:"test-model",status:"NOT_VERIFIED"};
 let n=0;
 const fetchImpl=async()=>++n===1?Response.json({object:"list",data:[{id:"test-model"}]}):Response.json({model:"test-model",choices:[{message:{content:"code"},finish_reason:"stop"}]},{headers:{"x-ai-core-weight-identity":JSON.stringify(identity)}});
 const result=await executeChat({spec,model:"coder",options:opts(),fetchImpl,apiKey:"test",timeoutMs:10000});
 assert.equal(result.weight_identity.gate_model,"coder");
});
test("Coder standalone chat preserves model and committed output across continuation and restart",async()=>{
 const {runConversation}=require("../chat/conversation-continuation.js");
 const turn={id:"coder-turn",chat_model:"coder"},snapshots=[];let calls=0;
 const args={turn,chatId:"chat",messages:[{role:"user",content:"original"}],maxTokens:32,deadlineAt:Date.now()+10000,save:()=>snapshots.push(structuredClone(turn)),preview:()=>{},aiCore:{callChatModel:async o=>{assert.equal(o.model,"coder");if(++calls===1)return {content:"first segment ",model_id:"coder",finish_reason:"length"};if(calls===2)throw Error("interrupted");return {content:"second segment",model_id:"coder",finish_reason:"stop"};}}};
 await assert.rejects(runConversation(args),/interrupted/);
 assert.equal(turn.answer,"first segment ");assert.equal(turn.continuation.status,"CONTINUE");assert.equal(JSON.parse(turn.continuation.key)[1],"chat:coder");
 const restored=structuredClone(snapshots.at(-1));
 await runConversation({...args,turn:restored,save:()=>snapshots.push(structuredClone(restored))});assert.equal(restored.answer,"first segment second segment");assert.equal(restored.state,"complete");assert.equal(snapshots.at(-1).answer,restored.answer);
});

test("Lord UI returns actual planning, Scout and candidate results without claiming completion",async()=>{
 const vm=require("node:vm"),nodes=new Map(),texts=[];
 const node=()=>({append(...xs){for(const x of xs)if(x?.textContent)texts.push(x.textContent);},replaceChildren(){},addEventListener(){},scrollHeight:0});
 const sandbox={document:{hidden:false,getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);},createElement:node},fetch:async()=>{throw Error("offline");},setInterval(){},console};
 vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,"../chat/ui.js"),"utf8"),sandbox);
 sandbox.resultContainer=node();sandbox.turn={develop_meta:{read_only_research:{mission_complete:false,planning_deliverable:{capability:"design",candidate:{sections:{requirements:"actual design content"},unknowns:["dependency"]}},planning_completion:{complete:false,failed_requirements:["independent_review_pass"]},result_evidence:[{evidence_id:"EVI_source",payload:{value:{path:"a.js",content:"actual source bytes"}}}],scouts:[{relevant_files:["a.js"],claims:[{type:"FACT",statement:"actual source",evidence_refs:["EVI_source"]}]}]},development_graph:{state:"DEVELOPMENT_GRAPH_INCOMPLETE",patch_applied:false,candidate:{candidate_id:"candidate1",candidate_hash:"hash1"},graph_results:[{task_id:"holdout",status:"DEPENDENCY_PENDING"}]}}};
 vm.runInContext("renderLordResult(turn,resultContainer)",sandbox);
 for(const expected of ["actual design content","未合格","independent_review_pass","actual source","actual source bytes","EVI_source","candidate1","未適用","DEPENDENCY_PENDING"])assert.ok(texts.some(x=>x.includes(expected)),expected);
 assert.ok(!texts.some(x=>x==="開発完了"));
});
