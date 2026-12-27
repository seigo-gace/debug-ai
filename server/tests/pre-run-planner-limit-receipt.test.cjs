"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{randomUUID}=require("node:crypto");
const {createCommandModule}=require("../command-module/index.js"),{executeCommandModel}=require("../adapters/command-model-gate.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js"),{RepoPolicy}=require("../repo-policy.js"),{RunAuthority}=require("../run-authority.js"),{DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{createServer}=require("../http.js"),{fetch,Agent}=require("undici");
for(const [compact,metric] of [[true,"native"],[false,"native"],[true,"missing"],[true,"conflicting"],[true,"invalid"],[true,"support"]])test("pre-Run real HTTP Planner limit preserves finite receipt; compact="+compact+" metric="+metric,async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"pre-run-planner-limit-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");fs.mkdirSync(runtimeRoot,{mode:0o700});
 const writerLock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")}),policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock})}),transport=new Agent();
 const id=PERSONAL_MODEL_IDS.deepseek4b,posts=[];
 const gate=http.createServer(async(req,res)=>{
  res.setHeader("content-type","application/json");
  if(req.method==="GET")return res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));
  let raw="";for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);posts.push(body);
  res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:8192,effective_max_tokens:4096}));
  if(metric==="support"){
   const req=body.ai_core_inference;assert.deepEqual(req,{schema:"gace.ai-core.inference-support/v1",purpose:"command",budget_mode:"explicit",answer_reserve_tokens:768});
   const keys=["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"];
   res.setHeader("X-AI-Core-Inference-Support",JSON.stringify({schema:req.schema,gate_model:"deepseek4b",model:id,purpose:req.purpose,budget_mode:req.budget_mode,input_tokens:2523,context_tokens:8192,requested_max_tokens:4096,effective_max_tokens:4096,answer_reserve_tokens:768,requested_answer_reserve_tokens:768,profile_id:"personal/deepseek4b/explicit-request/v1",sampling_requested:Object.fromEntries(keys.map(k=>[k,body[k]??null])),thinking_requested:body.chat_template_kwargs?.enable_thinking??null,settings_application_status:"UNCONFIRMED",settings_source:Object.fromEntries([...keys.map(k=>[k,Object.hasOwn(body,k)?"CALLER":"UNSPECIFIED"]),["enable_thinking",body.chat_template_kwargs?.enable_thinking!==undefined?"CALLER":"UNSPECIFIED"]]),reasoning_budget_tokens:body.reasoning_budget_tokens??null,reasoning_budget_status:body.reasoning_budget_tokens===undefined?"NOT_REQUESTED":"UNCONFIRMED",difficulty_tier:null,cache_prompt_requested:body.cache_prompt??null,weight_identity_status:"NOT_VERIFIED",margin_tokens:32,full_request_fits:true,input_reduction_required_tokens:0}));
  }
  res.end(JSON.stringify({model:id,choices:[{finish_reason:"length",message:{content:"{never publish partial visible draft",reasoning_content:"never publish hidden thought"}}],usage:{prompt_tokens:2523,completion_tokens:4096,total_tokens:6619,...(metric==="missing"?{}:{completion_tokens_details:{reasoning_tokens:metric==="invalid"?"3000":3000}}),...(metric==="conflicting"?{thinking_tokens:2900}:{})}}));
 });
 await new Promise(resolve=>gate.listen(0,"127.0.0.1",resolve));
 let aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_thinking_max_tokens:4096,commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:(model,options)=>executeCommandModel({model,spec:{origin:"http://127.0.0.1:"+gate.address().port,model_id:id,runtime_context_tokens:8192,max_output_tokens:4096},options,fetchImpl:fetch,apiKey:"fixture-local-only",transport,timeoutMs:10000,externalQualification:false}),callChatModel:()=>assert.fail("no fallback inference")};
 if(metric==="support"){
  // Existing exact registered personal model origins remain unchanged. The
  // fixture's injected transport sends only the selected DeepSeek request
  // over real loopback to its isolated ephemeral Gate; no physical port.
  const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:4096}]));
  aiCore=require("../adapters/ai-core.js").createAiCoreAdapter({baseUrl:gates.deepseek4b.origin,apiKey:"fixture-local-only",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:transport,fetchImpl:async(url,options)=>{assert.ok(url.startsWith(gates.deepseek4b.origin+"/"));return fetch("http://127.0.0.1:"+gate.address().port+url.slice(gates.deepseek4b.origin.length),options);},coreInferenceSupport:{deepseek4b:{answer_reserve_tokens:768}}});
 }
 const command=createCommandModule({aiCore}),workflow={evaluateCommandModule:options=>command.evaluate(options),collectPlanningEvidence:()=>[],findChatAnalysis:()=>null,startAnalysis:()=>assert.fail("incomplete plan cannot accept a Run")};
 const api=createPersonalDevelopmentApi({aiCore,workflow,repoPolicy:policy,authority}),server=createServer({workflow,personalDevelopmentApi:api});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(async()=>{for(const s of [server,gate]){s.closeAllConnections();await new Promise(resolve=>s.close(resolve));}await transport.close();writerLock.close();fs.rmSync(root,{recursive:true,force:true});});
 const payload={request_id:randomUUID(),repo,request:compact?JSON.stringify({task:"Create a bounded function; preserve original caller; candidate only",paths:["a.js"]}):"Inspect a.js and determine source facts"};
 const request=async op=>{const response=await fetch("http://127.0.0.1:"+server.address().port+"/v1/develop/"+op,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});assert.equal(response.status,op==="start"?202:200);return response.json();};
 assert.equal((await request("start")).state,"PLANNING");let out;for(let i=0;i<400;i++){out=await request("lookup");if(out.state!=="PLANNING")break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(out.state,"PLANNING_FAILED_OR_UNCERTAIN");assert.equal(out.error_code,"COMMAND_GATE_INCOMPLETE_RESPONSE");assert.equal(out.run_id,null);assert.equal(out.complete,false);
 const diagnostic=out.development.validation_diagnostics[0];
 assert.equal(diagnostic.completion_kind,"OUTPUT_LIMIT");assert.equal(diagnostic.prompt_tokens,2523);assert.equal(diagnostic.completion_tokens,4096);
 assert.deepEqual(diagnostic.planner_output_limit,{output_family:compact?"PERSONAL_DEVELOPMENT_SELECTION_V1":"PERSONAL_COMMAND_PLAN_V1",finish_reason:"length",requested_max_tokens:4096,wire_max_tokens:4096,effective_max_tokens:4096,context_tokens:8192,reasoning_budget_tokens:null,answer_reserve_tokens:metric==="support"?768:null,reasoning_budget_status:metric==="support"?"NOT_REQUESTED":"UNCONFIRMED",thinking_tokens:["native","support"].includes(metric)?3000:null,total_tokens:6619});
 assert.doesNotMatch(JSON.stringify(out),/never publish/);assert.deepEqual(await request("start"),out);assert.deepEqual(authority.personalDevelopmentOutcome(payload.request_id),out);
 assert.equal(posts.length,1);assert.equal(posts[0].max_tokens,4096);assert.deepEqual(authority.listRunIds(),[]);
 console.log("PRE_RUN_LIMIT",JSON.stringify({compact,diagnostic,model_posts:posts.length,runs:authority.listRunIds().length}));
});
