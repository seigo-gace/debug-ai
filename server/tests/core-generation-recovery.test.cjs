"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {readGateErrorDiagnostics,readStream,validateReportedGenerationRecovery}=require("../adapters/chat-model-gate.js");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const {observeAiCalls}=require("../control/run-observation-context.js");
const {scrub}=require("../runtime-evidence.js");
const payload=(code="UPSTREAM_UNAVAILABLE",extensions={})=>({error:{code,message:"NEVER RETAIN THIS"},generation_outcome:"UNKNOWN",backend_slot_status:"RECOVERY_PENDING",...extensions});
const expected=(transport_failure_kind=null)=>({schema:"debugai.ai-core-generation-recovery/v1",generation_outcome:"UNKNOWN",backend_slot_status:"RECOVERY_PENDING",transport_failure_kind,server_reported:true});
const response=(body,status=503)=>new Response(JSON.stringify(body),{status});
const stream=body=>new Response("event: error\ndata: "+JSON.stringify(body)+"\n\n",{headers:{"content-type":"text/event-stream"}});
test("bounded native diagnostic is observation not replay authorization",async()=>{
  const out=await readGateErrorDiagnostics(response(payload("UPSTREAM_UNAVAILABLE",{transport_failure_kind:"UPSTREAM_TIMEOUT"})));
  assert.deepEqual(out.recovery,expected("UPSTREAM_TIMEOUT"));assert.equal(out.confirmed_admission,false);
  assert.doesNotMatch(JSON.stringify(out),/NEVER RETAIN/);
  for(const body of [payload("ADMISSION_DEADLINE_EXPIRED"),payload("invented"),payload("UPSTREAM_UNAVAILABLE",{generation_outcome:"CANCELLED"}),payload("UPSTREAM_UNAVAILABLE",{backend_slot_status:"FREE"}),payload("UPSTREAM_UNAVAILABLE",{transport_failure_kind:"raw secret"}),payload("UPSTREAM_UNAVAILABLE",{padding:"x".repeat(1024)})]){
    assert.equal((await readGateErrorDiagnostics(response(body))).recovery,null);
  }
  assert.equal(validateReportedGenerationRecovery({...expected(),extra:"secret"},"UPSTREAM_UNAVAILABLE"),null);
});
test("Gate error SSE is an unknown generation, not a completed response, in both parsers",async()=>{
  for(const commandEnvelope of [false,true]){
    await assert.rejects(readStream(stream(payload("UPSTREAM_STREAM_INCOMPLETE")),"fixture",()=>assert.fail("error is not content"),{commandEnvelope}),e=>e.code==="CHAT_STREAM_UPSTREAM_FAILED"&&e.outcome_unknown===true&&e.meta.retryable===false&&e.meta.upstream_generation_recovery.backend_slot_status==="RECOVERY_PENDING");
  }
  await assert.rejects(readStream(stream(payload("UNAUTHORIZED")),"fixture",()=>{}, {commandEnvelope:true}),e=>e.code==="CHAT_STREAM_EVENT_INVALID"&&!e.outcome_unknown);
});
test("phase is retained only for canonical matching native timeout SSE and bound durable record",async()=>{
  const body={error:{code:"UPSTREAM_STREAM_INTERRUPTED"},generation_outcome:"UNKNOWN",backend_slot_status:"RECOVERY_PENDING",transport_failure_kind:"UPSTREAM_TIMEOUT",transport_failure_phase:"SSE_BODY"};
  for(const commandEnvelope of [false,true]){
    for(const [value,phase] of [[body,"SSE_BODY"],[{...body,transport_failure_phase:"RESPONSE_HEADERS"},undefined],[{...body,transport_failure_kind:null},undefined],[{...body,error:{...body.error,message:"PRIVATE_PHASE"}},undefined]]){
      await assert.rejects(readStream(stream(value),"fixture",()=>assert.fail("error is not content"),{commandEnvelope}),e=>{assert.equal(e.code,"CHAT_STREAM_UPSTREAM_FAILED");assert.equal(e.outcome_unknown,true);assert.equal(e.meta.retryable,false);assert.equal(e.meta.upstream_transport_failure_phase,phase);assert.doesNotMatch(JSON.stringify(e),/PRIVATE_PHASE/);return true;});
    }
  }
  const row={schema:"debugai.execution-failure/v1",failure_class:"MODEL_GENERATION_OUTCOME_UNKNOWN",dispatch_mode:"model_gates",outcome_unknown:true,retryable:false,upstream_reported_code:"UPSTREAM_STREAM_INTERRUPTED",upstream_generation_recovery:expected("UPSTREAM_TIMEOUT"),upstream_transport_failure_phase:"SSE_BODY"};
  assert.equal(scrub(row).upstream_transport_failure_phase,"SSE_BODY");
  for(const bad of [{dispatch_mode:"legacy"},{outcome_unknown:false},{retryable:true},{upstream_transport_failure_phase:"PRIVATE_PHASE"},{upstream_generation_recovery:expected()},{upstream_reported_code:"UPSTREAM_UNAVAILABLE"}])assert.equal(scrub({...row,...bad}).upstream_transport_failure_phase,"[REDACTED]");
});
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
function adapter(fetchImpl,extra={}){return createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"LOCAL_FIXTURE_KEY",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,fetchImpl,...extra});}
test("command and chat never repeat ambiguous native generation, and role observation preserves an exact receipt",async()=>{
  let posts=0;const ai=adapter(async(_,o)=>o.method==="GET"?Response.json({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.mimo9b}]}):(posts++,response(payload())));
  const roleRecords=[];
  const observed=observeAiCalls({aiCore:ai,runId:"test",runtimeEvidence:{write:(_id,_kind,value)=>roleRecords.push(scrub(value))}});
  await assert.rejects(observed.callRoleModel("code_scout","mimo9b",{system:"test",user:"test",maxTokens:512,deadlineAt:Date.now()+10000}),e=>e.code==="COMMAND_GATE_INFERENCE_HTTP"&&e.outcome_unknown===true&&e.meta.retryable===false&&e.meta.upstream_generation_recovery.generation_outcome==="UNKNOWN");
  assert.equal(posts,1);
  assert.deepEqual(roleRecords.filter(x=>x.phase==="FAILED").at(-1).upstream_generation_recovery,expected());
  await assert.rejects(ai.callChatModel({model:"mimo9b",messages:[{role:"user",content:"test"}],maxTokens:512,deadlineAt:Date.now()+10000}),e=>e.code==="CHAT_GATE_HTTP"&&e.outcome_unknown===true&&e.meta.retryable===false);
  assert.equal(posts,2);
  assert.doesNotMatch(JSON.stringify(roleRecords),/NEVER RETAIN/);
});
test("only verified failure envelope survives evidence projection",()=>{
  const row={schema:"debugai.ai-invocation/v1",phase:"FAILED",dispatch_mode:"model_gates",upstream_reported_code:"UPSTREAM_UNAVAILABLE",upstream_generation_recovery:expected()};
  assert.deepEqual(scrub(row).upstream_generation_recovery,expected());
  for(const changes of [{phase:"SUCCEEDED"},{dispatch_mode:"legacy"},{upstream_reported_code:"UNAUTHORIZED"},{upstream_generation_recovery:{...expected(),secret:"secret"}}]){
    assert.equal(scrub({...row,...changes}).upstream_generation_recovery,"[REDACTED]");
  }
});
test("unreceipted transport loss is unknown without claiming Core slot status",async()=>{
  for(const mode of ["role","chat","stream"]){
    let posts=0;
    const ai=adapter(async(_,o)=>{
      if(o.method==="GET")return Response.json({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.mimo9b}]});
      posts++;
      if(mode==="stream")return new Response("",{headers:{"content-type":"text/event-stream"}});
      throw Error("private transport text");
    });
    const pending=mode==="role"?ai.callRoleModel("code_scout","mimo9b",{system:"test",user:"test",maxTokens:512,deadlineAt:Date.now()+10000}):ai.callChatModel({model:"mimo9b",messages:[{role:"user",content:"test"}],maxTokens:512,deadlineAt:Date.now()+10000,...(mode==="stream"?{onDelta:()=>{}}:{})});
    await assert.rejects(pending,e=>e.outcome_unknown===true&&e.meta.retryable===false&&!e.meta.upstream_generation_recovery&&!JSON.stringify(e).includes("private transport text"));
    assert.equal(posts,1);
  }
  assert.deepEqual((await readGateErrorDiagnostics(response(payload("LEASE_JOURNAL_WRITE_FAILED")))).recovery,expected());
});
test("bounded compatibility SSE retains the authenticated Gate uncertainty without a second phase",async()=>{
  const {readReasoningPhaseOneStream}=require("../adapters/bounded-reasoning.js");
  await assert.rejects(readReasoningPhaseOneStream(stream(payload("UPSTREAM_STREAM_INCOMPLETE")),"fixture",()=>{}),e=>e.code==="CHAT_STREAM_UPSTREAM_FAILED"&&e.outcome_unknown===true&&e.meta.upstream_generation_recovery.generation_outcome==="UNKNOWN");
});
