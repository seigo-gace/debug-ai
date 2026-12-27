"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {Agent,fetch}=require("undici");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
const {runRoleWithReadOnlyTools}=require("../control/tool-loop.js");
const {deduplicateRoleEvidence,planningReviewPromptView}=require("../control/role-prompt-evidence.js");
const {makeEvidenceRecord}=require("../control/evidence-registry.js");
const sentinel="ORIGINAL_REQUIREMENT_LITERAL_A24_UNIQUE";
const raw=JSON.stringify({capability:"design",task:sentinel+" "+"Preserve original behavior and source evidence. ".repeat(35)});
function input(){
 const req=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"planning_original_requirement",value:{raw_request:raw,repository_revision:"revision1"}});
 const src=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:{path:"a.js",content:"module.exports = 1;"}});
 const actual={capability:"design",candidate:{disposition:"PLAN",sections:{requirements:"Exact original behavior",interfaces_contracts:"Existing public port"},evidence_refs:[src.evidence_id]},model:"deepseek4b",request_ref:req.evidence_id,repository_revision:"revision1"};
 const artifact=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"planning_deliverable_model_output",value:actual});
 const deliverable={...actual,deliverable_ref:artifact.evidence_id},records=[req,src,artifact];
 const view=planningReviewPromptView({deliverable,rawRequest:raw,records,dependencies:[deliverable]});
 return {req,src,artifact,records,view,ids:records.map(r=>r.evidence_id)};
}
const occurrences=s=>s.split(sentinel).length-1;
test("planning review actual personal Qwen HTTP wire retains original requirement once and immutable owner input",async t=>{
 const {req,artifact,records,view,ids}=input(),original=JSON.stringify(view),originalHash=require("../../orchestrator/durable-contracts.js").contentHash(view);
 assert.equal(occurrences(original),2);
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"a24-plan-review-")),repo=path.join(temp,"repo");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports = 1;");
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:temp})}),transport=new Agent(),posts=[];
 const server=http.createServer(async(request,response)=>{
  assert.equal(request.headers.authorization,"Bearer local-a24-fixture");
  if(request.method==="GET"){response.setHeader("content-type","application/json");response.end(JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.qwen38}]}));return;}
  assert.equal(request.url,"/v1/chat/completions");let text="";for await(const c of request)text+=c;
  const body=JSON.parse(text);posts.push({body,text});
  const review={verdict:"INSUFFICIENT_EVIDENCE",decision:"BLOCKED",claims:[]};
  response.setHeader("content-type","application/json");
  response.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:16384,effective_max_tokens:body.max_tokens}));
  response.end(JSON.stringify({model:PERSONAL_MODEL_IDS.qwen38,choices:[{index:0,finish_reason:"stop",message:{content:JSON.stringify(review)}}],usage:{prompt_tokens:3000,completion_tokens:8,total_tokens:3008}}));
 });
 await new Promise((r,j)=>{server.once("error",j);server.listen(0,"127.0.0.1",r);});
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await transport.close();fs.rmSync(temp,{recursive:true,force:true});});
 const config=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:16384,max_output_tokens:1024}]));
 // Route only the exact qualified Qwen model origin to this fixture's unique
 // local port. Real adapter compilation, HTTP wire and parser stay unchanged.
 const local="http://127.0.0.1:"+server.address().port;
 const aiCore=createAiCoreAdapter({baseUrl:config.deepseek4b.origin,apiKey:"local-a24-fixture",dispatchMode:"model_gates",personalDevelopment:true,commandModelGates:config,runtimeContextTokens:16384,dispatcher:transport,fetchImpl:(url,opts)=>{const u=new URL(url);assert.equal(u.origin,config.qwen38.origin);return fetch(local+u.pathname+u.search,opts);}});
 const out=await runRoleWithReadOnlyTools({aiCore,role:"local_reviewer",system:"REVIEW_PHASE=READ_ONLY_DELIVERABLE\nReview the original request and exact artifact.",user:original,toolRuntime:runtime,baseEvidenceIds:ids,registeredEvidence:records,strictEvidenceRefs:true});
 assert.equal(posts.length,1);assert.equal(out.tool_loop.total_calls,0);assert.equal(out.validated_output.verdict,"INSUFFICIENT_EVIDENCE");
 const actual=posts[0].body.messages.at(-1).content,wire=JSON.parse(actual);
 console.log("A24_WIRE",JSON.stringify({original_bytes:Buffer.byteLength(original),wire_user_bytes:Buffer.byteLength(actual),literal_occurrences:occurrences(actual),posts:posts.length}));
 assert.equal(occurrences(actual),1);
 assert.deepEqual(wire.raw_request,{registered_evidence_ref:req.evidence_id});
 assert.equal(wire.evidence.find(r=>r.evidence_id===req.evidence_id).payload.value.raw_request,raw);
 assert.deepEqual(wire.evidence,view.evidence);
 assert.deepEqual(wire.planning_deliverable,view.planning_deliverable);
 assert.equal(wire.planning_deliverable.deliverable_ref,artifact.evidence_id);
 assert.ok(Buffer.byteLength(actual)<Buffer.byteLength(original));
 assert.equal(require("../../orchestrator/durable-contracts.js").contentHash(view),originalHash);
 assert.equal(JSON.stringify(view),original);
});
test("planning request pointer is never substituted without exact admitted original canonical binding",()=>{
 const {req,records,view,ids}=input(), original=JSON.stringify(view),options={role:"local_reviewer",registeredEvidence:records};
 const positive=deduplicateRoleEvidence(original,ids,options);
 assert.equal(JSON.parse(positive.user).raw_request.registered_evidence_ref,req.evidence_id);
 for(const [value,a,o] of [
  [view,ids,{role:"researcher",registeredEvidence:records}],
  [view,ids,{}],
  [view,ids.filter(x=>x!==req.evidence_id),options],
  [view,ids,{...options,registeredEvidence:records.filter(x=>x!==req)}],
  [{...view,raw_request:raw+" different occurrence"},ids,options],
  [{...view,artifact_reference_policy:"arbitrary user"},ids,options],
  [{...view,planning_deliverable:{...view.planning_deliverable,repository_revision:"other"}},ids,options],
  [{...view,evidence:view.evidence.map(r=>r.evidence_id===req.evidence_id?{...r,payload:{...r.payload,value:{...r.payload.value,raw_request:"changed"}}}:r)},ids,options],
  [view,ids,{...options,registeredEvidence:[...records,{...req,source_ref:"different"}]}]
 ]){const wire=deduplicateRoleEvidence(JSON.stringify(value),a,o).user;assert.equal(wire,JSON.stringify(value));}
});
