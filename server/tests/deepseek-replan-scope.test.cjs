"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {validateDevelopmentGraphRevision}=require("../command-module/work-graph.js");
const task=(task_id,kind,role,depends_on=[],acceptance_ids=["A","B"])=>({task_id,kind,role,depends_on,acceptance_ids,paths:kind==="candidate"?["b.js"]:[],deliverable:task_id,verification:"actual evidence for "+task_id});
const plan=graph=>({disposition:"PLAN",unknowns:[],model_selection:{roles:[...new Set(graph.map(t=>t.role).filter(r=>r!=="tool"))],work_graph:graph}});
const old=plan([task("source","research","code_scout"),task("external","research","researcher",["source"]),task("design","design","researcher",["external"]),task("design_review","review","local_reviewer",["design"]),task("planning","planning","researcher",["design_review"]),task("plan_review","review","local_reviewer",["planning"]),task("candidate","candidate","patch_engineer",["plan_review"]),task("check","verification","tool",["candidate"]),task("review","review","local_reviewer",["check"])]);
function revised(){const next=structuredClone(old),g=next.model_selection.work_graph;g[1]={...g[1],task_id:"external_more",deliverable:"Inspect exact versioned source"};g[2].depends_on=["external_more"];return next;}
const check=next=>validateDevelopmentGraphRevision({previous:old,next,request:"original",boundIds:["source","external"],retirableIds:["external"]});
test("DeepSeek replan retains every untouched design/plan/candidate/test/review assignment and real dependency",()=>{
 assert.equal(check(revised()),true);
 for(const id of ["design","planning","candidate","check","review"]){
  const next=revised();next.model_selection.work_graph.find(t=>t.task_id===id).verification="No actual evidence needed";
  assert.equal(check(next),false,id);
 }
 const expanded=revised();expanded.model_selection.work_graph.push(task("new_check","verification","tool",["candidate"]));expanded.model_selection.work_graph.find(t=>t.task_id==="review").depends_on.push("new_check");
 assert.equal(check(expanded),false,"research replan cannot admit a new verification effect");
 const detach=revised();detach.model_selection.work_graph.find(t=>t.task_id==="design").depends_on=["source"];
 assert.equal(check(detach),false,"replacement must precede dependent design");
 const forget=revised();forget.model_selection.work_graph.find(t=>t.task_id==="external_more").depends_on=[];
 assert.equal(check(forget),false,"old accepted source prerequisite must remain");
});
test("DeepSeek research split may satisfy all original conditions but cannot discard one acceptance ID",()=>{
 const incomplete=revised();incomplete.model_selection.work_graph[1].acceptance_ids=["A"];
 assert.equal(check(incomplete),false);
 const split=structuredClone(incomplete),g=split.model_selection.work_graph;
 g.splice(2,0,{...g[1],task_id:"version_more",deliverable:"Check the exact compatible version",acceptance_ids:["B"]});
 g.find(t=>t.task_id==="design").depends_on=["external_more","version_more"];
 assert.equal(check(split),true);
 const repeated=structuredClone(split);repeated.model_selection.work_graph.find(t=>t.task_id==="external_more").deliverable="external";
 assert.equal(check(repeated),false,"splitting acceptance IDs is not itself a different acquisition");
 g.find(t=>t.task_id==="design").depends_on=["external_more"];
 assert.equal(check(split),false,"both replacement branches must be used");
});
test("real existing durable Workflow rejects a scope-changing research replan before review and preserves original receipt",async t=>{
 const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{createWorkflow}=require("../workflow.js");
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const {RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"deepseek-replan-gate-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");fs.writeFileSync(path.join(repo,"b.js"),"module.exports=7;\n");fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const calls=[];
 const graph=[{...task("a","research","code_scout",[],["source"]),paths:["a.js"]},{...task("b","research","code_scout",[],["source"]),paths:["b.js"]},task("review","review","local_reviewer",["a","b"],["source"])];
 const initial={disposition:"PLAN",expected_decision:"Read two modules",action_plan:["Inspect independently","Review both"],model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph,acceptance_catalog:[{acceptance_id:"source",requirement:"Read a.js and b.js",verification:"Read and independently assess both original sources"}]},tool_selection:"source.read",correction:"none",verification:"evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async(model,opts)=>{
  assert.equal(model,"deepseek4b");const p=JSON.parse(opts.user).task;assert.ok(p.case_id.startsWith("replan_"));calls.push("replan");
  const next=structuredClone(initial),g=next.model_selection.work_graph;g[0]={...g[0],task_id:"a_more",deliverable:"Inspect exact a.js export for the missing condition"};g[2].depends_on=["a_more","b"];g[2].verification="Weaken original independent review";
  return {content:JSON.stringify(next)};
 },callRoleModel:async(role,model,opts)=>{
  const p=JSON.parse(opts.user),task=p.assigned_task;calls.push(task.task_id);
  if(role==="code_scout")return {content:JSON.stringify({relevant_files:task.paths,call_path:[],contract_mismatch:null,excluded_files:[],unknowns:task.task_id==="a"?["Missing exact source condition"]:[]})};
  const evidence=p.evidence.filter(e=>["research_original_requirement","research_deliverable_model_output"].includes(e.payload?.kind));
  return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"ACCEPTANCE source: Both requested module source paths were inspected and the returned findings match the original task.",evidence_refs:[...evidence.map(e=>e.evidence_id),...p.evidence.filter(e=>e.payload?.kind==="initial_source").map(e=>e.evidence_id)]}]})};
 }};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const input={repo,rawRequest:"Read a.js and b.js and review evidence; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"};
 const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:initial,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis(input,opts);
 for(let i=0;i<400;i++){const status=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(status.durable.job_status)&&!status.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const status=w.status(accepted.run_id),manifest=authority.loadDurable(accepted.run_id).manifest;
 assert.equal(status.durable.job_status,"BLOCKED",JSON.stringify(status.durable));
 assert.ok(calls.includes("replan"));assert.equal(calls.filter(x=>x==="b").length,1);
 assert.ok(!calls.includes("a_more"));assert.ok(!calls.includes("review"));
 assert.ok(!manifest.workflow_input_refs.graph_plan_revision);
 assert.equal(Object.keys(manifest.workflow_input_refs).filter(k=>k.startsWith("graph_task_")).length,2);
 assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
 assert.equal(fs.readFileSync(path.join(repo,"b.js"),"utf8"),"module.exports=7;\n");
});
