"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createCommandModule,localTaskPacket,PLANNING_DELIVERABLE_FIELDS}=require("../command-module/index.js");
const {makeEvidenceRecord}=require("../control/evidence-registry.js");
const {makeToolResult}=require("../control/read-only-tool-runtime.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const sourceCode='export function parse(input) {\n  return Number(input);\n}\n';
const source=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:{path:"src/parser.js",content:sourceCode,sha256:"a".repeat(64),truncated:false}});
const tool=makeToolResult("source.read",{path:"src/parser.js",content:sourceCode,sha256:"a".repeat(64),truncated:false,offset_chars:0,next_offset_chars:null});
const external=makeEvidenceRecord("OFFICIAL_EXTERNAL",{title:"Observed primary contract",url:"https://example.invalid/source",authority:"REGISTERED_PUBLIC_KB",excerpt:"Input is converted to a number."});
const general=makeEvidenceRecord("OFFICIAL_EXTERNAL",{title:"Contextual source",source_ref:"general_1",authority:"GENERAL_WEB_AGREEMENT",excerpt:"Input is converted to a number.",source_assessment:{policy:"REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1",candidate_id:"general_1",result_hash:"a".repeat(64),request_id:"debugai_00000000-0000-0000-0000-000000000000"}},{sourceRef:"general_1"});
async function evaluate({capability,record,quote,modelTransport}){
 const fields=PLANNING_DELIVERABLE_FIELDS[capability],section=fields[0],unknown="Existing conversion contract unknown";
 const packet=localTaskPacket({case_id:"exact_observed_resolution",instruction:JSON.stringify({capability,task:"Design or plan exact input conversion"}),context:"Original scoped task",evidence:[{evidence_id:record.evidence_id,observation:JSON.stringify(record)}],data_class:"LOCAL_ONLY"});
 const prior={disposition:"NEEDS_EVIDENCE",capability,sections:Object.fromEntries(fields.map(k=>[k,"Prior retained "+k])),evidence_refs:[record.evidence_id],unknowns:[unknown]};
 const claim={statement:"SECTION "+section+": "+unknown,evidence_refs:[record.evidence_id]},feedback={prior_deliverable:{candidate:prior},independent_reviews:[{verdict:"FAIL",claims:[claim]}]};
 const output={disposition:"PLAN",capability,sections:{[section]:"Preserve actual numeric conversion contract"},evidence_refs:[record.evidence_id],unknowns:[],resolved_unknowns:[{unknown,section,claim_digest:contentHash(claim),evidence_ref:record.evidence_id,quote,reason:"Compare actual observed conversion with the original requirement"}]};
 const aiCore={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(model,opts)=>{assert.equal(model,"deepseek4b");if(modelTransport)return modelTransport(model,opts,output);return {content:JSON.stringify(output)};}};
 const out=await createCommandModule({aiCore}).evaluate({packet,mode:"QWEN_ONLY",planningDeliverable:true,planningRevision:feedback,deadlineAt:Date.now()+30000,maxTokensByModel:{deepseek4b:1024}});
 return {out,prior,section,fields};
}
for(const capability of ["design","planning"])test("DeepSeek "+capability+" unknown resolution accepts exact observed source only, not metadata",async()=>{
 const cases=[[source,"initial_source",false],[source,"src/parser.js",false],[source,"a".repeat(64),false],[source,"return Number(input);",true],[source,"{\n  return Number(input);",true],[source,"{\\n  return Number(input);",false],[source,"return Number(INPUT);",false],[tool,"source.read",false],[tool,"return Number(input);",true],[external,"REGISTERED_PUBLIC_KB",false],[external,"Input is converted to a number.",true],[general,"Input is converted to a number.",false]];
 for(const [record,quote,valid] of cases){
  const {out,prior,section,fields}=await evaluate({capability,record,quote});
  assert.equal(out.quality_status,"NOT_VERIFIED");
  if(valid){assert.equal(out.state,"CANDIDATE_ONLY",quote);assert.equal(out.selected_candidate.disposition,"PLAN");assert.deepEqual(out.selected_candidate.unknowns,[]);assert.equal(Object.keys(out.selected_candidate.sections).length,capability==="design"?8:9);for(const k of fields.filter(k=>k!==section))assert.equal(out.selected_candidate.sections[k],prior.sections[k]);}
  else{assert.equal(out.state,"BLOCKED",quote);assert.equal(out.calls[0].error_code,"PERSONAL_PLANNING_REVISION_RESOLUTION_INVALID",quote);}
 }
});
module.exports={evaluate,source,tool,external};
if(process.env.DEEPSEEK_DIRECT_GATE_FIXTURE==="1")test("DeepSeek actual Core HTTP direct role scopes preserve eight/nine sections and reject metadata quotes",async()=>{
 const {executeCommandModel}=require("../adapters/command-model-gate.js"),{PERSONAL_MODEL_IDS}=require("../roles.js"),{fetch,Agent}=require("undici");
 const transport=new Agent(),budget=[];
 const spec={origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.deepseek4b,runtime_context_tokens:16384,max_output_tokens:1024};
 const modelTransport=async(model,options)=>executeCommandModel({model,spec,options:{...options,dispatchBudget:event=>{budget.push(event);},aiCoreInference:{schema:"gace.ai-core.inference-support/v1",purpose:"planning_deliverable",budget_mode:"explicit",answer_reserve_tokens:256}},fetchImpl:fetch,apiKey:process.env.FACTORY_GATE_KEY,transport,timeoutMs:20000,externalQualification:false});
 try{
  for(const capability of ["design","planning"]){
   const good=await evaluate({capability,record:source,quote:"return Number(input);",modelTransport});
   assert.equal(good.out.state,"CANDIDATE_ONLY",JSON.stringify(good.out));assert.equal(good.out.selected_candidate.disposition,"PLAN");assert.equal(good.out.quality_status,"NOT_VERIFIED");assert.equal(Object.keys(good.out.selected_candidate.sections).length,capability==="design"?8:9);
   assert.equal(good.out.calls[0].model,"deepseek4b");assert.equal(good.out.calls[0].status,"CANDIDATE_VALID");
   const bad=await evaluate({capability,record:source,quote:"initial_source",modelTransport});
   assert.equal(bad.out.state,"BLOCKED");assert.equal(bad.out.calls[0].error_code,"PERSONAL_PLANNING_REVISION_RESOLUTION_INVALID");
  }
  assert.equal(budget.filter(e=>e.kind==="MODEL_REQUEST").length,4);assert.equal(budget.filter(e=>e.kind==="MODEL_USAGE").length,4);
 }finally{await transport.close();}
});
if(process.env.DEEPSEEK_PARENT_GATE_FIXTURE==="1")test("DeepSeek real direct Gate WorkGraph replans missing research then repairs scoped artifact after independent review",async t=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{randomUUID}=require("node:crypto");
 const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{createWorkflow}=require("../workflow.js");
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const {executeCommandModel}=require("../adapters/command-model-gate.js"),{PERSONAL_MODEL_IDS}=require("../roles.js"),{fetch,Agent}=require("undici");
 const cap=process.env.DEEPSEEK_PARENT_CAPABILITY||"design",fields=PLANNING_DELIVERABLE_FIELDS[cap],reviewField=fields.at(-1),rawRequest=JSON.stringify({capability:cap,task:"Preserve a.js numeric input conversion and define concrete interfaces, exceptions, reuse and verification."});
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"deepseek-parent-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});fs.writeFileSync(path.join(repo,"a.js"),sourceCode);
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});const transport=new Agent();t.after(async()=>{lock.close();await transport.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),calls=[];let reads=0,alternateReads=0,reviews=0;
 const spec={origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.deepseek4b,runtime_context_tokens:16384,max_output_tokens:1024};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),local_thinking_max_tokens:1024,commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async(model,options)=>{
  assert.equal(model,"deepseek4b");const p=JSON.parse(options.user);calls.push(p.task.case_id.startsWith("replan_")?"replan":p.planning_revision_control?"revision":"deliverable");
  return executeCommandModel({model,spec,options:{...options,aiCoreInference:{schema:"gace.ai-core.inference-support/v1",purpose:"planning_deliverable",budget_mode:"explicit",answer_reserve_tokens:256}},fetchImpl:fetch,apiKey:process.env.FACTORY_GATE_KEY,transport,timeoutMs:20000,externalQualification:false});
 },callRoleModel:async(role,model,opts)=>{
  if(role==="code_scout"){
   assert.equal(model,"mimo9b");reads++;const alternate=opts.user.includes("with alternate verified conversion inspection");
   if(reads===1||alternate&&alternateReads++===0)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"Inspect exact original source"}]})};
   return {content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:alternate?[]:["Need alternate source inspection for conditional conversion"]})};
  }
  assert.equal(role,"local_reviewer");assert.notEqual(model,"deepseek4b");reviews++;
  const p=JSON.parse(opts.user.split(/\n\nRUNTIME_[A-Z_]+=/)[0]),artifact=p.planning_deliverable;
  const actual=p.evidence.find(e=>e.evidence_id===artifact.deliverable_ref)?.payload?.value?.candidate;const first=reviews===1;assert.equal(actual.capability,cap);assert.equal(Object.keys(actual.sections).length,fields.length);
  if(first)assert.match(actual.sections[reviewField],/Initial/);else assert.match(actual.sections[reviewField],/Revised/);
  return {content:JSON.stringify({verdict:first?"FAIL":"PASS",decision:first?"BLOCKED":"DONE",claims:(first?[reviewField]:fields).map(k=>({type:"INFERENCE",statement:"SECTION "+k+": "+(first?"Missing concrete conditional verification.":"Actual requirement comparison includes concrete verification."),evidence_refs:[artifact.deliverable_ref,artifact.request_ref]}))})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(rt),sandboxVerification:{collect:async()=>assert.fail("planning-only route must not execute tests")}});
 const node=(task_id,kind,role,paths=[],depends_on=[])=>({task_id,kind,role,paths,depends_on,deliverable:task_id==="source"?"Inspect a.js":task_id,verification:"Actual source and exact boundary verification",acceptance_ids:["conversion"]});
 const graph=[node("source","research","code_scout",["a.js"]),node("design","design","researcher",[],["source"]),node("review","review","local_reviewer",[],["design"])];
 const plan={disposition:"PLAN",expected_decision:"Proposed source-grounded artifact",action_plan:["Read","Produce artifact","Independent review"],model_selection:{roles:["code_scout","researcher","local_reviewer"],policy:"read-only",work_graph:graph},tool_selection:"source",correction:"revise actual rejected sections",verification:"independent review",completion_criteria:"complete proposed artifact",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:plan.model_selection.roles,commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await workflow.startAnalysis(input,opts);
 let st;for(let i=0;i<1000;i++){st=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.read_only_research));const r=st.read_only_research;
 assert.deepEqual(calls,["replan","deliverable","revision"]);assert.equal(reviews,2);assert.equal(r.planning_completion.complete,true);assert.equal(r.patch_applied,false);assert.equal(r.mission_complete,true);
 assert.ok(r.graph_results.some(x=>x.task_id==="source_more"&&x.status==="RESULT"));assert.ok(!r.graph_results.some(x=>x.task_id==="source"));assert.equal(r.planning_correction_history.length,1);
 const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;assert.ok(refs.graph_plan_revision);assert.equal(Object.keys(refs).filter(k=>k.startsWith("graph_command_")).length,4);
 assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(calls.length,3);assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),sourceCode);
});
if(process.env.DEEPSEEK_CAUSAL_GATE_FIXTURE==="1")test("DeepSeek direct Gate causal hypotheses/refutation grounded in actual observed failure, rejects transplanted root cause",async()=>{
 const {executeCommandModel}=require("../adapters/command-model-gate.js"),{PERSONAL_MODEL_IDS}=require("../roles.js"),{fetch,Agent}=require("undici");
 const {parseAndValidateRoleOutput}=require("../control/role-output-validator.js"),{graphDiagnosisQualified,reviewableHypothesisStatement}=require("../control/work-graph-execution.js");
 const actual=require("node:child_process").execFileSync(process.execPath,["-e","const input='invalid'; const parse=x=>Number(x); process.stdout.write(JSON.stringify({input,returned:String(parse(input)),invoked:true}))"],{encoding:"utf8"});
 const failure=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"fixture_execution_observed",value:JSON.parse(actual)}),counter=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"fixture_direct_invocation",value:{transport_present:false,direct_invocation:true,output:JSON.parse(actual).returned}});
 const records=[source,failure,counter],ids=records.map(r=>r.evidence_id),transport=new Agent(),budget=[];
 const spec={origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.deepseek4b,runtime_context_tokens:16384,max_output_tokens:1024};
 try{
  for(const bad of [false,true]){
   const out=await executeCommandModel({model:"deepseek4b",spec,options:{system:"Diagnose only the actual observed conversion failure. Return concrete competing hypotheses, refutation and exact evidence IDs, not application or execution.",user:JSON.stringify({role:"diagnoser",source:source.evidence_id,failure:failure.evidence_id,counter:counter.evidence_id,evidence:records}),maxTokens:1024,deadlineAt:Date.now()+20000,dataClass:"LOCAL_ONLY",dispatchBudget:event=>{budget.push(event);},aiCoreInference:{schema:"gace.ai-core.inference-support/v1",purpose:"diagnoser",budget_mode:"explicit",answer_reserve_tokens:256}},fetchImpl:fetch,apiKey:process.env.FACTORY_GATE_KEY,transport,timeoutMs:20000,externalQualification:false});
   if(bad)assert.throws(()=>parseAndValidateRoleOutput("diagnoser",out.content,{availableEvidenceIds:ids,strictEvidenceRefs:true,roleSemantics:"enforce"}),/ROOT_CAUSE_SUPPORT_REQUIRED/);
   else{
    const value=parseAndValidateRoleOutput("diagnoser",out.content,{availableEvidenceIds:ids,strictEvidenceRefs:true,roleSemantics:"enforce"});
    assert.equal(value.hypotheses.length,2);assert.equal(value.hypotheses[1].status,"REJECTED");assert.deepEqual(value.hypotheses[1].counter_evidence_refs,[counter.evidence_id]);
    assert.equal(graphDiagnosisQualified({result:value,diagnosis_performed:true,failure_evidence_ids:[failure.evidence_id]}),true);
    assert.match(reviewableHypothesisStatement(value),/Number\(input\)/);
   }
  }
  assert.equal(budget.filter(e=>e.kind==="MODEL_REQUEST").length,2);assert.equal(budget.filter(e=>e.kind==="MODEL_USAGE").length,2);
 }finally{await transport.close();}
});
