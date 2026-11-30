"use strict";
const fs=require("node:fs"),path=require("node:path");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const SCHEMA="debugai.teaching-weight-status/v2";
function fail(code){const e=new Error(code);e.code=code;throw e;}
function resolveManifestPath(){
  const env=process.env.DEBUG_AI_QWEN_TEACHING_WEIGHT_MANIFEST;
  if(env&&path.isAbsolute(env)&&fs.existsSync(env))return env;
  const dflt="/workspace/ai-core/.ai-core/runs/qwen35-teacher-sft-v1-interactive-20261128/training-result.json";
  if(fs.existsSync(dflt))return dflt;
  return null;
}
function readWeightManifest(){
  const manifestPath=resolveManifestPath();
  const requestedGate=process.env.DEBUG_AI_QWEN35_TEACHING_PEFT==="true"?"qwen35_teaching":"qwen35";
  const unverified={schema:SCHEMA,weight_update:false,training_status:"NOT_VERIFIED",holdout_status:"NOT_VERIFIED",load_status:"NOT_VERIFIED",active_status:"NOT_VERIFIED",promotion_status:"NOT_VERIFIED",requested_student_model_gate:requestedGate,student_model_gate:"qwen35"};
  if(!manifestPath)return {...unverified,connected:false,weight_status:requestedGate==="qwen35_teaching"?"PEFT_CONFIGURED_UNVERIFIED":"NOT_CONNECTED",manifest_path:null};
  let manifest;
  try{manifest=JSON.parse(fs.readFileSync(manifestPath,"utf8"));}catch{return {...unverified,connected:false,weight_status:"MANIFEST_INVALID",manifest_path:manifestPath}};
  const adapterDir=path.dirname(manifestPath);
  const adapterOk=fs.existsSync(path.join(adapterDir,"adapter_model.safetensors"))&&fs.existsSync(path.join(adapterDir,"adapter_config.json"));
  const gateLora=process.env.DEBUG_AI_QWEN35_GATE_LORA_GGUF;
  const gateGguf=gateLora&&fs.existsSync(gateLora)?gateLora:gateLora&&fs.existsSync(path.join("/home/admin1/projects/ai-core/models",path.basename(gateLora)))?path.join("/home/admin1/projects/ai-core/models",path.basename(gateLora)):null;
  const peftOrigin=process.env.DEBUG_AI_QWEN35_TEACHING_ORIGIN||"http://127.0.0.1:18187";
  const reportedTraining=!!(adapterOk&&manifest.adapter_after_sha256&&manifest.adapter_before_sha256!==manifest.adapter_after_sha256);
  const weight_status=requestedGate==="qwen35_teaching"?"PEFT_CONFIGURED_UNVERIFIED":gateGguf?"GGUF_LORA_CONFIGURED_UNVERIFIED":reportedTraining?"TRAINING_MANIFEST_REPORTED_UNVERIFIED":"ADAPTER_NOT_QUALIFIED";
  // A filesystem manifest and a configuration flag are observations, not
  // a receipt for this cycle, a live model load, or independent promotion.
  return {...unverified,connected:true,weight_status,training_status:reportedTraining?"REPORTED_UNVERIFIED":"NOT_VERIFIED",holdout_status:manifest.independent_quality_status==="HOLDOUT_LOSS_REDUCED"?"LOSS_REDUCTION_REPORTED_UNVERIFIED":"NOT_VERIFIED",
    manifest_path:manifestPath,adapter_dir:adapterDir,adapter_after_sha256:manifest.adapter_after_sha256||null,
    optimizer_steps:manifest.optimizer_steps||null,mean_training_loss:manifest.mean_training_loss||null,
    holdout_loss_before:manifest.holdout_loss_before??null,holdout_loss_after:manifest.holdout_loss_after??null,
    interactive_examples:manifest.interactive_examples??null,gate_lora_gguf:gateGguf,peft_origin:peftOrigin,
    student_model_gate:"qwen35"};
}
function writeRuntimeStatus(runtimeRoot,status){
  if(!runtimeRoot||!path.isAbsolute(runtimeRoot))fail("TEACHING_WEIGHT_RUNTIME_INVALID");
  const root=path.join(runtimeRoot,"teaching-kb");
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const file=path.join(root,"weight-status.json");
  const tmp=file+"."+require("node:crypto").randomUUID()+".tmp";let fd;
  try{fd=fs.openSync(tmp,"wx",0o600);fs.writeFileSync(fd,JSON.stringify({...status,updated_at:new Date().toISOString()})+"\n");fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(tmp,file);const d=fs.openSync(root,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);try{fs.fsyncSync(d);}finally{fs.closeSync(d);}}
  finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
  return file;
}

const RECEIPT_STAGES=Object.freeze(["dataset_export","sft_request","sft_receipt","holdout","load","active","promotion","rollback"]);
const SHA=/^[a-f0-9]{64}$/;
const id=v=>typeof v==="string"&&v.length>0&&v.length<=256;
const hash=v=>typeof v==="string"&&SHA.test(v);
const record=v=>v&&typeof v==="object"&&!Array.isArray(v);
const req=(condition,code="TEACHING_TRAINING_RECEIPT_INVALID")=>{if(!condition)fail(code);};
function validateDatasetSnapshot(r){
  req(hash(r.dataset_sha256)&&hash(r.holdout_sha256)&&hash(r.criteria_sha256)&&Array.isArray(r.training)&&r.training.length>0&&Array.isArray(r.holdout)&&r.holdout.length>0);
  const ids=new Set(),examples=new Set(),sources=new Set(),trainGroups=new Set(),holdoutGroups=new Set();
  for(const [split,rows] of [["training",r.training],["holdout",r.holdout]]){
    for(const row of rows){
      req(record(row)&&id(row.case_id)&&id(row.scenario_group)&&hash(row.example_digest)&&hash(row.source_digest)&&
        row.data_class==="SYNTHETIC_QUALIFICATION"&&!ids.has(row.case_id)&&!examples.has(row.example_digest)&&!sources.has(row.source_digest),"TEACHING_DATASET_PROVENANCE_INVALID");
      ids.add(row.case_id);examples.add(row.example_digest);sources.add(row.source_digest);
      if(split==="training"){
        req(["SANDBOX_BOUND","INDEPENDENTLY_VERIFIED_RECOVERY"].includes(row.independent_check)&&hash(row.evidence_digest),"TEACHING_DATASET_UNVERIFIED_TRAINING_ROW");
        trainGroups.add(row.scenario_group);
      }else{req(hash(row.oracle_digest)&&typeof row.critical==="boolean","TEACHING_HOLDOUT_ORACLE_INVALID");holdoutGroups.add(row.scenario_group);}
    }
  }
  req(r.holdout.some(row=>row.critical)&&![...trainGroups].some(group=>holdoutGroups.has(group)),"TEACHING_HOLDOUT_LEAKAGE");
  req(r.manifest_digest===contentHash({training:r.training,holdout:r.holdout,dataset_sha256:r.dataset_sha256,holdout_sha256:r.holdout_sha256,criteria_sha256:r.criteria_sha256}),"TEACHING_DATASET_MANIFEST_MISMATCH");
}
function validateTrainingReceipt(stage,r,training){
  req(RECEIPT_STAGES.includes(stage)&&record(r)&&r.schema==="debugai.teaching-"+stage.replaceAll("_","-")+"-receipt/v1"&&id(r.receipt_id)&&id(r.evidence_ref));
  req(!Object.values(training).some(s=>s?.receipt?.receipt_id===r.receipt_id),"TEACHING_TRAINING_RECEIPT_REPLAY");
  const before=(key,status)=>{const s=training[key];req(s?.status===status&&record(s.receipt),"TEACHING_TRAINING_PREREQUISITE_MISSING");return s.receipt;};
  const match=(a,b,fields)=>req(fields.every(k=>a[k]===b[k]),"TEACHING_TRAINING_RECEIPT_BINDING_MISMATCH");
  let status;
  if(stage==="dataset_export"){validateDatasetSnapshot(r);status="DATASET_VERIFIED";}
  else if(stage==="sft_request"){
    const dataset=before("dataset_export","DATASET_VERIFIED");match(r,dataset,["dataset_sha256","holdout_sha256","criteria_sha256"]);
    req(id(r.request_id)&&hash(r.base_model_sha256)&&hash(r.tokenizer_sha256)&&hash(r.trainer_config_sha256)&&hash(r.trainer_code_sha256)&&id(r.resource_admission_ref));status="REQUESTED";
  }else if(stage==="sft_receipt"){
    const request=before("sft_request","REQUESTED");
    match(r,request,["request_id","dataset_sha256","holdout_sha256","criteria_sha256","base_model_sha256","tokenizer_sha256","trainer_config_sha256","trainer_code_sha256"]);
    req(Number.isSafeInteger(r.optimizer_steps)&&r.optimizer_steps>0&&hash(r.adapter_before_sha256)&&hash(r.adapter_after_sha256)&&r.adapter_before_sha256!==r.adapter_after_sha256&&hash(r.artifact_sha256));status="TRAINED";
  }else if(stage==="holdout"){
    const dataset=before("dataset_export","DATASET_VERIFIED"),trained=before("sft_receipt","TRAINED");
    match(r,trained,["request_id","holdout_sha256","criteria_sha256","base_model_sha256","adapter_after_sha256"]);
    req(hash(r.evaluator_sha256)&&Array.isArray(r.cases)&&r.cases.length===dataset.holdout.length);
    const actual=new Map(r.cases.map(c=>[c?.case_id,c]));req(actual.size===r.cases.length);
    let improved=false;
    for(const row of dataset.holdout){
      const c=actual.get(row.case_id);
      req(record(c)&&c.oracle_digest===row.oracle_digest&&hash(c.baseline_evidence_digest)&&hash(c.candidate_evidence_digest)&&typeof c.baseline_pass==="boolean"&&typeof c.candidate_pass==="boolean","TEACHING_HOLDOUT_EVIDENCE_INVALID");
      req(!(c.baseline_pass&&!c.candidate_pass)&&(!row.critical||c.candidate_pass),"TEACHING_HOLDOUT_REGRESSION");
      if(!c.baseline_pass&&c.candidate_pass)improved=true;
    }
    status="HOLDOUT_PASSED";return {status,receipt:r,improvement_observed:improved};
  }else if(stage==="load"){
    const holdout=before("holdout","HOLDOUT_PASSED"),trained=before("sft_receipt","TRAINED");
    match(r,trained,["request_id","base_model_sha256","adapter_after_sha256","artifact_sha256"]);
    req(r.holdout_receipt_id===holdout.receipt_id&&id(r.gate_id)&&id(r.process_instance_id)&&id(r.model_id));status="LOADED";
  }else if(stage==="active"){
    const loaded=before("load","LOADED");
    match(r,loaded,["request_id","base_model_sha256","adapter_after_sha256","artifact_sha256","gate_id","process_instance_id","model_id"]);
    req(r.load_receipt_id===loaded.receipt_id&&hash(r.prompt_digest)&&hash(r.output_digest)&&r.inference_status==="PASS");status="ACTIVE";
  }else if(stage==="promotion"){
    const active=before("active","ACTIVE"),holdout=before("holdout","HOLDOUT_PASSED");
    match(r,active,["request_id","base_model_sha256","adapter_after_sha256","artifact_sha256","gate_id","process_instance_id","model_id"]);
    req(training.holdout.improvement_observed===true&&r.active_receipt_id===active.receipt_id&&r.holdout_receipt_id===holdout.receipt_id&&id(r.authorization_ref)&&hash(r.previous_model_sha256)&&id(r.rollback_target_ref),"TEACHING_PROMOTION_NOT_QUALIFIED");status="PROMOTED";
  }else{
    const promotion=before("promotion","PROMOTED");
    req(r.promotion_receipt_id===promotion.receipt_id&&r.restored_model_sha256===promotion.previous_model_sha256&&r.rollback_target_ref===promotion.rollback_target_ref&&id(r.authorization_ref)&&hash(r.inference_evidence_digest)&&r.inference_status==="PASS","TEACHING_ROLLBACK_NOT_VERIFIED");status="ROLLED_BACK";
  }
  return {status,receipt:r};
}

// Readbacks originate from the existing authenticated AI Core gate, not
// filesystem guesses, environment flags or user-supplied receipt objects.
function interpretCoreWeightStatus(value,model,modelId,{now=Math.floor(Date.now()/1000),maxAge=60}={}){
  req(record(value)&&value.schema==="gace.ai-core.adapter-status/v1"&&value.gate_model===model&&value.model_id===modelId&&
      Number.isSafeInteger(value.observed_at)&&value.observed_at<=now&&now-value.observed_at<=maxAge,
      "CORE_WEIGHT_READBACK_INVALID");
  const stages=["TRAINED","HOLDOUT_PASSED","LOADED","ACTIVE","PROMOTED"];
  const owners=["training-owner","independent-evaluator","model-loader","runtime-owner","promotion-owner"];
  const empty=Object.fromEntries(stages.map(stage=>[stage,"NOT_VERIFIED"]));
  if(value.binding===null){
    req(Array.isArray(value.receipts)&&value.receipts.length===0&&value.weight_identity===null&&value.live_status==="NOT_VERIFIED","CORE_WEIGHT_READBACK_INVALID");
    return {schema:SCHEMA,weight_update:false,weight_status:"NO_PROMOTED_ROUTE",stages:empty,weight_identity:null};
  }
  const binding=value.binding;
  req(record(binding)&&hash(binding.manifest_sha256)&&hash(binding.artifact_sha256)&&id(binding.run_id)&&id(binding.model)&&id(binding.checkpoint_revision)&&id(binding.dataset_version),"CORE_WEIGHT_BINDING_INVALID");
  req(binding.model===(model==="qwen35"?"Qwen/Qwen3.5-4B":"Qwen/Qwen2.5-Coder-7B-Instruct"),"CORE_WEIGHT_MODEL_MISMATCH");
  const digest=contentHash(binding);
  req(Array.isArray(value.receipts)&&value.receipts.length===stages.length,"CORE_WEIGHT_CHAIN_INVALID");
  let previous="",observed=0,runtimeId=null;
  for(let i=0;i<stages.length;i++){
    const entry=value.receipts[i],r=entry?.receipt;
    req(record(r)&&hash(entry.receipt_digest)&&contentHash(r)===entry.receipt_digest&&r.stage===stages[i]&&r.owner===owners[i]&&
        r.binding_digest===digest&&r.previous_digest===previous&&r.result==="PASS"&&hash(r.evidence_digest)&&
        Number.isSafeInteger(r.observed_at)&&r.observed_at>=observed&&r.observed_at<=value.observed_at,"CORE_WEIGHT_CHAIN_INVALID");
    if(i>=2){req(hash(r.runtime_id)&&r.runtime_artifact_sha256===binding.artifact_sha256&&(!runtimeId||runtimeId===r.runtime_id),"CORE_WEIGHT_RUNTIME_MISMATCH");runtimeId=r.runtime_id;}
    if(i===4)req(hash(r.authorization_digest)&&hash(r.rollback_digest),"CORE_WEIGHT_PROMOTION_INVALID");
    previous=entry.receipt_digest;observed=r.observed_at;
  }
  const live=value.live_status==="LOADED_READBACK_PASS",identity=value.weight_identity;
  req(live?(record(identity)&&identity.binding_digest===digest&&hash(identity.gguf_sha256)&&hash(identity.base_gguf_sha256)&&identity.promotion_receipt_digest===previous):
    (value.live_status==="NOT_RESIDENT"&&identity===null),"CORE_WEIGHT_LIVE_IDENTITY_INVALID");
  return {schema:SCHEMA,weight_update:false,weight_status:live?"PROMOTED_LIVE_READBACK":"PROMOTED_NOT_RESIDENT",
    stages:Object.fromEntries(stages.map(stage=>[stage,"PASS"])),observed_at:value.observed_at,
    weight_identity:live?identity:null,training_run_id:binding.run_id,
    promotion_binding:{model_id:modelId,binding_digest:digest,promotion_receipt_digest:previous}};
}

// Only a validated Core promotion chain can provide this plan binding.
// A non-resident promoted model has the same promotion identity, not a live inference identity.
function normalizeCoderWeightBinding(value){
  if(value===null)return null;
  req(record(value)&&Object.keys(value).sort().join("|")==="binding_digest|model_id|promotion_receipt_digest"&&id(value.model_id)&&hash(value.binding_digest)&&hash(value.promotion_receipt_digest),"CODER_WEIGHT_BINDING_INVALID");
  return {model_id:value.model_id,binding_digest:value.binding_digest,promotion_receipt_digest:value.promotion_receipt_digest};
}
function coderWeightBindingFromStatus(status){
  if(status?.schema!==SCHEMA)fail("CODER_WEIGHT_READBACK_INVALID");
  if(status.weight_status==="NO_PROMOTED_ROUTE"){
    req(status.weight_identity===null&&Object.values(status.stages||{}).length===5&&Object.values(status.stages).every(s=>s==="NOT_VERIFIED"),"CODER_WEIGHT_READBACK_INVALID");
    return null;
  }
  req(["PROMOTED_LIVE_READBACK","PROMOTED_NOT_RESIDENT"].includes(status.weight_status)&&status.stages?.PROMOTED==="PASS"&&status.promotion_binding!=null,"CODER_WEIGHT_READBACK_INVALID");
  return normalizeCoderWeightBinding(status.promotion_binding);
}
module.exports={SCHEMA,RECEIPT_STAGES,readWeightManifest,writeRuntimeStatus,resolveManifestPath,validateTrainingReceipt,interpretCoreWeightStatus,normalizeCoderWeightBinding,coderWeightBindingFromStatus};