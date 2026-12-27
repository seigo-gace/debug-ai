"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),{fetch,Agent}=require("undici");
const {executeCommandModel}=require("../adapters/command-model-gate.js"),{PERSONAL_ADVISORY_ENVELOPE}=require("../command-module/index.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
const {summarizeAiTelemetry}=require("../control/tool-loop.js"),{RuntimeEvidenceStore,scrub}=require("../runtime-evidence.js"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const totals={prompt_tokens:800,completion_tokens:20,total_tokens:820};
const native={...totals,completion_tokens_details:{reasoning_tokens:8}},legacy={...totals,thinking_tokens:8};
const cases=[["native",[native],8],["equal",[native,{...native,thinking_tokens:8},legacy],8],["conflict",[native,{...native,thinking_tokens:7},legacy],null],["later-different",[native,{...totals,thinking_tokens:7},native],null],["malformed",[native,{...totals,completion_tokens_details:{reasoning_tokens:"8"}},native],null],["exceeds",[native,{...totals,completion_tokens_details:{reasoning_tokens:21}},native],null],["missing",[totals],null]];
test("real native command HTTP observability: exact reasoning aliases and sticky terminal disagreement",async t=>{
 const transport=new Agent(),errors=[],observed=[];let arm,posts=0,id,stream;
 const server=http.createServer(async(req,res)=>{try{
  if(req.method==="GET"){res.setHeader("content-type","application/json");return res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));}
  let raw="";for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);assert.equal(body.model,id);assert.equal(body.stream,stream);posts++;
  res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:8192,effective_max_tokens:body.max_tokens}));
  if(!stream){res.setHeader("content-type","application/json");return res.end(JSON.stringify({model:id,choices:[{finish_reason:"stop",message:{content:'{"answer":"ok"}'}}],usage:arm[1][0]}));}
  res.setHeader("content-type","text/event-stream");const e=(choices,usage)=>"data: "+JSON.stringify({model:id,choices,usage})+"\n\n";
  res.end(e([{index:0,delta:{content:'{"answer":"ok"}'},finish_reason:"stop"}],arm[1][0])+arm[1].slice(1).map(u=>e([],u)).join("")+"data: [DONE]\n\n");
 }catch(e){errors.push(e);res.writeHead(500).end();}});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await transport.close();assert.deepEqual(errors,[]);});
 // Native specialist routes are normally non-stream; native DASD advisory
 // and MiMo role stream are separately exercised using their existing path.
 for(const model of Object.keys(PERSONAL_MODEL_IDS)){
  id=PERSONAL_MODEL_IDS[model];stream=model==="dasd4b";
  const selected=stream?cases:[cases[0],["equal",[{...native,thinking_tokens:8}],8],["conflict",[{...native,thinking_tokens:7}],null],["malformed",[{...totals,completion_tokens_details:{reasoning_tokens:"8"}}],null],["missing",[totals],null]];
  for(arm of selected){const before=posts;
   const result=await executeCommandModel({model,spec:{origin:"http://127.0.0.1:"+server.address().port,model_id:id,runtime_context_tokens:8192,max_output_tokens:2048},options:{system:"Fixture only",user:stream?JSON.stringify({task:{case_id:"consult_"+"a".repeat(24)+"_arbitrate",instruction:"Fixture only"}}):"Fixture only",maxTokens:1024,deadlineAt:Date.now()+5000,dataClass:"LOCAL_ONLY",...(stream?{dasdNativeAdvisory:true,outputEnvelope:PERSONAL_ADVISORY_ENVELOPE}:{})},fetchImpl:fetch,apiKey:"fixture-local-only",transport,timeoutMs:10000,externalQualification:false});
   observed.push({telemetry:result.telemetry,expected:arm[2]});assert.equal(result.telemetry.thinking_tokens,arm[2],model+" "+arm[0]);assert.equal(result.telemetry.completion_tokens,20);assert.equal(result.telemetry.total_tokens,820);assert.equal(posts,before+1);
  }
 }
 stream=true;id=PERSONAL_MODEL_IDS.mimo9b;
 for(arm of cases){const before=posts;const result=await executeCommandModel({model:"mimo9b",spec:{origin:"http://127.0.0.1:"+server.address().port,model_id:id,runtime_context_tokens:8192,max_output_tokens:2048},options:{system:"Fixture only",user:"Fixture only",maxTokens:1024,deadlineAt:Date.now()+5000,dataClass:"LOCAL_ONLY",mimoRoleStreaming:true},fetchImpl:fetch,apiKey:"fixture-local-only",transport,timeoutMs:10000,externalQualification:false});
 observed.push({telemetry:result.telemetry,expected:arm[2]});assert.equal(result.telemetry.thinking_tokens,arm[2],arm[0]);assert.equal(result.telemetry.total_tokens,820);assert.equal(posts,before+1);
 }
 const aggregate=summarizeAiTelemetry(observed.map(x=>x.telemetry)); const known=observed.filter(x=>x.expected!==null);
 assert.equal(aggregate.thinking_tokens_known_sum,known.reduce((n,x)=>n+x.expected,0));
 assert.equal(aggregate.thinking_tokens_measured_calls,known.length);assert.equal(aggregate.thinking_tokens_complete,false);
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"thinking-aggregate-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const store=new RuntimeEvidenceStore(root);const written=store.write("run_fixture","analysis",{telemetry:aggregate});
 const reread=JSON.parse(fs.readFileSync(written.path)).payload.telemetry;
 for(const k of ["thinking_tokens_known_sum","thinking_tokens_measured_calls","thinking_tokens_complete"])assert.equal(reread[k],aggregate[k]);
 assert.equal(scrub({thinking_tokens_known_sum:42}).thinking_tokens_known_sum,"[REDACTED]");
 assert.equal(scrub({schema:aggregate.schema,thinking_tokens_known_sum:"private"}).thinking_tokens_known_sum,"[REDACTED]");
 console.log("NATIVE_REASONING_ALIAS_HTTP",JSON.stringify({posts,model_count:4,physical_models:0}));
});
