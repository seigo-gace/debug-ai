"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {Agent,fetch}=require("undici");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
const {runRoleWithReadOnlyTools}=require("../control/tool-loop.js");
const {deduplicateRoleEvidence}=require("../control/role-prompt-evidence.js");
const {registerEvidenceList}=require("../control/evidence-registry.js");
const {graphCandidateReviewEvidence,evidencePromptView}=require("../workflow.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const sentinel="EXACT_DEVELOPMENT_REQUIREMENT_A31";
const raw=JSON.stringify({task:sentinel+" Return the first successful result without changing the exported function or existing optional arguments. Validate empty input, falsy values, normal values, and errors; do not absorb exceptions or modify the caller's data. Keep the public API and CommonJS compatibility unchanged. Preserve the current test command and original assertions; add only missing tests. Keep the original source unchanged until candidate review and explicit approval. Explain any material uncertainty or untested branch, cite the actual changed file and executed result. Do not conflate syntax success with semantic acceptance. Do not change unrelated files, repositories, configuration, dependencies or deployment.",acceptance:"The original exact API and existing assertions must remain intact; every test result is evidence of only its actual executed cases."});
function input(request=raw){
 const local=cp.spawnSync(process.execPath,["-e","require('node:assert/strict').equal(43,43)"],{encoding:"utf8"});
 assert.equal(local.status,0);
 const check={kind:"deterministic_sandbox_check",name:"sandbox:fixture",check_type:"UNIT",command:"node -e <isolated fixture>",status:"PASS",configured:true,executed:true,code:local.status,exit_code:local.status,timed_out:false,patch_candidate_id:"final",patch_candidate_hash:"final-hash"};
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"isolated_candidate_change",value:{candidate_id:"final",candidate_hash:"final-hash",operations:[{path:"a.js",content:"module.exports=43;"}]}},check]);
 const derived=graphCandidateReviewEvidence({request,paths:["a.js"],receipt:{candidate_id:"final",candidate_hash:"final-hash",files:["a.js"],verification:{status:"FINAL_VALID",checks:[check]}},records,inventory:{checks:[{name:"fixture",configured:true,command:"node -e <isolated fixture>"}]}});
 const view={requirement_input:derived.requirement_input,verification_evidence:evidencePromptView(derived.records)};
 return {view,records:derived.records,ids:derived.records.map(r=>r.evidence_id),requirement:derived.own[0]};
}
const occurrences=s=>s.split(sentinel).length-1;
test("actual candidate-review HTTP wire preserves exact original requirement via admitted source record and no extra generation",async t=>{
 const {view,records,ids,requirement}=input(),original=JSON.stringify(view),originalHash=contentHash(view);
 assert.equal(occurrences(original),2);
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"a31-review-")),repo=path.join(temp,"repo");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=43;");
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:temp})}),transport=new Agent(),posts=[];
 const server=http.createServer(async(req,res)=>{
  assert.equal(req.headers.authorization,"Bearer local-a31-fixture");
  if(req.method==="GET"){res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.qwen38}]}));return;}
  assert.equal(req.url,"/v1/chat/completions");let text="";for await(const c of req)text+=c;
  const body=JSON.parse(text);posts.push(body);
  res.setHeader("content-type","application/json");res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:16384,effective_max_tokens:body.max_tokens}));
  res.end(JSON.stringify({model:PERSONAL_MODEL_IDS.qwen38,choices:[{index:0,finish_reason:"stop",message:{content:JSON.stringify({verdict:"INSUFFICIENT_EVIDENCE",decision:"BLOCKED",claims:[{type:"INFERENCE",statement:"The registered fixture check demonstrates only its execution; the scoped change and requirement do not prove all requested behavior.",evidence_refs:ids}]})}}],usage:{prompt_tokens:3000,completion_tokens:8,total_tokens:3008}}));
 });
 await new Promise((r,j)=>{server.once("error",j);server.listen(0,"127.0.0.1",r);});
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await transport.close();fs.rmSync(temp,{recursive:true,force:true});});
 const config=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:16384,max_output_tokens:1024}])),local="http://127.0.0.1:"+server.address().port;
 const aiCore=createAiCoreAdapter({baseUrl:config.deepseek4b.origin,apiKey:"local-a31-fixture",dispatchMode:"model_gates",personalDevelopment:true,commandModelGates:config,runtimeContextTokens:16384,dispatcher:transport,fetchImpl:(url,opts)=>{const u=new URL(url);assert.equal(u.origin,config.qwen38.origin);return fetch(local+u.pathname+u.search,opts);}});
 const out=await runRoleWithReadOnlyTools({aiCore,role:"local_reviewer",system:"REVIEW_PHASE=DEVELOPMENT_CANDIDATE\nReview original requirement and exact candidate evidence only.",user:original,toolRuntime:runtime,baseEvidenceIds:ids,registeredEvidence:records,strictEvidenceRefs:true});
 assert.equal(posts.length,1);assert.equal(out.tool_loop.total_calls,0);assert.equal(out.validated_output.verdict,"INSUFFICIENT_EVIDENCE");
 const actual=posts[0].messages.at(-1).content,wire=JSON.parse(actual);
 console.log("A31_WIRE",JSON.stringify({original_bytes:Buffer.byteLength(original),wire_user_bytes:Buffer.byteLength(actual),literal_occurrences:occurrences(actual),posts:posts.length,original_hash:originalHash}));
 assert.equal(occurrences(actual),1);assert.deepEqual(wire.requirement_input.raw_request,{registered_evidence_ref:requirement.evidence_id});
 assert.deepEqual(wire.verification_evidence,view.verification_evidence);
 const reconstructed={...wire,requirement_input:{...wire.requirement_input,raw_request:wire.verification_evidence.find(r=>r.evidence_id===requirement.evidence_id).payload.value.task}};delete reconstructed.requirement_reference_policy;
 assert.equal(contentHash(reconstructed),originalHash);assert.deepEqual(reconstructed,view);assert.equal(JSON.stringify(view),original);
});
test("only material exact full admitted file-change scope may project; other roles, missing/corrupt copies and short requests remain literal",()=>{
 const {view,records,ids,requirement}=input(),options={role:"local_reviewer",registeredEvidence:records},original=JSON.stringify(view);
 assert.equal(JSON.parse(deduplicateRoleEvidence(original,ids,options).user).requirement_input.raw_request.registered_evidence_ref,requirement.evidence_id);
 for(const [v,a,o] of [
 [view,ids,{role:"code_scout",registeredEvidence:records}], [view,ids.filter(x=>x!==requirement.evidence_id),options],
 [view,ids,{...options,registeredEvidence:records.slice(1)}],
 [{...view,requirement_input:{...view.requirement_input,raw_request:raw+" wrong"}},ids,options],
 [{...view,verification_evidence:view.verification_evidence.map(r=>r.evidence_id===requirement.evidence_id?{...r,payload:{...r.payload,value:{...r.payload.value,task:"mismatch"}}}:r)},ids,options],
 [view,ids,{...options,registeredEvidence:[...records,{...requirement,source_ref:"wrong"}]}],
 [{...view,requirement_reference_policy:"caller-controlled"},ids,options]
 ])assert.equal(deduplicateRoleEvidence(JSON.stringify(v),a,o).user,JSON.stringify(v));
 const short=input("Export 43");assert.equal(deduplicateRoleEvidence(JSON.stringify(short.view),short.ids,{role:"local_reviewer",registeredEvidence:short.records}).user,JSON.stringify(short.view));
});
