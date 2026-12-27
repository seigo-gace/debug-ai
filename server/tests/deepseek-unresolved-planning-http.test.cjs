"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{randomUUID}=require("node:crypto");
const {createCommandModule,localTaskPacket,PLANNING_DELIVERABLE_FIELDS}=require("../command-module/index.js"),{executeCommandModel}=require("../adapters/command-model-gate.js"),{PERSONAL_MODEL_IDS}=require("../roles.js"),{fetch,Agent}=require("undici");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {makeEvidenceRecord}=require("../control/evidence-registry.js"),{RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{createWorkflow}=require("../workflow.js");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
const sourceCode="export function parse(input) {\n  return Number(input);\n}\n";
const literal="return Number(input);";
const sections=(cap,tag)=>Object.fromEntries(PLANNING_DELIVERABLE_FIELDS[cap].map(k=>[k,tag+" concrete proposed "+k]));
function makePacket(cap,evidence){return localTaskPacket({case_id:"material_unknown_"+cap,instruction:JSON.stringify({capability:cap,task:"Preserve input conversion and explicit deployment restriction without mutation."}),context:"Actual observed source; no deployment authorization",evidence,data_class:"LOCAL_ONLY"});}
async function transportFixture(t,reply){
 const posts=[],errors=[],agent=new Agent();
 const id=PERSONAL_MODEL_IDS.deepseek4b;
 const server=http.createServer(async(req,res)=>{try{
  assert.equal(req.headers.authorization,"Bearer fixture-local-only");
  if(req.method==="GET"){
   assert.equal(req.url,"/v1/models");res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));return;
  }
  assert.equal(req.url,"/v1/chat/completions");let raw="";for await(const c of req)raw+=c;
  const body=JSON.parse(raw);assert.equal(body.model,id);assert.ok(body.response_format);const user=JSON.parse(body.messages.at(-1).content);posts.push({body,user});
  const content=reply(user,posts.length);
  res.setHeader("content-type","application/json");res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:16384,effective_max_tokens:body.max_tokens}));
  res.end(JSON.stringify({model:id,choices:[{finish_reason:"stop",message:{content:JSON.stringify(content)}}],usage:{prompt_tokens:160,completion_tokens:100,total_tokens:260}}));
 }catch(e){errors.push(e);res.writeHead(500,{"content-type":"application/json"}).end(JSON.stringify({error:"fixture failed"}));}});
 await new Promise((r,j)=>{server.once("error",j);server.listen(0,"127.0.0.1",r);});
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await agent.close();});
 const spec={origin:"http://127.0.0.1:"+server.address().port,model_id:id,runtime_context_tokens:16384,max_output_tokens:1024};
 const callCommandModel=async(model,options)=>{assert.equal(model,"deepseek4b");return executeCommandModel({model,spec,options,fetchImpl:fetch,apiKey:"fixture-local-only",transport:agent,timeoutMs:10000,externalQualification:false});};
 return {posts,errors,callCommandModel};
}
const authorityFields={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),local_thinking_max_tokens:1024,commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]})};
for(const capability of ["design","planning"]){
 test("actual DeepSeek "+capability+" HTTP cannot erase a known unresolved prerequisite in whole-artifact repair or historical review",async t=>{
  const unknown="Deployment permission has not been established.",source=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:{path:"a.js",content:sourceCode,sha256:"a".repeat(64),truncated:false}});
  const evidence=[{evidence_id:source.evidence_id,observation:JSON.stringify(source)}],packet=makePacket(capability,evidence);
  const invalid={disposition:"PLAN",capability,sections:sections(capability,"Unresolved"),evidence_refs:[source.evidence_id],unknowns:[unknown]};
  const omitted={...invalid,sections:sections(capability,"Revised"),unknowns:[]};
  const f=await transportFixture(t,(u,n)=>{if(n===1)return invalid;if(n===2){assert.deepEqual(u.rejected_deliverable_data_only,invalid);return omitted;}assert.equal(n,3);assert.ok(u.planning_revision_data_only);return omitted;});
  const module=createCommandModule({aiCore:{...authorityFields,callCommandModel:f.callCommandModel}}),args={packet,mode:"QWEN_ONLY",planningDeliverable:true,deadlineAt:Date.now()+20000,maxTokensByModel:{deepseek4b:1024}};
  const after=await module.evaluate(args);assert.equal(after.state,"CANDIDATE_ONLY");assert.deepEqual(after.selected_candidate.unknowns,[unknown]);assert.equal(after.selected_candidate.disposition,"NEEDS_EVIDENCE");assert.equal(after.calls[0].error_code,"PERSONAL_PLANNING_DELIVERABLE_UNRESOLVED");assert.equal(after.quality_status,"NOT_VERIFIED");assert.equal(after.execution_authority,"NONE");assert.equal(after.calls[1].planning_unknown_retention.source_digest,contentHash(omitted));assert.equal(after.calls[1].planning_unknown_retention.composed_digest,contentHash(after.selected_candidate));assert.equal(after.calls[1].planning_unknown_retention.retained_unknown_count,1);
  const prior={...invalid,disposition:"NEEDS_EVIDENCE"},feedback={prior_deliverable:{candidate:prior},independent_reviews:[{verdict:"FAIL",claims:[{type:"INFERENCE",statement:"Deployment permission is still unverified.",evidence_refs:[source.evidence_id]}]}]};
  const legacy=await module.evaluate({...args,planningRevision:feedback});assert.equal(legacy.state,"CANDIDATE_ONLY");assert.deepEqual(legacy.selected_candidate.unknowns,[unknown]);assert.equal(legacy.selected_candidate.disposition,"NEEDS_EVIDENCE");assert.equal(legacy.quality_status,"NOT_VERIFIED");assert.equal(legacy.calls[0].planning_unknown_retention.retained_unknowns_digest,contentHash([unknown]));assert.equal(legacy.calls[0].output_digest,contentHash(legacy.selected_candidate));
  assert.equal(Object.keys(after.selected_candidate.sections).length,capability==="design"?8:9);assert.deepEqual(after.selected_candidate.sections,omitted.sections);assert.deepEqual(legacy.selected_candidate.sections,omitted.sections);
  assert.equal(f.posts.length,3);assert.deepEqual(f.errors,[]);
 });
 for(const withAcceptance of [false,true])test("actual DeepSeek "+capability+" WorkGraph retains unknown until exact bound source resolution and fresh independent review; explicitAcceptance="+withAcceptance,async t=>{
  const fields=PLANNING_DELIVERABLE_FIELDS[capability],field=fields.at(-1),unknown="Existing conversion behavior must be established from source.";
  const rawRequest=JSON.stringify({capability,task:"Preserve a.js numeric input conversion and define concrete interfaces, dependencies, exceptions and independent verification. No editing or tests."});
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"deepseek-material-unknown-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");
  fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});fs.writeFileSync(path.join(repo,"a.js"),sourceCode);
  const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
  const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
  const observedSource=p=>p.evidence.find(e=>{try{const x=JSON.parse(e.observation);return x.tool==="source.read"&&x.data?.content?.includes(literal)||x.payload?.kind==="initial_source"&&x.payload?.value?.content?.includes(literal);}catch{return false;}});
  const f=await transportFixture(t,(u,n)=>{
   const p=u.task,source=observedSource(p);assert.ok(source);assert.equal(p.instruction,rawRequest);
   if(n===1)return {disposition:"PLAN",capability,sections:sections(capability,"Initial"),evidence_refs:[source.evidence_id],unknowns:[unknown]};
   if(n===2){assert.equal(u.rejected_deliverable_data_only.unknowns[0],unknown);return {disposition:"PLAN",capability,sections:sections(capability,"Revised whole draft"),evidence_refs:[source.evidence_id],unknowns:[]};}
   assert.equal(n,3);assert.deepEqual(u.planning_revision_control.assigned_sections,[field]);
   const prior=u.planning_revision_data_only.prior_deliverable.candidate;assert.deepEqual(prior.unknowns,[unknown]);
   const claim=u.planning_revision_data_only.independent_reviews[0].claims.find(c=>c.statement.startsWith("SECTION "));
   if(withAcceptance)assert.ok(u.planning_revision_data_only.independent_reviews[0].claims.some(c=>c.statement.startsWith("ACCEPTANCE conversion:")));
   return {disposition:"PLAN",capability,sections:{[field]:"Resolved by actual numeric conversion source: "+literal},evidence_refs:[source.evidence_id],unknowns:[],resolved_unknowns:[{unknown,section:field,claim_digest:contentHash(claim),evidence_ref:source.evidence_id,quote:literal,reason:"Read the unchanged exact conversion statement, preserve original input verification requirement."}]};
  });
  let reads=0;const artifacts=[];
  const aiCore={...authorityFields,callCommandModel:f.callCommandModel,callRoleModel:async(role,model,opts)=>{
    if(role==="code_scout"){assert.equal(model,"mimo9b");reads++;if(reads===1)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"Actual original source"}]})};return {content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};}
    assert.equal(role,"local_reviewer");assert.equal(model,"qwen38");
    const p=JSON.parse(opts.user.split(/\n\nRUNTIME_[A-Z_]+=/)[0]),a=p.planning_deliverable,candidate=p.evidence.find(e=>e.evidence_id===a.deliverable_ref)?.payload?.value?.candidate;
    assert.ok(candidate);artifacts.push(candidate);
    const missing=candidate.unknowns.includes(unknown);
    const source=p.evidence.find(e=>e.payload?.kind==="initial_source"&&e.payload?.value?.content?.includes(literal));
    assert.ok(source);
    return {content:JSON.stringify({verdict:missing?"FAIL":"PASS",decision:missing?"BLOCKED":"DONE",claims:[...(missing?[field]:fields).map(k=>({type:"INFERENCE",statement:"SECTION "+k+": "+(missing?"Resolve the existing conversion prerequisite against the actual original.":"Exact observed conversion and proposed original constraint are included."),evidence_refs:[a.deliverable_ref,a.request_ref,source.evidence_id]})),...(withAcceptance?[{type:"INFERENCE",statement:"ACCEPTANCE conversion: "+(missing?"Original numeric conversion is unresolved until the section is corrected.":"Original numeric conversion is preserved and independently verified against exact source."),evidence_refs:[a.deliverable_ref,a.request_ref,source.evidence_id]}]:[])]})};
  }};
  const w=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(rt),sandboxVerification:{collect:async()=>assert.fail("No test execution authorized")}});
  const node=(task_id,kind,role,paths=[],depends_on=[])=>({task_id,kind,role,paths,depends_on,deliverable:task_id==="source"?"Inspect a.js":task_id,verification:"Actual source and exact boundary verification",acceptance_ids:["conversion"]});
  const graph=[node("source","research","code_scout",["a.js"]),node("design","design","researcher",[],["source"]),node("review","review","local_reviewer",[],["design"])];
  const plan={disposition:"PLAN",expected_decision:"Proposed source-grounded artifact",action_plan:["Read","Produce","Review"],model_selection:{roles:["code_scout","researcher","local_reviewer"],policy:"read-only",work_graph:graph,...(withAcceptance?{acceptance_catalog:[{acceptance_id:"conversion",requirement:"Preserve a.js numeric input conversion",verification:"Exact original source comparison"}]}:{})},tool_selection:"source",correction:"revise actual rejected sections",verification:"independent review",completion_criteria:"proposed artifact",evidence_refs:[],unknowns:[]};
  const input={repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:plan.model_selection.roles,commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
  const accepted=await w.startAnalysis(input,opts);
  let st;for(let i=0;i<1000;i++){st=w.status(accepted.run_id);if(["DONE","BLOCKED","FAILED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
  assert.deepEqual(f.errors,[]);assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.read_only_research));
  assert.equal(artifacts.length,2);assert.equal(artifacts[0].disposition,"NEEDS_EVIDENCE");assert.deepEqual(artifacts[0].unknowns,[unknown]);assert.equal(artifacts[1].disposition,"PLAN");assert.deepEqual(artifacts[1].unknowns,[]);
  for(const k of fields.filter(k=>k!==field))assert.equal(artifacts[0].sections[k],artifacts[1].sections[k]);
  const final=st.read_only_research;assert.equal(final.planning_completion.complete,true);assert.equal(final.planning_correction_history.length,1);assert.equal(final.patch_applied,false);assert.equal(f.posts.length,3);assert.equal(reads,2);
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
  const durableCalls=Object.entries(refs).filter(([key])=>key.startsWith("graph_command_")).flatMap(([,ref])=>authority.readDurableRecord(ref).payload.evaluation?.calls??[]);
  const retained=durableCalls.find(c=>c.planning_unknown_retention);
  assert.ok(retained);assert.deepEqual(retained.output.unknowns,[unknown]);assert.equal(retained.output.disposition,"NEEDS_EVIDENCE");assert.equal(retained.planning_unknown_retention.composed_digest,retained.output_digest);
  const resolution=durableCalls.find(c=>c.revision_resolutions?.length);assert.ok(resolution);assert.equal(resolution.revision_resolutions[0].unknown,unknown);assert.equal(resolution.revision_resolutions[0].quote,literal);assert.equal(resolution.revision_resolution_digest,contentHash(resolution.revision_resolutions));
  assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(f.posts.length,3);assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),sourceCode);
  if(withAcceptance){
   const artifact=await require("./fixtures/retained-graph-mcp.cjs").assertRetainedGraphMcp({workflow:w,authority,runId:accepted.run_id,root,runtimeRoot:rt,expectedComplete:true,expectedCapability:capability});
   assert.equal(artifact.payload.planning_deliverable.deliverable_ref,final.planning_deliverable.deliverable_ref);
   assert.equal(f.posts.length,3);assert.equal(reads,2);assert.equal(artifacts.length,2);
  }
 });
}

test("Scoped planning acceptance context rejects foreign, unanchored, unresolved or unassigned claims before model dispatch",async()=>{
 const capability="design",fields=PLANNING_DELIVERABLE_FIELDS[capability],source=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:{path:"a.js",content:sourceCode,sha256:"a".repeat(64),truncated:false}}),original="Preserve numeric input conversion.";
 const request=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"planning_original_requirement",value:{raw_request:original,repository_revision:"rev_fixture"}});
 const prior={disposition:"PLAN",capability,sections:sections(capability,"Initial"),evidence_refs:[source.evidence_id],unknowns:[]};
 const artifact=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"planning_deliverable_model_output",value:{candidate:prior,capability,request_ref:request.evidence_id,repository_revision:"rev_fixture",model:"deepseek4b"}});
 const packet=localTaskPacket({case_id:"mixed_acceptance_negative",instruction:JSON.stringify({capability,task:original}),context:"Exact original fixture",evidence:[source,request,artifact].map(r=>({evidence_id:r.evidence_id,observation:JSON.stringify(r)})),data_class:"LOCAL_ONLY"});
 const refs=[artifact.evidence_id,request.evidence_id,source.evidence_id],section={type:"INFERENCE",statement:"SECTION "+fields[0]+": Missing original condition",evidence_refs:refs},claim={type:"INFERENCE",statement:"ACCEPTANCE conversion: Original condition missing",evidence_refs:refs};
 const assigned=[{acceptance_id:"conversion",requirement:original,verification:"Compare actual source"}],feedback={prior_deliverable:{candidate:prior,deliverable_ref:artifact.evidence_id,request_ref:request.evidence_id},assigned_acceptance_requirements:assigned,independent_reviews:[{verdict:"FAIL",claims:[section,claim]}]};
 let posts=0;
 const module=createCommandModule({aiCore:{...authorityFields,callCommandModel:async()=>{posts++;throw Error("unexpected model call");}}});
 const evaluate=f=>module.evaluate({packet,mode:"QWEN_ONLY",planningDeliverable:true,planningRevision:f,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
 const withClaim=c=>({...feedback,independent_reviews:[{verdict:"FAIL",claims:[section,c]}]});
 for(const bad of [
  {...feedback,assigned_acceptance_requirements:undefined},
  {...feedback,assigned_acceptance_requirements:[{...assigned[0],requirement:"Foreign requirement"}]},
  withClaim({...claim,statement:"ACCEPTANCE foreign: Other condition"}),
  withClaim({...claim,evidence_refs:[artifact.evidence_id]}),
  withClaim({...claim,evidence_refs:[...refs,"foreign"]}),
  withClaim({...claim,type:"UNKNOWN"}),
  withClaim({...claim,statement:"Unstructured other claim"}),
  {...feedback,prior_deliverable:{...feedback.prior_deliverable,deliverable_ref:source.evidence_id}}
 ])await assert.rejects(evaluate(bad),/PERSONAL_PLANNING_REVISION_SCOPE_INVALID/);
 assert.equal(posts,0);
});
