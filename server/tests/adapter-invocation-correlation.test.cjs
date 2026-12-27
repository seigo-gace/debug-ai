"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{once}=require("node:events");
const {createAiCoreAdapter}=require("../adapters/ai-core.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js"),{observeAiCalls}=require("../control/run-observation-context.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js");
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([name,model_id])=>[name,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[name],runtime_context_tokens:8192,max_output_tokens:2048}]));
const exactId=/^inv_[a-f0-9]{24}$/;
function ordered(store,runId){return store.list(runId,{types:["ai_invocation"],limit:96}).map(r=>r.payload).sort((a,b)=>a.event_sequence-b.event_sequence);}
test("actual local adapter success and UNKNOWN timeout retain invocation correlation in terminal runtime record",async t=>{
 const model="mimo9b",id=PERSONAL_MODEL_IDS[model],posts=[],errors=[];
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"invocation-correlation-")),store=new RuntimeEvidenceStore(root);
 const server=http.createServer(async(req,res)=>{try{
   res.setHeader("content-type","application/json");
   if(req.method==="GET"){assert.equal(req.url,"/v1/models");return res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));}
   assert.equal(req.url,"/v1/chat/completions");let raw="";for await(const c of req)raw+=c;posts.push(JSON.parse(raw));assert.equal(posts.at(-1).model,id);
   if(posts.length===2){res.statusCode=503;return res.end(JSON.stringify({error:{code:"UPSTREAM_UNAVAILABLE",message:"PRIVATE_BODY_DO_NOT_RETAIN"},generation_outcome:"UNKNOWN",backend_slot_status:"RECOVERY_PENDING",transport_failure_kind:"UPSTREAM_TIMEOUT"}));}
   res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:8192,effective_max_tokens:posts.at(-1).max_tokens}));
   res.end(JSON.stringify({model:id,choices:[{message:{content:'{"ok":true}'},finish_reason:"stop"}],usage:{prompt_tokens:8,completion_tokens:4,total_tokens:12}}));
 }catch(e){errors.push(e);res.destroy();}});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});assert.deepEqual(errors,[]);});
 const ai=createAiCoreAdapter({baseUrl:gates.deepseek4b.origin,apiKey:"fixture-only",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates[model].origin);return fetch("http://127.0.0.1:"+server.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const results=[];
 for(const [runId,failed] of [["run_adapter_success",false],["run_adapter_failed",true]]){
   const adapterEvents=[],observed=observeAiCalls({aiCore:ai,runId,runtimeEvidence:store});
   const invoke=()=>observed.callRoleModel("code_scout",model,{system:"Inspect source",user:"Inspect a.js",maxTokens:512,deadlineAt:Date.now()+5000,onProgress:e=>adapterEvents.push(e)});
   if(failed)await assert.rejects(invoke(),e=>e.code==="COMMAND_GATE_INFERENCE_HTTP"&&e.outcome_unknown===true&&e.meta.retryable===false&&e.meta.upstream_generation_recovery.transport_failure_kind==="UPSTREAM_TIMEOUT");else await invoke();
   const rows=ordered(store,runId),last=rows.at(-1),adapterId=adapterEvents[0].invocation_id;
   assert.match(adapterId,exactId);assert.ok(adapterEvents.every(e=>e.invocation_id===adapterId));
   assert.equal(rows[0].phase,"ROLE_START");assert.equal(rows[0].adapter_invocation_id,null);assert.equal(new Set(rows.map(r=>r.invocation_id)).size,1);
   assert.equal(last.phase,failed?"FAILED":"SUCCEEDED");assert.ok([model,id].includes(last.model));
   assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_BODY_DO_NOT_RETAIN/);
   if(failed){assert.equal(last.upstream_http_status,503);assert.equal(last.upstream_generation_recovery.transport_failure_kind,"UPSTREAM_TIMEOUT");}
   results.push({adapterId,last:last.adapter_invocation_id,failed});
 }
 assert.equal(posts.length,2);assert.notEqual(results[0].adapterId,results[1].adapterId);
 console.log("ADAPTER_CORRELATION",JSON.stringify(results));
 for(const row of results)assert.equal(row.last,row.adapterId);
});
test("malformed or conflicting adapter IDs never become a terminal correlation",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"invalid-invocation-correlation-")),store=new RuntimeEvidenceStore(root);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const a="inv_"+"a".repeat(24),b="inv_"+"b".repeat(24);
 for(const [scenario,ids,expected] of [["absent",[],null],["stable",[a,a],a],["malformed",["PRIVATE_DIAGNOSTIC"],null],["conflicting",[a,b,a],null],["malformed_after_valid",[a,"PRIVATE_DIAGNOSTIC",a],null]]){
  const ai={call:async(_role,opts)=>{for(const invocation_id of ids)opts.onProgress({phase:"UPSTREAM_WAIT",invocation_id});return {content:"ok"};}};
  await observeAiCalls({aiCore:ai,runId:"run_"+scenario,runtimeEvidence:store}).call("code_scout",{});
  const rows=ordered(store,"run_"+scenario);assert.equal(rows[0].adapter_invocation_id,null);assert.equal(rows.at(-1).adapter_invocation_id,expected,scenario);assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_DIAGNOSTIC/);
 }
});
