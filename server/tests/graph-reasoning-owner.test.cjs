"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {mkdtempSync,mkdirSync,writeFileSync,rmSync}=require("node:fs");
const path=require("node:path"),os=require("node:os");
const {randomUUID,createHash}=require("node:crypto");
const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{createWorkflow}=require("../workflow-observed.js");
const {createAiCoreAdapter}=require("../adapters/ai-core.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const {makeDurableAnalysisInput,executionRouteBindingForProfile}=require("../control/durable-workflow-input.js");
const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
const {contentHash,stableStringify}=require("../../orchestrator/durable-contracts.js");
async function setup(t,{lost=false,badReceipt=false,outputLimit=false,normalRun=false,normalPhases=null,disableCore=false,priorReviewed=false,freshReview=false,reviewBehavior="insufficient",sourceMissing=false,comparisonStatus="DISAGREEMENT_SIGNAL",lostRevision=false,multiAcceptance=false,missingSecondSource=false,fanIn=false,lostOther=false,chain=false,lostIntermediate=false,lostReview=false,development=false,lostBuild=false,defectiveCandidate=false,repairEnabled=false,lostRepairPhase=false,critiqueVerdict="CONTRADICTION_FOUND",compactSelection=false,firstOracleFailure=false,tamperRepairProgress=false,postInitialReviewRefix=false}={}){
 const root=mkdtempSync(path.join(os.tmpdir(),"graph-reasoning-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");mkdirSync(repo);if(!sourceMissing)writeFileSync(path.join(repo,"a.js"),"module.exports=42;");if(multiAcceptance&&!missingSecondSource)writeFileSync(path.join(repo,"b.js"),"module.exports=84;");
 if(development)writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts:{test:"node a.js"}}));
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
 t.after(()=>{lock.close();rmSync(root,{recursive:true,force:true});});
 const io=new DurableFileIO({writerLock:lock}),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),calls=[];
 if(tamperRepairProgress){
  const originalCommit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{
    const out=await originalCommit(args);
    if(args.immutableRecords?.some(r=>r.record?.refs?.stage?.startsWith("graph_verified_"))){
      const m=authority.loadDurable(args.runId).manifest,k=Object.keys(m.workflow_input_refs).find(k=>k.startsWith("graph_verify_progress_")),ref=m.workflow_input_refs[k];
      const p=structuredClone(authority.readDurableRecord(ref).payload);assert.equal(p.state,"REPAIR_READY");
      p.snapshot.graph_refix_history[0].previous_candidate_hash="f".repeat(64);
      const bad=makeDurableWorkflowStage({runId:args.runId,key:k,payload:p});
      await originalCommit({runId:args.runId,expectedInputRef:{index:k,ref},manifestPatch:{workflow_input_refs:{[k]:bad.path}},immutableRecords:[{path:bad.path,record:bad.record}]});
    }
    return out;
  };
 }
 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([key,model_id])=>[key,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[key],runtime_context_tokens:((fanIn||chain||development)&&key==="mimo9b"||repairEnabled&&key==="deepseek4b")?16384:8192,max_output_tokens:((fanIn||chain||development)&&key==="mimo9b"||repairEnabled&&key==="deepseek4b")?8192:2048}]));
 const fetchImpl=async(url,opts)=>{
  const model=PERSONAL_MODEL_IDS.mimo9b;if(opts.method==="GET"){const port=new URL(url,"http://localhost").searchParams.get("fixtureport");const key=Object.keys(PERSONAL_MODEL_PORTS).find(k=>String(PERSONAL_MODEL_PORTS[k])===port);return Response.json({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS[key]??model}]});}
  const b=JSON.parse(opts.body);calls.push(b);
  if(compactSelection&&b.model===PERSONAL_MODEL_IDS.deepseek4b){
   const body=JSON.parse(b.messages.findLast(m=>m.role==="user").content),ids=body.original_requirement_inventory.map(x=>x.id);
   assert.equal(ids.length,1);
   const output={disposition:"PLAN",requirements:[{join_previous:false,verification:"Observe original source and independently evaluate requested CoVe."}],
     tasks:[{key:"inspect_bound",capability:"source",task:"Read a.js",depends_on:[],paths:["a.js"],requirements:ids}],
     delivery:{mode:"UNSPECIFIED",requirement_id:""},unknowns:[],reasoning_phases:[{task_key:"inspect_bound",requirement_id:ids[0],phase:"independent_cove"}]};
   return Response.json({model:b.model,choices:[{index:0,finish_reason:"stop",message:{content:JSON.stringify(output)}}],usage:{prompt_tokens:800,completion_tokens:10,total_tokens:810}});
  }
  if(repairEnabled&&b.model===PERSONAL_MODEL_IDS.deepseek4b){
   const body=JSON.parse(b.messages.findLast(m=>m.role==="user").content),failed=body.evidence?.find(e=>e.payload?.kind==="failed_candidate_change")??body.observed_candidate;
   const refs=[failed?.evidence_id,...(body.upstream_evidence??[]).filter(r=>r.payload?.kind==="file_change_scope").map(r=>r.evidence_id)].filter(Boolean);
   const output={diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:"Exact candidate assigns module.exports twice contrary to single assignment.",evidence_refs:refs,counter_evidence_refs:[],falsification_condition:"The exact candidate contains a single export assignment."}],confirmed_root_cause:null,unsupported_claims:[]};
   return Response.json({model:b.model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(output)}}],usage:{prompt_tokens:800,completion_tokens:10,total_tokens:810}});
  }
  if(freshReview&&b.model===PERSONAL_MODEL_IDS.qwen38){
   if(lostReview)throw Error("fixture lost original reviewer response");
   const user=b.messages.findLast(m=>m.role==="user"),body=JSON.parse(development&&reviewBehavior==="candidateDefect"?user.content.split(/\n\nRUNTIME_[A-Z_]+=/)[0]:user.content);
   if(repairEnabled&&body.diagnosis){
    const refs=[...new Set([...body.diagnosis.hypotheses[0].evidence_refs,...(body.evidence??[]).filter(e=>["file_change_scope","isolated_candidate_change","deterministic_sandbox_check"].includes(e.payload?.kind)).map(e=>e.evidence_id)])];
    return Response.json({model:b.model,choices:[{finish_reason:"stop",message:{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"Actual candidate source establishes duplicate assignment.",evidence_refs:refs}]})}}],usage:{prompt_tokens:800,completion_tokens:10,total_tokens:810}});
   }
   const ids=(body.verification_evidence??body.evidence).filter(r=>["initial_source","research_original_requirement","research_deliverable_model_output","reasoning_phase_artifact_reference","file_change_scope","isolated_candidate_change","deterministic_sandbox_check"].includes(r.payload?.kind)).map(r=>r.evidence_id);
   const claim={type:"INFERENCE",statement:development?"ACCEPTANCE source: isolated candidate exports 43 as required; original source and actual check observed.":"ACCEPTANCE "+(compactSelection?"req_0":"source")+": original source exports 42; alternative claim is unsupported.",evidence_refs:ids};
   const other={type:"INFERENCE",statement:"ACCEPTANCE other_source: second original source exports 84.",evidence_refs:ids};
   const selected=(normalPhases||[]).filter(p=>p==="self_check"||p==="revision"&&critiqueVerdict==="CONTRADICTION_FOUND"||p==="independent_cove");
   const auxiliary=selected.filter(p=>reviewBehavior!=="missingRevision"||p!=="revision").map(p=>({type:"INFERENCE",statement:"AUXILIARY "+p+(multiAcceptance?(reviewBehavior==="wrongAuxId"?" [other_source]":" [source]"):"")+": source exports 42; original draft remains supported and the conflicting alternate is unsupported.",evidence_refs:ids}));
   const defectRecord=development&&body.verification_evidence?.find(r=>r.payload?.kind==="isolated_candidate_change");
   const defect={type:"INFERENCE",statement:"ACCEPTANCE source: isolated candidate violates the one-assignment requirement although export-value test passes.",evidence_refs:ids,comparison:{condition:"Module export assignment count",expected:"1",observed:"2",requirement_quote:"Use exactly one export assignment.",source_quote:"module.exports=43; /* redundant */",source_ref:defectRecord?.evidence_id}};
   const answer=reviewBehavior==="candidateDefect"&&(postInitialReviewRefix?calls.filter(c=>c.ai_core_inference?.purpose==="patch_engineer").length<3:!repairEnabled||!calls.some(c=>c.ai_core_inference?.purpose==="patch_engineer"&&JSON.stringify(c.messages).includes("previous_candidate")))?{verdict:"FAIL",decision:"BLOCKED",claims:[defect,...auxiliary]}:reviewBehavior==="insufficient"?{verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[]}:reviewBehavior==="originalWrong"?{verdict:"FAIL",decision:"DONE",claims:[{...claim,statement:"ACCEPTANCE source: original draft failed requirement; revised candidate is not the original delivered result."},...auxiliary]}:
     {verdict:"PASS",decision:"DONE",claims:[claim,...(multiAcceptance&&reviewBehavior!=="missingOther"?[other]:[]),...(reviewBehavior==="missingAux"?[]:auxiliary),...(reviewBehavior==="conflict"?[{type:"HYPOTHESIS",statement:"AUXILIARY independent_cove: unresolved source conflict.",falsification_condition:"Check original file."}]:[]),...(reviewBehavior==="unsolicitedRevision"?[{type:"INFERENCE",statement:"AUXILIARY revision: revision inspected.",evidence_refs:ids}]:[])]};
   return Response.json({model:b.model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(answer)}}],usage:{prompt_tokens:800,completion_tokens:10,total_tokens:810}});
  }
  const unrelated=(fanIn||chain||development)&&b.model===model&&!["independent_cove","self_check","revision"].includes(b.ai_core_inference?.purpose);
  const ordinaryTask=unrelated?JSON.parse(b.messages.findLast(m=>m.role==="user").content).assigned_task?.task_id:null;
  if(unrelated?(b.ai_core_inference?.purpose==="patch_engineer"?lostBuild:ordinaryTask==="read"?lostIntermediate:lostOther):lost||lostRepairPhase&&b.ai_core_inference?.purpose==="independent_cove"&&calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length>1||lostRevision&&b.ai_core_inference?.purpose==="revision")throw Error("fixture lost response");
  const o=b.ai_core_inference,phase=o.purpose,source=b.ai_core_cove||b.ai_core_reflection;
  const support={schema:o.schema,gate_model:"mimo9b",model,purpose:phase,budget_mode:o.budget_mode,input_tokens:800,context_tokens:(fanIn||chain||development)?16384:8192,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,answer_reserve_tokens:o.answer_reserve_tokens,requested_answer_reserve_tokens:o.answer_reserve_tokens,profile_id:"personal/mimo9b/explicit-request/v1",sampling_requested:Object.fromEntries(["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"].map(k=>[k,b[k]??null])),thinking_requested:b.chat_template_kwargs?.enable_thinking??null,settings_application_status:"UNCONFIRMED",settings_source:Object.fromEntries([...["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"].map(k=>[k,Object.hasOwn(b,k)?"CALLER":"UNSPECIFIED"]),["enable_thinking",b.chat_template_kwargs?.enable_thinking===undefined?"UNSPECIFIED":"CALLER"]]),reasoning_budget_tokens:b.reasoning_budget_tokens??null,reasoning_budget_status:b.reasoning_budget_tokens!==undefined?"UNCONFIRMED":"NOT_REQUESTED",difficulty_tier:null,cache_prompt_requested:false,weight_identity_status:"NOT_VERIFIED"};
  if(o.budget_mode==="auto"){support.reasoning_budget_tokens=128;support.reasoning_budget_status="UNCONFIRMED";support.difficulty_tier="low";support.thinking_requested=true;support.settings_source.enable_thinking="AUTO_PLAN";}
  const common={question_sha256:badReceipt?"f".repeat(64):source?.question_sha256,draft_sha256:source?.draft_sha256,gate_single_dispatch_observed:true,cache_prompt_requested:false,physical_context_isolation_status:"UNCONFIRMED",semantic_verified:false,formal_acceptance_claimed:false,model_self_correction_verified:false,analysis_status:"ANALYZED"};
  const headers={"X-AI-Core-Inference-Support":JSON.stringify(support),"X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:(fanIn||chain||development)?16384:8192,effective_max_tokens:b.max_tokens})};
  if(unrelated){
   support.cache_prompt_requested=b.cache_prompt??(o.budget_mode==="auto"?true:null);headers["X-AI-Core-Inference-Support"]=JSON.stringify(support);
   headers["X-AI-Core-Inference-Audit"]=JSON.stringify({schema:"ai-core.mimo-reasoning-support-audit/v1",audit_status:"NO_CANDIDATE_ISSUES_NOT_VERIFIED",semantic_verified:false,independent_review_performed:false,model_self_correction_verified:false,formal_acceptance_claimed:false,cove_dispatch_status:"NOT_EXECUTED"});
   const output=development&&phase==="patch_engineer"?{operations:[{type:"create",path:"b.js",content:firstOracleFailure&&!JSON.stringify(b.messages).includes("previous_candidate")?"module.exports=42;\n":postInitialReviewRefix&&calls.filter(c=>c.ai_core_inference?.purpose==="patch_engineer").length===2?"module.exports=43;\nmodule.exports=43; /* redundant */\n":defectiveCandidate&&(!repairEnabled||!JSON.stringify(b.messages).includes("previous_candidate"))?"module.exports=43;\nmodule.exports=43; /* redundant */\n":"module.exports=43;\n"}],summary:"New isolated module"}:{relevant_files:[development||ordinaryTask==="read"?"a.js":"b.js"],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null};
   return Response.json({model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(output)}}],usage:{prompt_tokens:800,completion_tokens:10,total_tokens:810}},{headers});
  }
  const text=phase==="model_local_continuation"?"Continuation visible output":phase==="self_check"?(critiqueVerdict==="CONTRADICTION_FOUND"?"VERDICT: CONTRADICTION_FOUND\n- Draft CONTRADICTS source":"VERDICT: "+critiqueVerdict):phase==="revision"?"Revised visible candidate":"INDEPENDENT_ANSWER: alternative\nINDEPENDENT_STATUS: PASS";
  const finish=phase==="model_local_continuation"&&outputLimit?"length":"stop";
  if(phase==="model_local_continuation"){
   const c=require("../adapters/core-continuation.js").bindingFromRequest(b.messages,b.ai_core_continuation);
   headers["X-AI-Core-Inference-Continuation"]=JSON.stringify({schema:c.envelope.schema,mode:c.envelope.mode,transcript_sha256:badReceipt?"f".repeat(64):c.envelope.transcript_sha256,continuation_sha256:c.envelope.continuation_sha256,...c.expected,replacement_count:0,protected_turns_exact:true,cache_prompt_requested:false,physical_resume_verified:false,semantic_verified:false,formal_acceptance_claimed:false,context_tokens:8192,input_tokens_before_projection:800,input_tokens:800,input_tokens_reduced:0,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,full_request_fits:true,dispatch_status:"GENERATION_RESPONSE_OBSERVED",output_status:finish==="length"?"VISIBLE_OUTPUT_LIMIT":"VISIBLE_STOP",gate_single_dispatch_observed:true,provider_prompt_tokens_alignment:"MATCH",visible_output_sha256:createHash("sha256").update(text).digest("hex")});
  }else if(phase==="independent_cove")headers["X-AI-Core-Inference-Cove"]=JSON.stringify({...common,schema:"ai-core.mimo-reasoning-support-cove-observation/v1",phase_schema:"gace.ai-core.independent-cove/v1",independent_dispatch_verified:true,comparison_status:comparisonStatus,model_reported_status:"PASS"});
  else headers["X-AI-Core-Inference-Reflection"]=JSON.stringify({...common,schema:"gace.ai-core.reflection-observation/v1",phase_schema:"gace.ai-core.reflection/v1",phase,critique_sha256:source.critique_sha256??null,deterministic_issue_count:1,critique_issue_count:0,model_reported_verdict:phase==="self_check"?critiqueVerdict:null,candidate_issue_count:phase==="self_check"?(critiqueVerdict==="UNKNOWN"?null:critiqueVerdict==="NO_CONTRADICTION"?0:1):0,...(phase==="revision"?{candidate_audit_status:"NO_CANDIDATE_ISSUES_NOT_VERIFIED"}:{})});
  return Response.json({model,choices:[{finish_reason:finish,message:{content:text}}],usage:{prompt_tokens:800,completion_tokens:10,total_tokens:810}},{headers});
 };
 // Normal graph tests use actual loopback HTTP transport with the same
 // existing adapter/receipt parsing and scripted provider; no real model.
 let actualFetch=fetchImpl;
 if(normalRun){
  const http=require("node:http"),server=http.createServer(async(req,res)=>{
   try{let body="";for await(const c of req)body+=c;
    const reply=await fetchImpl(req.url,{method:req.method,body});res.writeHead(reply.status,Object.fromEntries(reply.headers.entries()));res.end(Buffer.from(await reply.arrayBuffer()));}
   catch{res.destroy();}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin="http://127.0.0.1:"+server.address().port;
  actualFetch=(url,options)=>{const {dispatcher,...rest}=options;assert.equal(new URL(url).hostname,"127.0.0.1");return fetch(origin+new URL(url).pathname+(freshReview?"?fixtureport="+new URL(url).port:""),rest);};
 }
 const aiCore=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:(fanIn||chain||development)?16384:8192,dispatcher:{},fetchImpl:actualFetch,...(disableCore?{}:{coreInferenceSupport:{mimo9b:{answer_reserve_tokens:256}}})});
 const revision=normalRun?require("../control/repository-snapshot.js").repositorySnapshotId(repo,{allowMissingGitMarker:true}):"fixture_revision";
 const checked=[],patchService=development?new (require("../patch-service.js").PatchService)({runtimeRoot,repoPolicy:policy}):null;
 const sandboxVerification=development?{collect:async()=>assert.fail("no diagnosis requested"),collectCandidate:async candidate=>{
  assert.equal(candidate.operations[0].path,"b.js");assert.equal(require("node:fs").existsSync(path.join(repo,"b.js")),false);
  const isolated=mkdtempSync(path.join(root,"candidate-"));writeFileSync(path.join(isolated,"b.js"),candidate.operations[0].content);
  const run=require("node:child_process").spawnSync(process.execPath,["-e","require('node:assert/strict').equal(require('./b.js'),43)"],{cwd:isolated,encoding:"utf8"});
  checked.push({id:candidate.id,hash:candidate.candidate_hash,exit:run.status});
  return {status:run.status===0?"FINAL_VALID":"FINAL_INVALID",checks:[{kind:"deterministic_sandbox_check",check_type:"UNIT",name:"fixture:required-export",status:run.status===0?"PASS":"FAIL",...(firstOracleFailure?{sandbox:{backend:"sidecar+landlock+seccomp"},candidate_construction:"MATERIALIZED_VERIFIED"}:{}),executed:true,timed_out:false,exit_code:run.status,stdout:run.stdout,stderr:run.stderr,patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash}]};
 }}:null;
 const runtimeEvidence=repairEnabled?new (require("../runtime-evidence.js").RuntimeEvidenceStore)(runtimeRoot):null;
 const workflow=()=>createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>revision,...(development?{patchService,sandboxVerification,...(runtimeEvidence?{runtimeEvidence}:{})}: {})});
 const question=compactSelection?JSON.stringify({paths:["a.js"],task:"Read a.js with explicit independent CoVe before independent review without changes."}):development?"Inspect a.js; create b.js exporting 43, verify candidate, do not apply. Use exactly one export assignment.":multiAcceptance?"Read a.js; Read b.js; preserve the sources; no changes.":"Read a.js; preserve the source; no changes.";
 let task={task_id:"read",kind:"research",role:"code_scout",depends_on:chain?["read_other"]:[],paths:multiAcceptance&&!fanIn&&!chain?["a.js","b.js"]:["a.js"],deliverable:multiAcceptance&&!fanIn&&!chain?"Read a.js and b.js":"Read a.js",verification:"source evidence",acceptance_ids:multiAcceptance&&!fanIn&&!chain?["source","other_source"]:["source"]};
 const otherTask={task_id:"read_other",kind:"research",role:"code_scout",depends_on:[],paths:["b.js"],deliverable:"Read b.js",verification:"second source evidence",acceptance_ids:["other_source"]};
 const buildTask={task_id:"build",kind:"candidate",role:"patch_engineer",depends_on:["read"],paths:["b.js"],deliverable:"Create b.js exporting 43",verification:"exact candidate",acceptance_ids:["source"]};
 const verifyTask={task_id:"verify",kind:"verification",role:"tool",depends_on:["build"],paths:[],deliverable:"Execute exact isolated export assertion",verification:"actual check",acceptance_ids:["source"]};
 let reviewTask={task_id:"review",kind:"review",role:"local_reviewer",depends_on:development?["verify"]:fanIn?["read","read_other"]:["read"],paths:multiAcceptance?["a.js","b.js"]:["a.js"],deliverable:"Independent original source review",verification:"source evidence",acceptance_ids:multiAcceptance?["source","other_source"]:["source"]};
 const selectedRoles=development?["code_scout","patch_engineer","local_reviewer"]:(priorReviewed||freshReview)?["code_scout","local_reviewer"]:["code_scout"];
 let candidate={disposition:"PLAN",expected_decision:"Read source",action_plan:["Inspect"],model_selection:{roles:selectedRoles,policy:"read only",work_graph:development?[task,buildTask,verifyTask,reviewTask]:(priorReviewed||freshReview)?[task,...((fanIn||chain||development)?[otherTask]:[]),reviewTask]:[task],...(development?{delivery_intent:{mode:"CANDIDATE_ONLY",acceptance_id:"source"}}:{}),...(normalRun?{acceptance_catalog:multiAcceptance?[{acceptance_id:"source",requirement:"Read a.js",verification:"first source evidence"},{acceptance_id:"other_source",requirement:"Read b.js",verification:"second source evidence"}]:[{acceptance_id:"source",requirement:question,verification:"source evidence"}],...(normalPhases?{reasoning_phases:normalPhases.map(phase=>({task_id:"read",acceptance_id:"source",phase}))}:{})}:{})},tool_selection:"source.read",correction:"none",verification:"source evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 if(compactSelection){
   const {createCommandModule,localTaskPacket}=require("../command-module/index.js");
   const selected=await createCommandModule({aiCore}).evaluate({packet:localTaskPacket({case_id:"compact_reasoning_fixture",instruction:question,context:"Original exact scoped read-only request.",evidence:[],data_class:"LOCAL_ONLY"}),mode:"QWEN_ONLY",developmentSelection:true,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
   assert.equal(selected.state,"CANDIDATE_ONLY",JSON.stringify(selected));
   candidate=selected.selected_candidate;
   assert.deepEqual(candidate.model_selection.reasoning_phases,[{task_id:"work_0",acceptance_id:"req_0",phase:"independent_cove"}]);
   task=candidate.model_selection.work_graph.find(t=>t.task_id==="work_0");
   reviewTask=candidate.model_selection.work_graph.find(t=>t.role==="local_reviewer");
 }
 const run=authority.start({rawRequest:question,repo,projectId:"fixture"}),runId=run.run_id;
 const input=makeDurableAnalysisInput({runId,rawRequest:question,executionProfile:"PERSONAL_DEVELOPMENT",executionRouteBinding:executionRouteBindingForProfile("PERSONAL_DEVELOPMENT",aiCore.local_role_route_binding),researchRoles:development?null:selectedRoles,chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate,graph_execution:development?"DEVELOPMENT_V1":"READ_ONLY_V1"}});
 await authority.initializeDurable(run,{repositorySnapshotId:revision,initialAnalysisInput:input});
 const draft={relevant_files:multiAcceptance&&!fanIn&&!chain?["a.js","b.js"]:["a.js"],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null};
 const graphBinding=contentHash({input:input.record.payload_digest,revision,route:aiCore.runtime_route_binding??null,implementation:require("../control/durable-workflow-stage.js").localStageBinding({repo,repoSnapshotId:revision,inputDigest:input.record.payload_digest,workflowPolicy:development?"DEVELOPMENT_V1":"READ_ONLY_V1"})});
 const key="graph_task_"+contentHash(task.task_id).slice(0,32),made=makeDurableWorkflowStage({runId,key,payload:{status:"RESULT",binding:normalRun?contentHash({graphBinding,task,dependencies:[]}):"b".repeat(64),observation:{result:draft,records:[],evidence_refs:[]}}});
 if(!chain&&!development)await authority.commitDurable({runId,manifestPatch:{workflow_input_refs:{[key]:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
 if(priorReviewed){
  const records=require("../control/evidence-registry.js").registerEvidenceList("LOCAL_RUNTIME",[{kind:"fixture_requirement",value:question},{kind:"fixture_source",value:"module.exports=42;"}]),refs=records.map(r=>r.evidence_id);
  const result={verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"ACCEPTANCE source: original source observed in fixture.",evidence_refs:refs}]};
  const acceptance_review=require("../control/completion-gate.js").evaluateAcceptanceReview({requirements:candidate.model_selection.acceptance_catalog,review:result,anchorIds:refs,availableEvidenceIds:refs});
  assert.equal(acceptance_review.complete,true);
  const k="graph_task_"+contentHash(reviewTask.task_id).slice(0,32),r=makeDurableWorkflowStage({runId,key:k,payload:{status:"RESULT",binding:contentHash({graphBinding,task:reviewTask,dependencies:[contentHash(made.payload)]}),observation:{result,records,evidence_refs:refs,acceptance_review}}});
  await authority.commitDurable({runId,manifestPatch:{workflow_input_refs:{[k]:r.path}},immutableRecords:[{path:r.path,record:r.record}]});
 }

 const args=(phase,overrides={})=>({runId,taskId:"read",phase,expectedGeneration:authority.loadDurable(runId).state.generation,maxTokens:512,reasoningBudgetTokens:128,deadlineAt:Date.now()+10000,...overrides});
 return {authority,workflow,calls,args,runId,question,draft,key,made,candidate,aiCore,checked,repo,source:{source:"WORKGRAPH_OWNER_INTERNAL"}};
}
test("explicit existing Workflow owner phase binds graph draft, budget and immutable result; no automatic repeat",async t=>{
 const f=await setup(t),w=f.workflow();
 await assert.rejects(w.executeGraphReasoningPhase(f.args("independent_cove")),{code:"GRAPH_REASONING_NOT_AUTHORIZED"});
 assert.equal(f.calls.length,0);
 const a=f.args("independent_cove"),result=await w.executeGraphReasoningPhase(a,f.source);
 assert.equal(result.formal_acceptance_claimed,false);assert.equal(result.graph_result_changed,false);
 assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].messages,[{role:"user",content:f.question}]);
 assert.equal(f.calls[0].ai_core_cove.draft,stableStringify(f.draft));
 let status=f.authority.loadDurable(f.runId);assert.equal(status.manifest.job.model_dispatches,1);assert.equal(status.manifest.job.tokens_consumed,810);
 assert.equal(status.manifest.workflow_input_refs[f.key],f.made.path);
 assert.deepEqual(await f.workflow().executeGraphReasoningPhase(a,f.source),result);assert.equal(f.calls.length,1);
 await assert.rejects(w.executeGraphReasoningPhase(f.args("independent_cove",{maxTokens:513}),f.source),{code:"GRAPH_REASONING_RECEIPT_BINDING_MISMATCH"});
 assert.equal(f.calls.length,1);
});
test("reflection revision consumes exact prior immutable self-check only; graph result not rewritten",async t=>{
 const f=await setup(t),w=f.workflow();
 await assert.rejects(w.executeGraphReasoningPhase(f.args("revision"),f.source),{code:"GRAPH_REASONING_CRITIQUE_NOT_OBSERVED"});
 assert.equal(f.calls.length,0);
 await w.executeGraphReasoningPhase(f.args("self_check"),f.source);assert.equal(f.calls.length,1);
 const r=await w.executeGraphReasoningPhase(f.args("revision"),f.source);assert.equal(r.observation.phase,"revision");assert.equal(r.graph_result_changed,false);
 assert.equal(f.calls.length,2);assert.equal(f.calls[1].ai_core_reflection.critique,"VERDICT: CONTRADICTION_FOUND\n- Draft CONTRADICTS source");
 const status=f.authority.loadDurable(f.runId);assert.equal(status.manifest.job.model_dispatches,2);assert.equal(status.manifest.job.tokens_consumed,1620);
 assert.equal(status.manifest.workflow_input_refs[f.key],f.made.path);
});
test("lost or mismatched upstream receipt preserves pending intent and does not redispatch after restart",async t=>{
 for(const opts of [{lost:true},{badReceipt:true}]){
  const f=await setup(t,opts),args=f.args("independent_cove");
  await assert.rejects(f.workflow().executeGraphReasoningPhase(args,f.source),e=>e.outcome_unknown===true);
  assert.equal(f.calls.length,1);
  await assert.rejects(f.workflow().executeGraphReasoningPhase(args,f.source),{code:"GRAPH_REASONING_OUTCOME_UNKNOWN"});
  const status=f.authority.loadDurable(f.runId);assert.equal(status.manifest.job.model_dispatches,1);assert.equal(status.manifest.job.tokens_consumed,0);
  assert.equal(f.calls.length,1);assert.equal(status.manifest.workflow_input_refs[f.key],f.made.path);
 }
});

test("two simultaneous explicit owner attempts cannot both admit the same phase; invalid/stale inputs dispatch nothing",async t=>{
 const f=await setup(t),w=f.workflow();
 await assert.rejects(w.executeGraphReasoningPhase(f.args("independent_cove",{expectedGeneration:0}),f.source),{code:"GRAPH_REASONING_RUN_NOT_ADMITTED"});
 await assert.rejects(w.executeGraphReasoningPhase(f.args("independent_cove",{taskId:"not-admitted"}),f.source),{code:"GRAPH_REASONING_TASK_NOT_ADMITTED"});
 const ctl=new AbortController();ctl.abort();
 await assert.rejects(w.executeGraphReasoningPhase(f.args("independent_cove",{signal:ctl.signal}),f.source),{code:"GRAPH_REASONING_RUN_NOT_ADMITTED"});
 assert.equal(f.calls.length,0);
 const args=f.args("independent_cove"),results=await Promise.allSettled([
  w.executeGraphReasoningPhase(args,f.source),f.workflow().executeGraphReasoningPhase(args,f.source)]);
 assert.ok(results.some(x=>x.status==="fulfilled"));assert.equal(f.calls.length,1);
 const result=results.find(x=>x.status==="fulfilled").value;
 assert.deepEqual(await f.workflow().executeGraphReasoningPhase(args,f.source),result);
 assert.equal(f.authority.loadDurable(f.runId).manifest.job.model_dispatches,1);
});

test("exact continuation derives immutable original transcript, binds output and returns stored auxiliary result once",async t=>{
 for(const outputLimit of [false,true]){
  const f=await setup(t,{outputLimit}),w=f.workflow(),args=f.args("model_local_continuation");
  const result=await w.executeGraphReasoningPhase(args,f.source);
  assert.equal(f.calls.length,1);const body=f.calls[0];assert.equal(body.ai_core_inference.purpose,"model_local_continuation");
  assert.deepEqual(body.messages,[{role:"user",content:f.question},{role:"assistant",content:stableStringify(f.draft)}]);
  assert.equal(body.ai_core_continuation.mode,"exact");assert.deepEqual(body.ai_core_continuation.replacements,[]);
  assert.equal(body.cache_prompt,false);assert.match(body.ai_core_continuation.continuation_user,/Continue from the last verified findings/);
  assert.equal(result.observation.transcript_sha256,body.ai_core_continuation.transcript_sha256);
  assert.equal(result.observation.output_status,outputLimit?"VISIBLE_OUTPUT_LIMIT":"VISIBLE_STOP");
  assert.equal(result.observation.physical_resume_verified,false);assert.equal(result.formal_acceptance_claimed,false);
  assert.equal(result.graph_result_changed,false);assert.equal(result.visible_output,"Continuation visible output");
  assert.equal(result.output_sha256,result.observation.visible_output_sha256);
  const stored=f.authority.readDurableRecord(result.receipt_ref);
  assert.equal(stored.payload.visible_output,result.visible_output);assert.equal(stored.payload.output_sha256,result.output_sha256);
  assert.deepEqual(await f.workflow().executeGraphReasoningPhase(args,f.source),result);assert.equal(f.calls.length,1);
  const status=f.authority.loadDurable(f.runId);assert.equal(status.manifest.job.model_dispatches,1);
  assert.equal(status.manifest.job.tokens_consumed,810);assert.equal(status.manifest.workflow_input_refs[f.key],f.made.path);
 }
});
test("continuation denies arbitrary transcript, projection, tail and auto budgets before any effect",async t=>{
 const f=await setup(t),w=f.workflow();
 for(const overrides of [{messages:[{role:"user",content:"untrusted"}]},{replacements:[{index:0,replacement:"changed"}]},{continuationUser:"untrusted"},{budgetMode:"auto",reasoningBudgetTokens:undefined}]){
  await assert.rejects(w.executeGraphReasoningPhase(f.args("model_local_continuation",overrides),f.source),{code:"GRAPH_REASONING_REQUEST_INVALID"});
 }
 assert.equal(f.calls.length,0);assert.equal(f.authority.loadDurable(f.runId).manifest.job.model_dispatches,0);
});
test("lost or mismatched exact continuation response cannot replay from stored intent",async t=>{
 for(const opts of [{lost:true},{badReceipt:true}]){
  const f=await setup(t,opts),args=f.args("model_local_continuation");
  await assert.rejects(f.workflow().executeGraphReasoningPhase(args,f.source),e=>e.outcome_unknown===true);
  assert.equal(f.calls.length,1);
  await assert.rejects(f.workflow().executeGraphReasoningPhase(args,f.source),{code:"GRAPH_REASONING_OUTCOME_UNKNOWN"});
  assert.equal(f.calls.length,1);assert.equal(f.authority.loadDurable(f.runId).manifest.job.model_dispatches,1);
 }
});

test("normal durable graph owner activates only selected phase and retains independent completion gate",async t=>{
 const f=await setup(t,{normalRun:true,normalPhases:["independent_cove"]});
 const result=await f.workflow().runAnalysis({runId:f.runId});
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].ai_core_inference.purpose,"independent_cove");
 assert.deepEqual(result.graph_results[0].result,f.draft);
 const row=result.graph_reasoning_observations[0];
 assert.equal(row.status,"RESULT");assert.equal(row.graph_result_changed,false);assert.equal(row.formal_acceptance_claimed,false);assert.equal(result.mission_complete,false);
 assert.equal(result.requested_result_complete,false);assert.equal(result.graph_reasoning_followup_required[0].reason,"AUXILIARY_DISAGREEMENT_UNASSESSED");assert.equal(f.authority.loadDurable(f.runId).state.job_status,"BLOCKED");
 assert.equal(f.authority.loadDurable(f.runId).manifest.job.model_dispatches,1);
 assert.equal(f.authority.loadDurable(f.runId).manifest.workflow_input_refs[f.key],f.made.path);
 assert.equal(f.authority.readDurableRecord(row.receipt_ref).payload.status,"RESULT");
 await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/RUN_NOT_RECOVERABLE/);assert.equal(f.calls.length,1);
});
test("normal graph without selection or opt-in route never issues hidden phase",async t=>{
 for(const opts of [{normalRun:true},{normalRun:true,normalPhases:["independent_cove"],disableCore:true}]){
  const f=await setup(t,opts),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.equal(f.calls.length,0);assert.equal(f.authority.loadDurable(f.runId).manifest.job.model_dispatches,0);
  if(opts.disableCore)assert.equal(result.graph_reasoning_observations[0].status,"NOT_ADMITTED");else assert.equal(result.graph_reasoning_observations,undefined);
 }
});
test("normal graph lost explicit phase stays pending and does not redispatch",async t=>{
 const f=await setup(t,{normalRun:true,normalPhases:["independent_cove"],lost:true}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.equal(f.calls.length,1);assert.equal(result.graph_reasoning_observations[0].status,"OUTCOME_UNKNOWN");assert.equal(result.pending_reconciliation,true);
 assert.equal(f.authority.loadDurable(f.runId).state.job_status,"BLOCKED");assert.equal(f.authority.loadDurable(f.runId).manifest.job.model_dispatches,1);
 await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/RUN_NOT_RECOVERABLE/);assert.equal(f.calls.length,1);
});
test("normal graph explicit self-check then revision uses one request per phase",async t=>{
 const f=await setup(t,{normalRun:true,normalPhases:["self_check","revision"]}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.equal(f.calls.length,2);assert.deepEqual(f.calls.map(x=>x.ai_core_inference.purpose),["self_check","revision"]);
 assert.equal(f.calls[1].ai_core_reflection.critique,"VERDICT: CONTRADICTION_FOUND\n- Draft CONTRADICTS source");
 assert.ok(result.graph_reasoning_observations.every(row=>row.status==="RESULT"&&row.formal_acceptance_claimed===false&&row.graph_result_changed===false));
 assert.deepEqual(result.graph_results[0].result,f.draft);assert.equal(result.mission_complete,false);
 assert.deepEqual(result.graph_reasoning_followup_required.map(row=>row.reason),["AUXILIARY_CONTRADICTION_UNASSESSED","AUXILIARY_REVISION_UNASSESSED"]);
});
test("typed selection cannot name unbound/reviewer task, arbitrary phase/budget or unsolicited revision",async t=>{
 const f=await setup(t,{normalRun:true,normalPhases:["independent_cove"]}),{validateCandidate}=require("../command-module/index.js");
 const p=f.candidate,row=p.model_selection.reasoning_phases[0];
 for(const steps of [[{...row,task_id:"missing"}],[{...row,acceptance_id:"other"}],[{...row,phase:"revision"}],[{...row,maxTokens:999999}],[{...row,phase:"anything"}],[row,row]]){
  const bad={...p,model_selection:{...p.model_selection,reasoning_phases:steps}};
  assert.throws(()=>validateCandidate(JSON.stringify(bad),{instruction:f.question,evidence:[]},{personal:true}),{code:"PERSONAL_GRAPH_REASONING_SELECTION_INVALID"});
 }
 const bad={...p,model_selection:{...p.model_selection,role_models:[{role:"code_scout",model:"deepseek4b"}]}};
 assert.throws(()=>validateCandidate(JSON.stringify(bad),{instruction:f.question,evidence:[]},{personal:true}),{code:"PERSONAL_GRAPH_REASONING_SELECTION_INVALID"});
});

test("new disagreement blocks formerly qualified review without rewriting or replaying it",async t=>{
 const ordinary=await setup(t,{normalRun:true,priorReviewed:true}),before=await ordinary.workflow().runAnalysis({runId:ordinary.runId});
 assert.equal(before.acceptance_review.complete,true);assert.equal(before.requested_result_complete,true);assert.equal(ordinary.calls.length,0);
 const selected=await setup(t,{normalRun:true,priorReviewed:true,normalPhases:["independent_cove"]}),after=await selected.workflow().runAnalysis({runId:selected.runId});
 assert.equal(after.acceptance_review.complete,true);assert.equal(after.graph_results[1].result.verdict,"PASS");
 assert.equal(after.requested_result_complete,false);assert.equal(after.evidence_gap,true);assert.equal(after.graph_reasoning_followup_required[0].reason,"AUXILIARY_DISAGREEMENT_UNASSESSED");
 const {projectGraphState}=require("../control/run-observation-provider.js");
 const observed=projectGraphState({runId:selected.runId,manifest:selected.authority.loadDurable(selected.runId).manifest,authority:selected.authority});
 assert.ok(observed.acceptance.every(row=>row.status!=="MET"));assert.equal(observed.final_observation.reasoning_followup_required,true);
 const earlier=projectGraphState({runId:ordinary.runId,manifest:ordinary.authority.loadDurable(ordinary.runId).manifest,authority:ordinary.authority});
 assert.ok(earlier.acceptance.every(row=>row.status==="MET"));assert.equal(earlier.final_observation.evidence_gap,false);
 assert.equal(selected.calls.length,1);assert.equal(selected.authority.loadDurable(selected.runId).state.job_status,"BLOCKED");
 await assert.rejects(selected.workflow().runAnalysis({runId:selected.runId}),/RUN_NOT_RECOVERABLE/);assert.equal(selected.calls.length,1);
});

test("inconclusive critique cannot authorize revision; explicit no-contradiction skips it",async t=>{
 for(const critiqueVerdict of ["UNKNOWN","NO_CONTRADICTION"]){
  const f=await setup(t,{normalRun:true,priorReviewed:true,normalPhases:["self_check","revision"],critiqueVerdict});
  const result=await f.workflow().runAnalysis({runId:f.runId});
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].ai_core_inference.purpose,"self_check");
  const rev=result.graph_reasoning_observations[1];assert.equal(rev.status,critiqueVerdict==="UNKNOWN"?"NOT_ADMITTED":"NOT_DISPATCHED_NO_ADMITTED_CRITIQUE");
  if(critiqueVerdict==="UNKNOWN"){assert.equal(result.evidence_gap,true);assert.equal(result.requested_result_complete,false);}
  assert.equal(f.authority.loadDurable(f.runId).manifest.job.model_dispatches,1);
 }
});

// An independent reviewer needs the actual bounded visible artifact, not just
// an output digest or the model-reported verdict. Existing review remains immutable.
test("auxiliary disagreement and revision retain exact privately bound visible artifacts for independent assessment",async t=>{
 for(const [phases,outputs] of [[["independent_cove"],["INDEPENDENT_ANSWER: alternative\nINDEPENDENT_STATUS: PASS"]],[["self_check","revision"],["VERDICT: CONTRADICTION_FOUND\n- Draft CONTRADICTS source","Revised visible candidate"]]]){
  const f=await setup(t,{normalRun:true,priorReviewed:true,normalPhases:phases}),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.equal(result.requested_result_complete,false);assert.equal(result.evidence_gap,true);assert.equal(f.calls.length,phases.length);
  for(const [i,row] of result.graph_reasoning_observations.entries()){
   const stored=f.authority.readDurableRecord(row.receipt_ref).payload;
   assert.equal(stored.visible_output,outputs[i]);
   assert.equal(createHash("sha256").update(stored.visible_output).digest("hex"),row.output_sha256);
   assert.equal(Object.hasOwn(row,"visible_output"),false);
   assert.equal(result.graph_reasoning_followup_required[i].artifact_status,"BOUND_VISIBLE_ARTIFACT_UNREVIEWED");
  }
  assert.deepEqual(result.graph_results[0].result,f.draft);assert.equal(result.graph_results[1].result.verdict,"PASS");
  await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/RUN_NOT_RECOVERABLE/);assert.equal(f.calls.length,phases.length);
 }
});

test("historical hash-only CoVe remains immutable and never redispatches; corrupted visible artifact is rejected",async t=>{
 const f=await setup(t),w=f.workflow(),args=f.args("independent_cove"),first=await w.executeGraphReasoningPhase(args,f.source);
 const index="graph_reasoning_"+contentHash({task_id:"read",phase:"independent_cove"}).slice(0,40),original=f.authority.readDurableRecord(first.receipt_ref).payload;
 // Create historical fixture records, not a production mutation path.
 const put=async(payload,expected)=>{
  const made=makeDurableWorkflowStage({runId:f.runId,key:index,payload});
  await f.authority.commitDurable({runId:f.runId,expectedInputRef:{index,ref:expected},manifestPatch:{workflow_input_refs:{[index]:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
  return made.path;
 };
 const {visible_output,...historical}=original,oldPath=await put(historical,first.receipt_ref);
 const old=await w.executeGraphReasoningPhase(args,f.source);
 assert.equal(old.receipt_ref,oldPath);assert.equal(f.calls.length,1);
 assert.equal(Object.hasOwn(f.authority.readDurableRecord(oldPath).payload,"visible_output"),false);
 await put({...historical,visible_output:"different bounded content"},oldPath);
 await assert.rejects(w.executeGraphReasoningPhase(args,f.source),{code:"GRAPH_REASONING_RECEIPT_BINDING_MISMATCH"});
 assert.equal(f.calls.length,1);
});

test("fresh original reviewer receives selected bound auxiliary artifact before first dispatch",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,normalPhases:["independent_cove"]}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.equal(f.calls[0].ai_core_inference?.purpose,"independent_cove");
 assert.equal(f.calls.length,2);assert.equal(f.calls[1].model,PERSONAL_MODEL_IDS.qwen38);
 const wire=JSON.stringify(f.calls[1].messages);assert.match(wire,/INDEPENDENT_ANSWER: alternative/);assert.match(wire,/MODEL_ASSESSMENT_NOT_RUNTIME_OBSERVATION/);
 assert.equal(result.requested_result_complete,false);assert.equal(result.evidence_gap,true);assert.equal(f.authority.loadDurable(f.runId).state.job_status,"BLOCKED");
 assert.equal(f.calls.filter(x=>x.model===PERSONAL_MODEL_IDS.qwen38).length,1);
});

test("selected fresh original review resolves CoVe only with explicit assessment and actual source proof",async t=>{
 for(const opts of [{reviewBehavior:"supported"},{reviewBehavior:"missingAux"},{reviewBehavior:"missingAux",comparisonStatus:"NO_DISAGREEMENT_SIGNAL_NOT_VERIFIED"},{reviewBehavior:"conflict"},{reviewBehavior:"supported",sourceMissing:true}]){
  const f=await setup(t,{normalRun:true,freshReview:true,normalPhases:["independent_cove"],...opts}),result=await f.workflow().runAnalysis({runId:f.runId});
  const complete=opts.reviewBehavior==="supported"&&!opts.sourceMissing;
  assert.equal(result.requested_result_complete,complete,JSON.stringify(result.graph_results.map(r=>({status:r.status,code:r.code,review:r.auxiliary_assessment}))));
  assert.equal(result.evidence_gap,!complete);assert.equal(result.graph_reasoning_followup_required.length,complete?0:1);
  assert.equal(f.calls[0].ai_core_inference.purpose,"independent_cove");assert.ok(f.calls.slice(1).every(c=>c.model===PERSONAL_MODEL_IDS.qwen38));
  assert.equal(result.graph_results[1].auxiliary_assessment?.complete,complete);
  assert.equal(JSON.stringify(result.result_evidence).includes("INDEPENDENT_ANSWER: alternative"),false);
 }
});
test("existing saved phase is read back before fresh review without second generation; lost phase holds review",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,normalPhases:["independent_cove"]});
 const maxTokens=Math.min(f.aiCore.coreReasoningOwnerLimits().max_output_tokens,require("../control/role-runtime-budgets.js").getRoleRuntimeBudget("code_scout").max_tokens);
 const prior=await f.workflow().executeGraphReasoningPhase(f.args("independent_cove",{maxTokens,reasoningBudgetTokens:undefined}),f.source);
 assert.equal(f.calls.length,1);
 const result=await f.workflow().runAnalysis({runId:f.runId});assert.equal(result.graph_reasoning_observations[0].receipt_ref,prior.receipt_ref);
 assert.equal(f.calls.length,2);assert.equal(f.calls[1].model,PERSONAL_MODEL_IDS.qwen38);
 const bad=await setup(t,{normalRun:true,freshReview:true,normalPhases:["independent_cove"],lost:true}),blocked=await bad.workflow().runAnalysis({runId:bad.runId});
 assert.equal(bad.calls.length,1);assert.equal(blocked.graph_reasoning_observations[0].status,"OUTCOME_UNKNOWN");assert.equal(blocked.pending_reconciliation,true);
 assert.equal(blocked.graph_results[1].status,"DEPENDENCY_PENDING");assert.equal(bad.authority.loadDurable(bad.runId).state.job_status,"BLOCKED");
});

test("unassessed CoVe comparison cannot admit fresh reviewer or mark criterion complete",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,normalPhases:["independent_cove"],comparisonStatus:"NOT_EVALUATED"}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.equal(f.calls.length,1);assert.equal(result.requested_result_complete,false);assert.equal(result.evidence_gap,true);assert.equal(result.graph_results[1].status,"DEPENDENCY_PENDING");assert.equal(result.graph_reasoning_followup_required[0].reason,"AUXILIARY_PHASE_UNASSESSED");
});

test("fresh original reviewer receives both exact self-check and admitted revision before first dispatch",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,normalPhases:["self_check","revision"],reviewBehavior:"supported"}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["self_check","revision",PERSONAL_MODEL_IDS.qwen38]);
 const body=JSON.parse(f.calls[2].messages.findLast(m=>m.role==="user").content),artifacts=body.auxiliary_assessments_data_only;
 assert.deepEqual(artifacts.map(a=>a.phase),["self_check","revision"]);assert.match(artifacts[0].visible_output,/CONTRADICTION_FOUND/);assert.equal(artifacts[1].visible_output,"Revised visible candidate");
 assert.equal(result.requested_result_complete,true);assert.equal(result.graph_reasoning_followup_required.length,0);assert.deepEqual(result.graph_results[0].result,f.draft);
});

test("reflection original review is blocked on missing pair assessment, original draft failure or missing source",async t=>{
 for(const opts of [{reviewBehavior:"missingRevision"},{reviewBehavior:"originalWrong"},{reviewBehavior:"supported",sourceMissing:true}]){
  const f=await setup(t,{normalRun:true,freshReview:true,normalPhases:["self_check","revision"],...opts}),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["self_check","revision",PERSONAL_MODEL_IDS.qwen38]);
  assert.equal(result.requested_result_complete,false);assert.equal(result.evidence_gap,true);assert.ok(result.graph_reasoning_followup_required.some(r=>r.phase==="revision"));assert.deepEqual(result.graph_results[0].result,f.draft);
  assert.equal(JSON.stringify(result.result_evidence).includes("Revised visible candidate"),false);
 }
});
test("no admitted critique skips revision exactly; unknown critique or lost revision never dispatches reviewer",async t=>{
 for(const [opts,expected,complete] of [[{critiqueVerdict:"NO_CONTRADICTION",reviewBehavior:"supported"},["self_check",PERSONAL_MODEL_IDS.qwen38],true],[{critiqueVerdict:"NO_CONTRADICTION",reviewBehavior:"unsolicitedRevision"},["self_check",PERSONAL_MODEL_IDS.qwen38],false],[{critiqueVerdict:"UNKNOWN"},["self_check"],false],[{lostRevision:true},["self_check","revision"],false]]){
  const f=await setup(t,{normalRun:true,freshReview:true,normalPhases:["self_check","revision"],...opts}),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),expected);assert.equal(result.requested_result_complete,complete);
  if(opts.critiqueVerdict==="NO_CONTRADICTION"){assert.equal(result.graph_reasoning_observations[1].status,"NOT_DISPATCHED_NO_ADMITTED_CRITIQUE");const body=JSON.parse(f.calls[1].messages.findLast(m=>m.role==="user").content);assert.deepEqual(body.auxiliary_assessments_data_only.map(x=>x.phase),["self_check"]);}
  else {assert.equal(result.graph_results[1].status,"DEPENDENCY_PENDING");assert.equal(result.pending_reconciliation,Boolean(opts.lostRevision));}
 }
});
test("reflection pair saved receipts reused before fresh reviewer, historical review remains immutable",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,normalPhases:["self_check","revision"],reviewBehavior:"supported"});
 const maxTokens=Math.min(f.aiCore.coreReasoningOwnerLimits().max_output_tokens,require("../control/role-runtime-budgets.js").getRoleRuntimeBudget("code_scout").max_tokens);
 const receipts=[];for(const phase of ["self_check","revision"])receipts.push(await f.workflow().executeGraphReasoningPhase(f.args(phase,{maxTokens,reasoningBudgetTokens:undefined,budgetMode:"auto"}),f.source));
 const result=await f.workflow().runAnalysis({runId:f.runId});assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["self_check","revision",PERSONAL_MODEL_IDS.qwen38]);
 assert.deepEqual(result.graph_reasoning_observations.map(r=>r.receipt_ref),receipts.map(r=>r.receipt_ref));assert.equal(result.requested_result_complete,true);
 const old=await setup(t,{normalRun:true,priorReviewed:true,normalPhases:["self_check","revision"]}),before=old.authority.loadDurable(old.runId).manifest.workflow_input_refs["graph_task_"+contentHash("review").slice(0,32)],blocked=await old.workflow().runAnalysis({runId:old.runId});
 assert.deepEqual(old.calls.map(c=>c.ai_core_inference.purpose),["self_check","revision"]);assert.equal(blocked.requested_result_complete,false);assert.equal(old.authority.loadDurable(old.runId).manifest.workflow_input_refs["graph_task_"+contentHash("review").slice(0,32)],before);
});

test("two original acceptance IDs preserve independent review scope with selected CoVe before first review",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,normalPhases:["independent_cove"],reviewBehavior:"supported"}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["independent_cove",PERSONAL_MODEL_IDS.qwen38]);
 const body=JSON.parse(f.calls[1].messages.findLast(m=>m.role==="user").content);assert.deepEqual(body.assigned_acceptance_requirements.map(x=>x.acceptance_id),["source","other_source"]);
 assert.equal(body.auxiliary_assessment_data_only.acceptance_id,"source");assert.deepEqual(body.evidence.filter(r=>r.payload.kind==="initial_source").map(r=>r.payload.value.path).sort(),["a.js","b.js"]);
 assert.equal(result.requested_result_complete,true);assert.deepEqual(result.acceptance_review.covered,["source","other_source"]);assert.equal(result.graph_reasoning_followup_required.length,0);
});

test("multi-ID pre-review cannot substitute selected auxiliary for another original criterion or omit either source",async t=>{
 for(const opts of [{reviewBehavior:"missingOther"},{reviewBehavior:"wrongAuxId"},{reviewBehavior:"supported",missingSecondSource:true}]){
  const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,normalPhases:["independent_cove"],...opts}),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.equal(f.calls[0].ai_core_inference.purpose,"independent_cove");
  assert.ok(f.calls.slice(1).every(c=>c.model===PERSONAL_MODEL_IDS.qwen38));
  assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length,1);
  assert.equal(result.requested_result_complete,false);assert.equal(result.evidence_gap,true);
  assert.equal(result.graph_results[1].auxiliary_assessment?.complete,false);
  assert.equal(result.graph_reasoning_followup_required[0].acceptance_id,"source");
  if(opts.reviewBehavior==="missingOther")assert.ok(result.acceptance_review.missing.includes("other_source"));
  assert.equal(f.authority.loadDurable(f.runId).state.job_status,"BLOCKED");
 }
});

test("multi-ID reflection pair and saved CoVe use original two-ID review without new dispatch",async t=>{
 const pair=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,normalPhases:["self_check","revision"],reviewBehavior:"supported"}),out=await pair.workflow().runAnalysis({runId:pair.runId});
 assert.deepEqual(pair.calls.map(c=>c.ai_core_inference?.purpose??c.model),["self_check","revision",PERSONAL_MODEL_IDS.qwen38]);assert.equal(out.requested_result_complete,true);
 assert.deepEqual(out.acceptance_review.covered,["source","other_source"]);assert.ok(out.graph_results[1].auxiliary_assessments.every(a=>a.acceptance_id==="source"&&a.complete===true));
 const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,normalPhases:["independent_cove"],reviewBehavior:"supported"});
 const maxTokens=Math.min(f.aiCore.coreReasoningOwnerLimits().max_output_tokens,require("../control/role-runtime-budgets.js").getRoleRuntimeBudget("code_scout").max_tokens);
 const prior=await f.workflow().executeGraphReasoningPhase(f.args("independent_cove",{maxTokens,reasoningBudgetTokens:undefined}),f.source);
 const result=await f.workflow().runAnalysis({runId:f.runId});assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["independent_cove",PERSONAL_MODEL_IDS.qwen38]);
 assert.equal(result.graph_reasoning_observations[0].receipt_ref,prior.receipt_ref);assert.equal(result.requested_result_complete,true);
});

test("three-task fan-in drains independent source Scout then selected CoVe before shared original reviewer",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,fanIn:true,normalPhases:["independent_cove"],reviewBehavior:"supported"}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["code_scout","independent_cove",PERSONAL_MODEL_IDS.qwen38]);
 assert.deepEqual(result.graph_results.map(r=>[r.task_id,r.status]),[["read","RESULT"],["read_other","RESULT"],["review","RESULT"]]);
 assert.deepEqual(result.graph_results[1].result.relevant_files,["b.js"]);assert.equal(result.requested_result_complete,true);
 const body=JSON.parse(f.calls[2].messages.findLast(m=>m.role==="user").content);assert.deepEqual(body.assigned_acceptance_requirements.map(x=>x.acceptance_id),["source","other_source"]);assert.deepEqual(body.evidence.filter(r=>r.payload.kind==="initial_source").map(r=>r.payload.value.path).sort(),["a.js","b.js"]);
 assert.equal(body.auxiliary_assessment_data_only.acceptance_id,"source");assert.deepEqual(result.acceptance_review.covered,["source","other_source"]);
});

test("fan-in missing source or original criterion remains blocked despite all model responses",async t=>{
 for(const opts of [{missingSecondSource:true,reviewBehavior:"supported"},{reviewBehavior:"missingOther"}]){
  const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,fanIn:true,normalPhases:["independent_cove"],...opts}),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.equal(result.requested_result_complete,false);assert.equal(result.evidence_gap,true);assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length,1);
  assert.equal(result.graph_results.find(r=>r.task_id==="review").auxiliary_assessment?.complete,false);assert.equal(f.authority.loadDurable(f.runId).state.job_status,"BLOCKED");
 }
});
test("fan-in lost selected phase or unrelated Scout does not admit or replay original reviewer",async t=>{
 for(const opts of [{lost:true},{lostOther:true}]){
  const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,fanIn:true,normalPhases:["independent_cove"],reviewBehavior:"supported",...opts}),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.equal(result.requested_result_complete,false);assert.equal(result.pending_reconciliation,true);assert.equal(result.graph_results.find(r=>r.task_id==="review").status,"DEPENDENCY_PENDING");
  assert.equal(f.calls.filter(c=>c.model===PERSONAL_MODEL_IDS.qwen38).length,0);assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="code_scout").length,1);assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length,1);
  if(opts.lost)assert.equal(result.graph_results.find(r=>r.task_id==="read_other").status,"RESULT");
  else assert.equal(result.graph_results.find(r=>r.task_id==="read_other").status,"DISPATCHED");
 }
});
test("fan-in reuses saved CoVe receipt and holds all exact root references in owner marker",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,fanIn:true,normalPhases:["independent_cove"],reviewBehavior:"supported"});
 const maxTokens=Math.min(f.aiCore.coreReasoningOwnerLimits().max_output_tokens,require("../control/role-runtime-budgets.js").getRoleRuntimeBudget("code_scout").max_tokens);
 const prior=await f.workflow().executeGraphReasoningPhase(f.args("independent_cove",{maxTokens,reasoningBudgetTokens:undefined}),f.source);
 const result=await f.workflow().runAnalysis({runId:f.runId});assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["independent_cove","code_scout",PERSONAL_MODEL_IDS.qwen38]);
 assert.equal(result.graph_reasoning_observations[0].receipt_ref,prior.receipt_ref);assert.equal(result.requested_result_complete,true);
 const refs=f.authority.loadDurable(f.runId).manifest.workflow_input_refs,marker=f.authority.readDurableRecord(refs.graph_reasoning_pre_review).payload;
 assert.equal(marker.schema,"debugai.graph-reasoning-pre-review/v3-fanin-cove");assert.deepEqual(marker.review_dependency_receipts.map(d=>d.task_id),["read","read_other"]);
 for(const d of marker.review_dependency_receipts){assert.equal(d.ref,refs[d.index]);assert.equal(d.payload_digest,contentHash(f.authority.readDurableRecord(d.ref).payload));}
});

test("original intermediate analytic task consumes root then selected CoVe before shared original reviewer",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,chain:true,normalPhases:["independent_cove"],reviewBehavior:"supported"}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["code_scout","code_scout","independent_cove",PERSONAL_MODEL_IDS.qwen38]);
 const roles=f.calls.slice(0,2).map(c=>JSON.parse(c.messages.findLast(m=>m.role==="user").content).assigned_task.task_id);assert.deepEqual(roles,["read_other","read"]);
 assert.deepEqual(result.graph_results.map(r=>[r.task_id,r.status]),[["read","RESULT"],["read_other","RESULT"],["review","RESULT"]]);
 assert.equal(result.requested_result_complete,true);assert.deepEqual(result.acceptance_review.covered,["source","other_source"]);
 const user=JSON.parse(f.calls[3].messages.findLast(m=>m.role==="user").content);assert.deepEqual(user.evidence.filter(r=>r.payload.kind==="initial_source").map(r=>r.payload.value.path).sort(),["a.js","b.js"]);
});

test("intermediate original reviewer cannot qualify without transitive source or selected phase",async t=>{
 for(const opts of [{missingSecondSource:true},{reviewBehavior:"missingOther"}]){
  const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,chain:true,normalPhases:["independent_cove"],reviewBehavior:"supported",...opts}),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.equal(result.requested_result_complete,false);assert.equal(result.evidence_gap,true);assert.equal(result.graph_results.find(r=>r.task_id==="review").auxiliary_assessment?.complete,false);
  assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length,1);
 }
});
test("intermediate lost root, dependent task or phase does not admit original reviewer",async t=>{
 for(const [opts,count,status] of [[{lostOther:true},1,"read_other"],[{lostIntermediate:true},2,"read"],[{lost:true},3,null]]){
  const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,chain:true,normalPhases:["independent_cove"],reviewBehavior:"supported",...opts}),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.equal(f.calls.length,count);assert.equal(f.calls.filter(c=>c.model===PERSONAL_MODEL_IDS.qwen38).length,0);assert.equal(result.pending_reconciliation,true);assert.equal(result.requested_result_complete,false);assert.equal(result.graph_results.find(r=>r.task_id==="review").status,"DEPENDENCY_PENDING");
  if(status)assert.equal(result.graph_results.find(r=>r.task_id===status).status,"DISPATCHED");else assert.equal(result.graph_reasoning_observations[0].status,"OUTCOME_UNKNOWN");
 }
});
test("intermediate marker binds all transitive original receipts and saved phase readback never repeats unknown reviewer",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,chain:true,normalPhases:["independent_cove"],reviewBehavior:"supported",lostReview:true}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["code_scout","code_scout","independent_cove",PERSONAL_MODEL_IDS.qwen38]);assert.equal(result.pending_reconciliation,true);assert.equal(result.requested_result_complete,false);
 const refs=f.authority.loadDurable(f.runId).manifest.workflow_input_refs,marker=f.authority.readDurableRecord(refs.graph_reasoning_pre_review).payload;
 assert.equal(marker.schema,"debugai.graph-reasoning-pre-review/v4-intermediate-cove");assert.deepEqual(marker.review_dependency_receipts.map(d=>d.task_id),["read","read_other"]);
 for(const d of marker.review_dependency_receipts){assert.equal(d.ref,refs[d.index]);assert.equal(d.payload_digest,contentHash(f.authority.readDurableRecord(d.ref).payload));}
 const maxTokens=Math.min(f.aiCore.coreReasoningOwnerLimits().max_output_tokens,require("../control/role-runtime-budgets.js").getRoleRuntimeBudget("code_scout").max_tokens);
 const phase=await f.workflow().executeGraphReasoningPhase(f.args("independent_cove",{maxTokens,reasoningBudgetTokens:undefined}),f.source);assert.equal(phase.receipt_ref,result.graph_reasoning_observations[0].receipt_ref);
 await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/RUN_NOT_RECOVERABLE/);assert.equal(f.calls.length,4);
});
test("intermediate original dependency with self-check then revision uses same reviewer and exact transitive scope",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,multiAcceptance:true,chain:true,normalPhases:["self_check","revision"],reviewBehavior:"supported"}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["code_scout","code_scout","self_check","revision",PERSONAL_MODEL_IDS.qwen38]);assert.equal(result.requested_result_complete,true);assert.deepEqual(result.acceptance_review.covered,["source","other_source"]);
 const refs=f.authority.loadDurable(f.runId).manifest.workflow_input_refs;assert.equal(f.authority.readDurableRecord(refs.graph_reasoning_pre_review).payload.schema,"debugai.graph-reasoning-pre-review/v4-intermediate-reflection");
});

test("isolated original development candidate and verification precede phase and original Qwen review",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,development:true,normalPhases:["independent_cove"],reviewBehavior:"supported"}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.deepEqual(f.calls.map(c=>c.ai_core_inference?.purpose??c.model),["code_scout","patch_engineer","independent_cove",PERSONAL_MODEL_IDS.qwen38]);
 assert.equal(f.checked.length,1);assert.equal(f.checked[0].exit,0);assert.equal(result.state,"CANDIDATE_TESTS_AND_REVIEW_OBSERVED");assert.equal(result.patch_applied,false);assert.equal(result.mission_complete,false);assert.equal(require("node:fs").existsSync(path.join(f.repo,"b.js")),false);
 const body=JSON.parse(f.calls[3].messages.findLast(m=>m.role==="user").content);assert.equal(body.auxiliary_assessment_data_only.acceptance_id,"source");assert.ok(body.verification_evidence.some(r=>r.payload?.kind==="deterministic_sandbox_check"));
 assert.equal(result.graph_reasoning_followup_required.length,0);
});

test("candidate pre-review missing auxiliary or actual source and grounded original FAIL never regenerate or apply candidate",async t=>{
 for(const opts of [{reviewBehavior:"missingAux"},{reviewBehavior:"supported",sourceMissing:true},{reviewBehavior:"candidateDefect",defectiveCandidate:true}]){
  const f=await setup(t,{normalRun:true,freshReview:true,development:true,normalPhases:["independent_cove"],...opts}),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.equal(result.state,"DEVELOPMENT_GRAPH_INCOMPLETE");assert.equal(result.evidence_gap,true);assert.equal(result.patch_applied,false);assert.equal(require("node:fs").existsSync(path.join(f.repo,"b.js")),false);
  if(opts.sourceMissing){assert.equal(f.checked.length,0);assert.equal(result.pending_reconciliation,true);assert.equal(result.graph_results.find(r=>r.task_id==="build").status,"DISPATCHED");assert.equal(result.graph_results.find(r=>r.task_id==="review").status,"DEPENDENCY_PENDING");assert.equal(f.calls.filter(c=>c.model===PERSONAL_MODEL_IDS.qwen38).length,0);continue;}


  assert.equal(f.checked.length,1);assert.equal(f.checked[0].exit,0);assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="patch_engineer").length,1);assert.equal(f.calls.filter(c=>c.model===PERSONAL_MODEL_IDS.qwen38).length,opts.defectiveCandidate?2:1);
  assert.equal(result.candidate.candidate_id,f.checked[0].id);assert.equal(result.candidate.candidate_hash,f.checked[0].hash);assert.equal(result.graph_reasoning_followup_required.length,1);
  if(opts.defectiveCandidate){const row=result.graph_results.find(r=>r.task_id==="review"),refs=f.authority.loadDurable(f.runId).manifest.workflow_input_refs;assert.equal(row.result.verdict,"FAIL");assert.equal(row.review_coverage.complete,true);assert.equal(row.review_coverage.negative_basis_consistency,true);assert.equal(result.review_correction_history,undefined);
   const qwen=f.calls.filter(c=>c.model===PERSONAL_MODEL_IDS.qwen38);assert.equal(qwen.length,2);assert.match(qwen[1].messages.findLast(m=>m.role==="user").content,/RUNTIME_REJECTED_REVIEW_DATA_ONLY=/);
   assert.equal(Object.keys(refs).filter(k=>k.startsWith("graph_review_cycle_")||k.startsWith("graph_repair_")).length,0);
   console.log("CANDIDATE_NEGATIVE_RECHECK_FIXTURE="+JSON.stringify({calls:f.calls.map(c=>c.ai_core_inference?.purpose??"qwen_original"),candidate_checks:f.checked.length,original_review_status:row.status,verdict:row.result.verdict,graph_repair_cycles:0}));}
 }
});
test("unknown candidate or selected phase prevents original review, isolated verification is never replayed",async t=>{
 for(const opts of [{lostBuild:true},{lost:true}]){
  const f=await setup(t,{normalRun:true,freshReview:true,development:true,normalPhases:["independent_cove"],reviewBehavior:"supported",...opts}),result=await f.workflow().runAnalysis({runId:f.runId});
  assert.equal(result.state,"DEVELOPMENT_GRAPH_INCOMPLETE");assert.equal(result.pending_reconciliation,true);assert.equal(result.patch_applied,false);assert.equal(f.calls.filter(c=>c.model===PERSONAL_MODEL_IDS.qwen38).length,0);assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="patch_engineer").length,1);
  assert.equal(f.checked.length,opts.lostBuild?0:1);assert.equal(result.graph_results.find(r=>r.task_id==="review").status,"DEPENDENCY_PENDING");
  if(opts.lostBuild)assert.equal(result.graph_results.find(r=>r.task_id==="build").status,"DISPATCHED");else assert.equal(result.graph_reasoning_observations[0].status,"OUTCOME_UNKNOWN");
 }
});
test("unknown original candidate reviewer preserves exact verified candidate and phase receipt readback without effects",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,development:true,normalPhases:["independent_cove"],reviewBehavior:"supported",lostReview:true}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.equal(result.pending_reconciliation,true);assert.equal(result.state,"DEVELOPMENT_GRAPH_INCOMPLETE");assert.equal(f.checked.length,1);assert.equal(f.calls.length,4);
 const refs=f.authority.loadDurable(f.runId).manifest.workflow_input_refs,marker=f.authority.readDurableRecord(refs.graph_reasoning_pre_review).payload;
 assert.equal(marker.schema,"debugai.graph-reasoning-pre-review/v5-candidate-cove");assert.deepEqual(marker.review_dependency_receipts.map(d=>d.task_id),["read","build","verify"]);assert.equal(marker.candidate_proof.candidate_id,f.checked[0].id);assert.equal(marker.candidate_proof.candidate_hash,f.checked[0].hash);
 const maxTokens=Math.min(f.aiCore.coreReasoningOwnerLimits().max_output_tokens,require("../control/role-runtime-budgets.js").getRoleRuntimeBudget("code_scout").max_tokens);
 const phase=await f.workflow().executeGraphReasoningPhase(f.args("independent_cove",{maxTokens,reasoningBudgetTokens:undefined}),f.source);assert.equal(phase.receipt_ref,result.graph_reasoning_observations[0].receipt_ref);
 await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/RUN_NOT_RECOVERABLE/);assert.equal(f.checked.length,1);assert.equal(f.calls.length,4);assert.equal(require("node:fs").existsSync(path.join(f.repo,"b.js")),false);
});

test("grounded original candidate FAIL uses existing same-Run repair/retest and fresh phase before independent new candidate review",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,development:true,normalPhases:["independent_cove"],reviewBehavior:"candidateDefect",defectiveCandidate:true,repairEnabled:true}),result=await f.workflow().runAnalysis({runId:f.runId});

 assert.equal(f.checked.length,2);assert.notEqual(f.checked[0].hash,f.checked[1].hash);assert.ok(f.checked.every(c=>c.exit===0));assert.equal(result.state,"CANDIDATE_TESTS_AND_REVIEW_OBSERVED");assert.equal(result.candidate.candidate_id,f.checked[1].id);assert.equal(result.patch_applied,false);assert.equal(require("node:fs").existsSync(path.join(f.repo,"b.js")),false);
 assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length,2);assert.equal(result.graph_reasoning_followup_required.length,0);
 const phases=result.graph_reasoning_observations;assert.equal(phases.length,2);assert.notEqual(phases[0].receipt_ref,phases[1].receipt_ref);
 const old=f.authority.readDurableRecord(phases[0].receipt_ref).payload,newPhase=f.authority.readDurableRecord(phases[1].receipt_ref).payload;
 assert.equal(old.source_binding.repair_scope,undefined);assert.equal(newPhase.source_binding.repair_scope.candidate_hash,f.checked[1].hash);
 const last=JSON.parse(f.calls.at(-1).messages.findLast(m=>m.role==="user").content);
 assert.deepEqual(last.verification_evidence.filter(r=>r.payload.kind==="reasoning_phase_artifact_reference").map(r=>r.payload.value.receipt_ref),[phases[1].receipt_ref]);
 assert.equal(result.review_correction_history[0].rejections[0].review.verdict,"FAIL");assert.equal(result.review_correction_history[0].reviews[0].verdict,"PASS");
 console.log("SCOPED_REPAIR_FIXTURE="+JSON.stringify({calls:f.calls.map(c=>c.ai_core_inference?.purpose??c.model),checks:f.checked,candidate_id:result.candidate.candidate_id,final_state:result.state,original_phase:phases[0].receipt_ref,new_phase:phases[1].receipt_ref,applied:result.patch_applied}));
});

test("lost repaired-candidate phase retains exact repaired check without a second review or replay",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,development:true,normalPhases:["independent_cove"],reviewBehavior:"candidateDefect",defectiveCandidate:true,repairEnabled:true,lostRepairPhase:true}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.equal(f.checked.length,2);assert.equal(result.pending_reconciliation,true);assert.equal(result.state,"DEVELOPMENT_GRAPH_INCOMPLETE");assert.equal(result.patch_applied,false);assert.equal(result.review_correction_history[0].auxiliary_phase.status,"DISPATCHED");
 assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="patch_engineer").length,2);assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length,2);assert.equal(f.calls.filter(c=>c.model===PERSONAL_MODEL_IDS.qwen38).length,3);
 await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/RUN_NOT_RECOVERABLE/);assert.equal(f.checked.length,2);assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length,2);
});

test("actual compact DeepSeek selection connects explicit CoVe to existing original WorkGraph owner and fresh independent reviewer",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,reviewBehavior:"supported",normalPhases:["independent_cove"],compactSelection:true});
 const out=await f.workflow().runAnalysis({runId:f.runId});
 assert.equal(f.calls.length,3);
 const planner=f.calls[0],cove=f.calls[1],review=f.calls[2];
 assert.equal(planner.model,PERSONAL_MODEL_IDS.deepseek4b);
 const schemas=planner.response_format.schema.anyOf;
 assert.ok(schemas[0].properties.reasoning_phases);
 assert.ok(!schemas[1].properties.reasoning_phases&&!schemas[2].properties.reasoning_phases);
 assert.equal(cove.ai_core_inference.purpose,"independent_cove");
 assert.equal(cove.ai_core_cove.question_sha256,createHash("sha256").update(f.question).digest("hex"));
 assert.deepEqual(cove.messages,[{role:"user",content:f.question}]);
 assert.equal(review.model,PERSONAL_MODEL_IDS.qwen38);
 assert.match(JSON.stringify(review.messages),/INDEPENDENT_ANSWER: alternative/);
 assert.match(JSON.stringify(review.messages),/MODEL_ASSESSMENT_NOT_RUNTIME_OBSERVATION/);
 assert.equal(out.requested_result_complete,true,JSON.stringify(out.graph_results));
 assert.equal(f.authority.loadDurable(f.runId).manifest.workflow_input_refs[f.key],f.made.path);
 const before=f.calls.length;await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/RUN_NOT_RECOVERABLE:DONE/);assert.equal(f.calls.length,before);
});

test("compact auxiliary selection maps original inventory and rejects unadmitted/foreign/merged-only phase bindings",()=>{
 const {normalizeDevelopmentSelection,buildDevelopmentSelectionCandidate,scopedDevelopmentRequirementInventory,graphReasoningSelection}=require("../command-module/work-graph.js");
 const instruction=JSON.stringify({paths:["a.js"],task:"Read a.js. Independently check the same original source without changes."});
 const inventory=scopedDevelopmentRequirementInventory(instruction);assert.equal(inventory.length,2);
 const selection={disposition:"PLAN",requirements:[{join_previous:false,verification:"Read exact original source"},{join_previous:true,verification:"Check exact source"}],
   tasks:[{key:"scout",capability:"source",task:"Read a.js",depends_on:[],paths:["a.js"],requirements:["r0","r1"]}],
   delivery:{mode:"UNSPECIFIED",requirement_id:""},unknowns:[]};
 const build=value=>buildDevelopmentSelectionCandidate(normalizeDevelopmentSelection(value,instruction),instruction);
 assert.equal(Object.hasOwn(build(selection).model_selection,"reasoning_phases"),false);
 const phase={task_key:"scout",requirement_id:"r1",phase:"self_check"},revision={...phase,phase:"revision"};
 const actual=build({...selection,reasoning_phases:[phase,revision]});
 assert.deepEqual(graphReasoningSelection(actual),[{task_id:"work_0",acceptance_id:"req_0",phase:"self_check"},{task_id:"work_0",acceptance_id:"req_0",phase:"revision"}]);
 assert.equal(actual.model_selection.acceptance_catalog[0].requirement,instruction.includes('"task"')?JSON.parse(instruction).task:"");
 for(const bad of [
  {...selection,reasoning_phases:[]},
  {...selection,reasoning_phases:[{...phase,task_key:"unknown"}]},
  {...selection,reasoning_phases:[{...phase,requirement_id:"r99"}]},
  {...selection,tasks:[{...selection.tasks[0],requirements:["r0"]}],reasoning_phases:[phase]},
  {...selection,tasks:[{...selection.tasks[0],capability:"external"}],reasoning_phases:[phase]},
  {...selection,reasoning_phases:[revision]},
  {...selection,reasoning_phases:[phase,{...revision,requirement_id:"r0"}]},
  {...selection,reasoning_phases:[{...phase,reasoning_budget_tokens:1024}]},
  {...selection,disposition:"NEEDS_EVIDENCE",tasks:[],unknowns:["Material prerequisite"],reasoning_phases:[phase]}
 ])assert.throws(()=>build(bad),/PERSONAL_PLANNING_SELECTION_INVALID/);
});

test("known initial failed candidate locally repairs, retests, then enters selected independent CoVe and original reviewer against final hash",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,development:true,normalPhases:["independent_cove"],reviewBehavior:"supported",repairEnabled:true,firstOracleFailure:true}),result=await f.workflow().runAnalysis({runId:f.runId});
 console.log("B33_INITIAL_REFIX_COVE="+JSON.stringify({checks:f.checked,calls:f.calls.map(c=>c.ai_core_inference?.purpose??c.model),state:result.state,results:result.graph_results.map(r=>({id:r.task_id,status:r.status,code:r.code})),candidate:result.candidate?.candidate_id}));
 assert.deepEqual(f.checked.map(c=>c.exit),[1,0]);
 assert.notEqual(f.checked[0].hash,f.checked[1].hash);
 assert.equal(result.state,"CANDIDATE_TESTS_AND_REVIEW_OBSERVED");assert.equal(result.candidate.candidate_id,f.checked[1].id);assert.equal(result.patch_applied,false);
 assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length,1);
 assert.equal(f.calls.filter(c=>c.model===PERSONAL_MODEL_IDS.qwen38).length,1);
 const refs=f.authority.loadDurable(f.runId).manifest.workflow_input_refs,marker=f.authority.readDurableRecord(refs.graph_reasoning_pre_review).payload;
 assert.equal(marker.candidate_proof.candidate_id,f.checked[1].id);assert.equal(marker.candidate_proof.candidate_hash,f.checked[1].hash);
 assert.equal(result.graph_reasoning_followup_required.length,0);
 const review=JSON.parse(f.calls.at(-1).messages.findLast(m=>m.role==="user").content);
 assert.equal(review.verification_evidence.filter(r=>r.payload?.kind==="isolated_candidate_change").length,1);
 assert.equal(review.verification_evidence.find(r=>r.payload?.kind==="isolated_candidate_change").payload.value.candidate_id,f.checked[1].id);
 assert.equal(require("node:fs").existsSync(path.join(f.repo,"b.js")),false);
 const count=f.calls.length;await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/RUN_NOT_RECOVERABLE:DONE/);assert.equal(f.calls.length,count);assert.equal(f.checked.length,2);
});

test("contradictory saved repair chain cannot authorize requested pre-review CoVe marker or independent reviewer",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,development:true,normalPhases:["independent_cove"],reviewBehavior:"supported",repairEnabled:true,firstOracleFailure:true,tamperRepairProgress:true});
 await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/GRAPH_REASONING_PRE_REVIEW_BINDING_MISMATCH/);
 assert.deepEqual(f.checked.map(c=>c.exit),[1,0]);
 assert.equal(f.calls.filter(c=>c.model===PERSONAL_MODEL_IDS.qwen38).length,0);
 const refs=f.authority.loadDurable(f.runId).manifest.workflow_input_refs;assert.equal(refs.graph_reasoning_pre_review,undefined);
 assert.equal(require("node:fs").existsSync(path.join(f.repo,"b.js")),false);
});

test("initial test refix followed by grounded independent review rejection then fresh verified repair CoVe",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,development:true,normalPhases:["independent_cove"],reviewBehavior:"candidateDefect",repairEnabled:true,firstOracleFailure:true,postInitialReviewRefix:true}),result=await f.workflow().runAnalysis({runId:f.runId});
 console.log("B34_DOUBLE_REFIX="+JSON.stringify({checks:f.checked,calls:f.calls.map(c=>c.ai_core_inference?.purpose??c.model),state:result.state,history:result.review_correction_history,results:result.graph_results.map(r=>({id:r.task_id,status:r.status,code:r.code})),candidate:result.candidate?.candidate_id}));
 assert.deepEqual(f.checked.map(c=>c.exit),[1,0,0]);assert.equal(new Set(f.checked.map(c=>c.hash)).size,3);
 assert.equal(result.state,"CANDIDATE_TESTS_AND_REVIEW_OBSERVED");assert.equal(result.candidate.candidate_id,f.checked[2].id);assert.equal(result.patch_applied,false);
 assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="patch_engineer").length,3);
 assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length,2);
 assert.equal(result.graph_reasoning_followup_required.length,0);
 const phases=result.graph_reasoning_observations;assert.equal(phases.length,2);
 const marker=f.authority.readDurableRecord(f.authority.loadDurable(f.runId).manifest.workflow_input_refs.graph_reasoning_pre_review).payload;
 assert.equal(marker.candidate_proof.initial_candidate_id,f.checked[0].id);assert.equal(marker.candidate_proof.candidate_id,f.checked[1].id);
 const later=f.authority.readDurableRecord(phases[1].receipt_ref).payload;assert.equal(later.source_binding.repair_scope.candidate_hash,f.checked[2].hash);
 assert.equal(result.review_correction_history[0].rejections[0].review.verdict,"FAIL");assert.equal(result.review_correction_history[0].reviews[0].verdict,"PASS");
 assert.equal(require("node:fs").existsSync(path.join(f.repo,"b.js")),false);
 const count=f.calls.length;await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/RUN_NOT_RECOVERABLE:DONE/);assert.equal(f.calls.length,count);assert.equal(f.checked.length,3);
});

test("lost second-phase response after initial test and later review repair stays pending without replay",async t=>{
 const f=await setup(t,{normalRun:true,freshReview:true,development:true,normalPhases:["independent_cove"],reviewBehavior:"candidateDefect",repairEnabled:true,firstOracleFailure:true,postInitialReviewRefix:true,lostRepairPhase:true}),result=await f.workflow().runAnalysis({runId:f.runId});
 assert.deepEqual(f.checked.map(c=>c.exit),[1,0,0]);assert.equal(result.pending_reconciliation,true);assert.equal(result.state,"DEVELOPMENT_GRAPH_INCOMPLETE");
 assert.equal(result.review_correction_history[0].auxiliary_phase.status,"DISPATCHED");assert.equal(result.patch_applied,false);
 assert.equal(result.candidate.candidate_id,f.checked[2].id);assert.equal(f.calls.filter(c=>c.ai_core_inference?.purpose==="independent_cove").length,2);
 const before=f.calls.length;await assert.rejects(f.workflow().runAnalysis({runId:f.runId}),/RUN_NOT_RECOVERABLE/);assert.equal(f.calls.length,before);assert.equal(f.checked.length,3);
 assert.equal(require("node:fs").existsSync(path.join(f.repo,"b.js")),false);
});
