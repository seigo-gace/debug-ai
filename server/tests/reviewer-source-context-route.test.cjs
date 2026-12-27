"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http"),{once}=require("node:events"),{randomUUID}=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{createWorkflow}=require("../workflow.js"),{createAiCoreAdapter}=require("../adapters/ai-core.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{createServer}=require("../http.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
for(const badReceipt of [false,true])test("Personal source-only Qwen "+(badReceipt?"rejects a contradictory capacity receipt without continuation":"review uses existing scoped continuation after an authenticated 8192-context refusal"),async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"source-review-context-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});
 const sources={"a.js":"/* FIRST_SOURCE_ONLY "+ "alpha ".repeat(250)+"*/\nexports.value = 2;\n","b.js":"/* SECOND_SOURCE_ONLY "+"beta ".repeat(300)+"*/\nexports.value = 2;\n"};
 for(const [f,body] of Object.entries(sources))fs.writeFileSync(path.join(repo,f),body);
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 const trace=[],errors=[],refused=[],perFile=new Set(),request=JSON.stringify({task:"Independently inspect both original files for the exported value 2, no testing.",paths:["a.js","b.js"],review_mode:"SOURCE_ONLY"});
 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
 const upstream=http.createServer(async(req,res)=>{try{
  if(req.url==="/v1/models"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.qwen38}]}));return;}
  assert.equal(req.url,"/v1/chat/completions");let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);assert.equal(body.model,PERSONAL_MODEL_IDS.qwen38);const sys=body.messages[0].content,user=body.messages.at(-1).content;
  const both=user.includes("FIRST_SOURCE_ONLY")&&user.includes("SECOND_SOURCE_ONLY"),workItem=sys.includes("WORK_ITEM")||user.includes("review_step_control");
  const recovery=String(user).includes("OUTPUT_LIMIT_RECOVERY")||String(sys).includes("OUTPUT_LIMIT_RECOVERY");
  trace.push({both,workItem,recovery,chars:user.length,max:body.max_tokens});
  if(workItem&&both){const p=JSON.parse(user),x=p.task;console.log("RECOVERY_SHAPE",JSON.stringify({keys:Object.keys(p),taskKeys:Object.keys(x||{}),originalKeys:Object.keys(typeof x?.original_user==="string"?JSON.parse(x.original_user):x?.original_user||{}),recordCount:p.registered_evidence?.length,refs:p.registered_evidence_ids?.length,obs:x?.completed_tool_observations?.length}));}
  if(both){refused.push({workItem,recovery});res.writeHead(422,{"content-type":"application/json"});res.end(JSON.stringify({error:{code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT"},token_budget:{context_tokens:8192,input_tokens:8100,requested_max_tokens:badReceipt?body.max_tokens+1:body.max_tokens,effective_max_tokens:0}}));return;}
  const packet=JSON.parse(user),verdict="PASS",decision="DONE";
  let output;
  if(packet.verification_evidence?.length===1&&packet.registered_evidence_ids?.length===1){
   const record=packet.verification_evidence[0],id=packet.registered_evidence_ids[0],text=record.data?.content;
   if(typeof text==="string"){
    assert.equal(text,sources[record.data.path]);perFile.add(record.data.path);
    output={status:"COMPLETE",result:{verdict,decision,claims:[{type:"INFERENCE",statement:record.data.path+" exports the definite source value 2; runtime not tested.",evidence_refs:[id],comparison:{condition:"Reading module export",expected:"2",observed:"2",requirement_quote:"ASSIGNED_REQUIREMENT",source_ref:"SOURCE_EVIDENCE",source_quote:"exports.value = 2;"}}]}};
   }else{
    output={status:"COMPLETE",result:{verdict,decision,claims:[{type:"FACT",statement:record.payload?.kind==="test_inventory"?"No checks executed for source-only review.":"Original scope "+record.payload?.kind+" observed.",evidence_refs:[id]}]}};
   }
  }else{
   assert.ok(packet.scope_results,"expected scoped synthesis, not aggregate regeneration");
   output={status:"COMPLETE",result:{verdict,decision,claims:[]}};
  }
  res.writeHead(200,{"content-type":"application/json","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:body.max_tokens})});res.end(JSON.stringify({model:body.model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(output)}}],usage:{prompt_tokens:500,completion_tokens:90,total_tokens:590}}));
 }catch(error){errors.push(String(error.stack||error));res.writeHead(500);res.end();}});
 upstream.listen(0,"127.0.0.1");await once(upstream,"listening");t.after(()=>{upstream.closeAllConnections();upstream.close();});
 const aiCore=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture-only",personalDevelopment:true,commandModelGates:gates,dispatchMode:"model_gates",runtimeContextTokens:8192,dispatcher:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates.qwen38.origin,"no model substitution");return fetch("http://127.0.0.1:"+upstream.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,sandboxVerification:{collect:async()=>assert.fail("source-only; never execute tests")}});
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("direct role must not invoke planner")}),server=createServer({workflow,personalDevelopmentApi:api});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>{server.closeAllConnections();server.close();});
 const input={request_id:randomUUID(),repo,role:"local_reviewer",request},post=async endpoint=>{const r=await fetch("http://127.0.0.1:"+server.address().port+"/v1/develop/"+endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(input)});return r.json();};
 await post("start");let out;for(let i=0;i<1500;i++){out=await post("lookup");if(out.execution_finished||["DONE","FAILED","BLOCKED"].includes(out.run_status?.durable?.job_status))break;await new Promise(r=>setTimeout(r,10));}
 const result=out.run_status?.read_only_verification?.verification;console.log("QWEN_SOURCE_CONTEXT",JSON.stringify({state:out.state,job:out.run_status?.durable?.job_status,error:result?.local_review_error,trace,perFile:[...perFile],refused,errors,coverage:result?.review_evidence?.coverage}));
 assert.deepEqual(errors,[]);assert.ok(result);
 if(badReceipt){assert.equal(result.local_review_error,"COMMAND_GATE_INFERENCE_HTTP");assert.notEqual(result.source_review_verdict,"PASS");assert.equal(result.review_evidence.coverage.complete,false);assert.deepEqual(result.review_evidence.coverage.missing_source_paths,["a.js","b.js"]);assert.equal(refused.length,1);assert.equal(trace.length,1);assert.equal(perFile.size,0);assert.equal(out.complete,false);return;}
 assert.equal(result.local_review_error,null);assert.deepEqual([...perFile].sort(),["a.js","b.js"]);assert.equal(result.source_review_verdict,"PASS");assert.equal(result.verdict,"INSUFFICIENT_EVIDENCE");assert.equal(result.deterministic_verification.status,"NOT_REQUESTED");assert.deepEqual(result.review_evidence.coverage.missing_source_paths,[]);
 assert.equal(refused.some(r=>r.workItem||r.recovery),false,"same full evidence must not be re-sent to work-item recovery after known refusal");
 assert.equal(out.complete,false);const n=trace.length;await api.recoverPending();assert.equal((await post("lookup")).run_id,out.run_id);assert.equal(trace.length,n);
 for(const [file,source] of Object.entries(sources))assert.equal(fs.readFileSync(path.join(repo,file),"utf8"),source);
});

test("Qwen 422 capacity proof is bound to the exact work-item wire ceiling and rejects contradictory budgets",async()=>{
 const {WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js"),{isReviewContextLimit}=require("../control/tool-loop.js");
 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
 for(const support of [false,true])for(const malformed of [false,true]){
  let sent,posts=0;
  const ai=createAiCoreAdapter({baseUrl:gates.deepseek4b.origin,apiKey:"fixture-only",personalDevelopment:true,commandModelGates:gates,dispatchMode:"model_gates",runtimeContextTokens:8192,dispatcher:{},coreInferenceSupport:support?{qwen38:{answer_reserve_tokens:128}}:{},fetchImpl:async(url,opts)=>{
   assert.equal(new URL(url).origin,gates.qwen38.origin);
   if(opts.method==="GET")return new Response(JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.qwen38}]}),{status:200});
   posts++;sent=JSON.parse(opts.body);return new Response(JSON.stringify({error:{code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT"},token_budget:{context_tokens:8192,input_tokens:8100,requested_max_tokens:malformed?(support?1280:2048):sent.max_tokens,effective_max_tokens:0}}),{status:422});
  }});
  await assert.rejects(()=>ai.callRoleModel("local_reviewer","qwen38",{user:"Independent fixture review",system:"Review source only",maxTokens:2048,deadlineAt:Date.now()+10000,outputEnvelope:WORK_ITEM_ENVELOPE}),e=>{
   assert.equal(e.code,"COMMAND_GATE_INFERENCE_HTTP");assert.equal(isReviewContextLimit(e),!malformed);
   assert.equal(e.meta.upstream_token_budget?.requested_max_tokens,malformed?undefined:sent.max_tokens);return true;});
  assert.equal(sent.max_tokens,support?2048:1280);assert.equal(posts,1);
 }
});
