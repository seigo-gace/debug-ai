"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {makeResearcherContinuationInvoke}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
const {makeToolResult}=require("../control/read-only-tool-runtime.js");
const {stableStringify}=require("../control/evidence-registry.js");
const result=(answer,refs=[])=>({research_status:"INSUFFICIENT_EVIDENCE",answer,evidence_refs:refs,rejected_source_refs:[],contradictions:[],bound_version:null});
function fixture(){
  const r=makeToolResult("source.read",{path:"src/a.js",content:"first exact source "+("x".repeat(12000))+" last exact source",sha256:"a".repeat(64),truncated:false});
  const task={original_system:"Preserve sources and versions",original_user:JSON.stringify({task:"Compare exact sources",evidence_gap:true,localEvidence:[]}),completed_tool_observations:[{round:0,results:[{request:{tool:"source.read"},result:r}]}],registered_tool_evidence:[]};
  return {r,ids:[r.evidence_id],prompt:{user:JSON.stringify({task,registered_evidence:[]}),system:"existing"}};
}
test("Researcher capacity recovery visits every saved observation range and synthesizes only after all pages",async()=>{
  const {r,ids,prompt}=fixture(),seen=[],original=stableStringify({round:0,request:{tool:"source.read"},result:r});
  let refused=false,step=0,synthesis=0,progress={};
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const data=JSON.parse(p.user);assert.equal(data.original_requirement.task,"Compare exact sources");
    if(data.evidence_pages){
      if(!refused){refused=true;throw Object.assign(Error("capacity"),{code:"AI_CORE_OUTPUT_TRUNCATED"});}
      seen.push(...data.evidence_pages);
      return {status:"COMPLETE",result:result("page "+seen.length,ids)};
    }
    synthesis++;return {status:"COMPLETE",result:result("whole task still insufficient",ids)};
  },ids);
  let out;
  do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress;assert.ok(++step<50);}while(out.status==="CONTINUE");
  assert.equal(out.status,"COMPLETE");assert.equal(out.result.answer,"whole task still insufficient");assert.equal(synthesis,1);
  const pages=seen.filter(p=>p.kind==="tool_observation");
  assert.equal(pages[0].offset_chars,0);assert.equal(pages.at(-1).end_offset_chars,original.length);
  assert.equal(pages.map(x=>x.content).join(""),original);
  for(let i=1;i<pages.length;i++)assert.equal(pages[i].offset_chars,pages[i-1].end_offset_chars);
});
test("Researcher recovery rejects tampered source and unrelated registered evidence before inference",async()=>{
  const {r,ids,prompt}=fixture(),raw=JSON.parse(prompt.user);
  const invoke=makeResearcherContinuationInvoke(async()=>assert.fail("must not infer"),ids);
  raw.task.completed_tool_observations[0].results[0].result.data.content="tampered";
  await assert.rejects(invoke({...prompt,user:JSON.stringify(raw)},{previousProgress:{}}),/TOOL_RESULT_HASH_MISMATCH/);
  await assert.rejects(makeResearcherContinuationInvoke(async()=>assert.fail("must not infer"),[])(prompt,{previousProgress:{}}),/RESEARCH_RECOVERY_EVIDENCE_NOT_ADMITTED/);
});
test("Researcher recovery binds its saved cursor to the exact original input",async()=>{
  const {ids,prompt}=fixture(),invoke=makeResearcherContinuationInvoke(async()=>({status:"COMPLETE",result:result("page",ids)}),ids);
  const first=await invoke(prompt,{previousProgress:{}});assert.equal(first.status,"CONTINUE");
  const raw=JSON.parse(prompt.user);raw.task.original_user=JSON.stringify({task:"different"});
  await assert.rejects(invoke({...prompt,user:JSON.stringify(raw)},{previousProgress:first.progress}),/RESEARCH_RECOVERY_CHECKPOINT_INVALID/);
});
