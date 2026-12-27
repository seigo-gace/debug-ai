"use strict";
// A plan contract only: the existing Workflow remains the execution owner.
const KINDS=Object.freeze(["research","design","planning","diagnosis","candidate","verification","review","tool"]);
const FIELDS=["task_id","kind","role","depends_on","paths","deliverable","verification","acceptance_ids"];
// Shared syntactic contract: preserve the existing semantic choice of kind,
// but do not emit role combinations that the admitted graph rejects.
const FIXED_KIND_ROLES=Object.freeze({planning:"researcher",candidate:"patch_engineer",diagnosis:"diagnoser",review:"local_reviewer"});
const id=v=>typeof v==="string"&&/^[A-Za-z0-9_-]+$/.test(v);
const nonempty=v=>typeof v==="string"&&Boolean(v.trim());
const uniqueStrings=(v,check=nonempty)=>Array.isArray(v)&&v.every(check)&&new Set(v).size===v.length;
const safePath=v=>nonempty(v)&&!v.startsWith("/")&&!v.includes("\\")&&!v.includes("\0")&&!v.split("/").some(p=>p===".."||p==="."||p==="");
function fail(code,validation_field=null,validation_type=null){throw Object.assign(new Error(code),{code,...(validation_field?{validation_field,validation_type}:{})});}
function validateWorkGraph(graph,roles,disposition){
  const field="model_selection.work_graph";
  if(!Array.isArray(graph)||(disposition==="PLAN"&&!graph.length))fail("PERSONAL_WORK_GRAPH_INVALID",field,"array_or_nonempty_plan_required");
  const byId=new Map();
  for(const [i,t] of graph.entries()){
    const node=field+"["+i+"]",bad=(name,why,code="PERSONAL_WORK_TASK_INVALID")=>fail(code,node+(name?"."+name:""),why);
    if(!t||typeof t!=="object"||Array.isArray(t)||Object.keys(t).sort().join("|")!==[...FIELDS].sort().join("|"))bad(null,"exact_task_fields_required");
    if(!id(t.task_id))bad("task_id","invalid_identifier");
    if(byId.has(t.task_id))bad("task_id","duplicate_identifier");
    if(!KINDS.includes(t.kind))bad("kind","invalid_kind");
    if(!(roles.includes(t.role)||t.role==="tool"))bad("role","unselected_role");
    if(!uniqueStrings(t.depends_on,id))bad("depends_on","unique_dependency_ids_required");
    if(!uniqueStrings(t.paths,safePath))bad("paths","unique_safe_relative_paths_required");
    if(!nonempty(t.deliverable))bad("deliverable","nonempty_string_required");
    if(!nonempty(t.verification))bad("verification","nonempty_string_required");
    if(!uniqueStrings(t.acceptance_ids,id)||!t.acceptance_ids.length)bad("acceptance_ids","nonempty_unique_ids_required");
    if(Object.hasOwn(FIXED_KIND_ROLES,t.kind)&&t.role!==FIXED_KIND_ROLES[t.kind])bad("role","kind_role_mismatch","PERSONAL_WORK_TASK_ROLE_MISMATCH");
    byId.set(t.task_id,t);
  }
  const ready=[];const counts=new Map();const dependents=new Map();
  for(const [i,t] of graph.entries()){counts.set(t.task_id,t.depends_on.length);if(!t.depends_on.length)ready.push(t.task_id);for(const dep of t.depends_on){if(!byId.has(dep))fail("PERSONAL_WORK_DEPENDENCY_UNKNOWN",field+"["+i+"].depends_on","unknown_dependency");if(!dependents.has(dep))dependents.set(dep,[]);dependents.get(dep).push(t.task_id);}}
  let visited=0;while(ready.length){const current=ready.pop();visited++;for(const next of dependents.get(current)||[]){const count=counts.get(next)-1;counts.set(next,count);if(count===0)ready.push(next);}}
  if(visited!==graph.length)fail("PERSONAL_WORK_DEPENDENCY_CYCLE",field,"dependency_cycle");
  return graph;
}
function workGraphSchema(roleIds,{maxItems,maxDependencies}={}){
  const str={type:"string"},strings={type:"array",items:str},allowed=[...roleIds,"tool"];
  const task=(kinds,roles)=>({type:"object",properties:{task_id:str,kind:{type:"string",enum:kinds},role:{type:"string",enum:roles},depends_on:{...strings,...(maxDependencies===undefined?{}:{maxItems:maxDependencies})},paths:strings,deliverable:str,verification:str,acceptance_ids:strings},required:[...FIELDS],additionalProperties:false});
  const choices=[task(KINDS.filter(kind=>!Object.hasOwn(FIXED_KIND_ROLES,kind)),allowed),
    ...Object.entries(FIXED_KIND_ROLES).filter(([,role])=>allowed.includes(role)).map(([kind,role])=>task([kind],[role]))];
  return {type:"array",items:{anyOf:choices},...(maxItems===undefined?{}:{maxItems})};
}
// Model-selected requirement IDs refer to exact original request excerpts.
// Structural coverage is not proof that the semantic decomposition is complete.
function validateAcceptanceCatalog(catalog,graph,instruction,disposition){
  const field="model_selection.acceptance_catalog";
  if(!Array.isArray(catalog)||typeof instruction!=="string")fail("PERSONAL_WORK_GRAPH_ACCEPTANCE_CATALOG_INVALID",field,"catalog_or_request_invalid");
  const byId=new Map();
  for(const row of catalog){
    if(!row||typeof row!=="object"||Array.isArray(row)||Object.keys(row).sort().join("|")!=="acceptance_id|requirement|verification"||!id(row.acceptance_id)||byId.has(row.acceptance_id)||!nonempty(row.requirement)||!instruction.includes(row.requirement)||!nonempty(row.verification))
      fail("PERSONAL_WORK_GRAPH_ACCEPTANCE_CATALOG_INVALID",field,"invalid_or_unbound_requirement");
    byId.set(row.acceptance_id,row);
  }
  if(disposition!=="PLAN")return catalog;
  if(!catalog.length)fail("PERSONAL_WORK_GRAPH_ACCEPTANCE_CATALOG_INVALID",field,"nonempty_catalog_required");
  const assigned=new Set(graph.flatMap(t=>t.acceptance_ids));
  if([...assigned].some(id=>!byId.has(id)))fail("PERSONAL_WORK_GRAPH_ACCEPTANCE_CATALOG_INVALID",field,"unknown_acceptance_id");
  if(catalog.some(row=>!assigned.has(row.acceptance_id)))fail("PERSONAL_WORK_GRAPH_ACCEPTANCE_CATALOG_INVALID",field,"unassigned_requirement");
  return catalog;
}
// Explicit auxiliary owner selection, never a Work task/evidence verdict or
// a planner-provided budget. Only the existing graph owner may dispatch it.
const REASONING_PHASES=Object.freeze(["independent_cove","self_check","revision","model_local_continuation"]);
function graphReasoningSelection(candidate){
  const sel=candidate?.model_selection,selected=sel?.reasoning_phases;
  if(selected===undefined)return [];
  const invalid=()=>fail("PERSONAL_GRAPH_REASONING_SELECTION_INVALID","model_selection.reasoning_phases","invalid_or_unbound_phase");
  if(candidate?.disposition!=="PLAN"||!Array.isArray(selected)||!selected.length||selected.length>2||
     !Array.isArray(sel.work_graph)||!Array.isArray(sel.acceptance_catalog))invalid();
  const {executionModelForRole}=require("../roles.js");
  for(const step of selected){
    if(!step||typeof step!=="object"||Array.isArray(step)||Object.keys(step).sort().join("|")!=="acceptance_id|phase|task_id"||
       !id(step.task_id)||!id(step.acceptance_id)||!REASONING_PHASES.includes(step.phase))invalid();
    const task=sel.work_graph.find(t=>t.task_id===step.task_id),row=sel.acceptance_catalog.find(r=>r.acceptance_id===step.acceptance_id);
    if(!task||!row||!["research","diagnosis"].includes(task.kind)||!["code_scout","causal_scout","researcher","diagnoser"].includes(task.role)||
       !task.acceptance_ids?.includes(step.acceptance_id)||!sel.roles?.includes(task.role))invalid();
    if((sel.role_models?.find(r=>r.role===task.role)?.model??executionModelForRole(task.role,"PERSONAL_DEVELOPMENT"))!=="mimo9b")invalid();
  }
  if(selected.length===1&&selected[0].phase==="revision"||selected.length===2&&
     (selected[0].phase!=="self_check"||selected[1].phase!=="revision"||
      selected[0].task_id!==selected[1].task_id||selected[0].acceptance_id!==selected[1].acceptance_id))invalid();
  return selected;
}
function graphReasoningSelectionSchema(){const str={type:"string"};return {type:"array",minItems:1,maxItems:2,items:{type:"object",properties:{task_id:str,acceptance_id:str,phase:{type:"string",enum:[...REASONING_PHASES]}},required:["task_id","acceptance_id","phase"],additionalProperties:false}};}
function acceptanceCatalogSchema(){
  const str={type:"string"};return {type:"array",items:{type:"object",properties:{acceptance_id:str,requirement:str,verification:str},required:["acceptance_id","requirement","verification"],additionalProperties:false}};
}
function assignedAcceptanceRequirements(candidate,task){
  const catalog=candidate?.model_selection?.acceptance_catalog;
  return Array.isArray(catalog)?catalog.filter(row=>task.acceptance_ids.includes(row.acceptance_id)):null;
}
// Historical plans did not have a graph. Keep their replay contract unchanged.
function permitsReadOnlyResearch(decision){
  const graph=decision?.model_selection?.work_graph;
  return graph===undefined||(Array.isArray(graph)&&graph.every(t=>t&&typeof t==="object"&&(t.kind==="research"||t.kind==="review"||t.kind==="verification"&&t.role==="local_reviewer")));
}
// Existing standalone verification executes the deterministic suite and a local review.
function permitsReadOnlyVerification(decision){
  const graph=decision?.model_selection?.work_graph;
  return graph===undefined||(Array.isArray(graph)&&graph.some(t=>t&&t.kind==="verification")&&graph.every(t=>t&&typeof t==="object"&&(t.kind==="verification"&&["tool","local_reviewer"].includes(t.role)||t.kind==="review"&&t.role==="local_reviewer")));
}
// A fully specified candidate scope constrains writes, but is never source evidence.
function declaredCandidatePaths(decision){
  const graph=decision?.model_selection?.work_graph;
  if(graph!==undefined&&!Array.isArray(graph))return null;
  const tasks=graph?.filter(t=>t&&typeof t==="object"&&t.kind==="candidate")||[];
  return tasks.length&&tasks.every(t=>uniqueStrings(t.paths,safePath)&&t.paths.length)?[...new Set(tasks.flatMap(t=>t.paths))]:null;
}
// The first graph adapter handles pure investigation and review. Never admit
// candidate, test or design tasks to this adapter merely to avoid PLAN_ONLY.
function supportsReadOnlyGraph(decision){
  const graph=decision?.model_selection?.work_graph;
  return decision?.disposition==="PLAN"&&Array.isArray(decision.unknowns)&&!decision.unknowns.length&&Array.isArray(graph)&&graph.length>0&&
    graph.every(t=>t&&typeof t==="object"&&!Array.isArray(t)&&(t.kind==="research"&&["code_scout","causal_scout","researcher"].includes(t.role)||t.kind==="review"&&t.role==="local_reviewer"&&Array.isArray(t.depends_on)&&t.depends_on.length>0))&&graph.some(t=>t.kind==="research")&&Array.isArray(decision.model_selection.roles)&&decision.model_selection.roles.every(role=>graph.some(t=>t.role===role));
}
// Initial general development adapter: one isolated candidate on the pinned
// snapshot, deterministic verification and independent review. The existing
// fault-diagnosis route remains responsible for requests containing diagnosis.
function supportsDevelopmentGraph(decision){
  const graph=decision?.model_selection?.work_graph,roles=decision?.model_selection?.roles;
  if(decision?.disposition!=="PLAN"||!Array.isArray(decision.unknowns)||decision.unknowns.length||!Array.isArray(graph)||!Array.isArray(roles))return false;
  try{validateWorkGraph(graph,roles,"PLAN");}catch{return false;}
  const diagnoses=graph.filter(t=>t.kind==="diagnosis"),compound=graph.some(t=>["design","planning"].includes(t.kind));
  // The established direct Debug lane remains the owner of simple repairs.
  // An explicitly requested compound diagnosis uses the same graph owner.
  if(diagnoses.length&&(!compound||diagnoses.length!==1))return false;
  if(!graph.every(t=>t.kind==="research"&&["code_scout","researcher",...(diagnoses.length?["causal_scout"]:[])].includes(t.role)||["design","planning"].includes(t.kind)&&t.role==="researcher"||t.kind==="diagnosis"&&t.role==="diagnoser"||t.kind==="candidate"&&t.role==="patch_engineer"&&t.paths.length>0||t.kind==="verification"&&t.role==="tool"||t.kind==="review"&&t.role==="local_reviewer"))return false;
  if(!roles.every(role=>graph.some(t=>t.role===role)))return false;
  const candidates=graph.filter(t=>t.kind==="candidate"),checks=graph.filter(t=>t.kind==="verification"),reviews=graph.filter(t=>t.kind==="review");
  if(candidates.length!==1||!checks.length||!reviews.length)return false;
  const candidate=candidates[0],byId=new Map(graph.map(t=>[t.task_id,t]));
  const ancestors=task=>{const found=new Set();function visit(id){if(found.has(id))return;found.add(id);for(const d of byId.get(id)?.depends_on||[])visit(d);}for(const id of task.depends_on)visit(id);return found;};
  const finalReviews=reviews.filter(t=>checks.some(c=>ancestors(t).has(c.task_id)));
  return checks.every(t=>ancestors(t).has(candidate.task_id))&&reviews.every(t=>finalReviews.includes(t)||developmentPlanningReviewTarget(graph,t)!==null||developmentDiagnosisReviewTarget(graph,t)!==null)&&checks.every(c=>finalReviews.some(t=>ancestors(t).has(c.task_id)))&&
    diagnoses.every(d=>{const qualifiedReviews=reviews.filter(r=>developmentDiagnosisReviewTarget(graph,r)===d.task_id);return ancestors(candidate).has(d.task_id)&&graph.filter(t=>ancestors(t).has(d.task_id)&&!qualifiedReviews.includes(t)).every(t=>qualifiedReviews.some(r=>ancestors(t).has(r.task_id)));});

}
// Planning artifacts remain on the existing durable graph. A pre-build
// reviewer is not a candidate verifier and cannot confer apply authority.
function developmentPlanningReviewTarget(graph,task){
  if(task?.kind!=="review")return null;
  const byId=new Map(graph.map(t=>[t.task_id,t])),seen=new Set();
  const visit=id=>{if(seen.has(id))return;seen.add(id);for(const d of byId.get(id)?.depends_on||[])visit(d);};
  for(const d of task.depends_on)visit(d);
  if([...seen].some(id=>["candidate","verification"].includes(byId.get(id)?.kind)))return null;
  const targets=task.depends_on.map(id=>byId.get(id)).filter(t=>["design","planning"].includes(t?.kind));
  return targets.length===1?targets[0].task_id:null;
}
function developmentDiagnosisReviewTarget(graph,task){
  if(task?.kind!=="review")return null;
  const byId=new Map(graph.map(t=>[t.task_id,t])),seen=new Set();
  const visit=id=>{if(seen.has(id))return;seen.add(id);for(const d of byId.get(id)?.depends_on||[])visit(d);};
  for(const d of task.depends_on)visit(d);
  if([...seen].some(id=>["candidate","verification"].includes(byId.get(id)?.kind)))return null;
  const direct=task.depends_on.map(id=>byId.get(id)),targets=direct.filter(t=>t?.kind==="diagnosis");
  return targets.length===1&&!direct.some(t=>["design","planning"].includes(t?.kind))?targets[0].task_id:null;
}
// New compound selections must link every requested artifact and its review
// to the candidate. Keep the historical graph admission readable for old
// receipts; the execution owner still requires actual reviewed artifacts.
function supportsDevelopmentPlanning(decision){
  if(!supportsDevelopmentGraph(decision))return false;
  const graph=decision.model_selection.work_graph,byId=new Map(graph.map(t=>[t.task_id,t]));
  const artifacts=graph.filter(t=>["design","planning"].includes(t.kind)),candidate=graph.find(t=>t.kind==="candidate");
  const ancestors=t=>{const seen=new Set();function visit(id){if(seen.has(id))return;seen.add(id);for(const d of byId.get(id).depends_on)visit(d);}for(const d of t.depends_on)visit(d);return seen;};
  const buildDeps=ancestors(candidate);
  const reviewFor=a=>graph.filter(t=>developmentPlanningReviewTarget(graph,t)===a.task_id);
  return artifacts.every(a=>buildDeps.has(a.task_id)&&reviewFor(a).some(r=>buildDeps.has(r.task_id)))&&
    artifacts.filter(t=>t.kind==="planning").every(p=>artifacts.filter(t=>t.kind==="design").every(d=>reviewFor(d).some(r=>ancestors(p).has(r.task_id))));
}
// Mechanical linkage of the already declared acceptance IDs. This checks
// coverage of planned verification/review obligations, not their semantic truth.
function developmentAcceptanceCoverage(graph){
  const byId=new Map(graph.map(t=>[t.task_id,t]));
  const ancestors=t=>{const seen=new Set();function visit(id){if(seen.has(id))return;seen.add(id);for(const p of byId.get(id)?.depends_on||[])visit(p);}for(const id of t.depends_on)visit(id);return seen;};
  const reviews=graph.filter(t=>t.kind==="review"),checks=graph.filter(t=>t.kind==="verification");
  const missing=[];
  for(const task of graph.filter(t=>["candidate","verification","design","planning","diagnosis"].includes(t.kind))){
    for(const acceptance_id of task.acceptance_ids||[]){
      const matching=t=>(t.acceptance_ids||[]).includes(acceptance_id)&&ancestors(t).has(task.task_id);
      if(task.kind==="candidate"&&!checks.some(matching))missing.push({task_id:task.task_id,acceptance_id,required:"verification"});
      const eligible=task.kind==="diagnosis"?reviews.filter(t=>developmentDiagnosisReviewTarget(graph,t)===task.task_id):task.kind==="design"||task.kind==="planning"?reviews.filter(t=>developmentPlanningReviewTarget(graph,t)===task.task_id):reviews.filter(t=>developmentPlanningReviewTarget(graph,t)===null&&developmentDiagnosisReviewTarget(graph,t)===null);
      if(!eligible.some(matching))missing.push({task_id:task.task_id,acceptance_id,required:"review"});
    }
  }
  return {complete:missing.length===0,missing};
}
function developmentPlanningReady(graph,ancestors){
  const artifacts=graph.filter(t=>["design","planning"].includes(t.kind)&&ancestors.has(t.task_id));
  return artifacts.every(a=>{
    const artifact=ancestors.get(a.task_id)?.result;
    return artifact?.capability===a.kind&&typeof artifact.deliverable_ref==="string"&&graph.some(r=>{
      const receipt=ancestors.get(r.task_id);
      return developmentPlanningReviewTarget(graph,r)===a.task_id&&receipt?.planning_review_target===a.task_id&&
        receipt.planning_deliverable_ref===artifact.deliverable_ref&&receipt.planning_completion?.complete===true;
    });
  });
}
// A semantic replan uses the same existing graph contract. Preserve bound
// effects, original write scope, artifact obligations, and every acceptance ID.
function validateDevelopmentGraphRevision({previous,next,request,boundIds=[],fieldOnlyIds=[],retirableIds=[],reservedIds=[]}={}){
  const same=(a,b)=>require("../../orchestrator/durable-contracts.js").contentHash(a)===require("../../orchestrator/durable-contracts.js").contentHash(b);
  const development=supportsDevelopmentGraph(previous),planning=!development&&supportsPlanningGraph(previous),readOnly=!development&&!planning&&supportsReadOnlyGraph(previous);
  if(development?(!supportsDevelopmentGraph(next)||!developmentAcceptanceCoverage(next.model_selection.work_graph).complete||!supportsDevelopmentPlanning(next)):planning?!supportsPlanningGraph(next):(!readOnly||!supportsReadOnlyGraph(next)||supportsPlanningGraph(next)))return false;
  if(readOnly){try{validateWorkGraph(previous.model_selection.work_graph,previous.model_selection.roles,"PLAN");validateWorkGraph(next.model_selection.work_graph,next.model_selection.roles,"PLAN");}catch{return false;}}
  const before=previous.model_selection,after=next.model_selection,old=before.work_graph,graph=after.work_graph;
  if(planning&&old.filter(t=>t.kind!=="research").some(t=>!graph.some(n=>same({...t,depends_on:[]},{...n,depends_on:[]}))))return false;
  const byId=new Map(graph.map(t=>[t.task_id,t])),oldById=new Map(old.map(t=>[t.task_id,t])),retirable=new Set(retirableIds),reserved=new Set(reservedIds);
  if(!same(before.role_models??[],after.role_models??[])||!same(before.delivery_intent??null,after.delivery_intent??null))return false;
  try{
    const phases=graphReasoningSelection(previous),nextPhases=graphReasoningSelection(next);
    if(!same(phases,nextPhases)||phases.some(row=>retirable.has(row.task_id)||!byId.has(row.task_id)||!same(oldById.get(row.task_id),byId.get(row.task_id))))return false;
  }catch{return false;}
  const candidate=tasks=>tasks.find(t=>t.kind==="candidate");
  if(development&&!same([...candidate(old).paths].sort(),[...candidate(graph).paths].sort()))return false;
  const oldCatalog=before.acceptance_catalog,newCatalog=after.acceptance_catalog;
  if(oldCatalog&&!newCatalog)return false;
  if(newCatalog){
    try{validateAcceptanceCatalog(newCatalog,graph,request,"PLAN");}catch{return false;}
    if(oldCatalog?.some(row=>!newCatalog.some(n=>same(n,row)))||newCatalog.some(row=>!graph.some(t=>t.kind==="review"&&t.acceptance_ids.includes(row.acceptance_id))))return false;
  }
  const coverage=new Set(graph.flatMap(t=>t.acceptance_ids));
  if(old.some(t=>t.acceptance_ids.some(id=>!coverage.has(id))))return false;
  // A same ID cannot silently change an already admitted input or be reused
  // after an earlier attempt was retired. A correction uses a new work ID.

  const fieldOnly=new Set(fieldOnlyIds);
  if(fieldOnlyIds.some(id=>!boundIds.includes(id)||retirable.has(id)))return false;
  for(const id of boundIds){
    if(retirable.has(id))continue;
    const a=oldById.get(id),b=byId.get(id);if(!a||!b)return false;
    if(fieldOnly.has(id)){
      // An authorized clarification can move to the same unstarted task
      // after dependency revision, never to changed scope or an already
      // executed work item. The owner atomically rebinds its receipt.
      if(!same({...a,depends_on:[]},{...b,depends_on:[]})||a.depends_on.some(dep=>!retirable.has(dep)&&!b.depends_on.includes(dep)))return false;
    }else if(!same(a,b)||(!same(assignedAcceptanceRequirements(previous,a),assignedAcceptanceRequirements(next,b))&&!(a.kind==="research"&&!oldCatalog)))return false;
  }
  if(graph.some(t=>reserved.has(t.task_id)||retirable.has(t.task_id)))return false;
  if(!retirableIds.length||retirableIds.some(id=>oldById.get(id)?.kind!=="research"))return false;
  // Only explicitly retired research is replaceable. Untouched assignments
  // keep their original meaning, even when they have not started yet.
  const workMeaning=t=>({kind:t.kind,role:t.role,paths:t.paths,deliverable:t.deliverable,verification:t.verification,acceptance_ids:t.acceptance_ids});
  const retained=old.filter(t=>!retirable.has(t.task_id));
  if(retained.some(t=>!byId.has(t.task_id)||!same(workMeaning(t),workMeaning(byId.get(t.task_id)))))return false;
  if(graph.some(t=>!oldById.has(t.task_id)&&t.kind!=="research"))return false;
  const ancestors=(task,index)=>{
    const seen=new Set(),visit=id=>{if(seen.has(id))return;seen.add(id);for(const p of index.get(id).depends_on)visit(p);};
    for(const id of task.depends_on)visit(id);return seen;
  };
  const beforeDeps=new Map(old.map(t=>[t.task_id,ancestors(t,oldById)]));
  const afterDeps=new Map(graph.map(t=>[t.task_id,ancestors(t,byId)]));
  // Preserve prerequisite reachability, not incidental edge order. A failed
  // research task can be split into several distinct read-only replacements.
  const acquisitionMeaning=t=>({kind:t.kind,role:t.role,paths:t.paths,deliverable:t.deliverable,verification:t.verification});
  const replacements=new Map(retirableIds.map(id=>{
    const t=oldById.get(id);
    const prior=[...beforeDeps.get(id)].filter(p=>!retirable.has(p));
    return [id,graph.filter(n=>n.kind==="research"&&!oldById.has(n.task_id)&&
      n.acceptance_ids.some(a=>t.acceptance_ids.includes(a))&&!same(acquisitionMeaning(n),acquisitionMeaning(t))&&
      prior.every(p=>afterDeps.get(n.task_id).has(p)))];
  }));
  const covers=(id,allowed)=>{
    const candidates=replacements.get(id).filter(n=>!allowed||allowed.has(n.task_id));
    return oldById.get(id).acceptance_ids.every(a=>candidates.some(n=>n.acceptance_ids.includes(a)));
  };
  if(retirableIds.some(id=>!covers(id)))return false;
  // An acceptance ID elsewhere in the graph is not replacement evidence.
  // Every downstream consumer still requires every original condition along
  // its dependency chain, and each replacement retains accepted prerequisites.
  for(const t of retained){
    const nextDeps=afterDeps.get(t.task_id);
    if([...beforeDeps.get(t.task_id)].some(id=>retirable.has(id)?!covers(id,nextDeps):!nextDeps.has(id)))return false;
  }
  return true;
}
// Consultation is an advisory subgraph of the already admitted task. It
// cannot introduce a write, test, reviewer approval, model override or role.
function consultationResearchGraph(candidate,allowedRoles,availableEvidenceIds){
  if(candidate?.disposition!=="PLAN"||candidate.unknowns?.length!==0||!Array.isArray(candidate.evidence_refs)||!candidate.evidence_refs.length||candidate.evidence_refs.some(id=>!availableEvidenceIds.includes(id)))return null;
  const selection=candidate.model_selection,roles=selection?.roles,graph=selection?.work_graph;
  if(!Array.isArray(roles)||!roles.length||new Set(roles).size!==roles.length||roles.some(role=>!["code_scout","causal_scout","researcher"].includes(role)||!allowedRoles.includes(role))||selection.role_models?.length)return null;
  try{validateWorkGraph(graph,roles,"PLAN");}catch{return null;}
  if(!graph.every(t=>t.kind==="research"&&roles.includes(t.role))||!roles.every(r=>graph.some(t=>t.role===r)))return null;
  return graph;
}
function planningCapability(instruction){
  let v;try{v=JSON.parse(instruction);}catch{return null;}
  return v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join("|")==="capability|task"&&["design","planning"].includes(v.capability)&&typeof v.task==="string"&&v.task.trim()?v.capability:null;
}
function supportsPlanningGraph(decision){
  const graph=decision?.model_selection?.work_graph,roles=decision?.model_selection?.roles;
  if(decision?.disposition!=="PLAN"||!Array.isArray(decision.unknowns)||decision.unknowns.length||!Array.isArray(graph)||!Array.isArray(roles))return false;
  try{validateWorkGraph(graph,roles,"PLAN");}catch{return false;}
  if(!graph.every(t=>t.kind==="research"&&["code_scout","researcher"].includes(t.role)||t.kind==="design"&&t.role==="researcher"||t.kind==="review"&&t.role==="local_reviewer"))return false;
  if(!roles.every(r=>graph.some(t=>t.role===r)))return false;
  const design=graph.filter(t=>t.kind==="design"),reviews=graph.filter(t=>t.kind==="review"),research=graph.filter(t=>t.kind==="research");
  if(design.length!==1||!reviews.length)return false;
  const byId=new Map(graph.map(t=>[t.task_id,t]));
  const ancestors=t=>{const found=new Set();function visit(id){if(found.has(id))return;found.add(id);for(const x of byId.get(id).depends_on)visit(x);}for(const id of t.depends_on)visit(id);return found;};
  return research.every(t=>ancestors(design[0]).has(t.task_id))&&reviews.every(t=>ancestors(t).has(design[0].task_id))&&research.every(t=>!graph.some(x=>x.kind!=="research"&&ancestors(t).has(x.task_id)));
}
// The model decides evidence acquisition; the established read-only execution
// contract owns IDs, dependencies, synthesis and independent review.
const PLANNING_RESEARCH_ROLES=["code_scout","researcher"];
function planningSelectionResponseFormat(){
  const str={type:"string"};
  return {type:"json_object",schema:{type:"object",properties:{
    disposition:{type:"string",enum:["PLAN","NEEDS_EVIDENCE","ABSTAIN"]},
    research_requests:{type:"array",items:{type:"object",properties:{role:{type:"string",enum:PLANNING_RESEARCH_ROLES},task:str,depends_on:{type:"array",items:{type:"integer"}}},required:["role","task","depends_on"],additionalProperties:false}},
    unknowns:{type:"array",items:str}
  },required:["disposition","research_requests","unknowns"],additionalProperties:false}};
}
function planningSelectionError(field,type){
  // Only validator-owned field paths and categories; never echo model data.
  return Object.assign(Error("PERSONAL_PLANNING_SELECTION_INVALID"),{code:"PERSONAL_PLANNING_SELECTION_INVALID",validation_field:field,validation_type:type});
}
function selectionShape(value,fields,field){
  if(!value||typeof value!=="object"||Array.isArray(value))throw planningSelectionError(field,"object_required");
  for(const key of fields)if(!Object.hasOwn(value,key))throw planningSelectionError(field==="selection"?key:field+"."+key,"missing_field");
  if(Object.keys(value).length!==fields.length)throw planningSelectionError(field,"unexpected_field");
}
function extractPlanningTaskPaths(text){
  const paths=[],seen=new Set();
  const add=rel=>{
    if(!safePath(rel)||seen.has(rel))return;
    seen.add(rel);paths.push(rel);
  };
  for(const m of String(text||"").matchAll(/`([^`]+)`/g))add(String(m[1]).trim().replace(/\\/g,"/"));
  for(const m of String(text||"").matchAll(/[A-Za-z0-9_./-]+\.(?:[cm]?[jt]sx?|py|go|rs|java|rb|php|ya?ml|json|md|cjs|mjs)\b/g))add(m[0]);
  return paths.slice(0,32);
}
// Research requests with the same role and dependencies compete for the same
// physical model slot. Combine their questions and paths into one task;
// every original question is kept verbatim.
function mergePlanningResearchByScope(research){
  const sorted=[...research].sort((a,b)=>{const ai=Number(a.task_id.split("_")[1]??0),bi=Number(b.task_id.split("_")[1]??0);return ai-bi||a.task_id.localeCompare(b.task_id);});
  const groups=new Map();
  for(const t of sorted){
    const key=JSON.stringify([t.role,[...t.depends_on].sort()]);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(t);
  }
  const remap=new Map(),merged=[];
  for(const tasks of groups.values()){
    const primary=tasks[0];
    for(const t of tasks)remap.set(t.task_id,primary.task_id);
    if(tasks.length===1){merged.push({...primary,paths:[...new Set([...primary.paths,...extractPlanningTaskPaths(primary.deliverable)])]});continue;}
    merged.push({...primary,deliverable:tasks.map(t=>t.deliverable).join("\n\n"),paths:[...new Set(tasks.flatMap(t=>[...t.paths,...extractPlanningTaskPaths(t.deliverable)]))]});
  }
  const remapDeps=(task,deps)=>[...new Set(deps.map(id=>remap.get(id)||id).filter(id=>id&&id!==task.task_id))];
  for(const t of merged)t.depends_on=remapDeps(t,t.depends_on);
  return {research:merged,remap};
}
function buildPlanningSelectionCandidate(selection,instruction){
  const capability=planningCapability(instruction);
  if(!capability)throw planningSelectionError("instruction","invalid_capability");
  selectionShape(selection,["disposition","research_requests","unknowns"],"selection");
  if(!["PLAN","NEEDS_EVIDENCE","ABSTAIN"].includes(selection.disposition))throw planningSelectionError("disposition","invalid_enum");
  if(!Array.isArray(selection.research_requests))throw planningSelectionError("research_requests","array_required");
  if(!Array.isArray(selection.unknowns))throw planningSelectionError("unknowns","array_required");
  if(!selection.unknowns.every(nonempty))throw planningSelectionError("unknowns","nonempty_strings_required");
  if(new Set(selection.unknowns).size!==selection.unknowns.length)throw planningSelectionError("unknowns","duplicate_items");
  const {disposition,research_requests,unknowns}=selection,task=JSON.parse(instruction).task;
  // NEEDS_EVIDENCE describes the current epistemic state. An explicitly selected
  // executable read-only acquisition graph is not a final deliverable or PASS.
  const acquisitionPending=disposition==="NEEDS_EVIDENCE"&&research_requests.length>0&&unknowns.length>0;
  const planned=disposition==="PLAN"||acquisitionPending,executionDisposition=planned?"PLAN":disposition;
  const pendingPolicy=acquisitionPending?" Resolve or explicitly retain these model-reported prerequisites against actual retrieved evidence before completion: "+JSON.stringify(unknowns)+". A still unresolved material prerequisite prevents acceptance.":"";
  if(disposition==="PLAN"&&unknowns.length)throw planningSelectionError("unknowns","plan_has_unresolved_prerequisite");
  if(disposition!=="PLAN"&&!unknowns.length)throw planningSelectionError("unknowns","blocked_prerequisite_required");
  if(!planned&&research_requests.length)throw planningSelectionError("research_requests","blocked_has_executable_work");
  const node=(task_id,kind,role,depends_on,deliverable,verification,paths=[])=>({task_id,kind,role,depends_on,paths,deliverable,verification,acceptance_ids:["original_request"]});
  const graph=[],canonicalIds=[],exactRequests=new Map();
  research_requests.forEach((r,i)=>{
    const field="research_requests["+i+"]";
    selectionShape(r,["role","task","depends_on"],field);
    if(!PLANNING_RESEARCH_ROLES.includes(r.role))throw planningSelectionError(field+".role","invalid_enum");
    if(!nonempty(r.task))throw planningSelectionError(field+".task","nonempty_string_required");
    if(!Array.isArray(r.depends_on))throw planningSelectionError(field+".depends_on","array_required");
    if(!r.depends_on.every(Number.isSafeInteger))throw planningSelectionError(field+".depends_on","integer_indices_required");
    if(new Set(r.depends_on).size!==r.depends_on.length)throw planningSelectionError(field+".depends_on","duplicate_items");
    if(!r.depends_on.every(n=>n>=0&&n<i))throw planningSelectionError(field+".depends_on","earlier_indices_required");
    // Merge only byte-identical requests with the same effective dependency
    // set. Keep all nonidentical requirements, and redirect dependent nodes
    // before graph admission. Previously admitted durable graphs are untouched.
    const deps=[...new Set(r.depends_on.map(n=>canonicalIds[n]))];
    const key=JSON.stringify([r.role,r.task,[...deps].sort()]);
    const existing=exactRequests.get(key);
    if(existing){canonicalIds.push(existing);return;}
    const id="research_"+i;canonicalIds.push(id);exactRequests.set(key,id);
    graph.push(node(id,"research",r.role,deps,r.task,"Ground findings in actual admitted source evidence; identify gaps.",extractPlanningTaskPaths(r.task)));
  });
  const scoped=mergePlanningResearchByScope(graph);
  const workGraph=[...scoped.research];
  if(planned){
    workGraph.push(node("deliverable","design","researcher",scoped.research.map(t=>t.task_id),task,"Produce the requested "+capability+" with evidence and unresolved constraints."+pendingPolicy));
    workGraph.push(node("independent_review","review","local_reviewer",["deliverable"],"Independently evaluate the complete original request and generated "+capability+".","Check requirement coverage, evidence, feasibility, and uncertainty; no implementation."+pendingPolicy));
  }
  const roles=[...new Set(workGraph.map(t=>t.role))];
  validateWorkGraph(workGraph,roles,executionDisposition);
  return {disposition:executionDisposition,expected_decision:planned?"Produce the requested "+capability+" using the read-only workflow."+pendingPolicy:"Unresolved prerequisite: "+unknowns.join("; "),action_plan:workGraph.map(t=>t.deliverable),model_selection:{roles,policy:"Model-selected read-only research; existing deterministic graph; independent review.",work_graph:workGraph},tool_selection:"Existing admitted read-only tools for selected research.",correction:"No source mutation, test execution, or application of future work.",verification:"Independent evidence-based evaluation against the complete original request."+pendingPolicy,completion_criteria:task,evidence_refs:[],unknowns:planned?[]:[...unknowns]};
}
// Compact semantic selection for an explicitly scoped product request.
// Only the existing graph's unique IDs, fixed role mapping and mandatory
// verification/review edges are composed. Scope and semantic dependencies
// are selected by the model and checked by the original graph validators.
const SCOPED_DEVELOPMENT_POLICY="Model-selected scoped work and requirements; deterministic existing graph composition.";
const SCOPED_CAPABILITIES=Object.freeze({
 source:["research","code_scout"],external:["research","researcher"],causal:["research","causal_scout"],
 diagnosis:["diagnosis","diagnoser"],design:["design","researcher"],planning:["planning","researcher"],
 candidate:["candidate","patch_engineer"],review:["review","local_reviewer"]
});
function scopedDevelopmentRequest(raw){
  try{const r=JSON.parse(raw);return r&&Object.keys(r).sort().join("|")==="paths|task"&&nonempty(r.task)&&uniqueStrings(r.paths,safePath)&&r.paths.length?r:null;}catch{return null;}
}
// Reuse the existing verbatim requirement decomposition; indexes, not
// model-written quotations, identify immutable source spans. No semantic
// decision or acceptance is inferred from punctuation.
function scopedDevelopmentRequirementInventory(instruction){
  const scope=scopedDevelopmentRequest(instruction);
  if(!scope)return null;
  const items=require("../control/role-work-item/adapters/researcher-work-item-adapter.js").decomposeRequirementItems({task:scope.task});
  let cursor=0;
  return items.map((item,index)=>{
    const start=scope.task.indexOf(item.text,cursor);
    if(start<0)throw planningSelectionError("instruction","unbound_requirement_inventory");
    const end=start+item.text.length;cursor=end;
    return {index,id:"r"+index,text:item.text,start,end};
  });
}
function developmentSelectionResponseFormat(instruction){
  const str={type:"string"},strings={type:"array",items:str};
  const format={type:"json_object",schema:{type:"object",properties:{
    disposition:{type:"string",enum:["PLAN","NEEDS_EVIDENCE","ABSTAIN"]},
    requirements:{type:"array",items:{type:"object",properties:{join_previous:{type:"boolean"},verification:str},required:["join_previous","verification"],additionalProperties:false}},
    tasks:{type:"array",items:{type:"object",properties:{key:str,capability:{type:"string",enum:Object.keys(SCOPED_CAPABILITIES)},task:str,depends_on:strings,paths:strings,requirements:strings},required:["key","capability","task","depends_on","paths","requirements"],additionalProperties:false}},
    delivery:{type:"object",properties:{mode:{type:"string",enum:["UNSPECIFIED","CANDIDATE_ONLY","APPLY_REQUIRED"]},requirement_id:str},required:["mode","requirement_id"],additionalProperties:false},
    reasoning_phases:{type:"array",minItems:1,maxItems:2,items:{type:"object",properties:{task_key:str,requirement_id:str,phase:{type:"string",enum:[...REASONING_PHASES]}},required:["task_key","requirement_id","phase"],additionalProperties:false}},
    unknowns:strings},required:["disposition","requirements","tasks","delivery","unknowns"],additionalProperties:false}};
  if(instruction===undefined)return format;
  const inventory=scopedDevelopmentRequirementInventory(instruction);
  if(!inventory?.length)throw planningSelectionError("instruction","invalid_scope");
  // Cardinality comes from the admitted verbatim inventory, not a model
  // estimate. Keep the complete local semantic validator after decoding.
  const originalIds=inventory.map(r=>r.id),count=originalIds.length;
  const variant=(isPlan,rows)=>{
    const schema=structuredClone(format.schema),p=schema.properties;
    p.disposition.enum=isPlan?["PLAN"]:["NEEDS_EVIDENCE","ABSTAIN"];
    p.requirements.minItems=rows;p.requirements.maxItems=rows;
    p.tasks.minItems=isPlan?1:0;
    if(!isPlan){p.tasks.maxItems=0;delete p.reasoning_phases;}
    else p.reasoning_phases.items.properties.requirement_id={type:"string",enum:originalIds};
    p.tasks.items.properties.requirements={type:"array",minItems:1,items:{type:"string",enum:originalIds}};
    p.delivery.properties.requirement_id={type:"string",enum:["",...originalIds]};
    if(isPlan)p.unknowns.maxItems=0;else p.unknowns.minItems=1;
    return schema;
  };
  return {type:"json_object",schema:{anyOf:[variant(true,count),variant(false,0),variant(false,count)]}};
}
// Model rows are positional against immutable source spans. Semantic task
// names and source IDs are resolved by the runtime; legacy catalog/graph
// fields are generated here, not produced by the model. The old builder
// remains the final structural validator and historical plan adapter.
function normalizeDevelopmentSelection(selection,instruction){
  const hasReasoning=Object.hasOwn(selection??{},"reasoning_phases");
  selectionShape(selection,["disposition","requirements","tasks","delivery","unknowns",...(hasReasoning?["reasoning_phases"]:[])],"selection");
  const inventory=scopedDevelopmentRequirementInventory(instruction);
  const bad=(field,type)=>{throw planningSelectionError(field,type);};
  if(!inventory||!Array.isArray(selection.requirements)||!Array.isArray(selection.tasks))bad("selection","invalid_fields");
  const {disposition,requirements,tasks,delivery,unknowns}=selection;
  if(requirements.length!==inventory.length&&!(disposition!=="PLAN"&&requirements.length===0))bad("requirements","fixed_inventory_row_count");
  const groups=[],catalogById=new Map();
  requirements.forEach((row,i)=>{
    const field="requirements["+i+"]";
    selectionShape(row,["join_previous","verification"],field);
    if(typeof row.join_previous!=="boolean"||!nonempty(row.verification)||i===0&&row.join_previous)bad(field,"invalid_semantic_row");
    if(!row.join_previous)groups.push({requirement_indices:[],verification:[]});
    const group=groups.at(-1);
    group.requirement_indices.push(i);group.verification.push(row.verification);
    catalogById.set(inventory[i].id,groups.length-1);
  });
  const taskKeys=new Map();
  const normalizedTasks=tasks.map((task,i)=>{
    const field="tasks["+i+"]";
    selectionShape(task,["key","capability","task","depends_on","paths","requirements"],field);
    if(!id(task.key)||taskKeys.has(task.key)||!uniqueStrings(task.depends_on,k=>taskKeys.has(k))||
      !uniqueStrings(task.requirements,k=>catalogById.has(k))||!task.requirements.length)bad(field,"unknown_or_duplicate_semantic_binding");
    const result={capability:task.capability,task:task.task,depends_on:task.depends_on.map(k=>taskKeys.get(k)),paths:task.paths,
      requirements:[...new Set(task.requirements.map(k=>catalogById.get(k)))]};
    taskKeys.set(task.key,i);return result;
  });
  selectionShape(delivery,["mode","requirement_id"],"delivery");
  if(delivery.mode==="UNSPECIFIED"?delivery.requirement_id!=="":!catalogById.has(delivery.requirement_id))bad("delivery","unknown_original_requirement");
  let phases;
  if(hasReasoning){
    const selected=selection.reasoning_phases;
    if(disposition!=="PLAN"||!Array.isArray(selected)||!selected.length||selected.length>2)bad("reasoning_phases","invalid_or_unbound_phase");
    phases=selected.map((row,i)=>{
      const field="reasoning_phases["+i+"]";selectionShape(row,["task_key","requirement_id","phase"],field);
      const taskIndex=taskKeys.get(row.task_key),requirementIndex=catalogById.get(row.requirement_id);
      // A joined catalog row must not accidentally authorize a phase on
      // an original span that was not actually assigned to this task.
      if(taskIndex===undefined||requirementIndex===undefined||!tasks[taskIndex].requirements.includes(row.requirement_id)||!REASONING_PHASES.includes(row.phase))bad(field,"invalid_or_unbound_phase");
      return {task_index:taskIndex,requirement_index:requirementIndex,phase:row.phase};
    });
    if(selected.length===2&&(selected[0].task_key!==selected[1].task_key||selected[0].requirement_id!==selected[1].requirement_id))bad("reasoning_phases","invalid_or_unbound_phase");
  }
  return {disposition,requirements:groups.map(g=>({...g,verification:[...new Set(g.verification)].join("; ")})),tasks:normalizedTasks,
    delivery:{mode:delivery.mode,requirement:delivery.mode==="UNSPECIFIED"?-1:catalogById.get(delivery.requirement_id)},unknowns,...(hasReasoning?{reasoning_phases:phases}:{})};
}
function buildDevelopmentSelectionCandidate(selection,instruction){
  const scope=scopedDevelopmentRequest(instruction);
  if(!scope)throw planningSelectionError("instruction","invalid_scope");
  const hasReasoning=Object.hasOwn(selection??{},"reasoning_phases");
  selectionShape(selection,["disposition","requirements","tasks","delivery","unknowns",...(hasReasoning?["reasoning_phases"]:[])],"selection");
  const {disposition,requirements,tasks,delivery,unknowns}=selection;
  const bad=(field,type)=>{throw planningSelectionError(field,type);};
  if(!["PLAN","NEEDS_EVIDENCE","ABSTAIN"].includes(disposition)||!Array.isArray(requirements)||!Array.isArray(tasks)||!uniqueStrings(unknowns))bad("selection","invalid_fields");
  if(disposition==="PLAN"?(unknowns.length||!tasks.length||!requirements.length):(!unknowns.length||tasks.length))bad("disposition","inconsistent_selection");
  const inventory=scopedDevelopmentRequirementInventory(instruction),represented=new Set();
  const catalog=requirements.map((r,i)=>{
    const field="requirements["+i+"]";
    selectionShape(r,["requirement_indices","verification"],field);
    const indexes=r.requirement_indices;
    if(!Array.isArray(indexes)||!indexes.length||!indexes.every((n,j)=>Number.isSafeInteger(n)&&n>=0&&n<inventory.length&&(j===0||n===indexes[j-1]+1))||!nonempty(r.verification))bad(field,"unbound_requirement");
    for(const n of indexes)represented.add(n);
    const requirement=scope.task.slice(inventory[indexes[0]].start,inventory[indexes.at(-1)].end);
    return {acceptance_id:"req_"+i,requirement,verification:r.verification};
  });
  if(disposition==="PLAN"&&inventory.some(row=>!represented.has(row.index)))bad("requirements","unmapped_original_segment");
  if(new Set(catalog.map(r=>r.requirement)).size!==catalog.length)bad("requirements","duplicate_items");
  selectionShape(delivery,["mode","requirement"],"delivery");
  if(!["UNSPECIFIED","CANDIDATE_ONLY","APPLY_REQUIRED"].includes(delivery.mode)||!Number.isSafeInteger(delivery.requirement)||(delivery.mode==="UNSPECIFIED"?delivery.requirement!==-1:!catalog[delivery.requirement]))bad("delivery","invalid_requirement");
  const graph=[],resolved=[],compound=tasks.some(t=>["design","planning"].includes(t?.capability)),ids=catalog.map(r=>r.acceptance_id);
  const node=(task_id,kind,role,depends_on,paths,deliverable,acceptance_ids)=>({task_id,kind,role,depends_on,paths,deliverable,verification:catalog.filter(r=>acceptance_ids.includes(r.acceptance_id)).map(r=>r.verification).join("; "),acceptance_ids});
  const addReview=(id,deps,assigned,label)=>{graph.push(node(id,"review","local_reviewer",deps,[],label,assigned));return id;};
  const validIndices=(v,max)=>uniqueStrings(v,x=>Number.isSafeInteger(x)&&x>=0&&x<max);
  // uniqueStrings also supports numeric values via its supplied predicate.
  for(const [i,t] of tasks.entries()){
    const field="tasks["+i+"]";
    selectionShape(t,["capability","task","depends_on","paths","requirements"],field);
    if(!Object.hasOwn(SCOPED_CAPABILITIES,t.capability)||!nonempty(t.task)||!validIndices(t.depends_on,i)||!validIndices(t.requirements,catalog.length)||!t.requirements.length||!uniqueStrings(t.paths,safePath))bad(field,"invalid_task");
    if(t.capability==="candidate"&&(!t.paths.length||t.paths.some(p=>!scope.paths.includes(p))))bad(field,"unbound_candidate_path");
    const [kind,role]=SCOPED_CAPABILITIES[t.capability],id="work_"+i,assigned=t.requirements.map(n=>ids[n]);
    graph.push(node(id,kind,role,t.depends_on.map(n=>resolved[n]),[...t.paths],t.task,assigned));
    resolved[i]=["design","planning"].includes(kind)||kind==="diagnosis"&&compound?addReview("review_"+i,[id],assigned,"Independently assess the exact "+kind+" artifact against its assigned original requirements."):id;
  }
  const candidates=graph.filter(t=>t.kind==="candidate");
  if(candidates.length>1)bad("tasks","multiple_candidates");
  if(delivery.mode!=="UNSPECIFIED"&&(disposition!=="PLAN"||candidates.length!==1||!candidates[0].acceptance_ids.includes(ids[delivery.requirement])))bad("delivery","unbound_candidate_intent");
  if(candidates.length){
    const candidate=candidates[0];
    graph.push(node("candidate_verify","verification","tool",[candidate.task_id],[],"Execute existing configured checks on the isolated candidate.",candidate.acceptance_ids));
    addReview("candidate_review",["candidate_verify"],ids,"Independently assess the complete original request, actual candidate, and executed checks. No apply authority.");
  }else if(disposition==="PLAN"&&graph.some(t=>t.kind==="research")&&!graph.some(t=>["diagnosis","design","planning","review"].includes(t.kind))){
    addReview("research_review",graph.map(t=>t.task_id),ids,"Independently assess original requirements against actual research results.");
  }
  // For legacy diagnosis-only, the existing diagnosis route owns its independent review.
  if(disposition==="PLAN"&&graph.some(t=>t.kind==="diagnosis")&&!graph.some(t=>t.role==="local_reviewer"))addReview("diagnosis_review",graph.filter(t=>t.kind==="diagnosis").map(t=>t.task_id),ids,"Independently assess the actual diagnosis and counter-evidence.");
  const roles=[...new Set(graph.filter(t=>t.role!=="tool").map(t=>t.role))];
  validateWorkGraph(graph,roles,disposition);
  validateAcceptanceCatalog(catalog,graph,scope.task,disposition);
  const candidate={disposition,expected_decision:scope.task,action_plan:graph.map(t=>t.deliverable),model_selection:{roles,policy:SCOPED_DEVELOPMENT_POLICY,work_graph:graph,acceptance_catalog:catalog,...(delivery.mode!=="UNSPECIFIED"?{delivery_intent:{mode:delivery.mode,acceptance_id:ids[delivery.requirement]}}:{})},tool_selection:"Existing selected specialist and isolated verification tools only.",correction:"Preserve original scope and actual evidence; application requires existing approval.",verification:"Independent comparison of every original requirement against actual outputs and checks.",completion_criteria:scope.task,evidence_refs:[],unknowns};
  if(hasReasoning){
    const phases=selection.reasoning_phases;
    if(disposition!=="PLAN"||!Array.isArray(phases)||!phases.length||phases.length>2)bad("reasoning_phases","invalid_or_unbound_phase");
    candidate.model_selection.reasoning_phases=phases.map((row,i)=>{
      const field="reasoning_phases["+i+"]";selectionShape(row,["task_index","requirement_index","phase"],field);
      if(!Number.isSafeInteger(row.task_index)||row.task_index<0||!tasks[row.task_index]||
         !Number.isSafeInteger(row.requirement_index)||row.requirement_index<0||!ids[row.requirement_index]||
         !tasks[row.task_index].requirements.includes(row.requirement_index)||!REASONING_PHASES.includes(row.phase))bad(field,"invalid_or_unbound_phase");
      return {task_id:"work_"+row.task_index,acceptance_id:ids[row.requirement_index],phase:row.phase};
    });
    // Use the original owner phase policy (role/model, pair order, binding)
    // rather than introducing different authorization for compact selection.
    try{graphReasoningSelection(candidate);}catch(error){if(error?.code!=="PERSONAL_GRAPH_REASONING_SELECTION_INVALID")throw error;bad("reasoning_phases","invalid_or_unbound_phase");}
  }
  return candidate;
}
module.exports={graphReasoningSelection,graphReasoningSelectionSchema,normalizeDevelopmentSelection,SCOPED_DEVELOPMENT_POLICY,scopedDevelopmentRequirementInventory,scopedDevelopmentRequest,developmentSelectionResponseFormat,buildDevelopmentSelectionCandidate,developmentDiagnosisReviewTarget,validateDevelopmentGraphRevision,validateAcceptanceCatalog,acceptanceCatalogSchema,assignedAcceptanceRequirements,developmentAcceptanceCoverage,supportsDevelopmentPlanning,developmentPlanningReviewTarget,developmentPlanningReady,consultationResearchGraph,planningSelectionError,planningSelectionResponseFormat,buildPlanningSelectionCandidate,extractPlanningTaskPaths,mergePlanningResearchByScope,planningCapability,supportsPlanningGraph,validateWorkGraph,workGraphSchema,permitsReadOnlyResearch,permitsReadOnlyVerification,declaredCandidatePaths,supportsReadOnlyGraph,supportsDevelopmentGraph};
