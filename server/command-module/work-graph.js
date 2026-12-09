"use strict";
// A plan contract only: the existing Workflow remains the execution owner.
const KINDS=Object.freeze(["research","design","diagnosis","candidate","verification","review","tool"]);
const FIELDS=["task_id","kind","role","depends_on","paths","deliverable","verification","acceptance_ids"];
const id=v=>typeof v==="string"&&/^[A-Za-z0-9_-]+$/.test(v);
const nonempty=v=>typeof v==="string"&&Boolean(v.trim());
const uniqueStrings=(v,check=nonempty)=>Array.isArray(v)&&v.every(check)&&new Set(v).size===v.length;
const safePath=v=>nonempty(v)&&!v.startsWith("/")&&!v.includes("\\")&&!v.includes("\0")&&!v.split("/").some(p=>p===".."||p==="."||p==="");
function fail(code){throw Object.assign(new Error(code),{code});}
function validateWorkGraph(graph,roles,disposition){
  if(!Array.isArray(graph)||(disposition==="PLAN"&&!graph.length))fail("PERSONAL_WORK_GRAPH_INVALID");
  const byId=new Map();
  for(const t of graph){
    if(!t||typeof t!=="object"||Array.isArray(t)||Object.keys(t).sort().join("|")!==[...FIELDS].sort().join("|")||!id(t.task_id)||byId.has(t.task_id)||!KINDS.includes(t.kind)||!(roles.includes(t.role)||t.role==="tool")||!uniqueStrings(t.depends_on,id)||!uniqueStrings(t.paths,safePath)||!nonempty(t.deliverable)||!nonempty(t.verification)||!uniqueStrings(t.acceptance_ids,id)||!t.acceptance_ids.length)fail("PERSONAL_WORK_TASK_INVALID");
    if((t.kind==="candidate"&&t.role!=="patch_engineer")||(t.kind==="diagnosis"&&t.role!=="diagnoser")||(t.kind==="review"&&t.role!=="local_reviewer"))fail("PERSONAL_WORK_TASK_ROLE_MISMATCH");
    byId.set(t.task_id,t);
  }
  const ready=[];const counts=new Map();const dependents=new Map();
  for(const t of graph){counts.set(t.task_id,t.depends_on.length);if(!t.depends_on.length)ready.push(t.task_id);for(const dep of t.depends_on){if(!byId.has(dep))fail("PERSONAL_WORK_DEPENDENCY_UNKNOWN");if(!dependents.has(dep))dependents.set(dep,[]);dependents.get(dep).push(t.task_id);}}
  let visited=0;while(ready.length){const current=ready.pop();visited++;for(const next of dependents.get(current)||[]){const count=counts.get(next)-1;counts.set(next,count);if(count===0)ready.push(next);}}
  if(visited!==graph.length)fail("PERSONAL_WORK_DEPENDENCY_CYCLE");
  return graph;
}
function workGraphSchema(roleIds){
  const str={type:"string"},strings={type:"array",items:str};
  return {type:"array",items:{type:"object",properties:{task_id:str,kind:{type:"string",enum:[...KINDS]},role:{type:"string",enum:[...roleIds,"tool"]},depends_on:strings,paths:strings,deliverable:str,verification:str,acceptance_ids:strings},required:[...FIELDS],additionalProperties:false}};
}
// Historical plans did not have a graph. Keep their replay contract unchanged.
function permitsReadOnlyResearch(decision){
  const graph=decision?.model_selection?.work_graph;
  return graph===undefined||graph.every(t=>t.kind==="research"||t.kind==="review"||t.kind==="verification"&&t.role==="local_reviewer");
}
// Existing standalone verification executes the deterministic suite and a local review.
function permitsReadOnlyVerification(decision){
  const graph=decision?.model_selection?.work_graph;
  return graph===undefined||(graph.some(t=>t.kind==="verification")&&graph.every(t=>t.kind==="verification"&&["tool","local_reviewer"].includes(t.role)||t.kind==="review"&&t.role==="local_reviewer"));
}
// A fully specified candidate scope constrains writes, but is never source evidence.
function declaredCandidatePaths(decision){
  const tasks=decision?.model_selection?.work_graph?.filter(t=>t.kind==="candidate")||[];
  return tasks.length&&tasks.every(t=>t.paths.length)?[...new Set(tasks.flatMap(t=>t.paths))]:null;
}
// The first graph adapter handles pure investigation and review. Never admit
// candidate, test or design tasks to this adapter merely to avoid PLAN_ONLY.
function supportsReadOnlyGraph(decision){
  const graph=decision?.model_selection?.work_graph;
  return decision?.disposition==="PLAN"&&Array.isArray(decision.unknowns)&&!decision.unknowns.length&&Array.isArray(graph)&&graph.length>0&&
    graph.every(t=>t.kind==="research"&&["code_scout","causal_scout","researcher"].includes(t.role)||t.kind==="review"&&t.role==="local_reviewer"&&t.depends_on.length>0)&&graph.some(t=>t.kind==="research")&&Array.isArray(decision.model_selection.roles)&&decision.model_selection.roles.every(role=>graph.some(t=>t.role===role));
}
// Initial general development adapter: one isolated candidate on the pinned
// snapshot, deterministic verification and independent review. The existing
// fault-diagnosis route remains responsible for requests containing diagnosis.
function supportsDevelopmentGraph(decision){
  const graph=decision?.model_selection?.work_graph,roles=decision?.model_selection?.roles;
  if(decision?.disposition!=="PLAN"||!Array.isArray(decision.unknowns)||decision.unknowns.length||!Array.isArray(graph)||!Array.isArray(roles))return false;
  if(!graph.every(t=>t.kind==="research"&&["code_scout","researcher"].includes(t.role)||t.kind==="design"&&t.role==="researcher"||t.kind==="candidate"&&t.role==="patch_engineer"&&t.paths.length>0||t.kind==="verification"&&t.role==="tool"||t.kind==="review"&&t.role==="local_reviewer"))return false;
  if(!roles.every(role=>graph.some(t=>t.role===role)))return false;
  const candidates=graph.filter(t=>t.kind==="candidate"),checks=graph.filter(t=>t.kind==="verification"),reviews=graph.filter(t=>t.kind==="review");
  if(candidates.length!==1||!checks.length||!reviews.length)return false;
  const candidate=candidates[0],byId=new Map(graph.map(t=>[t.task_id,t]));
  const ancestors=task=>{const found=new Set();function visit(id){if(found.has(id))return;found.add(id);for(const d of byId.get(id)?.depends_on||[])visit(d);}for(const id of task.depends_on)visit(id);return found;};
  return checks.every(t=>ancestors(t).has(candidate.task_id))&&reviews.every(t=>checks.some(c=>ancestors(t).has(c.task_id)))&&checks.every(c=>reviews.some(t=>ancestors(t).has(c.task_id)));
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
module.exports={planningCapability,supportsPlanningGraph,validateWorkGraph,workGraphSchema,permitsReadOnlyResearch,permitsReadOnlyVerification,declaredCandidatePaths,supportsReadOnlyGraph,supportsDevelopmentGraph};
