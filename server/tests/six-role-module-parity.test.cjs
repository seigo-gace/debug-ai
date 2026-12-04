"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {MODULES,getRoleModule}=require("../role-modules/index.js");
const {ROLES,EXTERNAL_REVIEW_POINTS}=require("../roles.js");
const {ROLE_CONTRACTS}=require("../control/role-contracts.js");
const {ROLE_SEMANTIC_RULES}=require("../control/role-output-validator.js");
const {getRoleRuntimeBudget}=require("../control/role-runtime-budgets.js");
const {getModelOutputHardCeilingForRole}=require("../control/model-profiles.js");

test("six logical modules reuse exact current role, contract, semantic and budget objects",()=>{
  assert.deepEqual(Object.keys(MODULES),Object.keys(ROLES));
  assert.equal(Object.keys(MODULES).length,6);
  assert.equal(new Set(Object.values(MODULES)).size,6);
  assert.equal(new Set(Object.values(ROLES).map(r=>r.backend_model)).size,4);
  assert.deepEqual(EXTERNAL_REVIEW_POINTS,["hypothesis","final"]);
  for(const role of Object.keys(ROLES)){
    const unit=getRoleModule(role);
    assert.ok(Object.isFrozen(unit)&&Object.isFrozen(unit.execution));
    assert.equal(unit.role_id,role);
    assert.strictEqual(unit.profile,ROLES[role]);
    assert.strictEqual(unit.contract,ROLE_CONTRACTS[role]);
    assert.strictEqual(unit.semantic,ROLE_SEMANTIC_RULES[role]);
    assert.strictEqual(unit.budget,getRoleRuntimeBudget(role));
    assert.equal(unit.budget.max_tokens,getModelOutputHardCeilingForRole(role));
    assert.equal(typeof unit.execution.invokeReadOnly,"function");
    assert.equal(typeof unit.execution.invokeDirect,"function");
  }
  assert.throws(()=>getRoleModule("nonexistent"),/ROLE_MODULE_NOT_FOUND/);
  assert.throws(()=>getRoleModule("__proto__"),/ROLE_MODULE_NOT_FOUND/);
});

test("each module executes with exactly its own model role and the current deadline budget",async()=>{
  for(const role of Object.keys(ROLES)){
    const module=getRoleModule(role),calls=[];
    const aiCore={call:async(id,request)=>{calls.push({id,request});return{success:true};}};
    const before=Date.now();
    const response=await module.execution.invokeDirect({aiCore,system:"current contract",user:"real task evidence"});
    assert.deepEqual(response,{success:true});
    assert.equal(calls.length,1);
    assert.equal(calls[0].id,role);
    assert.equal(calls[0].request.maxTokens,module.budget.max_tokens);
    assert.equal(calls[0].request.timeoutMsOverride,module.budget.turn_timeout_ms);
    assert.ok(calls[0].request.deadlineAt>=before+module.budget.turn_timeout_ms);
    assert.ok(calls[0].request.deadlineAt<=Date.now()+module.budget.turn_timeout_ms);
    assert.equal(calls[0].request.system,"current contract");
    assert.equal(calls[0].request.user,"real task evidence");
  }
});

test("read-only module pins role and reuses shared canonical tool and output validator",async()=>{
  const called=[];
  const aiCore={call:async(role,request)=>{called.push({role,request});return{content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:["source not available"]})};}};
  const result=await getRoleModule("code_scout").execution.invokeReadOnly({
    aiCore,role:"patch_engineer",system:"Code Scout read-only",user:"local code inspection",baseEvidenceIds:[],registeredEvidence:[]
  });
  assert.equal(called.length,1);
  assert.equal(called[0].role,"code_scout","caller cannot switch module identity");
  assert.equal(result.validated_output.unknowns[0],"source not available");
  assert.equal(result.tool_loop.total_calls,0);
});

test("all six original modules bind explicit local model without replacing execution contracts",async()=>{
  for(const role of Object.keys(ROLES)){
    const calls=[],aiCore={callRoleModel:async(...args)=>{calls.push(args);return {success:true};}};
    const unit=getRoleModule(role);
    for(const model of ["coder","qwen35"]){
      await unit.execution.invokeDirect({aiCore,executionModel:model,system:"role test",user:"synthetic task"});
      const [id,selected,request]=calls.at(-1);
      assert.equal(id,role);assert.equal(selected,model);
      assert.equal(request.maxTokens,unit.budget.max_tokens);
    }
  }
});
test("read-only module still validates the original role output under model switch",async()=>{
  const calls=[],aiCore={callRoleModel:async(...args)=>{calls.push(args);return {content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:["source not available"]})};}};
  const out=await getRoleModule("code_scout").execution.invokeReadOnly({aiCore,executionModel:"qwen35",role:"patch_engineer",system:"role test",user:"synthetic task",baseEvidenceIds:[],registeredEvidence:[]});
  assert.equal(calls[0][0],"code_scout");assert.equal(calls[0][1],"qwen35");assert.equal(out.validated_output.unknowns[0],"source not available");
});

test("promoted Qwen plan binding is enforced on direct and read-only role calls",async()=>{
  const identity={schema:"gace.ai-core.inference-weight/v1",gate_model:"qwen35",model_id:"Qwen/Qwen3.5-4B",status:"PROMOTED_VERIFIED",binding_digest:"1".repeat(64),gguf_sha256:"2".repeat(64),base_gguf_sha256:"3".repeat(64),promotion_receipt_digest:"4".repeat(64),backend_instance_sha256:"5".repeat(64)};
  const calls=[];let returned=identity;
  const aiCore={callRoleModel:async(role,model,options)=>{calls.push({role,model,options});return {weight_identity:returned,content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:["source not available"]})};}};
  const unit=getRoleModule("code_scout").execution;
  const input={aiCore,executionModel:"qwen35",expectedWeightIdentity:identity,system:"role test",user:"synthetic task",baseEvidenceIds:[],registeredEvidence:[]};
  await unit.invokeDirect(input);
  await unit.invokeReadOnly(input);
  assert.equal(calls.length,2);
  for(const call of calls)assert.equal(call.options.expectedWeightBinding,identity.binding_digest);
  returned={...identity,binding_digest:"6".repeat(64)};
  await assert.rejects(unit.invokeDirect(input),/INFERENCE_WEIGHT_BINDING_MISMATCH/);
  returned=undefined;
  await assert.rejects(unit.invokeDirect(input),/INFERENCE_WEIGHT_IDENTITY_INVALID/);
  assert.throws(()=>unit.invokeDirect({...input,executionModel:"coder"}),/ROLE_WEIGHT_BINDING_INVALID/);
});

test("Coder promotion binding works after nonresident readback and rejects changed promotion",async()=>{
 const {coderWeightBindingFromStatus}=require("../command-module/teaching-weight-registry.js");
 const binding={model_id:"coder-test",binding_digest:"a".repeat(64),promotion_receipt_digest:"b".repeat(64)};
 const expectedCoderBinding=coderWeightBindingFromStatus({schema:"debugai.teaching-weight-status/v2",weight_status:"PROMOTED_NOT_RESIDENT",stages:{PROMOTED:"PASS"},promotion_binding:binding,weight_identity:null});
 const identity={schema:"gace.ai-core.inference-weight/v1",gate_model:"coder",model_id:"coder-test",status:"PROMOTED_VERIFIED",binding_digest:binding.binding_digest,promotion_receipt_digest:binding.promotion_receipt_digest,gguf_sha256:"c".repeat(64),base_gguf_sha256:"d".repeat(64),backend_instance_sha256:"e".repeat(64)};
 let returned=identity;const calls=[];
 const aiCore={callRoleModel:async(role,model,options)=>{calls.push({role,model,options});return{weight_identity:returned,content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:["source not available"]})};}};
 const unit=getRoleModule("code_scout").execution;
 const input={aiCore,executionModel:"coder",expectedCoderBinding,system:"role test",user:"synthetic task",baseEvidenceIds:[],registeredEvidence:[]};
 await unit.invokeDirect(input);await unit.invokeReadOnly(input);
 assert.equal(calls.length,2);assert.ok(calls.every(c=>c.options.expectedWeightBinding===binding.binding_digest));
 returned={...identity,promotion_receipt_digest:"f".repeat(64)};
 await assert.rejects(unit.invokeDirect(input),/ROLE_CODER_PROMOTION_MISMATCH/);
 returned={...identity,binding_digest:"f".repeat(64)};
 await assert.rejects(unit.invokeDirect(input),/INFERENCE_WEIGHT_BINDING_MISMATCH/);
 returned=undefined;await assert.rejects(unit.invokeDirect(input),/INFERENCE_WEIGHT_IDENTITY_INVALID/);
 returned=identity;await assert.rejects(unit.invokeDirect({...input,expectedCoderBinding:null}),/ROLE_CODER_PROMOTION_MISMATCH/);
 returned={schema:identity.schema,gate_model:"coder",model_id:"coder-test",status:"NOT_VERIFIED"};
 await unit.invokeDirect({...input,expectedCoderBinding:null});
 assert.throws(()=>coderWeightBindingFromStatus({weight_status:"UNAVAILABLE"}),/CODER_WEIGHT_READBACK_INVALID/);
});

 test("all QWEN_CODER roles preserve their configured model and reject unplanned Qwen promotion",async()=>{
 const {executionModelForRole}=require("../roles.js");
 const baseline={schema:"gace.ai-core.inference-weight/v1",gate_model:"qwen35",model_id:"Qwen/Qwen3.5-4B",status:"NOT_VERIFIED"};
 const promoted={...baseline,status:"PROMOTED_VERIFIED",binding_digest:"1".repeat(64),gguf_sha256:"2".repeat(64),base_gguf_sha256:"3".repeat(64),promotion_receipt_digest:"4".repeat(64),backend_instance_sha256:"5".repeat(64)};
 const expected={code_scout:"coder",causal_scout:"qwen35",researcher:"qwen35",diagnoser:"qwen35",patch_engineer:"coder",local_reviewer:"qwen35"};
 for(const role of Object.keys(expected)){
   const model=executionModelForRole(role,"QWEN_CODER");assert.equal(model,expected[role]);
   let identity=baseline;
   const aiCore={callRoleModel:async(id,route,opts)=>{assert.equal(id,role);assert.equal(route,model);return {weight_identity:identity};}};
   const input={aiCore,executionModel:model,system:"role test",user:"synthetic task",...(model==="qwen35"?{expectedWeightIdentity:baseline}:{})};
   await getRoleModule(role).execution.invokeDirect(input);
   if(model==="qwen35"){
     identity=promoted;await assert.rejects(getRoleModule(role).execution.invokeDirect(input),/ROLE_QWEN_WEIGHT_STATE_MISMATCH/);
     identity=undefined;await assert.rejects(getRoleModule(role).execution.invokeDirect(input),/INFERENCE_WEIGHT_IDENTITY_INVALID/);
   }
 }
});
