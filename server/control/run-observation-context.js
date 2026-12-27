"use strict";

const {AsyncLocalStorage}=require("node:async_hooks");
const {createRunObservationProvider}=require("./run-observation-provider.js");
const crypto=require("node:crypto");
const {ROLES}=require("../roles.js");
const {validateReportedTokenBudget}=require("../adapters/chat-model-gate.js");

const STORAGE=new AsyncLocalStorage();
const WRAPPED=new WeakMap();

function runIdFromCall(method,args,result=null){
  if(method==="start")return result?.run_id||null;
  if(method==="load"||method==="loadDurable"||method==="claimRecoverableRun")return typeof args[0]==="string"?args[0]:null;
  if(method==="transition"||method==="initializeDurable")return typeof args[0]==="string"?args[0]:args[0]?.run_id||null;
  if(method==="commitDurable"||method==="bumpDurableEpoch")return args[0]?.runId||null;
  return null;
}
function bindCurrentRun({runId,authority,runtimeEvidence}){
  const id=String(runId||"");if(!id)throw new Error("RUN_OBSERVATION_CONTEXT_RUN_ID_REQUIRED");
  const context=Object.freeze({runId:id,authority,runtimeEvidence});
  STORAGE.enterWith(context);
  return context;
}
function currentRunObservationProvider(){
  const context=STORAGE.getStore();
  if(!context)throw new Error("RUN_OBSERVATION_CONTEXT_REQUIRED");
  return createRunObservationProvider({runId:context.runId,authority:context.authority,runtimeEvidence:context.runtimeEvidence});
}
function wrapAuthorityForRunObservation(authority,runtimeEvidence){
  if(!authority||typeof authority!=="object")return authority;
  const existing=WRAPPED.get(authority);if(existing)return existing;
  const bindMethods=new Set(["start","load","loadDurable","claimRecoverableRun","transition","initializeDurable","commitDurable","bumpDurableEpoch"]);
  const proxy=new Proxy(authority,{
    get(target,property,receiver){
      const value=Reflect.get(target,property,receiver);
      if(typeof value!=="function")return value;
      const name=String(property);
      return function(...args){
        if(bindMethods.has(name)&&name!=="start"){
          const runId=runIdFromCall(name,args);if(runId)bindCurrentRun({runId,authority:target,runtimeEvidence});
        }
        const result=Reflect.apply(value,target,args);
        if(name==="start"){
          const runId=runIdFromCall(name,args,result);if(runId)bindCurrentRun({runId,authority:target,runtimeEvidence});
        }
        return result;
      };
    }
  });
  WRAPPED.set(authority,proxy);return proxy;
}

function observeAiCalls({aiCore,runId,runtimeEvidence,onEvent=null,authority=null}={}){
  return new Proxy(aiCore,{
    get(target,property){
      if(property!=="call"&&property!=="callRoleModel")return Reflect.get(target,property);
      const method=Reflect.get(target,property);
      if(typeof method!=="function")return method;
      const switched=property==="callRoleModel";
      return async(role,modelOrOptions={},explicitOptions={})=>{
        const options=switched?explicitOptions:modelOrOptions;
        const dynamicRoute=switched||target.active_role_profile==="PERSONAL_DEVELOPMENT"||target.active_role_profile==="QWEN_CODER";
        let observedModel=dynamicRoute?null:ROLES[role]?.backend_model||null;
        function bindObservedModel(value){
          if(dynamicRoute&&typeof value==="string"&&value.length<=256&&/^[A-Za-z0-9_.:/-]+$/.test(value))observedModel=value;
        }
        const invocationId=`call_${crypto.randomBytes(12).toString("hex")}`,startedAt=Date.now();
        let last=null,eventSequence=0,adapterInvocationId=null,adapterInvocationConflict=false;
        function persist(event){
          // The adapter's progress events bind this single wrapped call.
          // The wrapper's terminal write has no ID of its own. Missing
          // observations cannot erase a known binding or rehabilitate a
          // malformed/conflicting adapter-provided identifier.
          if(event.invocation_id!==undefined&&event.invocation_id!==null){
            if(typeof event.invocation_id!=="string"||!/^inv_[a-f0-9]{24}$/.test(event.invocation_id)||
               (adapterInvocationId!==null&&adapterInvocationId!==event.invocation_id))adapterInvocationConflict=true;
            else if(!adapterInvocationConflict)adapterInvocationId=event.invocation_id;
          }
          bindObservedModel(event.model);
          // Reuse the existing telemetry projection; never retain prompts, raw
          // backend errors, hidden reasoning or arbitrary provider metadata.
          const telemetry=event.telemetry?require("./tool-loop.js").summarizeAiTelemetry([event.telemetry]):null;
          const upstreamHttp=event.upstream_http_status,upstreamCode=event.upstream_reported_code,mode=event.dispatch_mode;
          const payload={schema:"debugai.ai-invocation/v1",event_sequence:++eventSequence,invocation_id:invocationId,adapter_invocation_id:adapterInvocationConflict?null:adapterInvocationId,role,model:observedModel,phase:event.phase,event_kind:event.event_kind||"PROGRESS",dispatch_attempt:event.dispatch_attempt??null,started_at:startedAt,last_progress_at:event.last_progress_at??Date.now(),last_observed_at:Date.now(),elapsed_ms:Date.now()-startedAt,phase_elapsed_ms:event.phase_elapsed_ms??null,queue_wait_ms:event.queue_wait_ms??null,prepare_ms:event.prepare_ms??null,backend_phase:null,backend_progress:"UNKNOWN",continuation_assessment:event.continuation_assessment||null,failure_code:event.failure_code||null,timeout_class:event.timeout_class||null,completion_kind:["OUTPUT_LIMIT","UNEXPECTED_TOOL_CALL","REASONING_ONLY","EMPTY_FINAL","OTHER_FINISH"].includes(event.completion_kind)?event.completion_kind:null,upstream_http_status:Number.isInteger(upstreamHttp)&&upstreamHttp>=400&&upstreamHttp<=599?upstreamHttp:null,upstream_reported_code:typeof upstreamCode==="string"&&/^[A-Z][A-Z0-9_]{1,63}$/.test(upstreamCode)?upstreamCode:null,dispatch_mode:["model_gates","legacy"].includes(mode)?mode:null,upstream_token_budget:mode==="model_gates"?validateReportedTokenBudget(event.upstream_token_budget,upstreamCode):null,telemetry};
          const refusal=mode==="model_gates"&&event.phase==="FAILED"&&event.outcome_unknown!==true?require("../adapters/core-inference-support.js").validateContextRefusal(event.upstream_context_refusal,payload.upstream_token_budget,upstreamCode,upstreamHttp):null;
          if(refusal)payload.upstream_context_refusal=refusal;
          const recovery=mode==="model_gates"&&event.phase==="FAILED"?require("../adapters/chat-model-gate.js").validateReportedGenerationRecovery(event.upstream_generation_recovery,upstreamCode):null;
          if(recovery){payload.upstream_generation_recovery=recovery;const phase=require("../adapters/chat-model-gate.js").validateReportedTransportFailurePhase(event.upstream_transport_failure_phase,recovery,upstreamCode);if(phase)payload.upstream_transport_failure_phase=phase;}
          const terminal=event.phase==="FAILED"?require("../adapters/chat-model-gate.js").validateDispatchedTerminalFailure(event,event.outcome_unknown===true):null;
          if(terminal){payload.upstream_terminal_failure=terminal;payload.dispatch_started=true;payload.retryable=false;payload.outcome_unknown=false;}

          const coreInference=require("../adapters/core-inference-support.js").validateSupportReceipt(event.telemetry?.ai_core_inference_support);if(coreInference)payload.ai_core_inference_support=coreInference;
          const alignment=require("../adapters/core-inference-support.js").validateUsageAlignment(event.telemetry?.ai_core_usage_alignment);if(alignment)payload.ai_core_usage_alignment=alignment;
          const coreAudit=require("../adapters/core-inference-support.js").validateAuditReceipt(event.telemetry?.ai_core_inference_audit);if(coreAudit)payload.ai_core_inference_audit=coreAudit;
          const observed=event.control_plane;
          if(observed&&observed.master_policy_version&&observed.master_policy_hash&&
            observed.master_policy_version===require("./invocation-compiler.js").PERSONAL_MASTER_PROMPT_VERSION&&
            observed.master_policy_hash===require("./invocation-compiler.js").PERSONAL_MASTER_PROMPT_HASH){
            payload.master_policy_version=observed.master_policy_version;payload.master_policy_hash=observed.master_policy_hash;
            if(Array.isArray(observed.selected_skill_ids)&&observed.selected_skill_ids.every(s=>typeof s==="string"&&/^[a-z0-9_-]+$/.test(s)))payload.selected_skill_ids=observed.selected_skill_ids;
            const c=require("./role-contracts.js").getRoleContract(role);
            if(observed.role_contract_version===c.version)payload.role_contract_version=c.version;
            if(observed.guardrail_profile===c.guardrail_profile)payload.guardrail_profile=c.guardrail_profile;
            if(observed.output_schema===c.output_schema)payload.output_schema=c.output_schema;
            if(typeof observed.invocation_phase==="string"&&/^(?:CANDIDATE|REVIEW)_PHASE=[A-Z_]+$/.test(observed.invocation_phase))payload.invocation_phase=observed.invocation_phase;
            const phases=require("../adapters/chat-model-gate.js").validatedDispatchPhaseReceipts(event.telemetry?.dispatch_phase_receipts);if(phases)payload.dispatch_phase_receipts=phases;
            if(Array.isArray(observed.admitted_tool_ids)&&observed.admitted_tool_ids.every(id=>c.allowed_tools.includes(id)))payload.admitted_tool_ids=[...observed.admitted_tool_ids];
            for(const field of ["request_body_sha256","system_prompt_sha256","user_prompt_sha256"]){const v=event.telemetry?.[field];if(typeof v==="string"&&/^[a-f0-9]{64}$/.test(v))payload[field]=v;}
          }
          last=payload;runtimeEvidence?.write(runId,"ai_invocation",payload);
          if(onEvent)Promise.resolve(onEvent({run_id:runId,kind:"ai_invocation",severity:payload.phase==="FAILED"?"error":"info",...payload})).catch(()=>console.error("DebugAI AI observation log delivery failed"));
        }
        persist({phase:"ROLE_START"});
        try{
          const observedOptions={...options,...(authority?.accountPersonalDispatch?{dispatchBudget:event=>authority.accountPersonalDispatch(runId,event)}:{}),...(["code_scout","causal_scout"].includes(role)?{scoutBatchId:runId}:{}),onProgress:event=>{persist(event);options.onProgress?.(event);}};
          const out=await Reflect.apply(method,target,switched?[role,modelOrOptions,observedOptions]:[role,observedOptions]);
          bindObservedModel(out.model);
          persist({phase:"SUCCEEDED",telemetry:out.telemetry,control_plane:out.control_plane,dispatch_attempt:out.attempts,continuation_assessment:"TERMINAL"});
          return out;
        }catch(error){
          bindObservedModel(error?.meta?.model);
          persist({phase:"FAILED",failure_code:String(error?.code||"ROLE_EXECUTION_ERROR"),timeout_class:error?.meta?.timeout_class||last?.timeout_class||null,completion_kind:error?.meta?.completion_kind??last?.completion_kind??null,upstream_http_status:error?.meta?.status??last?.upstream_http_status,upstream_reported_code:error?.meta?.upstream_reported_code??last?.upstream_reported_code,upstream_token_budget:error?.meta?.upstream_token_budget??last?.upstream_token_budget,upstream_context_refusal:error?.meta?.upstream_context_refusal??last?.upstream_context_refusal,upstream_generation_recovery:error?.meta?.upstream_generation_recovery??last?.upstream_generation_recovery,upstream_transport_failure_phase:error?.meta?.upstream_transport_failure_phase,upstream_terminal_failure:error?.meta?.upstream_terminal_failure,dispatch_started:error?.meta?.dispatch_started,retryable:error?.meta?.retryable,outcome_unknown:error?.outcome_unknown===true||error?.meta?.outcome_unknown===true,dispatch_mode:error?.meta?.dispatch_mode??last?.dispatch_mode,telemetry:error?.meta?.telemetry||null,dispatch_attempt:error?.meta?.attempts??last?.dispatch_attempt,continuation_assessment:"TERMINAL"});
          error.meta={...error.meta,role,model:observedModel,invocation_id:invocationId};
          throw error;
        }
      };
    }
  });
}

function observeToolCalls({toolRuntime,runId,runtimeEvidence,onEvent=null,observationIntervalMs=60000,authority=null}={}){
  if(!toolRuntime||typeof toolRuntime!=="object")return toolRuntime;
  if(!Number.isInteger(observationIntervalMs)||observationIntervalMs<1||observationIntervalMs>60000)throw new Error("TOOL_OBSERVATION_INTERVAL_INVALID");
  return new Proxy(toolRuntime,{get(target,property){
    if(property!=="execute")return Reflect.get(target,property);
    return async(request)=>{
      const startedAt=Date.now(),invocationId=`tool_${crypto.randomBytes(12).toString("hex")}`;
      let eventSequence=0;const role=Object.hasOwn(ROLES,request.role)?request.role:null;
      const tool=String(request.tool||"");const toolName=/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(tool)?tool:null;
      function persist(phase,eventKind="PROGRESS",failureCode=null){
        const elapsed=Date.now()-startedAt;
        const payload={schema:"debugai.tool-invocation/v1",event_sequence:++eventSequence,invocation_id:invocationId,role,tool:toolName,phase,event_kind:eventKind,started_at:startedAt,last_progress_at:phase==="TOOL_WAIT"?startedAt:Date.now(),last_observed_at:Date.now(),elapsed_ms:elapsed,backend_progress:"UNKNOWN",failure_code:failureCode,continuation_assessment:phase!=="TOOL_WAIT"?"TERMINAL":elapsed>=120000?"REVIEW_CONTINUATION":elapsed>=60000?"OBSERVE_WAIT":"CONTINUE"};
        runtimeEvidence?.write(runId,"tool_invocation",payload);
        if(onEvent)Promise.resolve(onEvent({run_id:runId,kind:"tool_invocation",severity:phase==="FAILED"?"error":"info",...payload})).catch(()=>console.error("DebugAI tool observation log delivery failed"));
      }
      await authority?.accountPersonalDispatch?.(runId,{kind:"TOOL_REQUEST"});
      persist("TOOL_WAIT");const heartbeat=setInterval(()=>persist("TOOL_WAIT","OBSERVATION"),observationIntervalMs);heartbeat.unref?.();
      try{const result=await target.execute(request);persist(result?.status==="OK"?"SUCCEEDED":"FAILED");return result;}
      catch(error){persist("FAILED","PROGRESS","TOOL_EXECUTION_ERROR");throw error;}
      finally{clearInterval(heartbeat);}
    };
  }});
}

module.exports={observeToolCalls,runIdFromCall,bindCurrentRun,currentRunObservationProvider,wrapAuthorityForRunObservation,observeAiCalls};
