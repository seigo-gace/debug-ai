"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http");
const {fetch}=require("undici"),{createAiCoreAdapter}=require("../adapters/ai-core.js"),{createCommandModule,localTaskPacket}=require("../command-module/index.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
// This is a real local HTTP transport fixture, not a decision candidate or
// real model. Current personal planning must use its ordinary typed route;
// the legacy Core /internal/decision/qualify endpoint is not an adopted port.
for(const lost of [false,true])test(`candidate-only qualification cannot replace ordinary personal planner (lost=${lost})`,async t=>{
 const calls=[],wire=[],selection={disposition:"PLAN",research_requests:[{role:"code_scout",task:"Inspect existing adapter",depends_on:[]}],unknowns:[]};
 const server=http.createServer(async(req,res)=>{let raw="";for await(const chunk of req)raw+=chunk;wire.push({method:req.method,path:req.url,raw});
  if(req.url==="/v1/models"&&req.method==="GET"){res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({object:"list",data:[{id:PERSONAL_MODEL_IDS.deepseek4b,object:"model"}]}));return;}
  if(req.url!=="/v1/chat/completions"||req.method!=="POST"){res.writeHead(404).end();return;}
  if(lost){req.socket.destroy();return;}
  res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({model:PERSONAL_MODEL_IDS.deepseek4b,choices:[{finish_reason:"stop",message:{content:JSON.stringify(selection)}}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}}));
 });await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const fixture=`http://127.0.0.1:${server.address().port}`;
 const gates=Object.fromEntries(Object.keys(PERSONAL_MODEL_IDS).map(model=>[model,{origin:`http://127.0.0.1:${PERSONAL_MODEL_PORTS[model]}`,model_id:PERSONAL_MODEL_IDS[model],runtime_context_tokens:16384,max_output_tokens:2048}]));
 const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18080",apiKey:"test-fixture-secret",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,fetchImpl:(url,opts)=>{const u=new URL(url);calls.push({url,method:opts.method});assert.equal(u.origin,gates.deepseek4b.origin);assert.ok(["/v1/models","/v1/chat/completions"].includes(u.pathname));return fetch(fixture+u.pathname,opts);}});
 const packet=localTaskPacket({case_id:"e13_candidate_only_fixture",instruction:JSON.stringify({capability:"planning",task:"Plan without editing"}),context:"Untrusted historical candidate qualification scope CANDIDATE_QUALIFICATION_NOT_ADOPTED; no verified selection or authority.",evidence:[],data_class:"LOCAL_ONLY"});
 const m=createCommandModule({aiCore:ai});const out=await m.evaluate({packet,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:512},planningSelection:true});
 assert.deepEqual(calls,[{url:gates.deepseek4b.origin+"/v1/models",method:"GET"},{url:gates.deepseek4b.origin+"/v1/chat/completions",method:"POST"}]);assert.equal(wire.length,2);
 const body=JSON.parse(wire[1].raw);assert.equal(body.model,PERSONAL_MODEL_IDS.deepseek4b);assert.deepEqual(JSON.parse(body.messages[1].content).task,packet);assert.equal(out.execution_authority,"NONE");assert.equal(out.quality_status,"NOT_VERIFIED");
 if(lost){assert.equal(out.state,"BLOCKED");assert.equal(out.selected_candidate,null);assert.equal(out.calls.length,1);}
 else{assert.equal(out.state,"CANDIDATE_ONLY");assert.deepEqual(out.calls[0].planning_selection,selection);assert.equal(out.selected_candidate.model_selection.work_graph[1].deliverable,"Plan without editing");}
});
