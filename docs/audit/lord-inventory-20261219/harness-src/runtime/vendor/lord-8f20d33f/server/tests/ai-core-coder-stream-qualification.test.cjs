"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createAiCoreAdapter,expectedGateForRole}=require("../adapters/ai-core.js");
const model=expectedGateForRole("code_scout").expected_model_id;
const config={baseUrl:"http://127.0.0.1:18080",apiKey:"test",dispatchMode:"model_gates",modelGateBaseUrls:{coder:"http://127.0.0.1:18184"},commandModelGates:{qwen35:{origin:"http://127.0.0.1:18185",model_id:"/models/Qwen3.5-4B-Q4_K_M.gguf",runtime_context_tokens:8192,max_output_tokens:4096}},runtimeContextTokens:8192};
const frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({model,choices:[{delta,finish_reason}]})+"\n\n";
const done="data: [DONE]\n\n";
const headers={"content-type":"text/event-stream"};
function response(text){return new Response(text,{status:200,headers});}
test("candidate is isolated and changes only its own route binding",()=>{
 const baseline=createAiCoreAdapter(config),candidate=createAiCoreAdapter({...config,coderRoleStreaming:true});
 assert.notEqual(baseline.local_role_route_binding,candidate.local_role_route_binding);
 assert.throws(()=>createAiCoreAdapter({baseUrl:config.baseUrl,apiKey:"test",coderRoleStreaming:true}),e=>e.code==="CODER_ROLE_STREAM_MODE_INVALID");
});
test("complete Coder SSE returns existing result shape and real provider usage",async()=>{
 let sends=0;
 const ai=createAiCoreAdapter({...config,coderRoleStreaming:true,fetchImpl:async(_url,opts)=>{
  sends++;const b=JSON.parse(opts.body);assert.equal(b.stream,true);assert.equal(b.stream_options.include_usage,true);assert.equal(b.response_format.type,"json_object");
  return response(frame({content:'{"ok":'})+frame({content:'true}'})+frame({},"stop")+"data: "+JSON.stringify({model,choices:[],usage:{prompt_tokens:40,completion_tokens:5,total_tokens:45,private:"x"},timings:{predicted_ms:20}})+"\n\n"+done);
 }});
 const out=await ai.callRoleModel("causal_scout","coder",{user:"test"});
 assert.equal(out.content,'{"ok":true}');assert.equal(out.raw.choices[0].finish_reason,"stop");
 assert.equal(out.telemetry.completion_tokens,5);assert.equal(out.telemetry.generated_content_bytes,11);assert.ok(out.telemetry.first_content_ms>=0);assert.ok(out.telemetry.response_bytes>11);assert.equal(sends,1);assert.equal(out.raw.usage.private,undefined);
});
test("incomplete or foreign-model stream never returns a role or retries",async()=>{
 for(const body of [frame({content:"{}"}),frame({content:"{}"})+frame({},"stop")+done+frame({content:"extra"}),frame({content:"{}"}).replace(model,"foreign-model")+frame({},"stop")+done]){
  let sends=0;const ai=createAiCoreAdapter({...config,coderRoleStreaming:true,fetchImpl:async()=>{sends++;return response(body);}});
  await assert.rejects(ai.callRoleModel("code_scout","coder",{user:"test"}),e=>e.code==="AI_CORE_ROLE_STREAM_INVALID"&&e.meta.retryable===false);assert.equal(sends,1);
 }
});
test("stream output limit remains a truncation failure, not a valid role",async()=>{
 const ai=createAiCoreAdapter({...config,coderRoleStreaming:true,fetchImpl:async()=>response(frame({content:'{"partial":'})+frame({},"length")+done)});
 await assert.rejects(ai.callRoleModel("code_scout","coder",{user:"test"}),e=>e.code==="AI_CORE_OUTPUT_TRUNCATED");
});
test("transport timeout after accepted stream cannot cause duplicate inference",async()=>{
 let sends=0;
 const ai=createAiCoreAdapter({...config,coderRoleStreaming:true,fetchImpl:async()=>{sends++;return {ok:true,status:200,headers:new Headers(headers),body:(async function*(){yield Buffer.from(frame({content:'{"partial":'}));const e=new Error("timeout");e.code="UND_ERR_BODY_TIMEOUT";throw e;})()};}});
 await assert.rejects(ai.callRoleModel("code_scout","coder",{user:"test"}),e=>e.code==="AI_CORE_TIMEOUT"&&e.meta.telemetry.generated_content_bytes>0&&e.meta.retryable===false);assert.equal(sends,1);
});
