"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validateWorkGraph,workGraphSchema,permitsReadOnlyResearch}=require("../command-module/work-graph.js");
const roles=["code_scout","diagnoser","patch_engineer","local_reviewer"];
const task=(task_id,kind,role,depends_on=[])=>({task_id,kind,role,depends_on,paths:["src/index.cjs"],deliverable:kind,verification:"inspect evidence",acceptance_ids:["A1"]});
const graph=[task("read","research","code_scout"),task("cause","diagnosis","diagnoser",["read"]),task("patch","candidate","patch_engineer",["cause"]),task("test","verification","tool",["patch"]),task("review","review","local_reviewer",["test"])];
test("candidate and isolated test remain distinct from application permission",()=>{assert.deepEqual(validateWorkGraph(graph,roles,"PLAN"),graph);assert.equal(permitsReadOnlyResearch({model_selection:{work_graph:graph}}),false);});
test("read-only and historical plans retain routing",()=>{assert.equal(permitsReadOnlyResearch({model_selection:{work_graph:[graph[0]]}}),true);assert.equal(permitsReadOnlyResearch({model_selection:{roles:["code_scout"]}}),true);});
test("reject missing role, unknown dependency, cycle and escaped path",()=>{assert.throws(()=>validateWorkGraph(graph,["code_scout"],"PLAN"),{code:"PERSONAL_WORK_TASK_INVALID"});assert.throws(()=>validateWorkGraph([{...graph[0],depends_on:["missing"]}],roles,"PLAN"),{code:"PERSONAL_WORK_DEPENDENCY_UNKNOWN"});assert.throws(()=>validateWorkGraph([{...graph[0],depends_on:["cause"]},graph[1]],roles,"PLAN"),{code:"PERSONAL_WORK_DEPENDENCY_CYCLE"});assert.throws(()=>validateWorkGraph([{...graph[0],paths:["../outside"]}],roles,"PLAN"),{code:"PERSONAL_WORK_TASK_INVALID"});});
test("candidate requires patch engineer; real tool verification is not read-only research",()=>{assert.throws(()=>validateWorkGraph([task("bad","candidate","code_scout")],roles,"PLAN"),{code:"PERSONAL_WORK_TASK_ROLE_MISMATCH"});assert.equal(permitsReadOnlyResearch({model_selection:{work_graph:[task("test","verification","tool")]}}),false);});
test("schema exposes every graph field and deterministic tool role",()=>{const schema=workGraphSchema(roles);assert.deepEqual(schema.items.required,Object.keys(graph[0]));assert.ok(schema.items.properties.role.enum.includes("tool"));});
test("existing durable candidate validation and routing keep graph and candidate role",()=>{
  const {validateCandidate,resolveDiagnosisRoles,selectResearchRoles}=require("../command-module/index.js");
  const p={disposition:"PLAN",expected_decision:"diagnose and verify correction, do not apply",action_plan:["inspect","reproduce","candidate","test"],model_selection:{roles,policy:"local",work_graph:graph},tool_selection:"isolated test",correction:"candidate only",verification:"actual tests",completion_criteria:"A1",evidence_refs:[],unknowns:[]};
  assert.deepEqual(validateCandidate(JSON.stringify(p),{evidence:[]},{personal:true}),p);
  assert.equal(selectResearchRoles(p,{executionProfile:"PERSONAL_DEVELOPMENT"}),null);
  assert.ok(resolveDiagnosisRoles(p).includes("patch_engineer"));
  const research={...p,model_selection:{roles:["code_scout"],policy:"local",work_graph:[graph[0]]}};
  assert.deepEqual(selectResearchRoles(research,{executionProfile:"PERSONAL_DEVELOPMENT"}),["code_scout"]);
  assert.throws(()=>validateCandidate(JSON.stringify(p),{evidence:[]}),{code:"COMMAND_MODEL_SELECTION_INVALID"});
});

test("existing standalone test verification accepts tool execution but never routes candidate or review-only work to tests",()=>{
  const {selectResearchRoles}=require("../command-module/index.js");
  const plan=work_graph=>({disposition:"PLAN",unknowns:[],model_selection:{roles:["local_reviewer"],work_graph}});
  const opts={executionProfile:"PERSONAL_DEVELOPMENT"};
  const verification=task("test","verification","tool");
  const review=task("review","review","local_reviewer",["test"]);
  assert.deepEqual(selectResearchRoles(plan([verification,review]),opts),["local_reviewer"]);
  assert.equal(selectResearchRoles(plan([review]),opts),null);
  assert.equal(selectResearchRoles(plan([verification,{...graph[2]}]),opts),null);
  assert.equal(selectResearchRoles(plan([graph[0],verification]),opts),null);
});

test("candidate paths constrain write proposals without inventing scope for legacy or unresolved plans",()=>{
  const {declaredCandidatePaths}=require("../command-module/work-graph.js");
  const decision=work_graph=>({model_selection:{work_graph}});
  assert.deepEqual(declaredCandidatePaths(decision([graph[0],{...graph[2],paths:["src/core.cjs"]}])),["src/core.cjs"]);
  assert.equal(declaredCandidatePaths(decision([{...graph[2],paths:[]}])),null);
  assert.equal(declaredCandidatePaths({model_selection:{roles}}),null);
  assert.equal(declaredCandidatePaths(decision([graph[0]])),null);
});
