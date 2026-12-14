"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js");
const {workItemStepMaxTokens}=require("../control/role-runtime-budgets.js");
const {isOutputLimit}=require("../control/tool-loop.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");
const {
  WORK_ITEM_RESPONSE_BOUNDS,
  researcherSourceWorkItemResponseFormat,
  reviewerWorkItemResponseFormat,
  scoutWorkItemResponseFormat,
  executeCommandModel,
  validateWorkItemEnvelopeBounds,
  resolveWorkItemStepRole,
  QWEN_MODEL,
}=require("../adapters/command-model-gate.js");

const model="qwen38";
const spec={origin:"http://127.0.0.1:18188",model_id:PERSONAL_MODEL_IDS[model],runtime_context_tokens:8192,max_output_tokens:4096};
const baseOptions={system:"work-item bounds",user:"synthetic",dataClass:"LOCAL_ONLY",deadlineAt:Date.now()+10000};

function identity(){return {ok:true,status:200,text:async()=>JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS[model]}]}),body:null};}
function completion(content,finish="stop"){
  return {ok:true,status:200,body:null,text:async()=>JSON.stringify({model:PERSONAL_MODEL_IDS[model],choices:[{finish_reason:finish,message:{content}}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}})};
}

test("work-item schemas expose bounded strings and arrays",()=>{
  const id="TRE_"+"a".repeat(24);
  const researcher=researcherSourceWorkItemResponseFormat(id).schema.oneOf.find(v=>v.properties.result).properties.result.anyOf[0];
  assert.equal(researcher.properties.answer.maxLength,WORK_ITEM_RESPONSE_BOUNDS.researcher_answer);
  assert.equal(researcher.properties.contradictions.maxItems,WORK_ITEM_RESPONSE_BOUNDS.researcher_contradictions);
  const progress=researcherSourceWorkItemResponseFormat(id).schema.oneOf[0].properties.progress;
  assert.equal(progress.properties.remaining_work.maxLength,WORK_ITEM_RESPONSE_BOUNDS.remaining_work);
  const ids=["EVI_"+"a".repeat(24)];
  const reviewer=reviewerWorkItemResponseFormat(ids).schema.oneOf[0].properties.progress.properties.completed_claims;
  assert.equal(reviewer.maxItems,WORK_ITEM_RESPONSE_BOUNDS.reviewer_claims_per_step);
  assert.equal(reviewer.items.anyOf[0].properties.statement.maxLength,WORK_ITEM_RESPONSE_BOUNDS.reviewer_statement);
  const scout=scoutWorkItemResponseFormat().schema.oneOf[0].properties.progress.properties.completed_result.properties.relevant_files;
  assert.equal(scout.maxItems,WORK_ITEM_RESPONSE_BOUNDS.scout_path_entries);
  assert.equal(scout.items.maxLength,WORK_ITEM_RESPONSE_BOUNDS.scout_path_item);
});

test("work-item step ceilings stay below role hard ceilings",()=>{
  assert.equal(workItemStepMaxTokens("researcher"),1280);
  assert.ok(workItemStepMaxTokens("researcher")<4096);
});

test("executeCommandModel clamps WORK_ITEM requests at the role step ceiling",async()=>{
  let body;
  await executeCommandModel({model,spec,options:{...baseOptions,maxTokens:spec.max_output_tokens,outputEnvelope:WORK_ITEM_ENVELOPE,researchSourceTarget:"TRE_"+"a".repeat(24)},fetchImpl:async(_,o)=>{
    if(o.method==="GET")return identity();
    body=JSON.parse(o.body);
    return completion(JSON.stringify({status:"BLOCKED",reason:"blocked"}));
  },apiKey:"fixture",timeoutMs:10000,externalQualification:false});
  assert.equal(body.max_tokens,workItemStepMaxTokens("researcher"));
  assert.notEqual(body.max_tokens,spec.max_output_tokens);
});

test("non work-item envelopes keep the caller maxTokens",async()=>{
  let body;
  const qwenSpec={origin:"http://127.0.0.1:18185",model_id:QWEN_MODEL,runtime_context_tokens:8192,max_output_tokens:4096};
  await executeCommandModel({model:"qwen35",spec:qwenSpec,options:{...baseOptions,dataClass:"SYNTHETIC_QUALIFICATION",maxTokens:4096},fetchImpl:async(_,o)=>{
    if(o.method==="GET")return {ok:true,status:200,text:async()=>JSON.stringify({object:"list",data:[{object:"model",id:QWEN_MODEL}]}),body:null};
    body=JSON.parse(o.body);
    return {ok:true,status:200,body:null,text:async()=>JSON.stringify({model:QWEN_MODEL,choices:[{finish_reason:"stop",message:{content:'{"candidate":true}'}}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}})};
  },apiKey:"fixture",timeoutMs:10000,externalQualification:false});
  assert.equal(body.max_tokens,4096);
});

test("work-item step ceiling hit is classified as OUTPUT_LIMIT capacity",async()=>{
  await assert.rejects(()=>executeCommandModel({model,spec,options:{...baseOptions,maxTokens:spec.max_output_tokens,outputEnvelope:WORK_ITEM_ENVELOPE,scoutWorkItem:true},fetchImpl:async(_,o)=>{
    if(o.method==="GET")return identity();
    return completion("{}", "length");
  },apiKey:"fixture",timeoutMs:10000,externalQualification:false}),error=>{
    assert.equal(error.code,"COMMAND_GATE_INCOMPLETE_RESPONSE");
    assert.equal(error.meta.completion_kind,"OUTPUT_LIMIT");
    assert.ok(isOutputLimit(error));
    return true;
  });
});

test("post-decode bounds reject oversize work-item payloads without retry loop",()=>{
  const oversized="x".repeat(WORK_ITEM_RESPONSE_BOUNDS.researcher_answer+1);
  const payload={status:"CONTINUE",progress:{completed_result:{research_status:"SUPPORTED",answer:oversized,evidence_refs:["TRE_"+"a".repeat(24)],rejected_source_refs:[],contradictions:[],bound_version:null},evidence_refs:[],remaining_work:"next"}};
  assert.throws(()=>validateWorkItemEnvelopeBounds(payload,{researchSourceTarget:"TRE_"+"a".repeat(24)}),e=>e.code==="COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE");
});

test("resolveWorkItemStepRole prefers explicit role then envelope discriminators",()=>{
  assert.equal(resolveWorkItemStepRole({workItemRole:"diagnoser"}),"diagnoser");
  assert.equal(resolveWorkItemStepRole({scoutWorkItem:true}),"code_scout");
  assert.equal(resolveWorkItemStepRole({reviewEvidenceIds:[]}),"local_reviewer");
  assert.equal(resolveWorkItemStepRole({}),"diagnoser");
});

test("synthesis work items get the larger cumulative ceiling; page steps keep the step ceiling",async()=>{
  assert.equal(workItemStepMaxTokens("researcher","synthesis"),2560);
  assert.equal(workItemStepMaxTokens("code_scout","synthesis"),workItemStepMaxTokens("code_scout"));
  assert.throws(()=>workItemStepMaxTokens("researcher","final"),/WORK_ITEM_STEP_KIND_INVALID/);
  const bodies=[];
  for(const extra of [{workItemRole:"researcher",workItemStepKind:"synthesis"},{workItemRole:"researcher"},{workItemRole:"local_reviewer",reviewEvidenceIds:["EVI_"+"a".repeat(24)],reviewSynthesis:true}]){
    await executeCommandModel({model,spec,options:{...baseOptions,maxTokens:spec.max_output_tokens,outputEnvelope:WORK_ITEM_ENVELOPE,...extra},fetchImpl:async(_,o)=>{
      if(o.method==="GET")return identity();
      bodies.push(JSON.parse(o.body));
      return completion(JSON.stringify({status:"BLOCKED",reason:"blocked"}));
    },apiKey:"fixture",timeoutMs:10000,externalQualification:false}).catch(()=>{});
  }
  assert.deepEqual(bodies.map(b=>b.max_tokens),[2560,1280,2560]);
});