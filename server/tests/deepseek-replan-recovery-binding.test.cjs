"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {makeWorkflowData,contentHash}=require("../../orchestrator/durable-contracts.js");
const {makeDurableWorkflowStage,loadEffectiveGraphRevision,effectiveGraphView}=require("../control/durable-workflow-stage.js");
const {projectGraphState}=require("../control/run-observation-provider.js");
const {workflowInputPath}=require("../control/durable-workflow-input.js");
const {validateDevelopmentGraphRevision}=require("../command-module/work-graph.js");
const runId="replan_history",revision="rev_exact",request="Read a.js and b.js; independently review original behavior.";
const task=(id,kind,role,depends=[],paths=[])=>({task_id:id,kind,role,depends_on:depends,paths,deliverable:"Inspect exact "+id+" condition",verification:"Actual evidence for "+id,acceptance_ids:["original_request"]});
const old=[task("a","research","code_scout",[],["a.js"]),task("b","research","code_scout",[],["b.js"]),task("review","review","local_reviewer",["a","b"])];
const plan=graph=>({disposition:"PLAN",unknowns:[],model_selection:{roles:["code_scout","local_reviewer"],work_graph:graph}});
const original=plan(old),next=plan([task("a_more","research","code_scout",[],["a.js"]),old[1],{...old[2],depends_on:["a_more","b"]}]),second=plan([next.model_selection.work_graph[0],task("b_more","research","code_scout",[],["b.js"]),{...old[2],depends_on:["a_more","b_more"]}]);
function setup(){
 const input=makeWorkflowData({run_id:runId,kind:"INPUT_MANIFEST",payload:{raw_request:request,command_plan:{graph_execution:"READ_ONLY_V1",candidate:original}},refs:{purpose:"analysis-resume/v1"}}),inputRef=workflowInputPath(runId,input.workflow_data_id);
 const records=new Map([[inputRef,input]]),put=(key,payload)=>{const s=makeDurableWorkflowStage({runId,key,payload});records.set(s.path,s.record);return s;};
 const spent=t=>put("graph_task_"+contentHash(t.task_id).slice(0,32),{status:"RESULT",observation:{result:{unknowns:["Unmet "+t.task_id+" source condition"]}}});
 const a=spent(old[0]),b=spent(old[1]),retiredA={task:old[0],ref:a.path},retiredB={task:old[1],ref:b.path};
 const revisionStage=(candidate,ordinal,prior,retired,context_refs)=>put("graph_plan_revision",{input_digest:input.payload_digest,repository_revision:revision,ordinal,prior_plan_ref:prior,candidate,retired,context_refs});
 const first=revisionStage(next,1,null,[retiredA],{a_more:[a.path]});
 const last=revisionStage(second,2,first.path,[retiredA,retiredB],{a_more:[a.path],b_more:[b.path]});
 const authority={readDurableRecord:ref=>{assert.ok(records.has(ref));return records.get(ref);}},manifest=ref=>({workflow_input_refs:{analysis_input:inputRef,graph_plan_revision:ref},snapshot_refs:{repository_snapshot_id:revision}});
 return {input,authority,manifest,records,first,last,retiredA,retiredB,revisionStage,put};
}
const read=(f,stage)=>loadEffectiveGraphRevision({authority:f.authority,runId,inputRecord:f.input,manifest:f.manifest(stage.path)});
test("saved actual valid two-stage condition-change replan remains the same execution and observation graph",()=>{
 const f=setup(),before=JSON.stringify([...f.records]);
 assert.equal(validateDevelopmentGraphRevision({previous:original,next,request,retirableIds:["a"]}),true);
 assert.equal(validateDevelopmentGraphRevision({previous:next,next:second,request,retirableIds:["b"],reservedIds:["a"]}),true);
 assert.deepEqual(read(f,f.last).payload.candidate,second);
 const view=effectiveGraphView({authority:f.authority,runId,inputRecord:f.input,manifest:f.manifest(f.last.path)});
 assert.deepEqual(view.plan.candidate,second);
 const observed=projectGraphState({runId,authority:f.authority,manifest:f.manifest(f.last.path)});
 assert.deepEqual(observed.tasks.map(t=>t.task_id),["a_more","b_more","review"]);
 assert.equal(JSON.stringify([...f.records]),before);
});
test("previous immutable revision cannot replace original independent review condition on recovery",()=>{
 const f=setup(),bad=structuredClone(next);bad.model_selection.work_graph.at(-1).verification="No actual review required";
 const oldStage=f.revisionStage(bad,1,null,[f.retiredA],{a_more:[f.retiredA.ref]});
 const later=structuredClone(second);later.model_selection.work_graph.at(-1).verification="No actual review required";
 const top=f.revisionStage(later,2,oldStage.path,[f.retiredA,f.retiredB],{a_more:[f.retiredA.ref],b_more:[f.retiredB.ref]});
 const before=JSON.stringify([...f.records]);
 assert.throws(()=>read(f,top),/GRAPH_PLAN_REVISION_BINDING_MISMATCH/);
 assert.throws(()=>projectGraphState({runId,authority:f.authority,manifest:f.manifest(top.path)}),/GRAPH_PLAN_REVISION_BINDING_MISMATCH/);
 assert.equal(JSON.stringify([...f.records]),before);
});
test("dropped history, wrong ordinal, same-task substitution and unbound source cannot become recovered plan",()=>{
 const f=setup();
 for(const stage of [
  f.revisionStage(second,2,null,[f.retiredA,f.retiredB],{}),
  f.revisionStage(second,3,f.first.path,[f.retiredA,f.retiredB],{}),
  f.revisionStage(second,2,f.first.path,[f.retiredB],{}),
  f.revisionStage(second,2,f.first.path,[f.retiredA,{...f.retiredB,task:{...f.retiredB.task,verification:"changed"}}],{}),
  f.revisionStage(second,2,f.first.path,[f.retiredA,f.retiredB],{b_more:["unbound"]})
 ])assert.throws(()=>read(f,stage),/GRAPH_PLAN_REVISION_BINDING_MISMATCH/);
});
test("positive settled research cannot be relabeled an unmet condition just to replace it",()=>{
 const f=setup(),successful=f.put("graph_task_"+contentHash("a").slice(0,32),{status:"RESULT",observation:{result:{unknowns:[]}}});
 const stage=f.revisionStage(next,1,null,[{task:old[0],ref:successful.path}],{a_more:[successful.path]});
 assert.throws(()=>read(f,stage),/GRAPH_PLAN_REVISION_BINDING_MISMATCH/);
});
