"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {createWorkflow} = require("../workflow.js");
const {localTaskPacket} = require("../command-module/index.js");

function resolveArbitratorModel({consultationBinding, savedArbitration, configuredModels, planningModel}) {
  return savedArbitration?.binding === consultationBinding && typeof savedArbitration.arbitrator_model === "string"
    ? savedArbitration.arbitrator_model
    : (configuredModels.includes("dasd4b") ? "dasd4b" : planningModel);
}

test("arbitration prefers dasd4b when configured and no recorded model", () => {
  const model = resolveArbitratorModel({
    consultationBinding: "bind",
    savedArbitration: null,
    configuredModels: ["deepseek4b", "dasd4b"],
    planningModel: "deepseek4b",
  });
  assert.equal(model, "dasd4b");
});

test("arbitration falls back to planning model when dasd4b is not configured", () => {
  const model = resolveArbitratorModel({
    consultationBinding: "bind",
    savedArbitration: null,
    configuredModels: ["deepseek4b"],
    planningModel: "deepseek4b",
  });
  assert.equal(model, "deepseek4b");
});

test("resume keeps recorded arbitrator model even when dasd4b becomes available", () => {
  const model = resolveArbitratorModel({
    consultationBinding: "bind",
    savedArbitration: {binding: "bind", arbitrator_model: "deepseek4b"},
    configuredModels: ["deepseek4b", "dasd4b"],
    planningModel: "deepseek4b",
  });
  assert.equal(model, "deepseek4b");
});

test("command evaluate invokes dasd4b for arbitration packet budgets", async () => {
  const {createCommandModule} = require("../command-module/index.js");
  const plan = {
    disposition: "NEEDS_EVIDENCE",
    unknowns: ["needs test"],
    evidence_refs: [],
    model_selection: {roles: [], policy: "necessary"},
    tool_selection: "none",
    correction: "none",
    verification: "evidence",
    completion_criteria: "resolved",
    expected_decision: "diagnosis",
    action_plan: ["review"],
  };
  const ai = {
    planning_model:"deepseek4b",
    commandModelStatus: () => ({configured_models: ["deepseek4b", "dasd4b"]}),
    callCommandModel: async (model, opts) => {
      ai.last = {model, opts};
      return {content: JSON.stringify(plan), telemetry: {prompt_tokens: 1, completion_tokens: 1}};
    },
  };
  await createCommandModule({aiCore: ai}).evaluate({
    packet: localTaskPacket({
      case_id: "consult_"+"b".repeat(24)+"_arbitrate",
      instruction: "arbitrate",
      context: "{}",
      evidence: [],
      data_class: "LOCAL_ONLY",
    }),
    mode: "QWEN_ONLY",
    deadlineAt: Date.now() + 60000,
    maxTokensByModel: {dasd4b: 512},
    commandModel: "dasd4b",
  });
  assert.equal(ai.last.model, "dasd4b");
  void createWorkflow;
});
test("DASD advisory arbitration validates a graph without expanding its execution authority", async()=>{
 const {createCommandModule}=require("../command-module/index.js");
 const id="EVI_"+"a".repeat(24);
 const task={task_id:"cause",kind:"diagnosis",role:"diagnoser",depends_on:[],paths:[],deliverable:"Reassess failed candidate",verification:"Use actual failure",acceptance_ids:["A1"]};
 const decision={disposition:"PLAN",unknowns:[],evidence_refs:[id],model_selection:{roles:["diagnoser"],policy:"advisory",work_graph:[task]},tool_selection:"existing evidence",correction:"revise cause",verification:"independent review",completion_criteria:"advisory",expected_decision:"diagnosis",action_plan:["reassess"]};
 let answer=decision,observed;
 const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b","dasd4b"]}),callCommandModel:async(model,opts)=>{observed={model,opts};return {content:JSON.stringify(answer)};}};
 const command=createCommandModule({aiCore:ai});
 const evaluate=(case_id="consult_"+"a".repeat(24)+"_arbitrate")=>command.evaluate({packet:localTaskPacket({case_id,instruction:"Advisory arbitration",context:"{}",evidence:[{evidence_id:id,observation:"Actual candidate failure"}],data_class:"LOCAL_ONLY"}),mode:"QWEN_ONLY",deadlineAt:Date.now()+60000,maxTokensByModel:{dasd4b:512},commandModel:"dasd4b"});
 const accepted=await evaluate();
 assert.equal(accepted.state,"CANDIDATE_ONLY");assert.equal(accepted.execution_authority,"NONE");assert.deepEqual(accepted.selected_candidate,decision);assert.equal(observed.model,"dasd4b");assert.equal(observed.opts.outputEnvelope,require("../command-module/index.js").PERSONAL_ADVISORY_ENVELOPE);
 answer={...decision,model_selection:{roles:["patch_engineer"],policy:"advisory",work_graph:[{...task,kind:"candidate",role:"patch_engineer",paths:["x.js"]}]}};
 assert.equal((await evaluate()).selected_candidate,null);
 answer=decision;assert.equal((await evaluate("ordinary_dasd")).selected_candidate,null);
 answer={...decision,evidence_refs:["EVI_"+"b".repeat(24)]};assert.equal((await evaluate()).selected_candidate,null);
});

test("explicit DASD invalid advisory never dispatches ordinary planner correction even when its budget exists",async()=>{
 const {createCommandModule,PERSONAL_ADVISORY_ENVELOPE}=require("../command-module/index.js"),models=require("../roles.js").PERSONAL_MODEL_IDS;
 const id="EVI_"+"a".repeat(24);
 const task={task_id:"exact",kind:"diagnosis",role:"diagnoser",depends_on:[],paths:[],deliverable:"Reassess the exact cause",verification:"Actual evidence",acceptance_ids:["A1"]};
 const candidate={disposition:"PLAN",unknowns:[],evidence_refs:[id],model_selection:{roles:["diagnoser"],policy:"advisory",work_graph:[task]},tool_selection:"none",correction:"correct cause",verification:"independent review",completion_criteria:"advice only",expected_decision:"diagnosis",action_plan:["reassess"]};
 const observed=[];
 let defect="field";
 const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b","dasd4b"]}),callCommandModel:async(model,opts)=>{
  observed.push({model,opts});assert.equal(opts.outputEnvelope,PERSONAL_ADVISORY_ENVELOPE);
  return {content:JSON.stringify(defect==="field"?{...candidate,verification:["wrong type"]}:defect==="graph"?{...candidate,model_selection:{...candidate.model_selection,work_graph:[{...task,depends_on:["missing"]}]}}:candidate),
          model_id:defect==="identity"?models.deepseek4b:models[model]};
 }};
 const input={packet:localTaskPacket({case_id:"consult_"+"c".repeat(24)+"_arbitrate",instruction:"Compare the material evidence",context:"{}",evidence:[{evidence_id:id,observation:"observed failure"}],data_class:"LOCAL_ONLY"}),
  mode:"QWEN_ONLY",deadlineAt:Date.now()+60000,maxTokensByModel:{dasd4b:1024,deepseek4b:1024},commandModel:"dasd4b"};
 for(const failure of ["field","graph","identity"]){
  defect=failure;observed.length=0;
  const result=await createCommandModule({aiCore:ai}).evaluate(input);
  assert.equal(result.state,"BLOCKED");assert.equal(result.selected_candidate,null);
  assert.deepEqual(observed.map(x=>x.model),["dasd4b"]);assert.equal(result.calls.length,1);
  if(failure==="identity")assert.equal(result.reason,"PERSONAL_ARBITRATION_MODEL_MISMATCH");
 }
});
test("intentionally selected planner fallback uses exactly the same diagnostic advisory contract, not normal planning",async()=>{
 const {createCommandModule,PERSONAL_ADVISORY_ENVELOPE}=require("../command-module/index.js");
 const model="deepseek4b",model_id=require("../roles.js").PERSONAL_MODEL_IDS[model],ref="EVI_"+"b".repeat(24);
 const t={task_id:"one",kind:"diagnosis",role:"diagnoser",depends_on:[],paths:[],deliverable:"Consider correction",verification:"Independent review",acceptance_ids:["A"]};
 const candidate={disposition:"PLAN",unknowns:[],evidence_refs:[ref],model_selection:{roles:["diagnoser"],policy:"advisory",work_graph:[t]},tool_selection:"none",correction:"reassess",verification:"test",completion_criteria:"advisory",expected_decision:"one",action_plan:["observe"]};
 const calls=[];let answer=candidate;
 const ai={planning_model:model,commandModelStatus:()=>({configured_models:[model]}),callCommandModel:async(m,o)=>{calls.push({m,o});return{content:JSON.stringify(answer),model_id};}};
 const input={packet:localTaskPacket({case_id:"consult_"+"d".repeat(24)+"_arbitrate",instruction:"Advisory fallback",context:"{}",evidence:[{evidence_id:ref,observation:"observed"}],data_class:"LOCAL_ONLY"}),mode:"QWEN_ONLY",deadlineAt:Date.now()+60000,maxTokensByModel:{[model]:1024},commandModel:model};
 const out=await createCommandModule({aiCore:ai}).evaluate(input);
 assert.equal(out.selected_candidate.disposition,"PLAN");assert.equal(out.execution_authority,"NONE");assert.equal(calls[0].o.outputEnvelope,PERSONAL_ADVISORY_ENVELOPE);
 answer={...candidate,model_selection:{...candidate.model_selection,roles:["patch_engineer"],work_graph:[{...t,kind:"candidate",role:"patch_engineer"}]}};
 const bad=await createCommandModule({aiCore:ai}).evaluate(input);
 assert.equal(bad.selected_candidate,null);assert.equal(calls.length,2);
});
test("arbitrary non-advisory case cannot even invoke DASD command",async()=>{
 const {createCommandModule}=require("../command-module/index.js");let count=0;
 const ai={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["dasd4b","deepseek4b"]}),callCommandModel:async()=>{count++;throw Error("not admitted");}};
 const result=await createCommandModule({aiCore:ai}).evaluate({packet:localTaskPacket({case_id:"ordinary",instruction:"Ordinary task",context:"",evidence:[],data_class:"LOCAL_ONLY"}),mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{dasd4b:512},commandModel:"dasd4b"});
 assert.equal(result.state,"BLOCKED");assert.equal(result.reason,"PERSONAL_ARBITRATION_HANDOFF_INVALID");assert.equal(count,0);
});
