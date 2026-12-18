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
test("graph response grammar preserves task fields and restricts only existing fixed kind/role pairs",()=>{
 const all=[...roles,"researcher"],schema=workGraphSchema(all),choices=schema.items.anyOf;
 for(const variant of choices)assert.deepEqual(variant.required,Object.keys(graph[0]));
 const permits=(kind,role)=>choices.some(v=>v.properties.kind.enum.includes(kind)&&v.properties.role.enum.includes(role));
 for(const kind of ["research","design","planning","diagnosis","candidate","verification","review","tool"]){
  for(const role of [...all,"tool"]){
   let valid=true;
   try{validateWorkGraph([task("single",kind,role)],all,"PLAN");}catch(e){assert.equal(e.code,"PERSONAL_WORK_TASK_ROLE_MISMATCH");valid=false;}
   assert.equal(permits(kind,role),valid,kind+":"+role);
  }
 }
 assert.ok(permits("verification","tool"));
});
test("personal planner grammar rejects an empty PLAN without forcing a semantic role or weakening advisory bounds",()=>{
 const {personalPlanResponseFormat,personalAdvisoryResponseFormat}=require("../command-module/index.js");
 const variants=personalPlanResponseFormat().schema.anyOf;
 const plan=variants.find(v=>v.properties.disposition.enum.includes("PLAN"));
 const blocked=variants.find(v=>v.properties.disposition.enum.includes("NEEDS_EVIDENCE"));
 assert.equal(plan.properties.model_selection.properties.work_graph.minItems,1);
 assert.equal(blocked.properties.model_selection.properties.work_graph.minItems,undefined);
 assert.throws(()=>validateWorkGraph([],roles,"PLAN"),{code:"PERSONAL_WORK_GRAPH_INVALID"});
 const advisory=personalAdvisoryResponseFormat().schema.properties.model_selection.properties.work_graph;
 assert.equal(advisory.maxItems,1);
 assert.ok(advisory.items.anyOf.every(v=>v.properties.depends_on.maxItems===0));
});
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

test("explicit planning derives read-only graph from semantic evidence requests",()=>{
 const {buildPlanningSelectionCandidate,supportsPlanningGraph}=require("../command-module/work-graph.js");
 const instruction=JSON.stringify({capability:"design",task:"Keep all original requirements"});
 const selection={disposition:"PLAN",research_requests:[{role:"code_scout",task:"Inspect actual interface",depends_on:[]},{role:"researcher",task:"Find versioned upstream authority",depends_on:[]},{role:"code_scout",task:"Check compatibility with upstream",depends_on:[0,1]}],unknowns:[]};
 const c=buildPlanningSelectionCandidate(selection,instruction),g=c.model_selection.work_graph;
 assert.equal(supportsPlanningGraph(c),true);assert.deepEqual(g.map(t=>t.kind),["research","research","research","design","review"]);assert.deepEqual(g[2].depends_on,["research_0","research_1"]);assert.deepEqual(g[3].depends_on,["research_0","research_1","research_2"]);assert.equal(g[3].deliverable,"Keep all original requirements");assert.deepEqual(g[4].depends_on,["deliverable"]);assert.deepEqual(c.evidence_refs,[]);
 assert.equal(supportsPlanningGraph(buildPlanningSelectionCandidate({...selection,research_requests:[]},instruction)),true);
 const blocked=buildPlanningSelectionCandidate({disposition:"NEEDS_EVIDENCE",research_requests:[],unknowns:["Unavailable private specification"]},instruction);assert.equal(supportsPlanningGraph(blocked),false);assert.deepEqual(blocked.model_selection.work_graph,[]);
 for(const invalid of [{...selection,unknowns:["missing"]},{...selection,research_requests:[{role:"patch_engineer",task:"edit",depends_on:[]}]},{...selection,research_requests:[{role:"code_scout",task:"inspect",depends_on:[0]}]},{...selection,research_requests:[{role:"code_scout",task:"",depends_on:[]}]}])assert.throws(()=>buildPlanningSelectionCandidate(invalid,instruction),{code:"PERSONAL_PLANNING_SELECTION_INVALID"});
});

test("planning selection validation identifies exact field without leaking model text",()=>{
 const {buildPlanningSelectionCandidate}=require("../command-module/work-graph.js");
 const instruction=JSON.stringify({capability:"design",task:"Original requirements"});
 const base={disposition:"PLAN",research_requests:[],unknowns:[]};
 for(const [selection,field,type] of [
  [{...base,secret_model_text:"private"},"selection","unexpected_field"],
  [{...base,unknowns:["missing"]},"unknowns","plan_has_unresolved_prerequisite"],
  [{...base,research_requests:[{role:"code_scout",task:"Inspect",depends_on:["0"]}]},"research_requests[0].depends_on","integer_indices_required"],
  [{...base,research_requests:[{role:"code_scout",task:"Inspect",depends_on:[0]}]},"research_requests[0].depends_on","earlier_indices_required"],
  [{...base,research_requests:[{role:"researcher",task:"Inspect"}]},"research_requests[0].depends_on","missing_field"]
 ])assert.throws(()=>buildPlanningSelectionCandidate(selection,instruction),e=>e.code==="PERSONAL_PLANNING_SELECTION_INVALID"&&e.validation_field===field&&e.validation_type===type&&!String(e.message).includes("private"));
});


test("executable evidence selection remains read-only work, not a fabricated completed design",()=>{
 const {buildPlanningSelectionCandidate,supportsPlanningGraph}=require("../command-module/work-graph.js");
 const instruction=JSON.stringify({capability:"design",task:"Design based on the actual interface"});
 const selection={disposition:"NEEDS_EVIDENCE",research_requests:[{role:"code_scout",task:"Inspect exact interface",depends_on:[]}],unknowns:["Actual interface contract"]};
 const candidate=buildPlanningSelectionCandidate(selection,instruction);
 assert.equal(supportsPlanningGraph(candidate),true);
 assert.equal(candidate.disposition,"PLAN");
 assert.deepEqual(candidate.evidence_refs,[]);
 assert.deepEqual(candidate.model_selection.work_graph.map(t=>t.kind),["research","design","review"]);
 for(const task of candidate.model_selection.work_graph.slice(1))assert.match(task.verification,/Actual interface contract/);
 assert.throws(()=>buildPlanningSelectionCandidate({...selection,disposition:"ABSTAIN"},instruction),{code:"PERSONAL_PLANNING_SELECTION_INVALID"});
 assert.throws(()=>buildPlanningSelectionCandidate({...selection,unknowns:[]},instruction),{code:"PERSONAL_PLANNING_SELECTION_INVALID"});
});

test("malformed model graph cannot crash or authorize read-only routing",()=>{
 const {permitsReadOnlyVerification,declaredCandidatePaths}=require("../command-module/work-graph.js");
 for(const malformed of [null,{},42,"research",[null],[{kind:"research"},null]]){
  const decision={model_selection:{work_graph:malformed}};
  assert.equal(permitsReadOnlyResearch(decision),false);
  assert.equal(permitsReadOnlyVerification(decision),false);
  assert.equal(declaredCandidatePaths(decision),null);
 }
 assert.equal(permitsReadOnlyResearch({model_selection:{roles:["code_scout"]}}),true);
 assert.equal(permitsReadOnlyVerification({model_selection:{roles:["local_reviewer"]}}),true);
});
test("unvalidated candidate paths cannot grant an escaped or malformed write scope",()=>{
 const {declaredCandidatePaths}=require("../command-module/work-graph.js");
 const decision=paths=>({model_selection:{work_graph:[{...graph[2],paths}]}});
 for(const paths of [null,["../outside"],["/absolute"],["src/../outside"],["src/ok","src/ok"],["src/ok",42]])
  assert.equal(declaredCandidatePaths(decision(paths)),null);
 assert.deepEqual(declaredCandidatePaths(decision(["src/valid.cjs"])),["src/valid.cjs"]);
});


test("malformed graph tasks cannot crash read-only or development admission",()=>{
 const {supportsReadOnlyGraph,supportsDevelopmentGraph}=require("../command-module/work-graph.js");
 const base={disposition:"PLAN",unknowns:[],model_selection:{roles:["code_scout"],work_graph:[]}};
 for(const malformed of [[null],[{kind:"research",role:"code_scout"},null],[42],["research"]]){
  const decision={...base,model_selection:{...base.model_selection,work_graph:malformed}};
  assert.equal(supportsReadOnlyGraph(decision),false);
  assert.equal(supportsDevelopmentGraph(decision),false);
 }
 const candidate={task_id:"patch",kind:"candidate",role:"patch_engineer",depends_on:[],paths:null,deliverable:"patch",verification:"test",acceptance_ids:["E01"]};
 assert.equal(supportsDevelopmentGraph({...base,model_selection:{roles:["patch_engineer"],work_graph:[candidate]}}),false);
});

function assertW3FanOut(input){
 const {buildPlanningSelectionCandidate,supportsPlanningGraph}=require("../command-module/work-graph.js");
 const saved=input.command_plan.candidate.model_selection.work_graph;
 const research_requests=saved.filter(t=>t.kind==="research").map(t=>({role:t.role,task:t.deliverable,depends_on:[]}));
 const rebuilt=buildPlanningSelectionCandidate({disposition:"PLAN",research_requests,unknowns:[]},input.raw_request);
 const research=rebuilt.model_selection.work_graph.filter(t=>t.kind==="research");
 assert.equal(research_requests.length,11);
 assert.equal(research.length,1);
 assert.equal(research[0].role,"code_scout");
 assert.equal(research[0].depends_on.length,0);
 assert.ok(research[0].paths.includes("server/control/read-only-tool-runtime.js"));
 assert.ok(research[0].paths.includes("server/repo-policy.js"));
 for(const r of research_requests)assert.ok(research[0].deliverable.includes(r.task));
 assert.equal(supportsPlanningGraph(rebuilt),true);
 assert.deepEqual(rebuilt.model_selection.work_graph.find(t=>t.task_id==="deliverable").depends_on,["research_0"]);
}
test("W3 fan-out regression: eleven distinct questions retain all requirements in one scope",()=>{
 // Portable regression for the observed failure shape, not a saved model-run receipt.
 const questions=["Inspect server/control/read-only-tool-runtime.js tool admission","Inspect server/repo-policy.js write scope","Trace source.read","Trace source.search","Trace symbol lookup","Inspect evidence identity","Inspect repository snapshot","Inspect authorization","Inspect continuation","Inspect failure reporting","Inspect independent review"];
 assertW3FanOut({raw_request:JSON.stringify({capability:"design",task:"Answer all eleven questions"}),command_plan:{candidate:{model_selection:{work_graph:questions.map(deliverable=>({kind:"research",role:"code_scout",deliverable}))}}}});
});
// Optional real-record replay on the owning Host. CI must not assume a
// private Host path exists; the synthetic regression above always executes.
if(process.env.LORD_W3_SAVED_MANIFEST)test("saved W3 original durable planner fan-out replay",()=>{
 const fs=require("node:fs");
 const {decodeEnvelope}=require("../../orchestrator/durable-primitives.js");
 assertW3FanOut(decodeEnvelope(fs.readFileSync(process.env.LORD_W3_SAVED_MANIFEST)).payload);
});

test("new planning graph reuses exactly identical evidence requests and remaps every dependent edge",()=>{
 const {buildPlanningSelectionCandidate,supportsPlanningGraph}=require("../command-module/work-graph.js");
 const task="Inspect exact current source",instruction=JSON.stringify({capability:"design",task:"All requirements remain"});
 const selection={disposition:"PLAN",unknowns:[],research_requests:[
 {role:"code_scout",task,depends_on:[]},{role:"code_scout",task,depends_on:[]},
 {role:"researcher",task,depends_on:[]},{role:"code_scout",task:"Compare all findings",depends_on:[0,1,2]},
 {role:"code_scout",task,depends_on:[0]}]};
 const result=buildPlanningSelectionCandidate(selection,instruction),g=result.model_selection.work_graph;
 assert.equal(supportsPlanningGraph(result),true);
 assert.deepEqual(g.map(t=>t.task_id),["research_0","research_2","research_3","research_4","deliverable","independent_review"]);
 assert.deepEqual(g[2].depends_on,["research_0","research_2"]);assert.deepEqual(g[3].depends_on,["research_0"]);
 assert.deepEqual(g[4].depends_on,["research_0","research_2","research_3","research_4"]);
 assert.equal(g[4].deliverable,"All requirements remain");
});


test("the original request acceptance catalog rejects unknown or omitted work IDs and retains verbatim requirement excerpts",()=>{
 const {validateAcceptanceCatalog,assignedAcceptanceRequirements}=require("../command-module/work-graph.js");const {validateCandidate,personalPlanResponseFormat}=require("../command-module/index.js");
 const instruction="Inspect the API. Preserve compatibility. Do not apply changes.";
 const g=[{...graph[0],acceptance_ids:["API","COMPAT"]},{...graph[4],depends_on:["read"],acceptance_ids:["API","COMPAT","NO_APPLY"]}];
 const catalog=[{acceptance_id:"API",requirement:"Inspect the API.",verification:"Read original implementation"},{acceptance_id:"COMPAT",requirement:"Preserve compatibility.",verification:"Compare interface"},{acceptance_id:"NO_APPLY",requirement:"Do not apply changes.",verification:"No mutation"}];
 assert.deepEqual(validateAcceptanceCatalog(catalog,g,instruction,"PLAN"),catalog);
 assert.throws(()=>validateAcceptanceCatalog(catalog.slice(0,2),g,instruction,"PLAN"),e=>e.validation_type==="unknown_acceptance_id");
 assert.throws(()=>validateAcceptanceCatalog([...catalog,{acceptance_id:"EXTRA",requirement:"Inspect the API.",verification:"extra"}],g,instruction,"PLAN"),e=>e.validation_type==="unassigned_requirement");
 assert.throws(()=>validateAcceptanceCatalog([{...catalog[0],requirement:"invented requirement"},...catalog.slice(1)],g,instruction,"PLAN"),e=>e.validation_type==="invalid_or_unbound_requirement");
 const plan={disposition:"PLAN",expected_decision:"inspect",action_plan:["inspect","review"],model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:g,acceptance_catalog:catalog},tool_selection:"read",correction:"none",verification:"review",completion_criteria:instruction,evidence_refs:[],unknowns:[]};
 assert.deepEqual(validateCandidate(JSON.stringify(plan),{evidence:[],instruction},{personal:true}),plan);
 assert.deepEqual(assignedAcceptanceRequirements(plan,g[0]),catalog.slice(0,2));
 assert.ok(personalPlanResponseFormat().schema.anyOf.every(v=>v.properties.model_selection.required.includes("acceptance_catalog")));
});

test("replan replaces only unqualified research with new work while retaining the original candidate and acceptance scope",()=>{
  const {validateDevelopmentGraphRevision}=require("../command-module/work-graph.js");
  const make=work_graph=>({disposition:"PLAN",unknowns:[],model_selection:{roles:["code_scout","patch_engineer","local_reviewer"],work_graph}});
  const prior=make([task("read","research","code_scout"),task("patch","candidate","patch_engineer",["read"]),task("test","verification","tool",["patch"]),task("review","review","local_reviewer",["test"])]);
  const revisedRead={...task("read_more","research","code_scout"),deliverable:"inspect missing caller using the existing source contract"};
  const revised=make([revisedRead,{...prior.model_selection.work_graph[1],depends_on:["read_more"]},...prior.model_selection.work_graph.slice(2)]);
  const args={previous:prior,next:revised,request:"original",boundIds:["read"],retirableIds:["read"]};
  assert.equal(validateDevelopmentGraphRevision(args),true);
  assert.equal(validateDevelopmentGraphRevision({...args,boundIds:["read","patch"]}),false);
  assert.equal(validateDevelopmentGraphRevision({...args,boundIds:["read","patch"],fieldOnlyIds:["patch"]}),true);
  const steered=structuredClone(revised);steered.model_selection.work_graph[1].deliverable="change original scope";
  assert.equal(validateDevelopmentGraphRevision({...args,next:steered,boundIds:["read","patch"],fieldOnlyIds:["patch"]}),false);
  assert.equal(validateDevelopmentGraphRevision({...args,reservedIds:["read_more"]}),false);
  const changed=structuredClone(revised);changed.model_selection.work_graph[1].paths=["other.cjs"];
  assert.equal(validateDevelopmentGraphRevision({...args,next:changed}),false);
  const repeated=structuredClone(revised);repeated.model_selection.work_graph[0].deliverable="research";
  assert.equal(validateDevelopmentGraphRevision({...args,next:repeated}),false);
});

test("compound diagnosis is routed through reviewed prerequisite while simple Debug keeps its established lane",()=>{
  const {supportsDevelopmentGraph,supportsDevelopmentPlanning,developmentAcceptanceCoverage,developmentDiagnosisReviewTarget}=require("../command-module/work-graph.js");
  const nodes=[task("read","research","code_scout"),task("cause","diagnosis","diagnoser",["read"]),task("cause_review","review","local_reviewer",["cause"]),task("design","design","researcher",["cause_review"]),task("design_review","review","local_reviewer",["design"]),task("patch","candidate","patch_engineer",["design_review"]),task("test","verification","tool",["patch"]),task("review","review","local_reviewer",["test"])];
  const plan={disposition:"PLAN",unknowns:[],model_selection:{roles:[...roles,"researcher"],work_graph:nodes}};
  assert.equal(supportsDevelopmentGraph(plan),true);assert.equal(supportsDevelopmentPlanning(plan),true);assert.equal(developmentAcceptanceCoverage(nodes).complete,true);
  assert.equal(developmentDiagnosisReviewTarget(nodes,nodes[2]),"cause");
  const unreviewed=structuredClone(plan);unreviewed.model_selection.work_graph[3].depends_on=["cause"];
  assert.equal(supportsDevelopmentGraph(unreviewed),false);
  assert.equal(supportsDevelopmentGraph({...plan,model_selection:{roles,work_graph:graph}}),false);
});

 test("read-only replan uses the same revision contract without granting build authority",()=>{
  const {validateDevelopmentGraphRevision}=require("../command-module/work-graph.js");
  const task=(task_id,kind,role,paths,depends_on=[])=>({task_id,kind,role,paths,depends_on,deliverable:task_id,verification:"source evidence",acceptance_ids:["source"]});
  const old=[task("read","research","code_scout",["a.js"]),task("review","review","local_reviewer",[],["read"])];
  const replacement=[task("read_more","research","code_scout",["a.js"]),task("review","review","local_reviewer",[],["read_more"])];
  const catalog=[{acceptance_id:"source",requirement:"read a.js",verification:"inspect source"}];
  const plan=graph=>({disposition:"PLAN",unknowns:[],model_selection:{roles:["code_scout","local_reviewer"],work_graph:graph,acceptance_catalog:catalog}});
  const args={previous:plan(old),next:plan(replacement),request:"read a.js",boundIds:["read"],retirableIds:["read"]};
  assert.equal(validateDevelopmentGraphRevision(args),true);
  const build=structuredClone(args.next);build.model_selection.work_graph[0].kind="candidate";build.model_selection.work_graph[0].role="patch_engineer";build.model_selection.roles[0]="patch_engineer";assert.equal(validateDevelopmentGraphRevision({...args,next:build}),false);
 });

for(const capability of ["design","planning"])test("standalone "+capability+" replan preserves original artifact and review",()=>{
 const {buildPlanningSelectionCandidate,validateDevelopmentGraphRevision}=require("../command-module/work-graph.js");
 const request=JSON.stringify({capability,task:"Preserve all original requirements"});
 const previous=buildPlanningSelectionCandidate({disposition:"PLAN",unknowns:[],research_requests:[{role:"code_scout",task:"Inspect interface",depends_on:[]}]},request);
 const next=structuredClone(previous);
 const graph=next.model_selection.work_graph;
 graph[0].task_id="research_new";graph[0].deliverable="Inspect exact callers and exported interface";
 for(const t of graph)t.depends_on=t.depends_on.map(id=>id==="research_0"?"research_new":id);
 const args={previous,next,request,boundIds:["research_0"],retirableIds:["research_0"]};
 assert.equal(validateDevelopmentGraphRevision(args),true);
 const changed=structuredClone(next);changed.model_selection.work_graph.find(t=>t.kind==="design").deliverable="Reduce original requirements";
 assert.equal(validateDevelopmentGraphRevision({...args,next:changed}),false);
 const write=structuredClone(next);write.model_selection.work_graph[0].kind="candidate";write.model_selection.work_graph[0].role="patch_engineer";
 assert.equal(validateDevelopmentGraphRevision({...args,next:write}),false);
});


test("explicit scoped development paths remain in the machine-owned candidate boundary",()=>{
 const {effectiveCandidatePaths}=require("../command-module/work-graph.js");
 const raw=JSON.stringify({task:"Create the CLI and its repository test",paths:["scripts/cli.cjs","server/tests/cli.test.cjs"]});
 assert.deepEqual(effectiveCandidatePaths(["scripts/cli.cjs"],raw),["scripts/cli.cjs","server/tests/cli.test.cjs"]);
 assert.deepEqual(effectiveCandidatePaths(["src/helper.cjs"],"plain request"),["src/helper.cjs"]);
});
