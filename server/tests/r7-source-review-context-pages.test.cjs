"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {RepoPolicy}=require("../repo-policy.js"),{createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js"),{runRoleWithReadOnlyTools,citedSourceComplete}=require("../control/tool-loop.js"),{registerEvidenceList,evidenceIds}=require("../control/evidence-registry.js");
require("node:test")("R7 measured capacity refusal retains full scoped source acquisition without inference",async()=>{
 const workspace=fs.mkdtempSync(path.join(os.tmpdir(),"r7-acquisition-")),repo=path.join(workspace,"repo");fs.mkdirSync(repo);
 const sources={"a.js":Array.from({length:220},(_,i)=>"// material source line "+i+" xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\n").join(""),"b.js":Array.from({length:45},(_,i)=>"// second original source "+i+" yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy\n").join("")};
 for(const [name,content] of Object.entries(sources))fs.writeFileSync(path.join(repo,name),content);
 try{
  const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:workspace})}),task="SOURCE_ONLY inspect the actual source of a.js and b.js. All selected source pages are required, no tests requested.";
  const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"file_change_scope",value:{review_mode:"SOURCE_ONLY",selected_paths:Object.keys(sources),change_scope:[],task}},{kind:"test_inventory",value:{review_mode:"SOURCE_ONLY",verification_status:"NOT_REQUESTED",executed_check_count:0,checks:[]}}]);
  const error=Object.assign(Error("real-shape predispatch refusal"),{code:"COMMAND_GATE_INFERENCE_HTTP",meta:{status:422,dispatch_mode:"model_gates",upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT",upstream_token_budget:{context_tokens:8192,input_tokens:8133,requested_max_tokens:1024,effective_max_tokens:0}}});
  let calls=0;const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async()=>{calls++;throw error;}};
  const opts={aiCore,role:"local_reviewer",system:"Read and cite the actual selected source.",user:JSON.stringify({requirement_input:{raw_request:task,evidence_id:records[0].evidence_id},verification_evidence:records}),toolRuntime:runtime,baseEvidenceIds:evidenceIds(records),registeredEvidence:records,strictEvidenceRefs:true,allowWindowContinuation:true,durableHooks:{onRoundCommitted:()=>{}}};
  let state;await assert.rejects(runRoleWithReadOnlyTools(opts),e=>{assert.equal(e,error);state=e.roleContinuationState;return true;});
  const first=state.total_calls,modelCalls=calls;assert.ok(first>=2&&modelCalls>=1);
  for(let i=0;i<24;i++){const before=state.total_calls;await assert.rejects(runRoleWithReadOnlyTools({...opts,continuationState:state,acquireOnlyAfterContext:true}),e=>{assert.equal(e.code,"ROLE_TOOL_WINDOW_CONTINUE");state=e.roleContinuationState;return true;});if(state.total_calls===before)break;}
  assert.equal(calls,modelCalls,"Acquisition-only recovery must not dispatch a model");
  const observed=state.observations.flatMap(o=>o.results).map(x=>x.result).filter(r=>r.status==="OK"&&r.tool==="source.read"),ids=observed.map(x=>x.evidence_id);
  assert.equal(new Set(ids).size,ids.length,"No repeated source receipt");
  const covered=Object.entries(sources).map(([p,text])=>({p,complete:citedSourceComplete({path:p,sha256:crypto.createHash("sha256").update(text).digest("hex"),size:Buffer.byteLength(text)},observed,ids,records)}));
  console.log(JSON.stringify({first_reads:first,total_reads:state.total_calls,original_characters:Object.values(sources).reduce((n,x)=>n+x.length,0),covered,additional_model_dispatches:calls-modelCalls,source_semantic_verdict:"NOT_EVALUATED"}));
  assert.ok(covered.every(x=>x.complete),"All original source pages must be available to scoped reviewer");
 }finally{fs.rmSync(workspace,{recursive:true,force:true});}
});
