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
    commandModelStatus: () => ({configured_models: ["deepseek4b", "dasd4b"]}),
    callCommandModel: async (model, opts) => {
      ai.last = {model, opts};
      return {content: JSON.stringify(plan), telemetry: {prompt_tokens: 1, completion_tokens: 1}};
    },
  };
  await createCommandModule({aiCore: ai}).evaluate({
    packet: localTaskPacket({
      case_id: "consult_bind_arbitrate",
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
