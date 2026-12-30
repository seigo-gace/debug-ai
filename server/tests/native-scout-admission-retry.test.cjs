"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),{once}=require("node:events");
const {createPydanticCandidatePort,scoutSkillCatalog}=require("../control/pydantic-candidate-port.js");
const {validateNativeScoutAdmissionRetryWire}=require("../control/native-scout-admission.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");

const MODEL=PERSONAL_MODEL_IDS.mimo9b;
const PYTHON=process.env.PYDANTIC_PYTHON||"/opt/lord-pydantic/bin/python3";
const supportReceipt=()=>{
 const sampling_requested=Object.fromEntries(["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"].map(k=>[k,null]));
 const settings_source=Object.fromEntries(Object.keys(sampling_requested).map(k=>[k,"UNSPECIFIED"]));
 return {schema:"gace.ai-core.inference-support/v1",gate_model:"mimo9b",model:MODEL,purpose:"code_scout",budget_mode:"auto",input_tokens:12,context_tokens:8192,requested_max_tokens:512,effective_max_tokens:512,answer_reserve_tokens:128,requested_answer_reserve_tokens:128,reasoning_budget_tokens:null,reasoning_budget_status:"NOT_REQUESTED",difficulty_tier:null,cache_prompt_requested:true,weight_identity_status:"NOT_VERIFIED",settings_application_status:"UNCONFIRMED",profile_id:"personal/mimo9b/research-request/v1",thinking_requested:true,sampling_requested,settings_source:{...settings_source,enable_thinking:"AUTO_PLAN"}};
};

async function scenario(t,{known}){
 const posts=[],errors=[];
 const server=http.createServer(async(req,res)=>{
  try{
   assert.equal(req.method,"POST");assert.equal(req.url,"/v1/chat/completions");const chunks=[];for await(const chunk of req)chunks.push(chunk);const raw=Buffer.concat(chunks);posts.push({raw,body:JSON.parse(raw)});
   if(posts.length===1){const body=known?JSON.stringify({error:{code:"GLOBAL_CONCURRENCY_LIMIT"}}):JSON.stringify({error:{code:"PRIVATE_UNKNOWN"}});res.writeHead(429,{"content-type":"application/json","content-length":Buffer.byteLength(body)});res.end(body);return;}
   assert.equal(req.headers["x-ai-core-client"],"mimo-harness");
   const n=posts.length-1,headers={"content-type":"application/json","x-ai-core-local-token-budget":JSON.stringify({context_tokens:8192,effective_max_tokens:512}),"x-ai-core-inference-support":JSON.stringify(supportReceipt()),"x-ai-core-inference-audit":JSON.stringify({schema:"ai-core.mimo-reasoning-support-audit/v1",audit_status:"NOT_EVALUATED",semantic_verified:false,independent_review_performed:false,model_self_correction_verified:false,formal_acceptance_claimed:false,cove_dispatch_status:"NOT_EXECUTED"})};
   const message=n===1?{role:"assistant",content:null,tool_calls:[{id:"call_source_1",type:"function",function:{name:"source_read",arguments:JSON.stringify({path:"a.js",max_chars:1200,offset_chars:0})}}]}:{role:"assistant",content:JSON.stringify({relevant_files:["a.js"],call_path:["a.js:module.exports"],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]})};
   const body=JSON.stringify({id:`admission-fixture-${n}`,object:"chat.completion",created:1,model:MODEL,choices:[{index:0,message,finish_reason:n===1?"tool_calls":"stop"}],usage:{prompt_tokens:12,completion_tokens:8,total_tokens:20}});
   res.writeHead(200,headers);res.end(body);
  }catch(error){errors.push(String(error));res.destroy();}
 });
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));assert.deepEqual(errors,[]);});
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-admission-retry-")),repo=path.join(root,"repo"),runtime=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(runtime,{mode:0o700});fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const selectedSkillIds=[scoutSkillCatalog("Inspect a.js")[0].id],tools=["source.read"],system="Read the exact source file.",user="Inspect a.js and return the observed file.",actual=createPydanticCandidatePort({repoPolicy:{assertRepo:value=>value},runtimeEvidence:{write(){}},gate:{origin:`http://127.0.0.1:${server.address().port}`,model_id:MODEL,max_output_tokens:512},apiKey:"fixture-only",python:PYTHON,workerEnv:{PYTHONPATH:""},requestLimit:4,scoutStreaming:false,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}});
 const rawBinding={run_id:crypto.randomUUID(),role_binding:"a".repeat(64),repository_revision:"b".repeat(64),owner_route_binding:actual.route_binding,model:MODEL,input_digest:contentHash({system,user,selectedSkillIds,tools,skillCatalog:scoutSkillCatalog(user)})},binding={...rawBinding,binding_digest:contentHash(rawBinding)};
 const events=[],toolCalls=[];let refusal=null,receipt=null;
 const executeScoutTool=async(tool,args)=>{toolCalls.push({tool,args});const result={schema:"debugai.tool-result/v1",status:"OK",data:{path:"a.js",content:"module.exports=42;\n"},integrity:{result_sha256:contentHash("module.exports=42;\n")},evidence_id:"EVI_"+"a".repeat(24)};return {request:{tool,arguments:args},effect_id:"effect_"+"a".repeat(24),result,request_fingerprint:contentHash({tool,args})};};
 const accountDispatch=async(eventId,event)=>{events.push({eventId,event});return {authorized:true};};
 const run=()=>actual.dispatchScout({binding,system,user,selectedSkillIds,tools,executeScoutTool,accountDispatch,loadEnvelope:()=>receipt,settleEnvelope:value=>{receipt=value;return value;},settleAdmissionRefusal:value=>{refusal=value;return true;}});
 if(!known){await assert.rejects(run(),error=>error.code==="PYDANTIC_OWNER_OUTCOME_UNKNOWN");assert.equal(posts.length,1);assert.equal(refusal,null);assert.equal(receipt,null);assert.equal(events.filter(row=>row.event.kind==="MODEL_REQUEST").length,1);assert.equal(toolCalls.length,0);return;}
 await run();
 assert.equal(posts.length,3);assert.deepEqual(posts[0].body,posts[1].body);assert.deepEqual(posts[0].raw,posts[1].raw);assert.notDeepEqual(posts[1].body,posts[2].body);assert.equal(events.filter(row=>row.event.kind==="MODEL_REQUEST").length,3);assert.equal(events.filter(row=>row.event.kind==="MODEL_USAGE").length,2);assert.equal(toolCalls.length,1);assert.ok(refusal);assert.equal(refusal.schema,"debugai.native-scout-admission-refusal/v1");assert.equal(refusal.code,"GLOBAL_CONCURRENCY_LIMIT");assert.equal(refusal.model_request,1);assert.equal(refusal.completed_model_usages,0);assert.ok(receipt);assert.equal(receipt.model_calls,3);assert.equal(receipt.admission_refusals.length,1);assert.equal(receipt.admission_retry_wires.length,1);assert.equal(receipt.admission_retry_wires[0].model_request,2);assert.equal(receipt.admission_retry_wires[0].wire_sha256,refusal.wire_sha256);assert.equal(receipt.support_observations.length,2);
}

test("Pydantic Scout retries one exact pre-generation 429 on the same wire",t=>scenario(t,{known:true}));
test("Pydantic Scout keeps an unknown 429 as UNKNOWN without retry",t=>scenario(t,{known:false}));
test("admission parent rejects a retry wire whose JSON whitespace changed",()=>{
 const original=Buffer.from('{"model":"mimo","stream":false}',"utf8");
 const changed=Buffer.from('{ "model":"mimo","stream":false}',"utf8");
 const sha=value=>crypto.createHash("sha256").update(value).digest("hex");
 const refusal={schema:"debugai.native-scout-admission-refusal/v1",authority:"NEXT_REQUEST_PRE_GENERATION_ONLY",status:429,code:"GLOBAL_CONCURRENCY_LIMIT",stream:false,wire_sha256:sha(original),wire_bytes:original.length,model_request:1,completed_model_usages:0,completed_tool_observations:0};
 assert.equal(validateNativeScoutAdmissionRetryWire({model_request:2,prior_wire_sha256:sha(original),prior_wire_bytes:original.length,wire_sha256:sha(changed),wire_bytes:changed.length},refusal),null);
});
