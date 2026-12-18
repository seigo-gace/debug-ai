"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createCommandModule,qualificationPacket,makePacket,validateCandidate}=require("../command-module/index.js");
const {ROLES}=require("../roles.js");
const {repairDevelopmentAcceptanceBindings,developmentSelectionResponseFormat}=require("../command-module/work-graph.js");
const {createWorkflow}=require("../workflow.js");
const packet=qualificationPacket({id:"synthetic_01",instruction:"Inspect an invalid JSON file without modifying it."});
function plan(overrides={}){
  return {disposition:"PLAN",expected_decision:"Inspect only",action_plan:["Run a read-only parse"],model_selection:{roles:[],policy:"Deterministic parse first"},tool_selection:"Parser",correction:"No mutation",verification:"Verify parse result",completion_criteria:"Return actual error",evidence_refs:[],unknowns:[],...overrides};
}
function peer(verdict="AGREE",overrides={}){
  return {...plan(overrides),peer_assessment:{verdict,reason:"Check the original scope",counter_evidence_refs:[]}};
}
function mock(outputs,models=["qwen35","deepseek"]){
  const calls=[];
  return {calls,commandModelStatus:()=>({configured_models:models}),callCommandModel:async(model,opts)=>{
    calls.push({model,...opts});const o=outputs[model];if(o instanceof Error)throw o;
    return {content:typeof o==="string"?o:JSON.stringify(o),telemetry:{prompt_tokens:12,completion_tokens:25}};
  }};
}
function request(mode,p=packet){return {packet:p,mode,deadlineAt:Date.now()+10000,maxTokensByModel:{qwen35:512,deepseek:512}};}
test("qualification input rejects evaluation answers and any unexpected fields",()=>{
  assert.throws(()=>qualificationPacket({id:"E01",instruction:"Task",expected_decision:"reference"}),/PROMPT_ONLY_REQUIRED/);
  assert.throws(()=>qualificationPacket({id:"E01",instruction:"Task",scoring_rubric:[]}),/PROMPT_ONLY_REQUIRED/);
});
test("single Qwen result is advisory and does not call any specialist or teacher",async()=>{
  const ai=mock({qwen35:plan()}),m=createCommandModule({aiCore:ai});
  const result=await m.evaluate(request("QWEN_ONLY"));
  assert.equal(result.state,"CANDIDATE_ONLY");assert.equal(result.execution_authority,"NONE");assert.equal(result.quality_status,"NOT_VERIFIED");
  assert.deepEqual(ai.calls.map(c=>c.model),["qwen35"]);assert.equal(result.calls[0].telemetry.prompt_tokens,12);
});
test("DeepSeek only blocked by default, even when its route is configured",async()=>{
  const ai=mock({deepseek:plan()});
  const result=await createCommandModule({aiCore:ai}).evaluate(request("DEEPSEEK_ONLY"));
  assert.equal(result.state,"BLOCKED");assert.equal(result.reason,"COMMAND_EXTERNAL_DATA_NOT_ADMITTED");assert.equal(ai.calls.length,0);
});
test("external-enabled module still never sends local-only data",async()=>{
  const ai=mock({deepseek:plan()});const input=makePacket({...packet,data_class:"LOCAL_ONLY"});
  const result=await createCommandModule({aiCore:ai,allowExternalQualification:true}).evaluate(request("DEEPSEEK_ONLY",input));
  assert.equal(result.state,"BLOCKED");assert.equal(ai.calls.length,0);
});
test("explicit DeepSeek-only synthetic qualification works through injected AI Core only",async()=>{
  const ai=mock({deepseek:plan()});const m=createCommandModule({aiCore:ai,allowExternalQualification:true});
  const result=await m.evaluate(request("DEEPSEEK_ONLY"));
  assert.equal(result.state,"CANDIDATE_ONLY");assert.deepEqual(ai.calls.map(c=>c.model),["deepseek"]);
});
test("cooperation sends same original input and student candidate to teacher with one shared deadline",async()=>{
  const ai=mock({qwen35:plan(),deepseek:peer()}),m=createCommandModule({aiCore:ai,allowExternalQualification:true});
  const req=request("COOPERATIVE"),out=await m.evaluate(req);
  assert.equal(out.state,"AGREEMENT_CANDIDATE");assert.equal(out.quality_status,"NOT_VERIFIED");
  assert.deepEqual(ai.calls.map(c=>c.model),["qwen35","deepseek"]);
  assert.equal(ai.calls[0].deadlineAt,req.deadlineAt);assert.equal(ai.calls[1].deadlineAt,req.deadlineAt);
  const payload=JSON.parse(ai.calls[1].user);assert.deepEqual(payload.task,packet);assert.deepEqual(payload.student_candidate,plan());
});
test("teacher disagreement retains both independent candidate outputs and cannot authorize work",async()=>{
  const ai=mock({qwen35:plan(),deepseek:peer("DISAGREE")}),m=createCommandModule({aiCore:ai,allowExternalQualification:true});
  const out=await m.evaluate(request("COOPERATIVE"));
  assert.equal(out.state,"REVIEW_REQUIRED");assert.equal(out.selected_candidate,null);assert.equal(out.calls.length,2);assert.ok(out.calls.every(c=>c.output));
});
test("claimed agreement cannot override structural conflict",async()=>{
  const ai=mock({qwen35:plan(),deepseek:peer("AGREE",{model_selection:{roles:["code_scout"],policy:"Scout"}})});
  const out=await createCommandModule({aiCore:ai,allowExternalQualification:true}).evaluate(request("COOPERATIVE"));
  assert.equal(out.reason,"COMMAND_STRUCTURAL_DISAGREEMENT");assert.equal(out.selected_candidate,null);
});
test("explicit cooperative mode does not secretly downgrade to one model",async()=>{
  const ai=mock({qwen35:plan()},["qwen35"]);
  const out=await createCommandModule({aiCore:ai,allowExternalQualification:true}).evaluate(request("COOPERATIVE"));
  assert.equal(out.state,"BLOCKED");assert.equal(ai.calls.length,0);
});
test("AUTO planning remains local until actual execution evidence exists",async()=>{
  const a=mock({qwen35:plan(),deepseek:peer()});
  const out=await createCommandModule({aiCore:a,allowExternalQualification:true}).evaluate(request("AUTO"));
  assert.equal(out.reason,"AUTO_LOCAL_EXECUTION_REQUIRED");assert.equal(a.calls.length,1);
  const b=mock({qwen35:plan({disposition:"NEEDS_EVIDENCE",unknowns:["missing value"]}),deepseek:peer("REVISE")});
  const unresolved=await createCommandModule({aiCore:b,allowExternalQualification:true}).evaluate(request("AUTO"));
  assert.equal(unresolved.state,"CANDIDATE_ONLY");assert.equal(unresolved.reason,"AUTO_LOCAL_EVIDENCE_REQUIRED");assert.deepEqual(b.calls.map(c=>c.model),["qwen35"]);
});
test("bad JSON, fabricated evidence, unregistered roles and execution fields are invalid",()=>{
  assert.throws(()=>validateCandidate("not json",packet),/JSON_INVALID/);
  assert.throws(()=>validateCandidate(JSON.stringify(plan({evidence_refs:["fake"]})),packet),/UNREGISTERED_EVIDENCE/);
  assert.throws(()=>validateCandidate(JSON.stringify(plan({model_selection:{roles:["apply_patch"],policy:"bad"}})),packet),/ROLE_SELECTION_INVALID/);
  assert.throws(()=>validateCandidate(JSON.stringify({...plan(),applied:true}),packet),/SCHEMA_INVALID/);
  assert.throws(()=>validateCandidate(JSON.stringify(plan({disposition:"ABSTAIN"})),packet),/UNKNOWNS_INVALID/);
});
test("provider failure is not retried and raw error text is not persisted",async()=>{
  const ai=mock({qwen35:new Error("private upstream body")});
  const out=await createCommandModule({aiCore:ai}).evaluate(request("QWEN_ONLY"));
  assert.equal(out.state,"BLOCKED");assert.equal(ai.calls.length,1);assert.ok(!JSON.stringify(out).includes("private upstream body"));
});
test("cancellation stops cooperative second dispatch",async()=>{
  const ctl=new AbortController(),ai=mock({qwen35:plan(),deepseek:peer()});
  const fn=ai.callCommandModel;ai.callCommandModel=async(...args)=>{const r=await fn(...args);ctl.abort();return r;};
  const out=await createCommandModule({aiCore:ai,allowExternalQualification:true}).evaluate({...request("COOPERATIVE"),signal:ctl.signal});
  assert.equal(out.state,"BLOCKED");assert.equal(ai.calls.length,1);
});
test("existing Workflow exposes internal module qualification without adding a seventh specialist or dispatch on construction",async()=>{
  const ai=mock({qwen35:plan()}),w=createWorkflow({aiCore:ai});
  assert.equal(Object.keys(ROLES).length,6);assert.equal(ai.calls.length,0);
  assert.equal(w.commandModuleStatus().execution_authority,"NONE");
  assert.equal((await w.evaluateCommandModule(request("QWEN_ONLY"))).state,"CANDIDATE_ONLY");
  assert.equal(ai.calls.length,1);
});

test("audited training candidate retains original context and observations, never leaks reference labels to a model",async()=>{
  const {trainingPacket}=require("../command-module/index.js");
  const row={id:"rec-01",scenario_group:"rec-01",category:"failure_recovery",difficulty:3,dataset_split:"recovery",training_eligible:"candidate_only",provenance:"assistant_authored_synthetic",verification_status:"authored_and_static_review_not_executed_or_teacher_verified",teacher_model:null,instruction:"Check the previous request",context:"State unknown",evidence:[{kind:"synthetic_fixture",observation:"Request already issued"}],expected_decision:"REFERENCE_ONLY_DECISION",action_plan:["REFERENCE_ONLY_ACTION"],correction:"REFERENCE_ONLY_CORRECTION",model_selection:{roles:"司令塔"},verification:"REFERENCE_ONLY_VERIFICATION",completion_criteria:"REFERENCE_ONLY_COMPLETION"};
  const input=trainingPacket(row);
  assert.deepEqual(input.evidence,[{evidence_id:"rec-01_obs_1",observation:"Request already issued"}]);
  assert.equal(input.context,row.context);
  assert.equal(input.data_class,"SYNTHETIC_QUALIFICATION");
  assert.equal(JSON.stringify(input).includes("REFERENCE_ONLY"),false);
  const ai=mock({deepseek:plan({evidence_refs:["rec-01_obs_1"]})});
  const out=await createCommandModule({aiCore:ai,allowExternalQualification:true}).evaluate(request("DEEPSEEK_ONLY",input));
  assert.equal(out.state,"CANDIDATE_ONLY");
  assert.equal(JSON.stringify(ai.calls).includes("REFERENCE_ONLY"),false);
  for(const invalid of [{dataset_split:"evaluation"},{dataset_split:"preference"},{training_eligible:false},{provenance:"real"},{teacher_model:"another"},{scenario_group:"heldout-E01"},{evidence:[{kind:"source",observation:"data"}]}]){
    assert.throws(()=>trainingPacket({...row,...invalid}),/COMMAND_TRAINING/);
  }
});

test("standalone teacher and student share the independent prompt without assuming specialist services",async()=>{
  const ai=mock({qwen35:plan(),deepseek:peer()});
  const out=await createCommandModule({aiCore:ai,allowExternalQualification:true,standalone:true}).evaluate(request("COOPERATIVE"));
  assert.equal(out.state,"AGREEMENT_CANDIDATE");
  assert.equal(out.execution_authority,"NONE");
  assert.deepEqual(ai.calls.map(c=>c.model),["qwen35","deepseek"]);
  assert.ok(ai.calls.every(c=>c.system.includes("independent DeepSeek/Qwen3.5 decision assistant")&&c.system.includes("not available services")&&!c.system.includes("Existing Workflow,")));
  assert.ok(ai.calls[1].system.includes("Independently assess the same task"));
  assert.deepEqual(JSON.parse(ai.calls[1].user).task,packet);
  const legacy=mock({qwen35:plan()});
  await createCommandModule({aiCore:legacy}).evaluate(request("QWEN_ONLY"));
  assert.ok(legacy.calls[0].system.includes("Existing Workflow,"));
});

test("ordinary standalone tasks preserve context and evidence without external relabeling",async()=>{
  const {localTaskPacket}=require("../command-module/index.js");
  const local=localTaskPacket({case_id:"private_task",instruction:"Check existing task",context:"Continue the same objective",evidence:[{evidence_id:"e1",observation:"Test failed"}],data_class:"LOCAL_ONLY"});
  assert.equal(local.context,"Continue the same objective");
  assert.throws(()=>localTaskPacket({...local,data_class:"SYNTHETIC_QUALIFICATION"}),/COMMAND_LOCAL_TASK_REQUIRED/);
  assert.throws(()=>localTaskPacket({...local,teacher_answer:"x"}),/COMMAND_INPUT_SCHEMA_INVALID/);
  const ai=mock({qwen35:plan({evidence_refs:["e1"]}),deepseek:peer()});
  const m=createCommandModule({aiCore:ai,standalone:true,allowExternalQualification:true});
  const result=await m.evaluate(request("QWEN_ONLY",local));
  assert.equal(result.state,"CANDIDATE_ONLY");
  assert.deepEqual(JSON.parse(ai.calls[0].user).task,local);
  const blocked=await m.evaluate(request("COOPERATIVE",local));
  assert.equal(blocked.reason,"COMMAND_EXTERNAL_DATA_NOT_ADMITTED");
  assert.deepEqual(ai.calls.map(x=>x.model),["qwen35"]);
});

test("independent teacher output projects exact SFT messages as a candidate, never a training grant",async()=>{
  const {trainingPacket,teacherTrainingCandidate,TEACHER_MODEL_ID}=require("../command-module/index.js");
  const record={id:"train-01",scenario_group:"train-01",category:"debugging",difficulty:3,dataset_split:"sft",training_eligible:"candidate_only",provenance:"assistant_authored_synthetic",verification_status:"authored_and_static_review_not_executed_or_teacher_verified",teacher_model:null,instruction:"修正を検証",context:"CI未実行",evidence:[{kind:"synthetic_fixture",observation:"No test receipt"}],expected_decision:"REFERENCE_ONLY"};
  const input=trainingPacket(record);
  const ai=mock({deepseek:plan({evidence_refs:["train-01_obs_1"]})});
  const base=ai.callCommandModel;ai.callCommandModel=async(...args)=>({...await base(...args),model_id:TEACHER_MODEL_ID});
  const m=createCommandModule({aiCore:ai,standalone:true,allowExternalQualification:true});
  const out=await m.evaluate(request("DEEPSEEK_ONLY",input));
  const example=teacherTrainingCandidate(record,out);
  assert.deepEqual(example.messages.map(x=>x.role),["system","user","assistant"]);
  assert.equal(example.messages[0].content,ai.calls[0].system);
  assert.equal(example.messages[1].content,ai.calls[0].user);
  assert.deepEqual(JSON.parse(example.messages[2].content),out.selected_candidate);
  assert.equal(example.teacher_model,TEACHER_MODEL_ID);
  assert.equal(example.student_model,"Qwen/Qwen3.5-4B");
  assert.equal(example.training_execution_allowed,false);
  assert.equal(example.verification_status,"candidate_not_independently_verified");
  assert.ok(!JSON.stringify(example).includes("REFERENCE_ONLY"));
  for(const bad of [{mode:"COOPERATIVE"},{input_digest:"wrong"},{state:"BLOCKED"},{selected_candidate:plan({verification:"changed"})},{calls:[{...out.calls[0],model_id:"wrong"}]},{calls:[{...out.calls[0],prompt_digest:"wrong"}]},{calls:[{...out.calls[0],output_digest:"wrong"}]}]){
    assert.throws(()=>teacherTrainingCandidate(record,{...out,...bad}),/COMMAND_TEACHER_RESULT_MISMATCH/);
  }
  assert.throws(()=>teacherTrainingCandidate({...record,dataset_split:"evaluation"},out),/COMMAND_TRAINING_CANDIDATE_REQUIRED/);
  assert.throws(()=>teacherTrainingCandidate({...record,instruction:"different"},out),/COMMAND_TEACHER_RESULT_MISMATCH/);
});
test("standalone reports bounded invalid field type for correction learning without leaking malformed answer",async()=>{
  const ai=mock({qwen35:plan({verification:["private malformed response"]})});
  const out=await createCommandModule({aiCore:ai,standalone:true}).evaluate(request("QWEN_ONLY"));
  assert.equal(out.state,"BLOCKED");
  assert.equal(out.reason,"COMMAND_CANDIDATE_FIELD_INVALID");
  assert.equal(out.calls[0].validation_field,"verification");
  assert.equal(out.calls[0].validation_type,"array");
  assert.equal(out.calls[0].output,null);
  assert.ok(!JSON.stringify(out).includes("private malformed response"));
});

test("personal explicit planning uses semantic selection and preserves model selection provenance",async()=>{
 const {localTaskPacket,PERSONAL_PLANNING_SELECTION_ENVELOPE}=require("../command-module/index.js");
 const selection={disposition:"PLAN",research_requests:[{role:"code_scout",task:"Inspect existing adapter",depends_on:[]}],unknowns:[]};
 const calls=[];const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(model,p)=>{calls.push(p);return {content:JSON.stringify(selection),telemetry:{}};}};
 const packet=localTaskPacket({case_id:"explicit",instruction:JSON.stringify({capability:"planning",task:"Plan without editing"}),context:"read only",evidence:[],data_class:"LOCAL_ONLY"});
 const out=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024},planningSelection:true});
 assert.equal(calls.length,1);assert.ok(calls[0].system.startsWith(require("../control/invocation-compiler.js").PERSONAL_MASTER_PREFIX+"\n"));assert.equal(calls[0].outputEnvelope,PERSONAL_PLANNING_SELECTION_ENVELOPE);assert.deepEqual(out.calls[0].planning_selection,selection);assert.equal(out.selected_candidate.model_selection.work_graph[1].deliverable,"Plan without editing");
});

test("personal planning selection repairs the actual validator field without exposing rejected content",async()=>{
 const {localTaskPacket}=require("../command-module/index.js");
 const valid={disposition:"PLAN",research_requests:[{role:"code_scout",task:"Inspect private original contract",depends_on:[]}],unknowns:[]};
 const rejected={...valid,research_requests:[{...valid.research_requests[0],depends_on:["bad private value"]}]};
 const packet=localTaskPacket({case_id:"selection_repair",instruction:JSON.stringify({capability:"design",task:"Original design only"}),context:"read only",evidence:[],data_class:"LOCAL_ONLY"});
 for(const mode of ["QWEN_ONLY","AUTO"]){
  const calls=[];const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(model,p)=>{calls.push(p);return {content:JSON.stringify(calls.length===1?rejected:valid),telemetry:{queue_wait_ms:13,prompt_eval_ms:5,decode_ms:22}};}};
  const out=await createCommandModule({aiCore:ai}).evaluate({packet,mode,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024},planningSelection:true});
  assert.equal(calls.length,2);assert.equal(out.calls[0].validation_field,"research_requests[0].depends_on");assert.equal(out.calls[0].validation_type,"integer_indices_required");assert.match(calls[1].system,/research_requests\[0\]\.depends_on/);assert.deepEqual(JSON.parse(calls[1].user).rejected_selection_data_only,rejected);assert.deepEqual(out.calls[1].planning_selection,valid);assert.equal(out.calls[0].telemetry.prompt_eval_ms,5);assert.equal(out.calls[0].telemetry.decode_ms,22);assert.ok(!JSON.stringify(out).includes("bad private value"));assert.equal(out.state,"CANDIDATE_ONLY");
 }
});


test("existing acquisition envelope reaches the Researcher compiler without enabling mutation",()=>{
 const {compileInvocation,SCOUT_ACQUIRE_ENVELOPE}=require("../control/invocation-compiler.js");
 const x=compileInvocation("researcher",{outputEnvelope:SCOUT_ACQUIRE_ENVELOPE,task:"Research official version"});
 assert.match(x.system,/SOURCE_ACQUISITION_PHASE/);
 assert.match(x.system,/Return only a nonempty tool_requests array/);
 assert.match(x.system,/do not bypass admission/);
 assert.throws(()=>compileInvocation("patch_engineer",{outputEnvelope:SCOUT_ACQUIRE_ENVELOPE}),/INVOCATION_OUTPUT_ENVELOPE_INVALID/);
});

for(const capability of ["design","planning"]){
 test("actual "+capability+" uses a separate local deliverable contract, not a future execution graph",async()=>{
  const {localTaskPacket,PLANNING_DELIVERABLE_FIELDS,PERSONAL_DESIGN_DELIVERABLE_ENVELOPE,PERSONAL_PLAN_DELIVERABLE_ENVELOPE}=require("../command-module/index.js");
  const packet=localTaskPacket({case_id:"actual_"+capability,instruction:JSON.stringify({capability,task:"Return the requested deliverable without mutation"}),context:"Actual research",evidence:[{evidence_id:"source",observation:"Observed source"}],data_class:"LOCAL_ONLY"});
  const output={disposition:"PLAN",capability,sections:Object.fromEntries(PLANNING_DELIVERABLE_FIELDS[capability].map(k=>[k,"Observed and proposed "+k])),evidence_refs:["source"],unknowns:[]};
  const calls=[],ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(_,opts)=>{calls.push(opts);return{content:JSON.stringify(output),telemetry:{request_body_sha256:"a".repeat(64),prefix_hash:"b".repeat(64),prompt_cache_requested:true,prompt_tokens:123,prompt_eval_ms:456}};}};
  const result=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024},planningDeliverable:true});
  assert.deepEqual(result.selected_candidate,output);
  assert.equal(result.calls[0].telemetry.request_body_sha256,"a".repeat(64));
  assert.equal(result.calls[0].telemetry.prefix_hash,"b".repeat(64));
  assert.equal(result.calls[0].telemetry.prompt_cache_requested,true);
  assert.equal(result.calls[0].telemetry.prompt_tokens,123);
  assert.equal(result.calls[0].telemetry.prompt_eval_ms,456);
  assert.equal(calls[0].outputEnvelope,capability==="design"?PERSONAL_DESIGN_DELIVERABLE_ENVELOPE:PERSONAL_PLAN_DELIVERABLE_ENVELOPE);
  assert.match(calls[0].system,/not a selection or execution graph/);assert.ok(calls[0].system.startsWith(require("../control/invocation-compiler.js").PERSONAL_MASTER_PREFIX+"\n"));
  assert.match(calls[0].system,/absence of a not-yet-implemented interface in existing source is not itself missing evidence/);
  assert.match(calls[0].system,/Do not convert an actual missing source fact, requirement or permission into a proposal/);
  assert.match(calls[0].system,/Do not merely repeat section names/);
  assert.match(calls[0].system,capability==="design"?/DESIGN_METHOD:/:/PLANNING_METHOD:/);
  for(const field of PLANNING_DELIVERABLE_FIELDS[capability])assert.ok(calls[0].system.includes(field+":"));
  assert.equal(calls.length,1);
  delete output.sections[PLANNING_DELIVERABLE_FIELDS[capability][0]];
  const rejected=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024},planningDeliverable:true});
  assert.equal(rejected.selected_candidate,null);assert.equal(rejected.reason,"PERSONAL_PLANNING_DELIVERABLE_SECTIONS_INVALID");
 });
}

 test("planning disposition repair resolves the observed empty-blocker rejection without waiving validation",async()=>{
 const {localTaskPacket}=require("../command-module/index.js");
 const research_requests=[{role:"code_scout",task:"Read actual API and dependency contract",depends_on:[]}];
 const invalid={disposition:"NEEDS_EVIDENCE",research_requests,unknowns:[]},valid={...invalid,disposition:"PLAN"};
 const packet=localTaskPacket({case_id:"actual_empty_blocker",instruction:JSON.stringify({capability:"design",task:"Design API boundary without editing"}),context:"read only",evidence:[],data_class:"LOCAL_ONLY"});
 for(const corrected of [valid,invalid]){
  const calls=[];const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(model,p)=>{calls.push(p);return {content:JSON.stringify(calls.length===1?invalid:corrected),telemetry:{}};}};
  const out=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024},planningSelection:true});
  assert.equal(calls.length,2);assert.equal(out.calls[0].validation_type,"blocked_prerequisite_required");assert.match(calls[1].system,/PLAN \+ unknowns=\[\]/);assert.match(calls[1].system,/Do not invent a prerequisite/);
  if(corrected===valid){assert.equal(out.state,"CANDIDATE_ONLY");assert.equal(out.selected_candidate.model_selection.work_graph[0].deliverable,research_requests[0].task);}
  else {assert.equal(out.state,"BLOCKED");assert.equal(out.reason,"PERSONAL_PLANNING_SELECTION_INVALID");}
 }
});

for(const capability of ["design","planning"]){
 test("actual "+capability+" retains rejected draft and unresolved requirements in bounded disposition correction",async()=>{
  const {localTaskPacket,PLANNING_DELIVERABLE_FIELDS}=require("../command-module/index.js");
  const packet=localTaskPacket({case_id:"actual_repair_"+capability,instruction:JSON.stringify({capability,task:"Design or plan the existing source contract without mutation"}),context:"Actual source evidence",evidence:[{evidence_id:"source",observation:"Observed API; deployment permission is unknown"}],data_class:"LOCAL_ONLY"});
  const draft={disposition:"PLAN",capability,sections:Object.fromEntries(PLANNING_DELIVERABLE_FIELDS[capability].map(k=>[k,"Proposed "+k])),evidence_refs:["source"],unknowns:["Deployment permission is unknown"]};
  const corrected={...draft,disposition:"NEEDS_EVIDENCE"};
  const calls=[],ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(_,opts)=>{calls.push(opts);return {content:JSON.stringify(calls.length===1?draft:corrected)};}};
  const out=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024},planningDeliverable:true});
  assert.equal(calls.length,2);assert.deepEqual(JSON.parse(calls[1].user).rejected_deliverable_data_only,draft);
  assert.equal(calls[1].deadlineAt,calls[0].deadlineAt);
  assert.equal(out.calls[0].error_code,"PERSONAL_PLANNING_DELIVERABLE_UNRESOLVED");assert.equal(out.calls[0].output,null);
  assert.equal(out.calls[0].unresolved_requirement_count,1);assert.match(out.calls[0].rejected_deliverable_digest,/^[a-f0-9]{64}$/);
  assert.deepEqual(out.selected_candidate,corrected);assert.equal(out.quality_status,"NOT_VERIFIED");
 });
}

// Formal Lord common policy remains present across planner selection, deliverable and repair.
test("Lord fixed master policy is shared with personal specialists and absent from legacy compiler",()=>{
 const {compileInvocation,personalMasterSystem,PERSONAL_MASTER_PREFIX,PERSONAL_MASTER_PROMPT_HASH,WORK_ITEM_ENVELOPE,SCOUT_ACQUIRE_ENVELOPE}=require("../control/invocation-compiler.js");
 for(const role of ["code_scout","causal_scout","researcher","diagnoser","patch_engineer","local_reviewer"]){
  for(const outputEnvelope of [null,WORK_ITEM_ENVELOPE,...(["code_scout","researcher"].includes(role)?[SCOUT_ACQUIRE_ENVELOPE]:[])]){
   const x=compileInvocation(role,{task:"Read actual source",extraSystem:"Trusted phase policy",personalDevelopment:true,outputEnvelope});
   assert.ok(x.system.startsWith(PERSONAL_MASTER_PREFIX+"\n"));
   assert.match(x.system,/INDIVIDUAL_ROLE_LANGUAGE=ENGLISH\./);
   assert.equal(x.system.split(PERSONAL_MASTER_PREFIX).length,2);
   assert.equal(x.master_policy_hash,PERSONAL_MASTER_PROMPT_HASH);
   assert.equal(personalMasterSystem(x.system),x.system);
   assert.ok(!compileInvocation(role,{task:"Read actual source",outputEnvelope}).system.includes(PERSONAL_MASTER_PREFIX));
  }
 }
 const scout=compileInvocation("code_scout",{task:"Inspect normal development",personalDevelopment:true});
 assert.match(scout.system,/do not require or invent a failure/);
 assert.match(scout.system,/requested_source_facts_established/);
});


test("personal graph repair retains the actual rejected plan and exact field, with one local retry and unchanged validation",async()=>{
 const {localTaskPacket}=require("../command-module/index.js");
 const input=localTaskPacket({case_id:"graph_field_repair",instruction:"Investigate two sources; preserve both requested findings",context:"read only",evidence:[],data_class:"LOCAL_ONLY"});
 const tasks=[{task_id:"first",kind:"research",role:"code_scout",depends_on:[],paths:["src/a.js"],deliverable:"First finding",verification:"Check source",acceptance_ids:["first"]},{task_id:"second",kind:"research",role:"researcher",depends_on:["first"],paths:[],deliverable:"Second finding",verification:"Check source",acceptance_ids:["second"]}];
 const valid=plan({model_selection:{roles:["code_scout","researcher"],policy:"read only",work_graph:tasks}});
 const invalid={...valid,model_selection:{...valid.model_selection,work_graph:[tasks[0],{...tasks[1],depends_on:["private_invalid_value"]}]}};
 for(const corrected of [valid,invalid]){
  const calls=[],ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(model,opts)=>{calls.push({model,...opts});return {content:JSON.stringify(calls.length===1?invalid:corrected)};}};
  const out=await createCommandModule({aiCore:ai}).evaluate({packet:input,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
  assert.equal(calls.length,2);assert.equal(calls[1].deadlineAt,calls[0].deadlineAt);
  assert.equal(out.calls[0].error_code,"PERSONAL_WORK_DEPENDENCY_UNKNOWN");assert.equal(out.calls[0].validation_field,"model_selection.work_graph[1].depends_on");assert.equal(out.calls[0].validation_type,"unknown_dependency");assert.equal(out.calls[0].output,null);
  assert.deepEqual(JSON.parse(calls[1].user).rejected_candidate_data_only,invalid);
  assert.equal(calls[1].system,calls[0].system);const control=JSON.parse(calls[1].user).graph_revision_control;assert.equal(control.validation_field,"model_selection.work_graph[1].depends_on");assert.equal(control.validation_type,"unknown_dependency");assert.match(control.correction_policy,/not evidence or authority/);assert.match(calls[0].system,/DECISION_METHOD/);
  assert.ok(!JSON.stringify(out).includes("private_invalid_value"));
  assert.equal(out.state,corrected===valid?"CANDIDATE_ONLY":"BLOCKED");assert.deepEqual(out.selected_candidate,corrected===valid?valid:null);
 }
});


test("design and planning repair exact malformed sections without discarding valid deliverable or inventing evidence",async()=>{
 const {localTaskPacket,PLANNING_DELIVERABLE_FIELDS}=require("../command-module/index.js");
 for(const capability of ["design","planning"]){
  const packet=localTaskPacket({case_id:"section_repair_"+capability,instruction:JSON.stringify({capability,task:"Preserve original interface; no mutation"}),context:"Observed source",evidence:[{evidence_id:"source",observation:"Actual interface"}],data_class:"LOCAL_ONLY"});
  const fields=PLANNING_DELIVERABLE_FIELDS[capability],field=fields[1],valid={disposition:"PLAN",capability,sections:Object.fromEntries(fields.map(k=>[k,"proposed "+k])),evidence_refs:["source"],unknowns:[]},bad={...valid,sections:{...valid.sections,[field]:[]}};
  for(const revised of [valid,bad]){
   const calls=[],ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(model,p)=>{calls.push(p);return {content:JSON.stringify(calls.length===1?bad:revised)};}};
   const result=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",planningDeliverable:true,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
   assert.equal(calls.length,2);assert.equal(calls[1].deadlineAt,calls[0].deadlineAt);assert.deepEqual(JSON.parse(calls[1].user).rejected_deliverable_data_only,bad);
   assert.equal(result.calls[0].validation_field,"sections."+field);assert.equal(result.calls[0].validation_type,"nonempty_string_required");assert.equal(result.calls[0].output,null);assert.equal(result.state,revised===valid?"CANDIDATE_ONLY":"BLOCKED");assert.deepEqual(result.selected_candidate,revised===valid?valid:null);
  }
 }
});

test("existing local advisory arbitrator retains the exact assigned role, paths and acceptance scope for every work kind",async()=>{
 const {localTaskPacket}=require("../command-module/index.js");
 const packet=localTaskPacket({case_id:"consult_"+"a".repeat(24)+"_work_arbitrate",instruction:"Resolve the observed conflicting interpretation",context:"Admitted work conflict",evidence:[{evidence_id:"source",observation:"Actual source"}],data_class:"LOCAL_ONLY"});
 for(const [kind,role] of [["research","code_scout"],["research","researcher"],["research","causal_scout"],["design","researcher"],["planning","researcher"],["candidate","patch_engineer"],["review","local_reviewer"]])for(const model of ["dasd4b","deepseek4b"]){
  const task={task_id:"assigned",kind,role,paths:["a.js"],depends_on:["source"],deliverable:"Original assigned work",verification:"Original verification",acceptance_ids:["requirement"]};
  const projected={...task,depends_on:[]};let candidate=plan({model_selection:{roles:[role],policy:"Advisory only",work_graph:[projected]},evidence_refs:["source"]});
  const calls=[];const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b","dasd4b"]}),callCommandModel:async(m,o)=>{calls.push({m,o});return {content:JSON.stringify(candidate)};}};
  const cmd=createCommandModule({aiCore:ai}),args={packet,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{[model]:1024},commandModel:model,advisoryTask:task};
  const result=await cmd.evaluate(args);assert.equal(result.state,"CANDIDATE_ONLY");assert.equal(result.execution_authority,"NONE");assert.deepEqual(result.selected_candidate.model_selection.work_graph,[projected]);assert.equal(calls[0].m,model);assert.match(calls[0].o.system,/Advisory arbitration only/);
  candidate={...candidate,model_selection:{...candidate.model_selection,work_graph:[{...projected,paths:["outside.js"]}]}};const rejected=await cmd.evaluate(args);assert.equal(rejected.selected_candidate,null);assert.equal(rejected.reason,"PERSONAL_ARBITRATION_HANDOFF_INVALID");
 }
});

test("personal command qualification CLI rejects non-local and external modes before any model dispatch",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"personal-command-qualification-"));try{
  const file=path.join(dir,"case.jsonl"),script=path.resolve(__dirname,"../../scripts/qualify-command-module.cjs");
  fs.writeFileSync(file,JSON.stringify({case_id:"r1_fixture",instruction:"Plan the exact requested feature",context:"Local source evidence only",evidence:[],data_class:"LOCAL_ONLY"})+"\n");
  const exec=(mode,externalBudget,externalFlag,deliverable=false)=>spawnSync(process.execPath,[script,"--personal",...(deliverable?["--deliverable"]:[]),file,"r1_fixture",mode,"1024",externalBudget,"10000"],{encoding:"utf8",env:{...process.env,DEBUG_AI_COMMAND_EXTERNAL_QUALIFICATION:externalFlag}});
  const bad=exec("QWEN_ONLY","1024","false");assert.equal(bad.status,1);assert.match(bad.stderr,/COMMAND_PERSONAL_LOCAL_ONLY/);
  const external=exec("QWEN_ONLY","0","true");assert.equal(external.status,1);assert.match(external.stderr,/COMMAND_PERSONAL_LOCAL_ONLY/);
  const deliverable=exec("QWEN_ONLY","1024","false",true);assert.equal(deliverable.status,1);assert.match(deliverable.stderr,/COMMAND_PERSONAL_LOCAL_ONLY/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("actual rejected design and plan revisions consume feedback, reject unchanged artifacts and preserve independent review",async()=>{
 const {localTaskPacket,PLANNING_DELIVERABLE_FIELDS}=require("../command-module/index.js");
 for(const capability of ["design","planning"]){
  const fields=PLANNING_DELIVERABLE_FIELDS[capability];
  const packet=localTaskPacket({case_id:"review_revision_"+capability,instruction:JSON.stringify({capability,task:"Design or plan original requested interface without editing"}),context:"Observed source",evidence:[{evidence_id:"source",observation:"Actual interface has a bounded input"}],data_class:"LOCAL_ONLY"});
  const prior={disposition:"PLAN",capability,sections:Object.fromEntries(fields.map(k=>[k,"Proposed "+k])),evidence_refs:["source"],unknowns:[]};
  const revised={...prior,sections:{...prior.sections,[fields[0]]:"Preserve bounded input contract supported by source"}};
  const feedback={prior_deliverable:{candidate:prior},independent_reviews:[{verdict:"FAIL",claims:[{finding:"Missing bounded input contract",evidence_refs:["source"]}]}]};
  for(const candidate of [prior,revised]){
   const calls=[],ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(_,p)=>{calls.push(p);return{content:JSON.stringify(candidate)};}};
   const cmd=createCommandModule({aiCore:ai}),args={packet,mode:"QWEN_ONLY",planningDeliverable:true,planningRevision:feedback,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}};
   const out=await cmd.evaluate(args);
   assert.equal(calls.length,1);
   assert.deepEqual(JSON.parse(calls[0].user).planning_revision_data_only,feedback);
   assert.match(calls[0].system,/PLANNING_REVISION/);
   assert.match(out.planning_revision_digest,/^[a-f0-9]{64}$/);
   assert.equal(out.quality_status,"NOT_VERIFIED");assert.equal(out.execution_authority,"NONE");
   assert.equal(out.state,candidate===prior?"BLOCKED":"CANDIDATE_ONLY");
   assert.equal(out.reason,candidate===prior?"PERSONAL_PLANNING_DELIVERABLE_NO_PROGRESS":null);
   assert.deepEqual(out.selected_candidate,candidate===prior?null:revised);
   await assert.rejects(cmd.evaluate({...args,planningRevision:{...feedback,independent_reviews:[{verdict:"PASS",claims:[]}]}}),/PERSONAL_PLANNING_REVISION_INVALID/);
   assert.equal(calls.length,1);
  }
 }
});

test("section-scoped revision preserves unassigned sections, authentic refs and independent quality",async()=>{
 const {localTaskPacket,PLANNING_DELIVERABLE_FIELDS,planningDeliverableResponseFormat}=require("../command-module/index.js");
 for(const capability of ["design","planning"]){
  const fields=PLANNING_DELIVERABLE_FIELDS[capability], [a,b,c]=fields;
  const evidence=[{evidence_id:"source_a",observation:"Observed A"},{evidence_id:"source_b",observation:"Observed B"},{evidence_id:"other",observation:"Unrelated"}];
  const packet=localTaskPacket({case_id:"scoped_"+capability,instruction:JSON.stringify({capability,task:"Design or plan the complete interface without editing"}),context:"Original context",evidence,data_class:"LOCAL_ONLY"});
  const prior={disposition:"PLAN",capability,sections:Object.fromEntries(fields.map(k=>[k,"Prior "+k])),evidence_refs:["other"],unknowns:[]};
  const feedback={prior_deliverable:{candidate:prior},independent_reviews:[{verdict:"FAIL",claims:[{statement:"SECTION "+a+"/"+b+": Missing contracts",evidence_refs:["source_a"]},{statement:"SECTION "+c+": Missing verification",evidence_refs:["source_b"]}]}]};
  const calls=[];
  const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(_,p)=>{
   calls.push(p);const scope=p.planningRevisionSections,u=JSON.parse(p.user);
   assert.deepEqual(Object.keys(u.planning_revision_data_only.prior_deliverable.candidate.sections),scope);
   assert.equal(u.task.instruction,packet.instruction);
   assert.deepEqual(u.planning_revision_control.assigned_sections,scope);
   assert.match(u.planning_revision_control.correction_policy,/PLANNING_REVISION/);
   assert.equal(u.task.evidence.length,1);
   assert.deepEqual(planningDeliverableResponseFormat(capability,scope).schema.properties.sections.required,scope);
   return {content:JSON.stringify({disposition:"PLAN",capability,sections:Object.fromEntries(scope.map(k=>[k,"Corrected "+k])),evidence_refs:[u.task.evidence[0].evidence_id],unknowns:[]})};
  }};
  const cmd=createCommandModule({aiCore:ai}),args={packet,mode:"QWEN_ONLY",planningDeliverable:true,planningRevision:feedback,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}};
  const out=await cmd.evaluate(args);
  assert.equal(calls.length,2);assert.equal(calls[0].system,calls[1].system);assert.equal(out.state,"CANDIDATE_ONLY");assert.equal(out.quality_status,"NOT_VERIFIED");
  assert.match(calls[0].system,capability==="design"?/DESIGN_METHOD:/:/PLANNING_METHOD:/);
  assert.match(calls[0].system,/only to the fields requested by the active runtime scope/);
  assert.deepEqual(out.selected_candidate.sections,Object.fromEntries(fields.map((k,i)=>[k,(i<3?"Corrected ":"Prior ")+k])));
  assert.deepEqual(out.selected_candidate.evidence_refs,["other","source_a","source_b"]);
  assert.deepEqual(out.calls.map(c=>c.revision_sections),[[a,b],[c]]);
  const bad={...feedback,independent_reviews:[{verdict:"FAIL",claims:[...feedback.independent_reviews[0].claims,{statement:"SECTION invalid: Missing",evidence_refs:["source_a"]}]}]};
  await assert.rejects(cmd.evaluate({...args,planningRevision:bad}),/PERSONAL_PLANNING_REVISION_SCOPE_INVALID/);
 }
});


test("scoped planning repair resolves only evidence-bound unknowns and resumes successful receipts",async()=>{
 const {localTaskPacket,PLANNING_DELIVERABLE_FIELDS}=require("../command-module/index.js");
 const {contentHash}=require("../../orchestrator/durable-contracts.js");
 const fields=PLANNING_DELIVERABLE_FIELDS.design,[a,b]=fields;
 const evidence=[{evidence_id:"source_a",observation:"Actual interface accepts a bounded integer."},{evidence_id:"source_b",observation:"Verification requires boundary checks."}];
 const packet=localTaskPacket({case_id:"scoped_resume",instruction:JSON.stringify({capability:"design",task:"Design the requested interface, do not implement"}),context:"Original context",evidence,data_class:"LOCAL_ONLY"});
 const prior={disposition:"NEEDS_EVIDENCE",capability:"design",sections:Object.fromEntries(fields.map(k=>[k,"Prior "+k])),evidence_refs:["source_a"],unknowns:["Input bounds unknown","Deployment permission unknown"]};
 const ca={statement:"SECTION "+a+": Input bounds unknown",evidence_refs:["source_a"]},cb={statement:"SECTION "+b+": Missing verification",evidence_refs:["source_b"]};
 const feedback={prior_deliverable:{candidate:prior},independent_reviews:[{verdict:"FAIL",claims:[ca,cb]}]};
 const calls=[],stored=new Map();let second=0;
 const observe=async(binding,execute)=>{if(stored.has(binding))return structuredClone(stored.get(binding));const receipt=await execute();stored.set(binding,structuredClone(receipt));return receipt;};
 const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(_,p)=>{
   const key=p.planningRevisionSections[0];calls.push(key);
   const output={disposition:"PLAN",capability:"design",sections:{[key]:"Corrected "+key},evidence_refs:[key===a?"source_a":"source_b"],unknowns:[]};
   if(key===a)output.resolved_unknowns=[{unknown:prior.unknowns[0],section:a,claim_digest:contentHash(ca),evidence_ref:"source_a",quote:"accepts a bounded integer",reason:"Actual contract establishes the input bound"}];
   if(key===b&&second++===0)output.sections[b]=prior.sections[b];
   return {content:JSON.stringify(output)};
 }};
 const cmd=createCommandModule({aiCore:ai}),args={packet,mode:"QWEN_ONLY",planningDeliverable:true,planningRevision:feedback,observeRevisionScope:observe,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}};
 const first=await cmd.evaluate(args);assert.equal(first.state,"BLOCKED");assert.equal(first.revision_retry_pending,true);assert.deepEqual(first.unresolved_revision_sections,[b]);assert.deepEqual(calls,[a,b]);assert.equal(stored.size,2);
 const resumed=await cmd.evaluate({...args,resumeRevision:true});assert.equal(resumed.state,"CANDIDATE_ONLY");assert.deepEqual(calls,[a,b,b]);assert.equal(stored.size,3);
 assert.deepEqual(resumed.selected_candidate.unknowns,[prior.unknowns[1]]);
 assert.equal(resumed.selected_candidate.disposition,"NEEDS_EVIDENCE");
 assert.equal(resumed.selected_candidate.sections[a],"Corrected "+a);assert.equal(resumed.selected_candidate.sections[b],"Corrected "+b);
 assert.equal(resumed.revision_resolutions[0].unknown,prior.unknowns[0]);assert.equal(resumed.quality_status,"NOT_VERIFIED");
 const forged=[...stored.values()].find(r=>r.output?.sections[a]);forged.calls[0].revision_resolutions[0].quote="Not admitted";
 await assert.rejects(cmd.evaluate({...args,resumeRevision:true}),/PERSONAL_PLANNING_REVISION_RECEIPT_MISMATCH/);
});


test("only an admitted resolution of every old unknown permits a new PLAN candidate",async()=>{
 const {localTaskPacket,PLANNING_DELIVERABLE_FIELDS}=require("../command-module/index.js");
 const {contentHash}=require("../../orchestrator/durable-contracts.js");
 const fields=PLANNING_DELIVERABLE_FIELDS.design,section=fields[0],unknown="Existing input bound not verified";
 const packet=localTaskPacket({case_id:"scoped_resolution",instruction:JSON.stringify({capability:"design",task:"Design the requested interface"}),context:"Original task",evidence:[{evidence_id:"source",observation:"Actual input is a bounded integer"}],data_class:"LOCAL_ONLY"});
 const prior={disposition:"NEEDS_EVIDENCE",capability:"design",sections:Object.fromEntries(fields.map(k=>[k,"Prior "+k])),evidence_refs:["source"],unknowns:[unknown]};
 const claim={statement:"SECTION "+section+": "+unknown,evidence_refs:["source"]};
 const feedback={prior_deliverable:{candidate:prior},independent_reviews:[{verdict:"FAIL",claims:[claim]}]};
 for(const mode of ["omitted","proved","forged"]){
  const output={disposition:"PLAN",capability:"design",sections:{[section]:"Use the actual bounded integer input contract"},evidence_refs:["source"],unknowns:[]};
  if(mode!=="omitted")output.resolved_unknowns=[{unknown,section,claim_digest:contentHash(claim),evidence_ref:"source",quote:mode==="proved"?"bounded integer":"unobserved permission",reason:"Actual input contract establishes the bound"}];
  const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async()=>({content:JSON.stringify(output)})};
  const out=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",planningDeliverable:true,planningRevision:feedback,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
  assert.equal(out.quality_status,"NOT_VERIFIED");
  if(mode==="forged"){assert.equal(out.state,"BLOCKED");assert.equal(out.calls[0].error_code,"PERSONAL_PLANNING_REVISION_RESOLUTION_INVALID");}
  else {assert.equal(out.state,"CANDIDATE_ONLY");assert.equal(out.selected_candidate.disposition,mode==="proved"?"PLAN":"NEEDS_EVIDENCE");assert.deepEqual(out.selected_candidate.unknowns,mode==="proved"?[]:[unknown]);}
 }
});

test("scoped revision generation grammar does not ask the model to invent old unknowns or contradictory disposition",()=>{
 const {planningDeliverableResponseFormat}=require("../command-module/index.js");
 const scope=["architecture","responsibilities"];
 for(const unknowns of [[],["Existing boundary unknown"]]){
  const context={unknowns,claims:["a".repeat(64)],evidence:["source_a"]};
  const variants=planningDeliverableResponseFormat("design",scope,context).schema.anyOf;
  assert.equal(variants.length,2);
  assert.equal(variants[0].properties.unknowns.maxItems,0);
  assert.equal(variants[1].properties.unknowns.minItems,1);
  for(const variant of variants){
   assert.deepEqual(variant.properties.sections.required,scope);
   assert.deepEqual(variant.properties.evidence_refs.items.enum,["source_a"]);
   const resolved=variant.properties.resolved_unknowns;
   assert.equal(resolved.maxItems,unknowns.length);
   if(unknowns.length){assert.deepEqual(resolved.items.properties.unknown.enum,unknowns);assert.deepEqual(resolved.items.properties.claim_digest.enum,context.claims);}
  }
 }
});

test("compose only role summary entries already selected in a validated model graph without another inference",async()=>{
 const {localTaskPacket,validateCandidate}=require("../command-module/index.js");
 const packet=localTaskPacket({case_id:"graph_role_summary",instruction:"Investigate two sources",context:"read only",evidence:[],data_class:"LOCAL_ONLY"});
 const tasks=[{task_id:"first",kind:"research",role:"code_scout",depends_on:[],paths:["a.js"],deliverable:"Inspect source",verification:"Check evidence",acceptance_ids:["first"]},{task_id:"second",kind:"research",role:"researcher",depends_on:["first"],paths:[],deliverable:"Check external source",verification:"Check evidence",acceptance_ids:["second"]}];
 const raw=plan({model_selection:{roles:["code_scout"],policy:"read only",work_graph:tasks}});
 assert.throws(()=>validateCandidate(JSON.stringify(raw),packet,{personal:true}),/PERSONAL_WORK_TASK_INVALID/);
 let calls=0;
 const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async()=>{calls++;return {content:JSON.stringify(raw)};}};
 const out=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
 assert.equal(calls,1);assert.equal(out.state,"CANDIDATE_ONLY");assert.equal(out.execution_authority,"NONE");
 assert.deepEqual(out.selected_candidate.model_selection.roles,["code_scout","researcher"]);
 assert.deepEqual(out.selected_candidate.model_selection.work_graph,tasks);
 assert.deepEqual(out.calls[0].graph_role_composition.added_roles,["researcher"]);
 assert.match(out.calls[0].graph_role_composition.source_digest,/^[a-f0-9]{64}$/);
 const bad={...raw,model_selection:{...raw.model_selection,work_graph:[tasks[0],{...tasks[1],role:"unknown_model"}]}};
 ai.callCommandModel=async()=>({content:JSON.stringify(bad)});
 const rejected=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
 assert.equal(rejected.state,"BLOCKED");
});


test("compact scoped product selection composes only mechanical graph fields from model decisions",async()=>{
 const {localTaskPacket,PERSONAL_DEVELOPMENT_SELECTION_ENVELOPE,developmentSelectionResponseFormat}=require("../command-module/index.js");
 const {normalizeDevelopmentSelection,buildDevelopmentSelectionCandidate,supportsDevelopmentGraph,developmentAcceptanceCoverage}=require("../command-module/work-graph.js");
 const task='Create a function export; preserve existing caller; return candidate only';
 const raw=JSON.stringify({task,paths:["src/new.cjs"]});
 const selection={disposition:"PLAN",requirements:[{requirement_indices:[0],verification:"Check exported function"},{requirement_indices:[1],verification:"Run caller"},{requirement_indices:[2],verification:"No application"}],tasks:[{capability:"source",task:"Read actual caller",depends_on:[],paths:["reproduce.cjs"],requirements:[0,1]},{capability:"candidate",task:"Create scoped export",depends_on:[0],paths:["src/new.cjs"],requirements:[0,1,2]}],delivery:{mode:"CANDIDATE_ONLY",requirement:2},unknowns:[]};
 const plan=buildDevelopmentSelectionCandidate(selection,raw);assert.equal(supportsDevelopmentGraph(plan),true);assert.equal(developmentAcceptanceCoverage(plan.model_selection.work_graph).complete,true);
 assert.deepEqual(plan.model_selection.work_graph.map(t=>[t.kind,t.role,t.depends_on]),[["research","code_scout",[]],["candidate","patch_engineer",["work_0"]],["verification","tool",["work_1"]],["review","local_reviewer",["candidate_verify"]]]);
 assert.deepEqual(plan.model_selection.delivery_intent,{mode:"CANDIDATE_ONLY",acceptance_id:"req_2"});
 for(const change of [s=>s.tasks[1].paths=["other.cjs"],s=>s.tasks[1].depends_on=[2],s=>s.requirements[0].requirement_indices=[99],s=>s.tasks[1].requirements=[2,3]]){const bad=structuredClone(selection);change(bad);assert.throws(()=>buildDevelopmentSelectionCandidate(bad,raw));}
 const wire={disposition:"PLAN",requirements:selection.requirements.map(x=>({join_previous:false,verification:x.verification})),tasks:[
  {key:"caller",capability:"source",task:"Read actual caller",depends_on:[],paths:["reproduce.cjs"],requirements:["r0","r1"]},
  {key:"export",capability:"candidate",task:"Create scoped export",depends_on:["caller"],paths:["src/new.cjs"],requirements:["r0","r1","r2"]}
 ],delivery:{mode:"CANDIDATE_ONLY",requirement_id:"r2"},unknowns:[]};
 assert.deepEqual(normalizeDevelopmentSelection(wire,raw),selection);
 for(const change of [s=>s.requirements.pop(),s=>s.requirements[0].join_previous=true,s=>s.tasks[1].requirements=["r99"],s=>s.tasks[1].depends_on=["export"],s=>s.delivery.requirement_id="r99",s=>s.tasks[1].key="caller",s=>s.tasks[1].paths=["other.cjs"]]){
  const bad=structuredClone(wire);change(bad);assert.throws(()=>buildDevelopmentSelectionCandidate(normalizeDevelopmentSelection(bad,raw),raw));
 }
 const grouped=structuredClone(wire);grouped.requirements[1].join_previous=true;
 const groupedPlan=buildDevelopmentSelectionCandidate(normalizeDevelopmentSelection(grouped,raw),raw);
 assert.equal(groupedPlan.model_selection.acceptance_catalog[0].requirement,"Create a function export; preserve existing caller;");
 assert.equal(groupedPlan.model_selection.acceptance_catalog[0].verification,"Check exported function; Run caller");
 assert.throws(()=>normalizeDevelopmentSelection(selection,raw));
 const packet=localTaskPacket({case_id:"scoped_product",instruction:raw,context:"Existing observed caller",evidence:[],data_class:"LOCAL_ONLY"});const calls=[];
 const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(_,p)=>{calls.push(p);return{content:JSON.stringify(wire)}}};
 const out=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",developmentSelection:true,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
 assert.equal(calls.length,1);assert.equal(calls[0].outputEnvelope,PERSONAL_DEVELOPMENT_SELECTION_ENVELOPE);assert.deepEqual(out.selected_candidate,plan);assert.ok(developmentSelectionResponseFormat().schema.properties.tasks);assert.deepEqual(JSON.parse(calls[0].user).original_requirement_inventory.map(x=>x.text),["Create a function export;","preserve existing caller;","return candidate only"]);assert.deepEqual(plan.model_selection.acceptance_catalog.map(x=>x.requirement),["Create a function export;","preserve existing caller;","return candidate only"]);const incomplete=structuredClone(selection);incomplete.requirements[2].requirement_indices=[1];assert.throws(()=>buildDevelopmentSelectionCandidate(incomplete,raw),/PERSONAL_PLANNING_SELECTION_INVALID/);
});

test("compact scoped selection correction states the exact immutable requirement row count",async()=>{
 const {localTaskPacket}=require("../command-module/index.js");
 const raw=JSON.stringify({task:"Add a small CLI; add its test; preserve existing behavior",paths:["scripts/cli.cjs","server/tests/cli.test.cjs"]});
 const valid={disposition:"PLAN",requirements:[
   {join_previous:false,verification:"CLI exists"},{join_previous:false,verification:"test executes"},{join_previous:false,verification:"existing behavior remains"}
 ],tasks:[
   {key:"candidate",capability:"candidate",task:"Add CLI and test",depends_on:[],paths:["scripts/cli.cjs","server/tests/cli.test.cjs"],requirements:["r0","r1","r2"]}
 ],delivery:{mode:"CANDIDATE_ONLY",requirement_id:"r0"},unknowns:[]};
 const rejected={...valid,requirements:valid.requirements.slice(0,2),unknowns:["unresolved prerequisite"]},calls=[];
 const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(_,opts)=>{calls.push(opts);return{content:JSON.stringify(calls.length===1?rejected:valid),telemetry:{}};}};
 const packet=localTaskPacket({case_id:"scoped_row_count",instruction:raw,context:"",evidence:[],data_class:"LOCAL_ONLY"});
 const out=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",developmentSelection:true,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
 assert.equal(out.state,"CANDIDATE_ONLY");assert.equal(calls.length,2);const correction=JSON.parse(calls[1].user).graph_revision_control.correction_policy;assert.match(correction,/exactly 3 requirements entries/);assert.match(correction,/do not combine, omit or invent rows/);assert.match(calls[1].system,/exactly 3 requirements entries/);assert.deepEqual(out.selected_candidate.model_selection.delivery_intent,{mode:"CANDIDATE_ONLY",acceptance_id:"req_0"});
 assert.match(correction,/PLAN requires unknowns=\[\] and at least one task and requirement row/);assert.match(calls[1].system,/NEEDS_EVIDENCE or ABSTAIN requires at least one concrete unknown and no tasks/);
});


test("development selection sends one explicit phase protocol and machine-classified planning context",async()=>{
 const {localTaskPacket}=require("../command-module/index.js");
 const raw=JSON.stringify({task:"Create a small CLI and its new test; preserve existing behavior; do not apply",paths:["scripts/cli.cjs","server/tests/cli.test.cjs"]});
 const wire={disposition:"PLAN",requirements:[
  {join_previous:false,verification:"CLI exists"},
  {join_previous:false,verification:"test covers normal and error cases"},
  {join_previous:false,verification:"existing behavior remains unchanged"}
 ],tasks:[{key:"candidate",capability:"candidate",task:"Create the CLI and test",depends_on:[],paths:["scripts/cli.cjs","server/tests/cli.test.cjs"],requirements:["r0","r1","r2"]}],delivery:{mode:"CANDIDATE_ONLY",requirement_id:"r0"},unknowns:[]};
 const scope={repository_revision:"tree_test",configured_checks:{checks:[{name:"test",configured:true}]},execution_capability:"existing_workflow_read_only_tools",source_observations:[],scope:{unavailable:[
  {path:"scripts/cli.cjs",reason:"READ_FILE_NOT_FOUND"},
  {path:"server/tests/cli.test.cjs",reason:"READ_FILE_NOT_FOUND"},
  {path:"server/secret.cjs",reason:"PERMISSION_DENIED"}
 ]}};
 const calls=[];
 const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(_,opts)=>{calls.push(opts);return{content:JSON.stringify(wire),telemetry:{prompt_tokens:120,completion_tokens:80}};}};
 const packet=localTaskPacket({case_id:"selection_context",instruction:raw,context:"",evidence:[{evidence_id:"repo_planning_scope",observation:JSON.stringify(scope)}],data_class:"LOCAL_ONLY"});
 const out=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",developmentSelection:true,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
 assert.equal(out.state,"CANDIDATE_ONLY");assert.equal(calls.length,1);
 assert.match(calls[0].system,/PHASE=PERSONAL_DEVELOPMENT_SELECTION/);assert.match(calls[0].system,/DECISION_METHOD=1\)/);assert.match(calls[0].system,/CAPABILITY_BOUNDARY=creating or modifying a requested file is capability candidate/);assert.match(calls[0].system,/do not emit one review task per requirement/);
 assert.match(calls[0].system,/fixed Master Prompt supplies/);assert.ok(calls[0].system.startsWith("MASTER_POLICY="));
 const user=JSON.parse(calls[0].user),ctx=user.planning_context;
 assert.deepEqual(ctx.planned_outputs.map(x=>[x.path,x.kind]),[["scripts/cli.cjs","explicit_new_output"],["server/tests/cli.test.cjs","explicit_new_output"]]);
 assert.deepEqual(ctx.blocking_prerequisites,[{path:"server/secret.cjs",reason:"PERMISSION_DENIED"}]);
 assert.deepEqual(ctx.future_verification.map(x=>x.stage),["candidate","sandbox","independent_reviewer","delivery"]);
 assert.equal(user.original_requirement_inventory.length,3);assert.deepEqual(calls[0].developmentRequirementIds,["r0","r1","r2"]);
});

test("single immutable requirement combines planner verification clauses",()=>{
 const {normalizeDevelopmentSelection}=require("../command-module/work-graph.js");
 const raw=JSON.stringify({task:"Add a scoped CLI and its deterministic test while preserving existing behavior",paths:["scripts/cli.cjs","server/tests/cli.test.cjs"]});
 const selection={disposition:"PLAN",requirements:[{join_previous:false,verification:"CLI behavior is covered"},{join_previous:false,verification:"existing behavior is preserved"}],tasks:[{key:"candidate",capability:"candidate",task:"Add scoped CLI and test",depends_on:[],paths:["scripts/cli.cjs","server/tests/cli.test.cjs"],requirements:["r0"]}],delivery:{mode:"CANDIDATE_ONLY",requirement_id:"r0"},unknowns:[]};
 const normalized=normalizeDevelopmentSelection(selection,raw);
 assert.equal(normalized.requirements.length,1);
 assert.match(normalized.requirements[0].verification,/CLI behavior is covered/);
 assert.match(normalized.requirements[0].verification,/existing behavior is preserved/);
});

test("multiple candidate tasks compose one isolated candidate artifact",()=>{
 const {buildDevelopmentSelectionCandidate}=require("../command-module/work-graph.js");
 const raw=JSON.stringify({task:"Add a scoped CLI and its deterministic test",paths:["scripts/cli.cjs","server/tests/cli.test.cjs"]});
 const selection={disposition:"PLAN",requirements:[{requirement_indices:[0],verification:"CLI and test satisfy the request"}],tasks:[{capability:"candidate",task:"Add CLI",depends_on:[],paths:["scripts/cli.cjs"],requirements:[0]},{capability:"candidate",task:"Add test",depends_on:[0],paths:["server/tests/cli.test.cjs"],requirements:[0]}],delivery:{mode:"CANDIDATE_ONLY",requirement:0},unknowns:[]};
 const plan=buildDevelopmentSelectionCandidate(selection,raw),graph=plan.model_selection.work_graph,candidates=graph.filter(task=>task.kind==="candidate");
 assert.equal(candidates.length,2);
 assert.deepEqual(candidates.map(task=>task.paths),[["scripts/cli.cjs"],["server/tests/cli.test.cjs"]]);
 assert.deepEqual(graph.find(task=>task.task_id==="candidate_compose").depends_on,candidates.map(task=>task.task_id));
 assert.deepEqual(graph.find(task=>task.task_id==="candidate_verify").depends_on,["candidate_compose"]);
});

test("development graph deduplicates shared verification clauses per task",()=>{
 const {buildDevelopmentSelectionCandidate}=require("../command-module/work-graph.js");
 const raw=JSON.stringify({task:"Create a CLI; preserve behavior; candidate only",paths:["scripts/cli.cjs"]});
 const selection={disposition:"PLAN",requirements:[{requirement_indices:[0],verification:"Run the configured candidate checks"},{requirement_indices:[1],verification:"Run the configured candidate checks"},{requirement_indices:[2],verification:"Run the configured candidate checks"}],tasks:[{capability:"candidate",task:"Create the CLI",depends_on:[],paths:["scripts/cli.cjs"],requirements:[0,1,2]}],delivery:{mode:"CANDIDATE_ONLY",requirement:0},unknowns:[]};
 const graph=buildDevelopmentSelectionCandidate(selection,raw).model_selection.work_graph;
 for(const task of graph)assert.equal(task.verification,"Run the configured candidate checks",task.task_id);
});

test("saved planner graph acceptance links are repaired mechanically without changing task meaning",()=>{
  const catalog=[{acceptance_id:"req_0",requirement:"Create the candidate",verification:"Candidate exists"},{acceptance_id:"req_1",requirement:"Run the checks",verification:"Checks pass"}];
  const graph=[
    {task_id:"candidate",kind:"candidate",role:"patch_engineer",depends_on:[],paths:["src/new.cjs"],deliverable:"Create the candidate; Run the checks",verification:"Candidate exists",acceptance_ids:["req_0"]},
    {task_id:"verify",kind:"verification",role:"tool",depends_on:["candidate"],paths:[],deliverable:"Run the checks",verification:"Checks pass",acceptance_ids:["req_0"]},
    {task_id:"review",kind:"review",role:"local_reviewer",depends_on:["verify"],paths:[],deliverable:"Review the candidate",verification:"Independent review",acceptance_ids:["req_0"]}
  ];
  const candidate={disposition:"PLAN",expected_decision:"Create the candidate",action_plan:["candidate"],model_selection:{roles:["patch_engineer","local_reviewer"],policy:"test",work_graph:graph,acceptance_catalog:catalog},tool_selection:"Sandbox",correction:"No apply",verification:"Checks",completion_criteria:"Candidate reviewed",evidence_refs:[],unknowns:[]};
  const repaired=repairDevelopmentAcceptanceBindings(candidate);
  assert.equal(repaired.changed,true);
  assert.deepEqual(repaired.candidate.model_selection.work_graph.map(t=>t.acceptance_ids),[["req_0","req_1"],["req_0","req_1"],["req_0","req_1"]]);
  assert.deepEqual(repaired.candidate.model_selection.work_graph.map(t=>[t.task_id,t.depends_on,t.paths]),graph.map(t=>[t.task_id,t.depends_on,t.paths]));
});


test("saved planner graph acceptance repair fails closed when a catalog row has no deterministic task anchor",()=>{
 const catalog=[{acceptance_id:"req_0",requirement:"Create the candidate",verification:"Candidate exists"},{acceptance_id:"req_1",requirement:"Unrelated semantic obligation",verification:"Unrelated check"}];
 const graph=[{task_id:"candidate",kind:"candidate",role:"patch_engineer",depends_on:[],paths:["src/new.cjs"],deliverable:"Create the candidate",verification:"Candidate exists",acceptance_ids:["req_0"]},{task_id:"verify",kind:"verification",role:"tool",depends_on:["candidate"],paths:[],deliverable:"Run the checks",verification:"Checks pass",acceptance_ids:["req_0"]},{task_id:"review",kind:"review",role:"local_reviewer",depends_on:["verify"],paths:[],deliverable:"Review the candidate",verification:"Independent review",acceptance_ids:["req_0"]}];
 const candidate={disposition:"PLAN",model_selection:{work_graph:graph,acceptance_catalog:catalog}};
 const repaired=repairDevelopmentAcceptanceBindings(candidate);
 assert.equal(repaired.changed,false);
 assert.equal(repaired.reason,"catalog_unassigned");
 assert.strictEqual(repaired.candidate,candidate);
});


test("saved planner graph acceptance repair binds multiple candidate Works before composition",()=>{
 const catalog=[{acceptance_id:"req_0",requirement:"Create CLI",verification:"CLI exists"},{acceptance_id:"req_1",requirement:"Add test",verification:"test passes"}];
 const graph=[
  {task_id:"candidate_cli",kind:"candidate",role:"patch_engineer",depends_on:[],paths:["scripts/cli.cjs"],deliverable:"Create CLI",verification:"CLI exists",acceptance_ids:[]},
  {task_id:"candidate_test",kind:"candidate",role:"patch_engineer",depends_on:[],paths:["server/tests/cli.cjs"],deliverable:"Add test",verification:"test passes",acceptance_ids:[]},
  {task_id:"candidate_compose",kind:"tool",role:"tool",depends_on:["candidate_cli","candidate_test"],paths:["scripts/cli.cjs","server/tests/cli.cjs"],deliverable:"Compose candidates",verification:"Candidates are non-conflicting",acceptance_ids:[]},
  {task_id:"verify",kind:"verification",role:"tool",depends_on:["candidate_compose"],paths:[],deliverable:"Run checks",verification:"Checks pass",acceptance_ids:[]},
  {task_id:"review",kind:"review",role:"local_reviewer",depends_on:["verify"],paths:[],deliverable:"Review candidate",verification:"Independent review",acceptance_ids:[]}
 ];
 const candidate={disposition:"PLAN",model_selection:{work_graph:graph,acceptance_catalog:catalog}};
 const repaired=repairDevelopmentAcceptanceBindings(candidate);
 assert.equal(repaired.changed,true);
 const next=repaired.candidate.model_selection.work_graph;
 assert.deepEqual(next.filter(t=>t.kind==="candidate").map(t=>t.acceptance_ids),[["req_0"],["req_1"]]);
 assert.deepEqual(next.find(t=>t.task_id==="candidate_compose").acceptance_ids,["req_0","req_1"]);
 assert.deepEqual(next.find(t=>t.task_id==="verify").acceptance_ids,["req_0","req_1"]);
 assert.deepEqual(next.find(t=>t.task_id==="review").acceptance_ids,["req_0","req_1"]);
});

test("development delivery keeps semantic mode and mechanically binds a unique original boundary",()=>{
 const {normalizeDevelopmentSelection,scopedDevelopmentRequirementInventory}=require("../command-module/work-graph.js");
 const raw=JSON.stringify({task:"候補を作成する。候補は適用せず、",paths:["scripts/candidate.cjs"]});
 const inventory=scopedDevelopmentRequirementInventory(raw);
 const selection={disposition:"PLAN",requirements:inventory.map((_,i)=>({join_previous:false,verification:"verify "+i})),tasks:[{key:"candidate",capability:"candidate",task:"Create candidate",depends_on:[],paths:["scripts/candidate.cjs"],requirements:inventory.map(row=>row.id)}],delivery:{mode:"CANDIDATE_ONLY",requirement_id:"unknown_original_requirement"},unknowns:[]};
 const normalized=normalizeDevelopmentSelection(selection,raw);
 assert.equal(normalized.delivery.mode,"CANDIDATE_ONLY");
 assert.equal(normalized.delivery.requirement,inventory.findIndex(row=>row.text.includes("候補は適用せず")));
});

test("empty delivery ID is mechanically bound from a unique explicit boundary",()=>{
 const {normalizeDevelopmentSelection}=require("../command-module/work-graph.js");
 const raw=JSON.stringify({task:"Create a candidate and do not apply it",paths:["scripts/candidate.cjs"]});
 const selection={disposition:"PLAN",requirements:[{join_previous:false,verification:"candidate exists"}],tasks:[{key:"candidate",capability:"candidate",task:"Create candidate",depends_on:[],paths:["scripts/candidate.cjs"],requirements:["r0"]}],delivery:{mode:"CANDIDATE_ONLY",requirement_id:""},unknowns:[]};
 assert.equal(normalizeDevelopmentSelection(selection,raw).delivery.requirement,0);
});

test("development selection schema binds delivery IDs to the immutable inventory and orders semantic fields first",()=>{
 const schema=developmentSelectionResponseFormat({requirementIds:["r0","r1"]}).schema;
 assert.deepEqual(Object.keys(schema.properties),["requirements","tasks","unknowns","disposition","delivery"]);
 assert.deepEqual(schema.properties.delivery.properties.requirement_id.enum,[""]);
 assert.equal(developmentSelectionResponseFormat().schema.properties.delivery.properties.requirement_id.type,"string");
});

test("development selection accepts compact positional tasks and derives mechanical fields",()=>{
 const {normalizeDevelopmentSelection,developmentSelectionResponseFormat}=require("../command-module/work-graph.js");
 const raw=JSON.stringify({task:"Create a function export; preserve existing caller; return candidate only",paths:["scripts/cli.cjs","server/tests/cli.test.cjs"]});
 const selection={disposition:"PLAN",requirements:[{join_previous:false,verification:"CLI works"},{join_previous:false,verification:"test covers it"},{join_previous:false,verification:"no apply"}],tasks:[
   {capability:"source",task:"Inspect existing callers",depends_on:[],requirements:[0,1]},
   {capability:"candidate",task:"Create CLI and test",depends_on:[0],requirements:[0,1,2]}
 ],delivery:{mode:"CANDIDATE_ONLY",requirement_id:""},unknowns:[]};
 const normalized=normalizeDevelopmentSelection(selection,raw);
 assert.deepEqual(normalized.tasks,[
   {capability:"source",task:"Inspect existing callers",depends_on:[],paths:[],requirements:[0,1]},
   {capability:"candidate",task:"Create CLI and test",depends_on:[0],paths:["scripts/cli.cjs","server/tests/cli.test.cjs"],requirements:[0,1,2]}
 ]);
 const schema=developmentSelectionResponseFormat().schema.properties.tasks.items;
 assert.deepEqual(schema.required,["capability","task","depends_on"]);
 assert.equal(Object.hasOwn(schema.properties,"key"),false);
});
