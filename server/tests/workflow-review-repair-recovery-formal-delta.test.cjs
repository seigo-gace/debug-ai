"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {RunAuthority}=require("../run-authority.js");
const {RepoPolicy}=require("../repo-policy.js");
const {createWorkflow}=require("../workflow.js");
const {PatchService}=require("../patch-service.js");

class FakeDurableIo{
  constructor(){this.records=new Map();}
  readRecord(key,{expectedSchema=null,allowMissing=false}={}){if(!this.records.has(key)){if(allowMissing)return null;throw new Error(`MISSING:${key}`);}const value=structuredClone(this.records.get(key));if(expectedSchema&&value.schema!==expectedSchema)throw new Error(`SCHEMA:${key}:${value.schema}`);return value;}
  writeImmutableRecord(key,record){if(this.records.has(key)){const prior=JSON.stringify(this.records.get(key)),next=JSON.stringify(record);if(prior!==next)throw new Error(`IMMUTABLE_CONFLICT:${key}`);return;}this.records.set(key,structuredClone(record));}
  replaceRecord(key,record){this.records.set(key,structuredClone(record));}
}

function initializeRepo(repo){fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");}
// Planning-review wire may contain the lossless registered-request pointer
// after A24. Assert the unchanged verbatim requirement through its exact
// registered record on both paths; do not relax the original equality.
function assertPlanningReviewOriginal(p,rawRequest){
  const ref=p.planning_deliverable.request_ref;
  const records=p.evidence.filter(e=>e.evidence_id===ref);
  assert.equal(records.length,1);assert.equal(records[0].payload.kind,"planning_original_requirement");
  assert.equal(records[0].payload.value.raw_request,rawRequest);
  if(typeof p.raw_request==="string")assert.equal(p.raw_request,rawRequest);
  else{assert.deepEqual(p.raw_request,{registered_evidence_ref:ref});assert.match(p.artifact_reference_policy,/raw_request\.registered_evidence_ref identifies payload\.value\.raw_request/);}
}
function fakeAi(calls,diagnoserInputs){return{call:async(role,payload)=>{calls[role]=(calls[role]||0)+1;if(role==="researcher")return{content:JSON.stringify({research_status:"INSUFFICIENT_EVIDENCE",answer:"fixture evidence is insufficient",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:"test/v1"})};if(role==="diagnoser"){diagnoserInputs.push(JSON.parse(payload.user));return{content:JSON.stringify({diagnoses:[{hypothesis:"fixture",status:"unknown"}],public_statement:"fixture diagnosis"})};}return{content:JSON.stringify({authority:"HINT_ONLY"})};}};}

for(const {redFirst,dispute,reviewFirst=false,candidateConflict=false,candidateAdvisoryLoss=null,candidateRetention=false,viaApi=false,simple=false,planningRed=null,applyGraph=false,researchRed=null,acceptanceRetry=false,explicitDiagnosis=null,lostCommandReceipt=false,lostCandidateReceipt=false,lostGraphResult=null,repairEvidence=false,nativeCandidate=false,pydanticCandidate=false,lostNativeReply=false,unknownNativeReply=false,lostRepairReply=false,unknownRepairReply=false,lostVerifyProgress=null,repairConfirmed=null,sandboxLoss=null,primarySecond=false} of [{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-ready2"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-ready2-fail"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-ready2-tampered"}])test("compound graph connects source and external research, reviewed design, reviewed plan, candidate and shared Sandbox receipts; repair="+redFirst+"; dispute="+dispute+"; final review repair="+reviewFirst+(candidateConflict?"; DASD candidate conflict=true":"")+(candidateAdvisoryLoss?"; DASD candidate retained="+candidateAdvisoryLoss:"")+"; HTTP ingress="+viaApi+"; direct candidate="+simple+"; prerequisite rejection="+planningRed+"; explicit apply="+applyGraph+"; research gap="+researchRed+"; acceptance retry="+acceptanceRetry+"; explicit diagnosis="+explicitDiagnosis+"; lost command receipt="+lostCommandReceipt+"; lost candidate receipt="+lostCandidateReceipt+"; lost graph result="+lostGraphResult+"; repair evidence="+repairEvidence+"; native candidate="+nativeCandidate+"; pydantic candidate="+pydanticCandidate+"; lost repair reply="+lostRepairReply+"; unknown repair reply="+unknownRepairReply+"; unknown native reply="+unknownNativeReply+"; lost native reply="+lostNativeReply+"; lost verification progress="+lostVerifyProgress+"; repair confirmed="+repairConfirmed+"; Sandbox loss="+sandboxLoss+(candidateRetention?"; candidate retention=true":"")+(primarySecond?"; primary refix ordinal under expired telemetry":""),async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto");
 const {PLANNING_DELIVERABLE_FIELDS}=require("../command-module/index.js");
 const processRestart=process.env.E07_RESTART_PHASE||null;
 if(sandboxLoss&&!processRestart){
  const shared=fs.mkdtempSync(path.join(os.tmpdir(),"sandbox-bound-restart-"));
  try{
   const {NODE_TEST_CONTEXT,...env}=process.env,cp=require("node:child_process");
   const child=(phase,cut=false)=>cp.spawnSync(process.execPath,["--test","--test-name-pattern","Sandbox loss="+sandboxLoss+"$",__filename],{cwd:process.cwd(),env:{...env,E07_RESTART_PHASE:phase,E07_RESTART_ROOT:shared,C33_SECONDARY_CUT:cut?"1":"0"},encoding:"utf8",timeout:30000,maxBuffer:8*1024*1024});
   // Node's test runner reports a non-zero child process exit as status 1;
   // the durable restart marker itself remains encoded in restart.json.
   const first=child("initial");assert.equal(first.status,1,first.stdout+first.stderr);
   assert.ok(fs.existsSync(path.join(shared,"restart.json")),first.stdout+first.stderr);const previous=JSON.parse(fs.readFileSync(path.join(shared,"restart.json"),"utf8"));assert.equal(previous.mode,sandboxLoss);
   if(sandboxLoss==="review-secondary-cut"){const cut=child("recover",true);console.log(cut.stdout);assert.equal(cut.status,73,cut.stdout+cut.stderr);assert.ok(fs.existsSync(path.join(shared,"secondary-cut.json")),cut.stdout+cut.stderr);}
   if(sandboxLoss?.startsWith("review-secondary-ready2")){const cut=child("recover",true);assert.equal(cut.status,1,cut.stdout+cut.stderr);assert.ok(fs.existsSync(path.join(shared,"secondary-ready2.json")),cut.stdout+cut.stderr);}
   if(["review-secondary-retained2","review-secondary-missing2"].includes(sandboxLoss)){const cut=child("recover",true);console.log(cut.stdout);assert.equal(cut.status,73,cut.stdout+cut.stderr);assert.ok(fs.existsSync(path.join(shared,"secondary-retained2.json")),cut.stdout+cut.stderr);}
   const second=child("recover");console.log(second.stdout);assert.equal(second.status,0,second.stdout+second.stderr);
  }finally{fs.rmSync(shared,{recursive:true,force:true});}
  return;
 }
 const root=processRestart?process.env.E07_RESTART_ROOT:fs.mkdtempSync(path.join(os.tmpdir(),"personal-compound-graph-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 if(processRestart!=="recover"){initializeRepo(repo);fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts:{test:sandboxLoss?"node --test --test-reporter=tap tests/b.test.cjs":"node a.js"}}));if(sandboxLoss){fs.mkdirSync(path.join(repo,"tests"));fs.writeFileSync(path.join(repo,"tests/b.test.cjs"),"require('node:test')('original export',()=>require('node:assert/strict').equal(require('../b.js'),43));\n");}fs.mkdirSync(runtimeRoot,{mode:0o700});}
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();if(!processRestart)fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),patchService=new PatchService({runtimeRoot,repoPolicy:policy});
 let injectedLoss=0;
 let advisoryLost=0,normalLost=0,legacyStrip=0,advisoryRef=null,advisoryResult=null,normalIntentRef=null,nativePosts=0,nativeResult=null,nativeAdapter=null;const nativeErrors=[];
 if(candidateAdvisoryLoss){
  const commit=authority.commitDurable.bind(authority);authority.commitDurable=async args=>{
   const rows=args.immutableRecords||[];
   if(candidateAdvisoryLoss==="legacy"){
    const row=rows.find(r=>r.record.refs?.stage?.startsWith("graph_review_cycle_")&&r.record.payload?.candidate_advisory_handoff_v1===true&&r.record.payload.status==="DISPATCHED");
    if(row){legacyStrip++;const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js"),p={...row.record.payload};delete p.candidate_advisory_handoff_v1;const old=makeDurableWorkflowStage({runId:args.runId,key:row.record.refs.stage,payload:p});return commit({...args,manifestPatch:{...args.manifestPatch,workflow_input_refs:{...args.manifestPatch.workflow_input_refs,[old.key]:old.path}},immutableRecords:rows.map(r=>r===row?{path:old.path,record:old.record}:r)});}
   }
   const row=rows.find(r=>r.record.refs?.stage?.startsWith("graph_command_")&&r.record.payload?.status==="RESULT"&&r.record.payload.evaluation?.calls?.some(c=>c.model==="dasd4b"));
   if(row&&candidateAdvisoryLoss!=="none"&&!advisoryLost){
    advisoryLost++;if(candidateAdvisoryLoss!=="unknown-result"){await commit(args);advisoryRef=row.path;advisoryResult=authority.readDurableRecord(advisoryRef);}
    throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT",outcome_unknown:true});
   }
   const intent=rows.find(r=>r.record.refs?.stage?.startsWith("graph_candidate_advice_handoff_"));
   if(intent){
    await commit(args);assert.equal(normalIntentRef,null);normalIntentRef=intent.path;
    const p=authority.readDurableRecord(intent.path).payload,cycle=authority.readDurableRecord(p.admission_ref).payload,advice=authority.readDurableRecord(p.advisory_ref).payload;
    const {contentHash}=require("../../orchestrator/durable-contracts.js");
    assert.equal(p.status,"DISPATCHED");assert.equal(cycle.status,"DISPATCHED");assert.equal(cycle.candidate_advisory_handoff_v1,true);assert.ok(p.task_id);assert.ok(p.candidate_id);assert.ok(p.candidate_hash);
    assert.equal(advice.outcome.state,"ARBITRATED");assert.equal(advice.outcome.advisory_model_receipt.reported_model_id,require("../roles.js").PERSONAL_MODEL_IDS.dasd4b);
    const {tool_evidence,...dataOnly}=advice.outcome;assert.equal(p.advice_digest,contentHash(dataOnly));assert.deepEqual(advice.outcome.arbitration,nativeResult);
    const prior=patchService.load(p.candidate_id);assert.equal(prior.candidate_hash,p.candidate_hash);assert.equal(prior.requirement_binding.payload.run_id,args.runId);
    return;
   }
   return commit(args);
  };
  const http=require("node:http"),{createAiCoreAdapter}=require("../adapters/ai-core.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js"),id=PERSONAL_MODEL_IDS.dasd4b;
  const server=http.createServer(async(req,res)=>{try{
   if(req.method==="GET"){assert.equal(req.url,"/v1/models");res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));return;}
   assert.equal(req.url,"/v1/chat/completions");nativePosts++;let raw="";for await(const c of req)raw+=c;
   const b=JSON.parse(raw);assert.equal(b.model,id);assert.equal(b.stream,true);assert.equal(b.max_tokens,4096);assert.equal(b.reasoning_budget_tokens,3328);assert.ok(!Object.hasOwn(b,"tools"));assert.ok(nativeResult);
   res.writeHead(200,{"content-type":"text/event-stream","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:4096})});
   const rows=[{model:id,choices:[{delta:{reasoning_content:"fixture private reasoning must not escape"},finish_reason:null}]},{model:id,choices:[{delta:{content:JSON.stringify(nativeResult)},finish_reason:"stop"}]},{model:id,choices:[],usage:{prompt_tokens:100,completion_tokens:1200,total_tokens:1300,thinking_tokens:1030}}];res.end(rows.map(r=>"data: "+JSON.stringify(r)+"\n\n").join("")+"data: [DONE]\n\n");
  }catch(e){nativeErrors.push(e);res.writeHead(500).end();}});
  await new Promise((r,j)=>{server.once("error",j);server.listen(0,"127.0.0.1",r);});t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
  const origin="http://127.0.0.1:"+server.address().port,gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:k==="dasd4b"?4096:2048}]));
  nativeAdapter=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture",dispatcher:{},fetchImpl:(url,o)=>{assert.equal(new URL(url).origin,gates.dasd4b.origin);const {dispatcher,...req}=o;return fetch(origin+new URL(url).pathname,req);},dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dasdNativeAdvisory:true});
 }
 if(lostCommandReceipt){
  const commit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{
    const result=await commit(args);
    const saved=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith("graph_command_")&&r.record?.payload?.status==="RESULT");
    const candidate=saved?.record?.payload?.evaluation?.selected_candidate;
    if(injectedLoss===0&&candidate&&(researchRed==="external-replan"?candidate.model_selection?.work_graph?.some(t=>t.task_id==="external_more"):candidate.capability==="design"&&candidate.sections?.requirements?.includes("Revised explicit contract"))){
      injectedLoss++;throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT"});
    }
    return result;
  };
 }
 let lostGraph=0;
 if(lostGraphResult){const commit=authority.commitDurable.bind(authority),{contentHash}=require("../../orchestrator/durable-contracts.js");authority.commitDurable=async args=>{const target=args.immutableRecords?.find(r=>r.record?.payload?.status==="RESULT"&&(lostGraphResult==="source"?r.record?.refs?.stage==="graph_task_"+contentHash("source").slice(0,32):lostGraphResult==="verification"?r.record?.refs?.stage==="graph_task_"+contentHash("verify_a").slice(0,32):r.record?.refs?.stage?.startsWith("graph_review_cycle_")&&r.record?.payload?.observation?.result?.verification));if(target&&!lostGraph){lostGraph++;throw Object.assign(Error("NETWORK_TIMEOUT"),{outcome_unknown:true});}return commit(args);};}
 let progressLoss=0;
 if(lostVerifyProgress){
  const commit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{
   const target=args.immutableRecords?.find(r=>lostVerifyProgress==="after_repair"?r.record?.refs?.stage?.startsWith("graph_verified_"):r.record?.refs?.stage?.startsWith("graph_verify_progress_")&&r.record?.payload?.state===(lostVerifyProgress==="unknown_base"?"BASE_READY":["before_retest","unknown_retest"].includes(lostVerifyProgress)?"REPAIR_RETEST_PENDING":"REPAIR_PENDING"));
   if(target&&!progressLoss&&processRestart!=="recover"){progressLoss++;
    if(processRestart==="initial"){assert.equal(lostVerifyProgress,"before_retest");const snapshot=authority.loadDurable(args.runId);const ref=Object.entries(snapshot.manifest.workflow_input_refs).find(([k])=>k.startsWith("graph_verify_progress_"))[1];const ready=authority.readDurableRecord(ref).payload;assert.equal(ready.state,"REPAIR_CANDIDATE_READY");assert.equal(ready.snapshot.candidateVerification,null);fs.writeFileSync(path.join(root,"restart.json"),JSON.stringify({run_id:args.runId,candidate:ready.snapshot.candidate_id,original:ready.initial_candidate_id,model_dispatches:snapshot.manifest.job.model_dispatches,epoch:snapshot.state.execution_epoch}));process.exit(73);}
    if(["unknown_repair","unknown_retest"].includes(lostVerifyProgress)){await commit(args);throw Object.assign(Error("EPOCH_FENCED"),{code:"EPOCH_FENCED",outcome_unknown:true});}throw Object.assign(Error("NETWORK_TIMEOUT"),{outcome_unknown:true});}
   return commit(args);
  };
 }
 let lostCandidate=0,priorPrepared=null,priorPreparedRef=null;
 if(lostCandidateReceipt){const persist=patchService.persistCandidate.bind(patchService);patchService.persistCandidate=candidate=>{
  if(lostCandidateReceipt==="before_persist"){
    const run=candidate.requirement_binding.payload.run_id,refs=authority.loadDurable(run).manifest.workflow_input_refs;
    const prepared=Object.entries(refs).find(([k])=>k.startsWith("graph_prepared_"));
    assert.ok(prepared);assert.equal(fs.existsSync(path.join(patchService.candidates,candidate.id+".json")),false);
    if(lostCandidate++===0){priorPreparedRef=prepared[1];priorPrepared=authority.readDurableRecord(priorPreparedRef);assert.equal(priorPrepared.payload.observation.result.candidate_id,candidate.id);assert.equal(priorPrepared.payload.observation.result.candidate_hash,candidate.candidate_hash);throw Object.assign(Error("CANDIDATE_PERSIST_OUTCOME_UNKNOWN"),{outcome_unknown:true});}
    assert.equal(prepared[1],priorPreparedRef);assert.deepEqual(authority.readDurableRecord(prepared[1]),priorPrepared);assert.equal(candidate.id,priorPrepared.payload.observation.result.candidate_id);assert.equal(candidate.candidate_hash,priorPrepared.payload.observation.result.candidate_hash);
  }
  const actual=persist(candidate);if(lostCandidateReceipt!=="before_persist"&&lostCandidate++===0)throw Object.assign(Error("CANDIDATE_PERSIST_OUTCOME_UNKNOWN"),{outcome_unknown:true});return actual;
 };}
 const directTask="Create b.js exporting 43, test without applying. Use exactly one export assignment.";
 if(applyGraph)fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts:{test:"node -e \"require('node:assert/strict').equal(require('./b.js'),43)\""}}));
 if(explicitDiagnosis){fs.writeFileSync(path.join(repo,"a.js"),"module.exports="+(explicitDiagnosis==="PASS"?"43":"42")+";\n");fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts:{test:"node -e \"require('node:assert/strict').equal(require('./a.js'),43)\""}}));}
 const repairQuoteCase=process.env.C_REPAIR_QUOTE==="1",exactScoutQuote=repairQuoteCase?"const originalExportContract = 42;":"module.exports=42;";
 if(repairQuoteCase&&processRestart!=="recover")fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n//"+"x".repeat(13400)+"\n"+exactScoutQuote+"\n");
 if(nativeCandidate&&processRestart!=="recover"){const git=(...args)=>require("node:child_process").execFileSync("git",["-C",repo,...args],{stdio:"pipe"});git("init","-q");git("add",".");git("-c","user.email=fixture@example.invalid","-c","user.name=Fixture","commit","-qm","fixture");}
 const rawRequest=explicitDiagnosis?"Diagnose the reproduced wrong export in a.js, independently review the diagnosis, design and plan the correction with independent reviews, then create and test a candidate without applying. a.js must export 43.":simple?JSON.stringify({task:directTask,paths:["b.js"],acceptance_catalog:[{acceptance_id:"export",requirement:"Create b.js exporting 43",verification:"Executed export assertion"},{acceptance_id:"isolated",requirement:"test without applying",verification:"Isolated Sandbox and unchanged repository"},{acceptance_id:"single",requirement:"Use exactly one export assignment.",verification:"Compare actual candidate source"}]}):"Read a.js, research CommonJS export contract, produce design and development plan for b.js exporting 43, independently review each, create and test candidate "+(applyGraph?"and apply after explicit parent approval":"without applying")+". Use exactly one export assignment.";
 const calls=[],candidateChecks=[],fixtureErrors=[],planningAttempts=new Map();let reads=0,searches=0,plannerCalls=0,baselineChecks=0;const repairWorkCalls=new Map();
 const external={title:"CommonJS modules",url:"https://nodejs.org/api/modules.html",authority:"REGISTERED_PUBLIC_KB",excerpt:"module.exports defines the exported value.",source_ref:"fixture-node-modules",version:"v22",canonical_record_id:"fixture-node-v22"};
 // Exercise the real existing COLLECT_ONLY adapter against a scripted
 // provider, rather than bypassing its immutable raw witness contract.
 const {createEvidenceSearchAdapter,stableStringify:collectionStringify}=require("../adapters/evidence-search.js");
 const collectionHash=value=>require("node:crypto").createHash("sha256").update(collectionStringify(value)).digest("hex");
 const evidenceSearch=createEvidenceSearchAdapter({baseUrl:"https://fixture.invalid",internalCredential:"x".repeat(32),fetchImpl:async(_url,opts)=>{
   searches++;const req=JSON.parse(opts.body);assert.equal(req.result_mode,"COLLECT_ONLY");assert.equal(req.paid_search.enabled,false);assert.ok(opts.headers["x-astera-signature"]);
   const id=external.source_ref,item={schema_version:"astera.evidence-candidate.v1",candidate_id:id,title:external.title,excerpt:external.excerpt,canonical_record_id:external.canonical_record_id,canonical_locator:{url:external.url,replayable:true},content_hash:collectionHash(external.excerpt),version:external.version,cost:{class:"FREE"},source_class:"FREE_GENERAL_WEB",retrieval_trace:{fetched_actual_page:true},registered_kb_source:{target_id:id,official_url:external.url}};
   const conditionRows=(req.conditions?.length?req.conditions:[{condition_id:"c1"}]).map((x,i)=>({condition_id:x.condition_id||"condition_"+(i+1),status:"KB_SUPPORTED",supporting_candidate_ids:[id],contradicting_candidate_ids:[],registered_kb_candidate_ids:[id],general_agreement_candidate_ids:[],independent_pairs:[]}));
   const collection={decision_authority:"CALLER_AI",adoption_status:"ASSESSED",status:"COLLECTED",candidate_count:1,candidates:[item],maximum_results:req.maximum_results,result_limit_reached:false,assessment:{policy:"REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1",decision_authority:"CALLER_AI",semantic_truth_confirmed:false,conditions:conditionRows,accepted_candidate_ids:[id],candidate_decisions:[{candidate_id:id,status:"ACCEPTED_AS_SOURCE",reasons:["REGISTERED_PUBLIC_KB"]}]}};
   const envelope={schema_version:"astera.evidence-search.result.v1",request_id:req.request_id,caller_id:req.caller_id,status:"COLLECTION_COMPLETE",result_mode:"COLLECT_ONLY",ai_used:false,payment_executed:false,evidence:[],quality:{final:{status:"SOURCE_ASSESSED",score_bp:null}},coverage:null,collection};
   return {ok:true,text:async()=>JSON.stringify({...envelope,result_hash:collectionHash(envelope)})};
 }});
 // Model transport is a fixture; all workflow, evidence records, dependency
 // execution, patch creation, actual test process, and durable state are real.
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),...(candidateConflict?{dasd_advisory_max_tokens:4096,dasd_advisory_timeout_ms:900000}:{}),
  callCommandModel:async(model,opts)=>{
   const p=JSON.parse(opts.user).task;
   if(viaApi&&/^chat_dev_[a-f0-9]{16}$/.test(p.case_id)){assert.equal(model,"deepseek4b");assert.equal(p.instruction,rawRequest);assert.ok(p.evidence.some(e=>e.evidence_id==="repo_planning_scope"));plannerCalls++;return {content:JSON.stringify(plan)};}
   if(p.case_id.startsWith("replan_")){
    assert.equal(p.instruction,rawRequest);
    const context=JSON.parse(p.context);assert.ok(context.retiring_task_ids.includes("external"));
    assert.ok(context.bound_task_ids.includes("source"));
    if(researchRed==="external-stalled"||researchRed==="external-field-recovery"&&!context.authorized_field_directives.length)return {content:JSON.stringify({...plan,disposition:"NEEDS_EVIDENCE",unknowns:["No alternate authoritative source is available"]})};
    assert.ok(["external-replan","external-field-recovery"].includes(researchRed));if(researchRed==="external-field-recovery")assert.equal(context.authorized_field_directives[0].instruction,"Use the authoritative Node export contract as the design basis.");calls.push("replan");
    const revised=structuredClone(plan);
    revised.model_selection.work_graph=revised.model_selection.work_graph.map(t=>t.task_id==="external"?{...t,task_id:"external_more",deliverable:"Resolve missing exact CommonJS export conditions from the existing authoritative Node evidence"}:{...t,depends_on:t.depends_on.map(id=>id==="external"?"external_more":id)});
    return {content:JSON.stringify(revised)};
   }
   if(candidateConflict&&p.case_id.endsWith("_work_arbitrate")){assert.equal(model,"dasd4b");const ctx=JSON.parse(p.context);assert.equal(ctx.assigned_work.role,"patch_engineer");calls.push("candidate_arbitrate");assert.match(p.instruction,/Independently solve/);const result={disposition:"PLAN",expected_decision:"DASD_ADVICE_SENTINEL",action_plan:["Compare actual duplicate assignment"],model_selection:{roles:["patch_engineer"],policy:"advisory",work_graph:[{...ctx.assigned_work,depends_on:[]}]},tool_selection:"none",correction:"normal work only",verification:"independent Qwen",completion_criteria:"advisory only",evidence_refs:p.evidence.map(e=>e.evidence_id),unknowns:[]};if(nativeAdapter){nativeResult=result;return nativeAdapter.callCommandModel(model,opts);}return {content:JSON.stringify(result)};}
   if(p.case_id.startsWith("consult_")){const arbitration=p.case_id.endsWith("_arbitrate");assert.equal(model,arbitration?"dasd4b":"deepseek4b");calls.push(arbitration?"arbitrate":"consult_select");const role=arbitration?"diagnoser":"researcher";return {content:JSON.stringify({disposition:"PLAN",expected_decision:"Bound advisory result",action_plan:["Check actual failed export"],model_selection:{roles:[role],policy:"read only",work_graph:[{task_id:"consult",kind:arbitration?"diagnosis":"research",role,paths:[],depends_on:[],deliverable:"Check failing export evidence",verification:"Actual failed check",acceptance_ids:["export"]}]},tool_selection:"existing evidence",correction:"preserve original",verification:"registered evidence",completion_criteria:"advisory result",evidence_refs:[p.evidence[0].evidence_id],unknowns:[]})};}
   assert.equal(model,"deepseek4b");const cap=JSON.parse(p.instruction).capability;
   calls.push(cap);
   const attempt=(planningAttempts.get(cap)||0)+1;planningAttempts.set(cap,attempt);
   if(attempt>1){assert.equal(cap,planningRed);const feedback=JSON.parse(opts.user).planning_revision_data_only;assert.ok(feedback?.prior_deliverable?.candidate);assert.ok(feedback.independent_reviews.some(r=>r.verdict==="FAIL"&&r.claims.some(c=>c.statement.includes("Missing requirement"))));assert.doesNotMatch(p.context,/PLANNING_REVISION_DATA_ONLY|Missing requirement/);}
   assert.match(p.context,/Original compound request/);
   if(researchRed==="external-field-recovery"&&cap==="design")assert.match(p.context,/Use the authoritative Node export contract as the design basis/);
   const admitted=p.evidence.map(e=>({id:e.evidence_id,record:JSON.parse(e.observation)}));
   assert.ok(admitted.some(e=>e.record.source_type==="OFFICIAL_EXTERNAL"));
   if(cap==="planning")assert.ok(admitted.some(e=>e.record.payload?.kind==="planning_deliverable_model_output"&&e.record.payload.value.capability==="design"));
   return {content:JSON.stringify({disposition:"PLAN",capability:cap,sections:Object.fromEntries(PLANNING_DELIVERABLE_FIELDS[cap].map(k=>[k,"Fixture "+k+": b.js exports 43, preserve a.js and independently test the isolated candidate."+(attempt>1?" Revised explicit contract.":"")])),evidence_refs:admitted.map(e=>e.id),unknowns:[]})};
  },
  callRoleModel:async(role,model,opts)=>{
   // Source tool continuation appends actual runtime observations to the
   // original user JSON. Do not parse that combined prompt as bare JSON.
   if(role==="code_scout"){
    assert.equal(model,"mimo9b");reads++;
    if(reads===1){calls.push("source");return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js",...(repairQuoteCase?{offset_chars:12000,max_chars:2400}:{})},reason:"Inspect original export"}]})};}
    assert.match(opts.user,explicitDiagnosis==="PASS"?/module.exports=43/:/module.exports=42/);
    if(researchRed==="source"&&reads===2)return {content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:["Need explicit export comparison"]})};
    if(researchRed==="source"){assert.match(opts.user,/research_revision_data_only/);calls.push("source_revision");}
    if(process.env.C_FACTORY_QUOTE==="1"||repairQuoteCase){
      const m=require("../control/tool-loop.js").TOOL_OBSERVATION_MARKER,offset=opts.user.indexOf(m);assert.ok(offset>=0);
      const observed=JSON.parse(opts.user.slice(offset+m.length).split("\n\nRUNTIME_")[0]).evidence_window.items.find(r=>r.range?.path==="a.js"&&(!repairQuoteCase||r.range.offset_chars===12000));
      assert.ok(observed);scoutQuoteRef=observed.parent_evidence_id;
      return {content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[],claims:[{type:"FACT",statement:"a.js exports the original value",evidence_refs:[scoutQuoteRef],comparison:{source_ref:scoutQuoteRef,source_quote:exactScoutQuote}}]})};
    }
    return {content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};
   }
   const p=JSON.parse(opts.user.split(/\n\nRUNTIME_[A-Z_]+=/)[0]);
   if(repairEvidence&&["diagnoser","patch_engineer"].includes(role)){
    const count=repairWorkCalls.get(role)||0;
    if(opts.outputEnvelope==="ROLE_WORK_ITEM_V1"){
      assert.match(opts.system,/missing_evidence_requests/);repairWorkCalls.set(role,count+1);
      if(count===1){const tool=role==="diagnoser"?"evidence.read":"source.read";const args=role==="diagnoser"?{evidence_id:p.registered_evidence_ids.find(id=>id.startsWith("EVI_")),max_chars:1200} :{path:"package.json",max_chars:1200};return {content:JSON.stringify({status:"CONTINUE",progress:{evidence_refs:[],remaining_work:"Inspect exact repair evidence",missing_evidence_requests:[{tool,arguments:args,reason:"Inspect omitted repair evidence"}]}})};}
      assert.equal(count,2);assert.match(opts.user,/runtime_supplemental_tool_evidence_data_only/);assert.ok(p.registered_evidence_ids.some(id=>id.startsWith("TRE_")));
      const failure=p.registered_evidence.find(e=>e.payload?.kind==="deterministic_sandbox_check"&&e.payload.status==="FAIL");
      if(role==="diagnoser"){assert.ok(failure);calls.push("diagnosis");return {content:JSON.stringify({status:"COMPLETE",result:{diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:"The isolated candidate exports 42 instead of the required 43.",evidence_refs:[failure.evidence_id],counter_evidence_refs:[],falsification_condition:"The exact candidate returns 43."}],confirmed_root_cause:null,unsupported_claims:[]}})};}
      calls.push("repair");return {content:JSON.stringify({status:"COMPLETE",result:{operations:[{type:"create",path:"b.js",content:"module.exports=43;\n"}],summary:"Repair isolated export"}})};
    }
    if((role==="diagnoser"&&p.failed_checks||role==="patch_engineer"&&p.previous_candidate)&&count===0){repairWorkCalls.set(role,1);throw Object.assign(Error("COMMAND_GATE_INCOMPLETE_RESPONSE"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"OUTPUT_LIMIT"}});}
   }
   if(role==="researcher"){
    assert.equal(model,"qwen38");if(p.review_feedback){calls.push("consult_research");return {content:JSON.stringify({research_status:"SUPPORTED",answer:external.excerpt,evidence_refs:[p.evidence[0].evidence_id],rejected_source_refs:[],contradictions:[],bound_version:"v22"})};}const revision=!!p.research_revision_data_only,replanned=p.assigned_task?.task_id==="external_more";calls.push(replanned?"external_replanned":revision?"external_revision":"external");assert.ok(p.official.some(e=>e.payload?.source_ref===external.source_ref));
    const insufficient=researchRed==="external-stalled"||["external-replan","external-field-recovery"].includes(researchRed)&&!replanned||researchRed==="external"&&!revision;
    return {content:JSON.stringify({research_status:insufficient?"INSUFFICIENT_EVIDENCE":"SUPPORTED",answer:insufficient?"Need exact export contract":external.excerpt,evidence_refs:p.official.map(e=>e.evidence_id),rejected_source_refs:[],contradictions:[],bound_version:"v22"})};
   }
   if(role==="diagnoser"){
    if(explicitDiagnosis){calls.push("initial_diagnosis");const failed=p.evidence.find(e=>e.payload?.kind==="deterministic_sandbox_check"&&e.payload.status==="FAIL"&&e.payload.name==="fixture:required-export");assert.ok(failed);const main={id:"H2",status:"HYPOTHESIS",statement:"The actual export of 42 violates the required value 43.",evidence_refs:[failed.evidence_id],counter_evidence_refs:[],falsification_condition:"The unchanged source returns 43."};if(explicitDiagnosis.startsWith("CONFIRMED_")){const alt=p.evidence.find(e=>e.payload?.kind==="deterministic_sandbox_check"&&e.payload.name==="fixture:alternate-export");assert.ok(alt);return {content:JSON.stringify({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:"The separate alternate expectation of 44 is not met.",evidence_refs:[alt.evidence_id],counter_evidence_refs:[],falsification_condition:"The alternate control assertion passes."},main],confirmed_root_cause:{statement:main.statement,evidence_refs:main.evidence_refs},unsupported_claims:[]})};}return {content:JSON.stringify({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{...main,id:"H1"}],confirmed_root_cause:null,unsupported_claims:[]})};}

    assert.equal(model,"deepseek4b");calls.push(p.prior_diagnosis?"revised_diagnosis":"diagnosis");if(p.prior_diagnosis){assert.equal(p.consultation_advice.state,"ARBITRATED");assert.equal(p.consultation_advice.authority,"ADVISORY_ONLY");}
    if(!simple){assert.ok(p.upstream_evidence.some(e=>e.payload?.kind==="planning_deliverable_model_output"&&e.payload.value.capability==="planning"));
    assert.ok(p.upstream_evidence.some(e=>e.source_type==="OFFICIAL_EXTERNAL"));}else assert.ok(p.upstream_evidence.some(e=>e.payload?.kind==="file_change_scope"));
    const reviewDiagnosis=reviewFirst&&!(sandboxLoss?.startsWith("review-secondary")&&processRestart==="recover");const failed=reviewDiagnosis?p.observed_candidate:p.failed_checks.find(e=>e.payload?.kind==="deterministic_sandbox_check");if(candidateConflict){assert.doesNotMatch(JSON.stringify(p.review_rejections),/DASD_ADVICE_SENTINEL/);assert.equal(p.consultation_advice_data_only?.state,"ARBITRATED");assert.equal(p.consultation_advice_data_only?.arbitration?.expected_decision,"DASD_ADVICE_SENTINEL");assert.equal(p.consultation_advice_data_only.authority,"ADVISORY_ONLY");assert.equal(p.consultation_advice_data_only.advisory_model_receipt.execution_authority,"NONE");if(candidateAdvisoryLoss&&candidateAdvisoryLoss!=="legacy"){assert.ok(normalIntentRef);if(candidateAdvisoryLoss==="downstream-unknown"&&!normalLost){normalLost++;throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT",outcome_unknown:true});}}}
    if(reviewDiagnosis){assert.equal(p.failed_checks.length,0);assert.equal(p.observed_checks[0].status,"PASS");assert.equal(p.review_rejections[0].review.verdict,"FAIL");}else assert.equal(failed.payload.status,"FAIL");
    if(repairConfirmed){const alternate=p.failed_checks.find(e=>e.payload?.kind==="deterministic_sandbox_check"&&e.payload.name==="fixture:alternate-candidate-source");assert.ok(alternate);const selected={id:"H2",status:"HYPOTHESIS",statement:"The actual executable export is 42 rather than 43.",evidence_refs:[failed.evidence_id],counter_evidence_refs:[],falsification_condition:"The actual callable export test succeeds."};return {content:JSON.stringify({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:"The separate literal-source contract rejects the stale literal 42.",evidence_refs:[alternate.evidence_id],counter_evidence_refs:[],falsification_condition:"The exact candidate source no longer contains stale literal 42."},selected],confirmed_root_cause:{statement:selected.statement,evidence_refs:selected.evidence_refs},unsupported_claims:[]})};}
    return {content:JSON.stringify({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:reviewDiagnosis?"The exact candidate assigns module.exports twice, contrary to the single assignment requirement.":p.prior_diagnosis?"The executed assertion confirms the candidate exports 42; its literal export violates the required value 43.":"The isolated candidate exports 42 instead of the required 43.",evidence_refs:[failed.evidence_id,...(reviewDiagnosis?p.upstream_evidence.filter(e=>e.payload?.kind==="file_change_scope").map(e=>e.evidence_id):[])],counter_evidence_refs:[],falsification_condition:reviewDiagnosis?"The exact candidate contains a single export assignment.":"The exact candidate returns 43."}],confirmed_root_cause:null,unsupported_claims:[]})};
   }
   if(role==="patch_engineer"){
    if(candidateConflict)assert.doesNotMatch(opts.user,/DASD_ADVICE_SENTINEL/);
    assert.equal(model,"mimo9b");if(nativeCandidate)assert.ok(p.previous_candidate,"native initial candidate must not use legacy JSON");calls.push(p.previous_candidate?"repair":"candidate");
    if(p.previous_candidate){assert.equal(p.diagnosis.hypotheses[0].id,"H1");assert.equal(p.diagnosis_review.verdict,"PASS");if(!simple){assert.ok(p.upstream_evidence.some(e=>e.source_type==="OFFICIAL_EXTERNAL"));assert.ok(p.upstream_tool_evidence.some(e=>e.tool==="source.read"||e.evidence_id?.startsWith("TRE_")));}}
    const context=p.patch_packet.payload.requirement_contract.input.verbatim_context;
    if(!simple)assert.deepEqual(context.planning_deliverables.map(a=>a.capability).sort(),["design","planning"]);else assert.equal(context.planning_deliverables,undefined);
    assert.equal(p.patch_packet.payload.requirement_contract.input.verbatim_request,rawRequest);
    if(explicitDiagnosis){assert.ok(p.diagnosis);assert.ok(p.patch_packet.payload.requirement_contract.input.verbatim_context.independent_hypothesis_review);return {content:JSON.stringify({operations:[{type:"replace",path:"a.js",old:"42",new:"43"}],summary:"Correct actual wrong export"})};}
    return {content:JSON.stringify({operations:[{type:"create",path:"b.js",content:"module.exports="+(redFirst&&!p.previous_candidate?"42":"43")+";\n"+(reviewFirst&&!p.previous_candidate?"module.exports=43; /* redundant */\n":"")}],summary:"Create isolated module"})};
   }
   assert.equal(role,"local_reviewer");assert.equal(model,"qwen38");if(candidateConflict)assert.doesNotMatch(opts.user,/DASD_ADVICE_SENTINEL/);
   if(p.diagnosis){if(sandboxLoss==="review-secondary"&&processRestart==="recover"){const correction=calls.includes("diagnosis_review");assert.equal(opts.system.includes("VALIDATION_FEEDBACK_NOT_EVIDENCE=REVIEW_DETERMINISTIC_CONTRADICTION"),correction);console.log("C33_HYPOTHESIS_CALL",JSON.stringify({validation_correction:correction,refs:p.diagnosis.hypotheses[0].evidence_refs}));}calls.push("diagnosis_review");if(repairConfirmed){const selected=repairConfirmed==="BAD"?p.diagnosis.hypotheses[0]:p.diagnosis.hypotheses[1];const ref=p.diagnosis_artifact?.evidence_id;return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:repairConfirmed==="BAD"?"The alternate stale literal check failed.":"The confirmed executable export mismatch is supported by the actual failure.",evidence_refs:[...selected.evidence_refs,...(repairConfirmed!=="WRONG_ARTIFACT"&&ref?[ref]:[])]}]})};}if(explicitDiagnosis?.startsWith("CONFIRMED_")){const artifact=p.diagnosis_artifact?.evidence_id;assert.ok(artifact);const chosen=explicitDiagnosis==="CONFIRMED_BAD"?p.diagnosis.hypotheses[0]:p.diagnosis.hypotheses[1];const refs=[...chosen.evidence_refs,...(explicitDiagnosis==="CONFIRMED_WRONG_ARTIFACT"?[]:[artifact])];return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:explicitDiagnosis==="CONFIRMED_BAD"?"The alternate expectation failed.":"The exact wrong export explains the required assertion failure.",evidence_refs:refs}]})};}if(dispute&&!calls.includes("revised_diagnosis"))return {content:JSON.stringify({verdict:"FAIL",decision:"BLOCKED",claims:[{type:"INFERENCE",statement:"The causal explanation needs comparison with the exact assertion.",evidence_refs:p.diagnosis.hypotheses[0].evidence_refs,counter_evidence_refs:p.diagnosis.hypotheses[0].evidence_refs}]})};return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:reviewFirst&&!(sandboxLoss?.startsWith("review-secondary")&&processRestart==="recover")?"Actual candidate source establishes duplicate assignment.":"Actual failure supports wrong export hypothesis.",evidence_refs:[...new Set([...p.diagnosis.hypotheses[0].evidence_refs,...(reviewFirst&&!(sandboxLoss?.startsWith("review-secondary")&&processRestart==="recover")?p.evidence.filter(e=>["file_change_scope","isolated_candidate_change","deterministic_sandbox_check"].includes(e.payload?.kind)).map(e=>e.evidence_id):[])])]}]})};}
   if(p.review_packet){calls.push("final_review");if(applyGraph){assert.ok(p.verification_evidence.some(e=>e.payload?.kind==="applied_original_requirement"&&e.payload.value.raw_request===rawRequest));assert.ok(p.verification_evidence.some(e=>e.payload?.kind==="applied_candidate_identity"));assert.match(p.review_instruction,/original request/);}return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Actual post-apply checks reviewed",evidence_refs:p.verification_evidence.map(e=>e.evidence_id)}]})};}
   if(p.planning_deliverable){
    const a=p.planning_deliverable;calls.push(a.capability+"_review");
    assertPlanningReviewOriginal(p,rawRequest);
    assert.ok(p.evidence.some(e=>e.evidence_id===a.deliverable_ref));
    const reject=a.capability===planningRed&&planningAttempts.get(a.capability)===1;
    return {content:JSON.stringify({verdict:reject?"FAIL":"PASS",decision:reject?"BLOCKED":"DONE",claims:PLANNING_DELIVERABLE_FIELDS[a.capability].map(k=>({type:"INFERENCE",statement:"SECTION "+k+": "+(reject?"Missing requirement for explicit error handling.":"fixture comparison of the complete export and isolated testing contract."),evidence_refs:[a.deliverable_ref,a.request_ref]})).concat(acceptanceRetry?[{type:"INFERENCE",statement:"ACCEPTANCE export: artifact specifies required export and explicit verification",evidence_refs:[a.deliverable_ref,a.request_ref]}]:[])})};
   }
   if(!opts.system.includes("REVIEW_NEGATIVE_RECHECK:"))calls.push("candidate_review");
   if(!simple)assert.ok(p.tool_evidence?.some(e=>e.evidence_id?.startsWith("TRE_")||repairQuoteCase&&e.parent_evidence_id===scoutQuoteRef),"actual inherited source Tool evidence or exact bounded projection is visible to compound reviewer");
   const scope=p.verification_evidence.filter(e=>["file_change_scope","isolated_candidate_change","deterministic_sandbox_check"].includes(e.payload?.kind));
   assert.equal(p.requirement_input.raw_request,rawRequest);
   assert.equal(scope.filter(e=>e.payload.kind==="deterministic_sandbox_check").length,repairConfirmed||sandboxLoss?2:1);
   if(!simple)assert.ok(p.verification_evidence.some(e=>e.payload?.kind==="planning_deliverable_model_output"&&e.payload.value.capability==="planning"));
   if(reviewFirst&&!calls.includes("repair")&&!(sandboxLoss?.startsWith("review-")&&processRestart==="recover")){const c=scope.find(e=>e.payload.kind==="isolated_candidate_change");return {content:JSON.stringify({verdict:"FAIL",decision:"BLOCKED",claims:[{type:"INFERENCE",statement:"The candidate contains two assignments, violating the requested single assignment.",evidence_refs:scope.map(e=>e.evidence_id),comparison:{condition:"export assignment count",expected:"one assignment",observed:"two assignments",requirement_quote:"Use exactly one export assignment.",source_quote:"module.exports=43; /* redundant */",source_ref:c.evidence_id},...(candidateConflict?{counter_evidence_refs:[c.evidence_id]}:{})}]})};}
   if(sandboxLoss==="review-secondary-ready2-fail"&&processRestart==="recover"&&process.env.C33_SECONDARY_CUT!=="1"){
    assert.ok(scope.some(e=>e.payload.kind==="deterministic_sandbox_check"&&e.payload.status==="FAIL"));
    return {content:JSON.stringify({verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[{type:"UNKNOWN",statement:"The actual original export assertion failed.",evidence_refs:scope.map(e=>e.evidence_id)}]})};
   }
   if(simple){assert.deepEqual(p.assigned_acceptance_requirements.map(r=>r.acceptance_id),["export","isolated","single"]);return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"ACCEPTANCE export: actual candidate exports 43 and the executed assertion verifies it",evidence_refs:scope.map(e=>e.evidence_id)},{type:"INFERENCE",statement:"ACCEPTANCE isolated: actual Sandbox receipt is isolated and repository unchanged",evidence_refs:scope.map(e=>e.evidence_id)},{type:"INFERENCE",statement:"ACCEPTANCE single: repaired candidate contains exactly one export assignment",evidence_refs:scope.map(e=>e.evidence_id)}]})};}
   return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:acceptanceRetry&&p.acceptance_review_feedback_data_only?"ACCEPTANCE export: actual candidate exports 43 and the executed assertion verifies it":"Fixture candidate and actual Sandbox receipt observed",evidence_refs:scope.map(e=>e.evidence_id)}]})};
  }};
 const originalRoleModel=aiCore.callRoleModel;
 aiCore.callRoleModel=async(...args)=>{try{return await originalRoleModel(...args);}catch(error){fixtureErrors.push({role:args[0],message:error.message,stack:error.stack});throw error;}};
 let sandboxVerification={collect:async()=>{assert.ok(explicitDiagnosis);baselineChecks++;const runCheck=(expected,name)=>{const run=require("node:child_process").spawnSync(process.execPath,["-e",`require('node:assert/strict').equal(require('./a.js'),${expected})`],{cwd:repo,encoding:"utf8"});return {kind:"deterministic_sandbox_check",check_type:"UNIT",name,status:run.status===0?"PASS":"FAIL",executed:true,timed_out:false,exit_code:run.status,stdout:run.stdout,stderr:run.stderr,sandbox:{backend:"sidecar+landlock+seccomp"}};};const checks=[runCheck(43,"fixture:required-export"),...(explicitDiagnosis.startsWith("CONFIRMED_")?[runCheck(44,"fixture:alternate-export")]:[])];return {status:checks.some(c=>c.status==="FAIL")?"FINAL_INVALID":"FINAL_VALID",checks};},collectCandidate:async candidate=>{
   candidateChecks.push(candidate.id);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
   const isolated=fs.mkdtempSync(path.join(root,"candidate-"));if(explicitDiagnosis){const op=candidate.operations[0],original=fs.readFileSync(path.join(repo,op.path),"utf8");assert.equal(op.type,"replace");assert.ok(original.includes(op.old));fs.writeFileSync(path.join(isolated,op.path),original.replace(op.old,op.new));}else fs.writeFileSync(path.join(isolated,"b.js"),candidate.operations[0].content);
   const run=require("node:child_process").spawnSync(process.execPath,["-e",explicitDiagnosis?"require('node:assert/strict').equal(require('./a.js'),43)":"require('node:assert/strict').equal(require('./b.js'),43)"],{cwd:isolated,encoding:"utf8"});
   const extraRun=repairConfirmed?require("node:child_process").spawnSync(process.execPath,["-e","require('node:assert/strict').doesNotMatch(require('node:fs').readFileSync('b.js','utf8'),/42/)"],{cwd:isolated,encoding:"utf8"}):null;
   const receipt=(actual,name)=>({kind:"deterministic_sandbox_check",check_type:"UNIT",name,status:actual.status===0?"PASS":"FAIL",executed:true,timed_out:false,exit_code:actual.status,stdout:actual.stdout,stderr:actual.stderr,patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash,sandbox:{backend:"sidecar+landlock+seccomp"},candidate_construction:"MATERIALIZED_VERIFIED"});
   return {status:run.status===0&&(!extraRun||extraRun.status===0)?"FINAL_VALID":"FINAL_INVALID",checks:[receipt(run,"fixture:required-export"),...(extraRun?[receipt(extraRun,"fixture:alternate-candidate-source")]:[])]};
 }};
 const sandboxExecuted=[],sandboxRoot=path.join(root,"sandbox");
 if(["review-ready","review-secondary-ready"].includes(sandboxLoss)&&processRestart==="initial"){
  const commit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{
   const ready=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith("graph_review_retest_")&&r.record.payload.state==="REPAIR_CANDIDATE_READY"&&r.record.payload.ordinal===1);
   const result=await commit(args);
   if(ready){const {contentHash}=require("../../orchestrator/durable-contracts.js"),live=authority.loadDurable(args.runId),refs=live.manifest.workflow_input_refs;
    assert.equal(sandboxExecuted.length,2);assert.ok(!Object.keys(refs).some(k=>k.startsWith("graph_retest_sandbox_")));
    assert.equal(nativeDispatches,2);assert.equal(ready.record.payload.snapshot.graph_refix_history.at(-1).result_status,"RETEST_NOT_STARTED");
    fs.writeFileSync(path.join(root,"restart.json"),JSON.stringify({mode:sandboxLoss,run_id:args.runId,epoch:live.state.execution_epoch,progress_ref:ready.path,progress:ready.record.payload,original_review_ref:refs["graph_task_"+contentHash("candidate_review").slice(0,32)],original_jobs:fs.readdirSync(path.join(sandboxRoot,"jobs")),executed:sandboxExecuted}));
    process.exit(73);
   }return result;
  };
 }
 if(sandboxLoss?.startsWith("review-secondary-ready2")&&processRestart==="recover"&&process.env.C33_SECONDARY_CUT==="1"){
  const commit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{
   const ready=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith("graph_review_retest_")&&r.record.payload.state==="REPAIR_CANDIDATE_READY"&&r.record.payload.ordinal===2);
   const result=await commit(args);
   if(ready){
    const live=authority.loadDurable(args.runId),previous=JSON.parse(fs.readFileSync(path.join(root,"restart.json"),"utf8")),progress=ready.record.payload;
    assert.equal(nativeDispatches,1);assert.equal(sandboxExecuted.length,0);
    assert.deepEqual(fs.readdirSync(path.join(sandboxRoot,"jobs")),previous.original_jobs);
    assert.equal(progress.snapshot.candidateVerification,null);assert.equal(progress.snapshot.graph_refix_history.at(-1).result_status,"RETEST_NOT_STARTED");
    assert.ok(progress.secondary_origin_ref);assert.ok(progress.repair_origin_ref);
    if(sandboxLoss==="review-secondary-ready2-tampered"){
     // Test-only authenticated record with a contradictory candidate hash.
     // The original committed READY bytes remain available; the selected
     // replacement pointer must not authorize a retest under this Run.
     const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js"),made=makeDurableWorkflowStage({runId:args.runId,key:ready.record.refs.stage,payload:{...progress,snapshot:{...progress.snapshot,candidate_hash:"0".repeat(64)}}});
     await commit({runId:args.runId,expectedInputRef:{index:made.key,ref:ready.path},manifestPatch:{workflow_input_refs:{[made.key]:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
    }
    fs.writeFileSync(path.join(root,"secondary-ready2.json"),JSON.stringify({run_id:args.runId,epoch:live.state.execution_epoch,progress_ref:ready.path,progress,original_jobs:previous.original_jobs,original_review_ref:previous.original_review_ref}));
    process.exit(73);
   }return result;
  };
 }
 if(sandboxLoss==="review-secondary-cut"&&processRestart==="recover"&&process.env.C33_SECONDARY_CUT==="1"){
  const commit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{const pending=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith("graph_review_retest_")&&r.record?.payload?.state==="REPAIR_PENDING"&&r.record.payload.ordinal===2);const result=await commit(args);if(pending){assert.deepEqual(calls,[]);fs.writeFileSync(path.join(root,"secondary-cut.json"),JSON.stringify({state:pending.record.payload.state,ordinal:pending.record.payload.ordinal,epoch:authority.loadDurable(args.runId).state.execution_epoch}));process.exit(73);}return result;};
 }
 if(sandboxLoss){
  const {createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js"),{contentHash}=require("../../orchestrator/durable-contracts.js");
  const writeMarker=(jobId,mode)=>{
   const ids=authority.listRunIds();assert.equal(ids.length,1);const run_id=ids[0],live=authority.loadDurable(run_id),refs=live.manifest.workflow_input_refs;
   const jobDir=path.join(sandboxRoot,"jobs",jobId),request=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
   const resultPath=path.join(jobDir,"result.json"),result=fs.existsSync(resultPath)?JSON.parse(fs.readFileSync(resultPath)):null;
   fs.writeFileSync(path.join(root,"restart.json"),JSON.stringify({mode,run_id,epoch:live.state.execution_epoch,job_id:jobId,request_digest:contentHash(request),result_digest:result?contentHash(result):null,candidate_id:request.candidate_snapshot.patch_candidate_ref.id,candidate_hash:request.candidate_snapshot.patch_candidate_ref.candidate_hash,original_jobs:fs.readdirSync(path.join(sandboxRoot,"jobs")),bound_refs:Object.fromEntries(Object.entries(refs).filter(([k])=>(k.startsWith("graph_base_sandbox_")||k.startsWith("graph_retest_sandbox_")))),executed:sandboxExecuted,...(mode.startsWith("review-")?{original_review_ref:refs["graph_task_"+contentHash("candidate_review").slice(0,32)],review_progress_ref:Object.entries(refs).find(([k])=>k.startsWith("graph_review_retest_"))?.[1]}:{})}));
  };
  if(["unbound","missing","repair-unbound","repair-missing","review-unbound","review-missing"].includes(sandboxLoss)&&processRestart==="initial"){
   const commit=authority.commitDurable.bind(authority);
   authority.commitDurable=async args=>{const prepared=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith(/^(repair|review)-/.test(sandboxLoss)?"graph_retest_sandbox_":"graph_base_sandbox_")&&r.record?.payload?.status==="PREPARED");if(prepared){if(sandboxLoss.endsWith("missing"))await commit(args);writeMarker(prepared.record.payload.job_id,sandboxLoss);process.exit(73);}return commit(args);};
  }
  sandboxVerification=createSandboxVerificationLane({jobRoot:sandboxRoot,wait:async({jobId})=>{
   const jobDir=path.join(sandboxRoot,"jobs",jobId);
   const request=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
   const result=runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
    if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
    const at=argv.indexOf("--");assert.ok(at>=0);assert.equal(argv[at+1],process.execPath);assert.equal(opts.shell,false);
    const run=require("node:child_process").spawnSync(argv[at+1],argv.slice(at+2),{cwd:path.join(jobDir,"repo"),env:opts.env,encoding:"utf8",shell:false,timeout:10000});
    if(!sandboxLoss.startsWith("repair-")&&!sandboxLoss.startsWith("review-secondary"))assert.equal(run.status,0,run.stdout+run.stderr);sandboxExecuted.push({job_id:jobId,action:request.action,code:run.status});return run;
   }});
   if(processRestart==="recover"&&["review-secondary-retained2","review-secondary-missing2"].includes(sandboxLoss)&&process.env.C33_SECONDARY_CUT==="1"&&sandboxExecuted.length===1){
     assert.equal(result.action,"node.check");assert.equal(sandboxExecuted[0].code,0);assert.equal(nativeDispatches,1);
     writeMarker(jobId,sandboxLoss);if(sandboxLoss==="review-secondary-missing2")fs.unlinkSync(path.join(jobDir,"result.json"));fs.writeFileSync(path.join(root,"secondary-retained2.json"),"retained");process.exit(73);
   }
   if(processRestart==="initial"&&sandboxLoss.startsWith("review-secondary")&&sandboxExecuted.length===4){assert.equal(result.action,"package.test");assert.equal(sandboxExecuted.at(-1).code,1);writeMarker(jobId,sandboxLoss);if(sandboxLoss==="review-secondary-missing")fs.unlinkSync(path.join(jobDir,"result.json"));process.exit(73);}
   if(processRestart==="initial"&&(sandboxLoss==="retained"||["repair-retained","review-retained"].includes(sandboxLoss)&&sandboxExecuted.length===3)){assert.equal(result.action,"node.check");writeMarker(jobId,sandboxLoss);process.exit(73);}
   return result;
  }});
 }
 let scoutQuoteRef;const dispatchedAttempts=[];let nativeDispatches=0,nativeReconciles=0,nativeEnvelope=null,nativeBinding=null;const ownerReceipts=new Map();
 const candidateAsset=require("../control/native-mimo-candidate.js").PYDANTIC_ASSET;
 const productionPort=pydanticCandidate&&process.env.PRODUCTION_PY_PARENT_FIXTURE==="1"?require("../control/pydantic-candidate-port.js").createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot),gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:require("../roles.js").PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:process.env.PYTHONPATH??""},requestLimit:10,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}}):null;
 const nativeMiMoCandidatePort=nativeCandidate?{route_binding:productionPort?.route_binding??"c".repeat(64),...(pydanticCandidate?{public_asset:candidateAsset}:{}),dispatch:async({binding,repo:target,task,packet,accountDispatch,loadEnvelope,settleEnvelope})=>{
   nativeDispatches++;dispatchedAttempts.push(binding.attempt);const repair=Boolean(pydanticCandidate&&binding.attempt>1);if(!repair)nativeBinding=binding;assert.equal(target,repo);
   if(process.env.C_FACTORY_QUOTE==="1"&&!repair||repairQuoteCase){
     assert.ok(scoutQuoteRef);assert.ok(packet.payload.evidence_refs.includes(scoutQuoteRef));const p=JSON.parse(task.slice(task.indexOf("\n{")+1));
     console.log("TRANSITIVE_QUOTE_AT_NATIVE_BOUNDARY",JSON.stringify({ref:scoutQuoteRef,available:packet.payload.evidence_refs.includes(scoutQuoteRef),present:p.scout_source_quotes_data_only??null,rawQuoteClaim:task.includes(JSON.stringify("source_quote")),rawRef:task.includes(scoutQuoteRef),rawQuote:task.includes(exactScoutQuote),repair}));assert.ok(p.scout_source_quotes_data_only?.some(q=>q.evidence_id===scoutQuoteRef&&q.path==="a.js"&&q.source_quote===exactScoutQuote),"Exact transitive Scout quote missing in native candidate prompt");
   }calls.push(repair?"repair":"candidate");
   if(productionPort){const artifact=await productionPort.dispatch({binding,repo:target,task,packet,accountDispatch,loadEnvelope,settleEnvelope});if(repair&&lostRepairReply||!repair&&lostNativeReply){new RuntimeEvidenceStore(runtimeRoot,{retentionMs:0}).rotate(Date.now()+1000);throw Error("fixture production owner lost reply");}return artifact;}
   const dir=path.join(root,repair?"native-fixture-repair-"+(primarySecond?nativeDispatches:binding.attempt):"native-fixture"),exec=require("node:child_process").execFileSync,sha=x=>require("node:crypto").createHash("sha256").update(x).digest("hex");
   exec("git",["clone","--quiet","--local",repo,dir],{stdio:"pipe"});
   let sdkCalls=1,sdkSteps=1;
   if(pydanticCandidate&&process.env.PYDANTIC_PARENT_FIXTURE_RUNNER){
     const taskFile=path.join(root,repair?"repair-task.txt":"task.txt");fs.writeFileSync(taskFile,task);
     const child=require("node:child_process").spawn("python",[process.env.PYDANTIC_PARENT_FIXTURE_RUNNER,dir,taskFile],{stdio:["pipe","pipe","inherit"],env:process.env});
     const done=new Promise((resolve,reject)=>{child.on("error",reject);child.on("exit",code=>code===0?resolve():reject(Error("SDK_EXIT_"+code)));});
     let final=null;
     try{
       for await(const line of require("node:readline").createInterface({input:child.stdout})){
         const event=JSON.parse(line);
         if(event.kind==="account"){
           const decision=await accountDispatch(event.event_id,event.event);
           assert.equal(decision.authorized,true);
           child.stdin.write(JSON.stringify(decision)+"\n");
         }else if(event.kind==="complete"){assert.ok(!final);final=event;child.stdin.end();}
         else throw Error("UNEXPECTED_SDK_EVENT");
       }
       await done;assert.ok(final&&final.restored&&final.model_calls>=1);sdkCalls=final.model_calls;sdkSteps=final.events;
       assert.equal(fs.existsSync(path.join(dir,"protected.txt")),false);
       assert.equal(fs.readFileSync(path.join(dir,"b.js"),"utf8"),"module.exports="+(redFirst&&!repair?"42":"43")+";\n"+(reviewFirst&&!repair?"module.exports=43; /* redundant */\n":""));
     }finally{if(child.exitCode===null)child.kill();}
   }else{
     assert.equal((await accountDispatch("native-request-1",{kind:"MODEL_REQUEST"})).authorized,true);
     assert.equal((await accountDispatch("native-request-1",{kind:"MODEL_REQUEST"})).authorized,false);
     assert.equal((await accountDispatch("native-tool-1",{kind:"TOOL_REQUEST"})).authorized,true);
     assert.equal((await accountDispatch("native-usage-1",{kind:"MODEL_USAGE",total_tokens:13})).authorized,true);
     fs.writeFileSync(path.join(dir,"b.js"),"module.exports="+(redFirst&&!repair||sandboxLoss?.startsWith("review-secondary")&&binding.attempt===2?"42":sandboxLoss==="review-secondary-ready2-fail"&&binding.attempt===3?"44":primarySecond&&nativeDispatches===2?"44":"43")+";\n"+(reviewFirst&&!repair?"module.exports=43; /* redundant */\n":""));
   }
   exec("git",["-C",dir,"add","--intent-to-add","."],{stdio:"pipe"});
   const patch=exec("git",["-C",dir,"diff","--binary",binding.source_revision],{stdio:"pipe"});
   const skillObservation=pydanticCandidate?(()=>{const {compileInvocation,taskEligibleSkills}=require("../control/invocation-compiler.js"),catalog=taskEligibleSkills("patch_engineer",task).map(s=>s.id),recommended=compileInvocation("patch_engineer",{task}).selected_skill_ids;return{schema:"debugai.pydantic-skill-observation/v1",authority:"PROCEDURE_ACTIVATION_ONLY",catalog,recommended,active_on_model_request:Array.from({length:sdkCalls},()=>recommended)};})():undefined;
   const receipt=Buffer.from(JSON.stringify({schema:pydanticCandidate?"ai-core.pydantic-coder-candidate-receipt/v1":"ai-core.mimo-harness-receipt/v1",public_asset:pydanticCandidate?candidateAsset:{name:"mimoagent",revision:"c3df8469f250b15e7906487a6d52be4c1827a509"},source_revision:binding.source_revision,model:binding.model,task,status:"Idle",steps:sdkSteps,model_calls:sdkCalls,execution_identity:{model:binding.model,source_revision:binding.source_revision},candidate:{revision:binding.source_revision,bytes:patch.length,patch_sha256:sha(patch)},...(skillObservation?{skill_observation:skillObservation}:{}),messages:[{content:"fixture private raw native transcript"}]}));
   nativeEnvelope={binding_digest:binding.binding_digest,receipt_sha256:sha(receipt),patch_sha256:sha(patch),receipt_bytes:receipt,patch_bytes:patch};
   if(unknownNativeReply||repair&&unknownRepairReply){nativeEnvelope=null;throw Error("fixture unknown native completion");}
   if(pydanticCandidate){await settleEnvelope(nativeEnvelope);assert.deepEqual(loadEnvelope(),nativeEnvelope);new RuntimeEvidenceStore(runtimeRoot,{retentionMs:0}).rotate(Date.now()+1000);}
   else ownerReceipts.set(binding.binding_digest,nativeEnvelope);
   if(repair&&lostRepairReply)throw Error("fixture repair disconnect after receipt persisted");
   if(lostNativeReply)throw Error("fixture disconnect after receipt persisted");
   return nativeEnvelope;
 },reconcile:async({binding,loadEnvelope})=>{nativeReconciles++;return productionPort?productionPort.reconcile({binding,loadEnvelope}):pydanticCandidate?loadEnvelope():ownerReceipts.get(binding.binding_digest)??null;}}:null;
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,patchService,sandboxVerification,evidenceSearch,nativeMiMoCandidatePort,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const node=(task_id,kind,role,paths=[],depends_on=[])=>({task_id,kind,role,paths,depends_on,deliverable:task_id==="source"?"Inspect a.js":task_id==="external"?"Research Node CommonJS export contract":task_id,verification:"Preserve original export and exact test evidence",acceptance_ids:["export"]});
 const graph=[node("source","research","code_scout",["a.js"]),node("external","research","researcher"),node("design","design","researcher",[],["source","external"]),node("design_review","review","local_reviewer",[],["design"]),node("planning","planning","researcher",[],["design_review"]),node("planning_review","review","local_reviewer",[],["planning"]),node("candidate","candidate","patch_engineer",["b.js"],["planning_review"]),node("verify_a","verification","tool",[],["candidate"]),node("verify_b","verification","tool",[],["candidate"]),node("candidate_review","review","local_reviewer",[],["verify_a","verify_b"])];
 if(lostGraphResult==="verification"){graph.splice(graph.findIndex(t=>t.task_id==="verify_b"),1);graph.find(t=>t.task_id==="candidate_review").depends_on=["verify_a"];}
 if(explicitDiagnosis){graph.splice(2,0,node("initial_diagnosis","diagnosis","diagnoser",["a.js"],["source","external"]),node("initial_review","review","local_reviewer",[],["initial_diagnosis"]));graph.find(t=>t.task_id==="design").depends_on=["initial_review"];graph.find(t=>t.task_id==="candidate").paths=["a.js"];}
 const plan={disposition:"PLAN",expected_decision:"Reviewed compound development",action_plan:graph.map(t=>t.deliverable),model_selection:{roles:["code_scout","researcher","patch_engineer","local_reviewer",...(explicitDiagnosis?["diagnoser"]:[])],policy:"candidate only",work_graph:graph,...(acceptanceRetry?{acceptance_catalog:[{acceptance_id:"export",requirement:viaApi?"without applying":"b.js exporting 43",verification:"Read actual candidate, check requested delivery boundary and run export assertion"}],...(viaApi?{delivery_intent:{mode:"CANDIDATE_ONLY",acceptance_id:"export"}}:{})}:{})},tool_selection:"existing source, evidence and Sandbox",correction:"candidate only",verification:"actual checks and independent reviews",completion_criteria:rawRequest,evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"DEVELOPMENT_V1"}};
 let accepted,apiLookup=null,apiStart=null,retentionClient=null,retentionPayload=null;
 if(processRestart==="recover"){
   const previous=JSON.parse(fs.readFileSync(path.join(root,"restart.json"),"utf8"));
   new RuntimeEvidenceStore(runtimeRoot,{retentionMs:0}).rotate(Date.now()+1000);
   const result=await w.recoverStartup({awaitCompletion:true});
   assert.deepEqual(result.claimed,[previous.run_id]);if(sandboxLoss==="review-secondary-ready2-tampered"){assert.equal(result.completed[0]?.status,"rejected");assert.equal(result.completed[0]?.error,"GRAPH_VERIFICATION_PROGRESS_MISMATCH");}else assert.equal(result.completed[0]?.status,"fulfilled",JSON.stringify(result));
   const st=w.status(previous.run_id),observed=st.development_graph,live=authority.loadDurable(previous.run_id);
   if(sandboxLoss?.startsWith("review-secondary-ready2")&&process.env.C33_SECONDARY_CUT!=="1"){
    const marker=JSON.parse(fs.readFileSync(path.join(root,"secondary-ready2.json"),"utf8")),{contentHash}=require("../../orchestrator/durable-contracts.js");
    console.log("E07_SECONDARY_READY2_RESTART",JSON.stringify({status:st.durable.job_status,pending:observed?.pending_reconciliation,after:sandboxExecuted,calls,nativeDispatches,nativeReconciles}));
    assert.equal(live.state.execution_epoch,marker.epoch+1);assert.equal(authority.listRunIds().length,1);assert.equal(marker.run_id,previous.run_id);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
    assert.deepEqual(authority.readDurableRecord(marker.progress_ref).payload,marker.progress);
    assert.equal(live.manifest.workflow_input_refs["graph_task_"+contentHash("candidate_review").slice(0,32)],marker.original_review_ref);
    if(sandboxLoss==="review-secondary-ready2-tampered"){
     assert.notEqual(st.durable.job_status,"DONE");assert.notEqual(observed?.mission_complete,true);
     assert.equal(nativeReconciles,0);assert.equal(nativeDispatches,0);assert.deepEqual(calls,[]);assert.deepEqual(sandboxExecuted,[]);assert.deepEqual(fs.readdirSync(path.join(sandboxRoot,"jobs")),marker.original_jobs);return;
    }
    const failing=sandboxLoss==="review-secondary-ready2-fail";
    assert.equal(st.durable.job_status,failing?"BLOCKED":"DONE");assert.equal(observed.pending_reconciliation,false);assert.equal(nativeReconciles,0);assert.equal(nativeDispatches,0);
    assert.deepEqual(calls,failing?["candidate_review","candidate_review"]:["candidate_review"]);
    assert.deepEqual(sandboxExecuted.map(r=>[r.action,r.code]),[["node.check",0],["package.test",failing?1:0]]);assert.ok(sandboxExecuted.every(r=>!marker.original_jobs.includes(r.job_id)));
    const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;
    assert.equal(verified.candidate_id,marker.progress.snapshot.candidate_id);assert.equal(verified.candidate_hash,marker.progress.snapshot.candidate_hash);
    assert.deepEqual(verified.refix_history.map(h=>h.result_status),["FINAL_INVALID",failing?"FINAL_INVALID":"FINAL_VALID"]);assert.equal(verified.refix_history[0].candidate_id,previous.candidate_id);
    assert.equal(verified.verification.status,failing?"FINAL_INVALID":"FINAL_VALID");assert.equal(observed.patch_applied,false);assert.equal(observed.mission_complete,false);return;
   }
   if(["review-ready","review-secondary-ready"].includes(sandboxLoss)){
    const {contentHash}=require("../../orchestrator/durable-contracts.js");
    console.log("E07_REVIEW_READY_RESTART",JSON.stringify({status:st.durable.job_status,pending:observed?.pending_reconciliation,after:sandboxExecuted,calls,nativeDispatches,nativeReconciles}));
    assert.equal(live.state.execution_epoch,previous.epoch+1);assert.equal(authority.listRunIds().length,1);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
    assert.deepEqual(authority.readDurableRecord(previous.progress_ref).payload,previous.progress);
    assert.equal(live.manifest.workflow_input_refs["graph_task_"+contentHash("candidate_review").slice(0,32)],previous.original_review_ref);
    assert.equal(st.durable.job_status,"DONE");assert.equal(observed.pending_reconciliation,false);assert.equal(nativeReconciles,0);
    const secondary=sandboxLoss==="review-secondary-ready";
    assert.equal(nativeDispatches,secondary?1:0);assert.deepEqual(calls,secondary?["diagnosis","diagnosis_review","diagnosis_review","repair","candidate_review"]:["candidate_review"]);
    assert.deepEqual(sandboxExecuted.map(r=>[r.action,r.code]),secondary?[["node.check",0],["package.test",1],["node.check",0],["package.test",0]]:[["node.check",0],["package.test",0]]);
    assert.ok(sandboxExecuted.every(r=>!previous.original_jobs.includes(r.job_id)));
    const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;
    if(secondary){assert.notEqual(verified.candidate_id,previous.progress.snapshot.candidate_id);assert.deepEqual(verified.refix_history.map(h=>h.result_status),["FINAL_INVALID","FINAL_VALID"]);assert.equal(verified.refix_history[0].candidate_id,previous.progress.snapshot.candidate_id);}
    else{assert.equal(verified.candidate_id,previous.progress.snapshot.candidate_id);assert.equal(verified.candidate_hash,previous.progress.snapshot.candidate_hash);}
    assert.equal(verified.verification.status,"FINAL_VALID");assert.equal(observed.patch_applied,false);assert.equal(observed.mission_complete,false);return;
   }
   if(sandboxLoss){
    const {contentHash}=require("../../orchestrator/durable-contracts.js"),dir=path.join(sandboxRoot,"jobs",previous.job_id);
    assert.equal(live.state.execution_epoch,previous.epoch+(sandboxLoss==="review-secondary-cut"?2:1));assert.equal(authority.listRunIds().length,1);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
    assert.equal(contentHash(JSON.parse(fs.readFileSync(path.join(dir,"request.json")))),previous.request_digest);
    assert.deepEqual(Object.fromEntries(Object.keys(previous.bound_refs).map(k=>[k,live.manifest.workflow_input_refs[k]])),previous.bound_refs);
    if(sandboxLoss.startsWith("review-")){assert.equal(live.manifest.workflow_input_refs["graph_task_"+contentHash("candidate_review").slice(0,32)],previous.original_review_ref);const originalReview=authority.readDurableRecord(previous.original_review_ref).payload;assert.equal(originalReview.observation.result.verdict,"FAIL");assert.ok(previous.review_progress_ref);if(!["review-secondary-retained2","review-secondary-missing2"].includes(sandboxLoss))assert.equal(authority.readDurableRecord(previous.review_progress_ref).payload.state,"REPAIR_RETEST_PENDING");}
    console.log("C33_RESTART",JSON.stringify({mode:sandboxLoss,job:st.durable.job_status,pending:observed?.pending_reconciliation,prior:previous.executed,after:sandboxExecuted,calls,fixtureErrors}));
    if(["review-secondary-retained2","review-secondary-missing2"].includes(sandboxLoss)){
      const progress=authority.readDurableRecord(previous.review_progress_ref).payload;
      assert.equal(progress.state,"REPAIR_RETEST_PENDING");assert.equal(progress.ordinal,2);assert.equal(progress.snapshot.candidate_id,previous.candidate_id);assert.equal(progress.snapshot.candidate_hash,previous.candidate_hash);
      assert.ok(progress.secondary_origin_ref);const first=authority.readDurableRecord(progress.secondary_origin_ref).payload;
      assert.equal(first.ordinal,1);assert.equal(first.state,"REPAIR_READY");assert.equal(first.snapshot.candidateVerification.status,"FINAL_INVALID");
      if(sandboxLoss==="review-secondary-missing2"){
        assert.equal(st.durable.job_status,"BLOCKED");assert.equal(observed.pending_reconciliation,true);assert.equal(nativeDispatches,0);assert.equal(nativeReconciles,0);
        assert.deepEqual(sandboxExecuted,[]);assert.deepEqual(calls,[]);assert.deepEqual(fs.readdirSync(path.join(sandboxRoot,"jobs")),previous.original_jobs);return;
      }
      assert.equal(st.durable.job_status,"DONE");assert.equal(observed.pending_reconciliation,false);
      assert.equal(nativeDispatches,0);assert.equal(nativeReconciles,0);assert.deepEqual(calls,["candidate_review"]);
      assert.equal(contentHash(JSON.parse(fs.readFileSync(path.join(dir,"result.json")))),previous.result_digest);
      assert.deepEqual(sandboxExecuted.map(c=>[c.action,c.code]),[["package.test",0]]);assert.notEqual(sandboxExecuted[0].job_id,previous.job_id);
      const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;
      assert.equal(verified.candidate_id,previous.candidate_id);assert.equal(verified.candidate_hash,previous.candidate_hash);assert.equal(verified.verification.status,"FINAL_VALID");
      assert.deepEqual(verified.refix_history.map(h=>h.result_status),["FINAL_INVALID","FINAL_VALID"]);
      assert.deepEqual(verified.verification.checks.map(c=>c.sandbox.job_id),[previous.job_id,sandboxExecuted[0].job_id]);assert.equal(observed.patch_applied,false);assert.equal(observed.mission_complete,false);
      return;
    }
    if(["unbound","missing","repair-unbound","repair-missing","review-unbound","review-missing","review-secondary-cut","review-secondary-missing"].includes(sandboxLoss)){
     assert.equal(st.durable.job_status,"BLOCKED");assert.equal(observed.pending_reconciliation,true);assert.deepEqual(sandboxExecuted,[]);assert.deepEqual(calls,[]);assert.deepEqual(fs.readdirSync(path.join(sandboxRoot,"jobs")),previous.original_jobs);return;
    }
    assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.durable));assert.equal(observed.pending_reconciliation,false);
    if(sandboxLoss==="review-secondary"){
      assert.equal(previous.executed.length,4);assert.deepEqual(previous.executed.map(x=>x.code),[0,0,0,1]);
      assert.deepEqual(sandboxExecuted.map(x=>[x.action,x.code]),[["node.check",0],["package.test",0]]);
      assert.equal(nativeDispatches,1);assert.equal(nativeReconciles,0);assert.deepEqual(calls,["diagnosis","diagnosis_review","diagnosis_review","repair","candidate_review"]);
      const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;assert.notEqual(verified.candidate_id,previous.candidate_id);assert.equal(verified.verification.status,"FINAL_VALID");assert.equal(verified.refix_history.length,2);assert.equal(verified.refix_history[0].candidate_id,previous.candidate_id);assert.equal(verified.refix_history[0].result_status,"FINAL_INVALID");assert.equal(verified.refix_history[1].previous_candidate_id,previous.candidate_id);assert.equal(verified.refix_history[1].result_status,"FINAL_VALID");assert.deepEqual(verified.verification.checks.map(c=>c.sandbox.job_id),sandboxExecuted.map(c=>c.job_id));assert.equal(observed.patch_applied,false);assert.equal(observed.mission_complete,false);return;
    }
    assert.equal(contentHash(JSON.parse(fs.readFileSync(path.join(dir,"result.json")))),previous.result_digest);
    assert.equal(previous.executed.length,["repair-retained","review-retained"].includes(sandboxLoss)?3:1);assert.equal(sandboxExecuted.length,1);assert.equal(sandboxExecuted[0].action,"package.test");assert.notEqual(sandboxExecuted[0].job_id,previous.job_id);
    assert.deepEqual(calls,["candidate_review"]);assert.equal(reads,0);assert.equal(searches,0);assert.equal(nativeDispatches,0);
    const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;assert.equal(verified.candidate_id,previous.candidate_id);assert.equal(verified.candidate_hash,previous.candidate_hash);assert.equal(verified.verification.status,"FINAL_VALID");assert.deepEqual(verified.verification.checks.map(c=>c.sandbox.job_id),[previous.job_id,sandboxExecuted[0].job_id]);
    if(sandboxLoss==="review-retained"){assert.equal(observed.review_correction_history.length,1);assert.equal(observed.review_correction_history[0].rejections[0].review.verdict,"FAIL");assert.equal(observed.review_correction_history[0].corrected_candidate_id,previous.candidate_id);assert.equal(observed.review_correction_history[0].reviews[0].verdict,"PASS");}
    assert.equal(observed.patch_applied,false);assert.equal(observed.mission_complete,false);return;
   }
   assert.equal(st.durable.job_status,"DONE",JSON.stringify(st));assert.equal(live.state.execution_epoch,previous.epoch+1);
   assert.equal(nativeDispatches,0);assert.equal(nativeReconciles,0);assert.deepEqual(candidateChecks,[previous.candidate]);
   assert.deepEqual(calls,["candidate_review"]);assert.equal(reads,0);assert.equal(searches,0);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
   const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;assert.equal(verified.initial_candidate_id,previous.original);assert.equal(verified.candidate_id,previous.candidate);assert.equal(verified.verification.status,"FINAL_VALID");
   assert.equal(observed.patch_applied,false);return;
 }
 if(viaApi){
  const {createPersonalDevelopmentApi}=require("../personal-development-api.js"),{createServer}=require("../http.js"),{once}=require("node:events");
  const api=createPersonalDevelopmentApi({aiCore,workflow:w,repoPolicy:policy,authority});
  const server=createServer({workflow:w,personalDevelopmentApi:api});server.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>new Promise(resolve=>server.close(resolve)));
  const payload={request_id:opts.chatOrigin.chat_id,repo,request:rawRequest,...(simple?{role:"patch_engineer"}:{})},url="http://127.0.0.1:"+server.address().port;
  if(candidateRetention){
   const {Client}=await import("@modelcontextprotocol/client"),{StdioClientTransport}=await import("@modelcontextprotocol/client/stdio");
   retentionClient=new Client({name:"candidate-retention",version:"1.0.0"});await retentionClient.connect(new StdioClientTransport({command:process.execPath,args:["bin/debugai-mcp.mjs"],cwd:process.cwd(),env:{DEBUGAI_URL:url,DEBUGAI_STATE_FILE:path.join(root,"cli-retention.json"),DEBUGAI_SERVER_WORKSPACE_ROOT:root}}));
   retentionPayload=payload;t.after(()=>retentionClient.close());
  }
  const post=async(route,body=payload)=>{const response=await fetch(url+"/v1/develop/"+route,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});return {http:response.status,receipt:await response.json()};};
  apiLookup=async()=>{const out=await post("lookup");assert.equal(out.http,200);return out.receipt;};
  apiStart=async()=>{const out=await post("start");assert.equal(out.http,202);return out.receipt;};
  const first=await apiStart();assert.equal(first.state,"PLANNING");await apiStart();
  for(let i=0;i<600;i++){accepted=await apiLookup();if(accepted.run_id||accepted.state==="PLANNING_FAILED_OR_UNCERTAIN")break;await new Promise(r=>setTimeout(r,10));}
  assert.ok(accepted?.run_id,JSON.stringify(accepted));
  const conflict=await post("start",{...payload,request:simple?JSON.stringify({task:directTask+" changed",paths:["b.js"]}):rawRequest+" changed"});assert.equal(conflict.http,409);
 }else accepted=await w.startAnalysis(input,opts);
 for(let i=0;i<600;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED","FAILED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 let st=w.status(accepted.run_id),result=st.development_graph;
 if(candidateAdvisoryLoss){
  assert.deepEqual(nativeErrors,[]);assert.equal(nativePosts,1);assert.equal(advisoryLost,candidateAdvisoryLoss==="none"?0:1);if(advisoryRef)assert.deepEqual(authority.readDurableRecord(advisoryRef),advisoryResult);
  if(["unknown-result","legacy","downstream-unknown"].includes(candidateAdvisoryLoss)){
   assert.equal(st.durable.job_status,"BLOCKED");assert.equal(result.pending_reconciliation,true);assert.equal(candidateChecks.length,1);assert.deepEqual(calls,["candidate","candidate_review","candidate_arbitrate",...(candidateAdvisoryLoss==="downstream-unknown"?["diagnosis"]:[])]);assert.equal(legacyStrip,candidateAdvisoryLoss==="legacy"?1:0);assert.equal(normalLost,candidateAdvisoryLoss==="downstream-unknown"?1:0);assert.equal(Boolean(normalIntentRef),candidateAdvisoryLoss==="downstream-unknown");
   const before=calls.length;assert.equal((await apiStart()).run_id,accepted.run_id);await w.recoverStartup({awaitCompletion:true});assert.equal(calls.length,before);assert.equal(nativePosts,1);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
   console.log("C36_CANDIDATE_ADVICE_PENDING",JSON.stringify({mode:candidateAdvisoryLoss,nativePosts,calls,checks:candidateChecks.length}));return;
  }
  assert.ok(normalIntentRef);assert.equal(authority.readDurableRecord(normalIntentRef).payload.status,"DISPATCHED");
  console.log("C36_CANDIDATE_ADVICE_RETURN",JSON.stringify({mode:candidateAdvisoryLoss,nativePosts,calls,checks:candidateChecks.length,pending:result?.pending_reconciliation,job:st.durable.job_status}));
 }
 if(researchRed==="external-field-recovery"){
  assert.equal(st.durable.job_status,"BLOCKED");assert.equal(result.pending_reconciliation,false);
  const directive={directive_id:"design_after_block",task_id:"design",expected_generation:st.durable.generation,instruction:"Use the authoritative Node export contract as the design basis."};
  const receipt=await w.resumeAnalysis({runId:accepted.run_id,field_directive:directive},{fieldDirectiveSource:"PERSONAL_LOOPBACK"});assert.equal(receipt.state,"ACCEPTED_PENDING");
  const bound=w.status(accepted.run_id);const resumed=await w.resumeAnalysis({runId:accepted.run_id,recovery:{expected_generation:bound.durable.generation,expected_step:bound.durable.workflow_cursor.step_id,failure_code:"DEVELOPMENT_GRAPH_INCOMPLETE"}});assert.equal(resumed.run_id,accepted.run_id);
  for(let i=0;i<600;i++){st=w.status(accepted.run_id);if(["DONE","BLOCKED","FAILED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
  result=st.development_graph;assert.equal(st.durable.field_directives[0].directive_hash,receipt.directive_hash);assert.equal(st.durable.field_directives[0].state,"RESULT");
 }
 if(["BAD","WRONG_ARTIFACT"].includes(repairConfirmed)){assert.equal(candidateChecks.length,1,JSON.stringify({calls,state:st.durable.job_status,fixtureErrors}));assert.ok(!calls.includes("repair"));assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify({status:st.durable.job_status,calls,fixtureErrors}));const verified=result.graph_results.find(r=>r.task_id==="verify_a").result;assert.equal(verified.verification.status,"FINAL_INVALID");assert.equal(verified.diagnosis_outcome.accepted,false);assert.equal(verified.candidate_id,verified.initial_candidate_id);assert.equal(verified.verification.checks.filter(c=>c.status==="FAIL").length,2);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(candidateChecks.length,1);return;}
 if(["CONFIRMED_BAD","CONFIRMED_WRONG_ARTIFACT"].includes(explicitDiagnosis)){assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify({status:st.durable.job_status,calls,fixtureErrors}));assert.equal(baselineChecks,1);assert.equal(candidateChecks.length,0);assert.equal(result.graph_results.find(t=>t.task_id==="initial_review").diagnosis_review_complete,false);assert.ok(calls.includes("diagnosis_review"));assert.ok(!calls.includes("candidate"));assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");return;}
 if(explicitDiagnosis==="PASS"){assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify({st,calls,fixtureErrors}));assert.equal(baselineChecks,1);assert.equal(candidateChecks.length,0);assert.ok(!calls.includes("initial_diagnosis"));return;}
 if(researchRed==="external-stalled"){assert.equal(st.durable.job_status,"BLOCKED");assert.equal(result.state,"DEVELOPMENT_GRAPH_INCOMPLETE");assert.equal(result.pending_reconciliation,false);assert.deepEqual(calls.slice(0,2).sort(),["external","source"]);assert.deepEqual(calls.slice(2),["external","external_revision","external_revision"]);assert.equal(searches,1);assert.equal(candidateChecks.length,0);assert.equal(result.graph_results.find(r=>r.task_id==="candidate").status,"DEPENDENCY_PENDING");assert.equal(result.research_correction_history.length,1);return;}
 if(unknownRepairReply){
  assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify({st,calls}));assert.equal(st.development_graph.pending_reconciliation,true);assert.equal(nativeDispatches,2);assert.equal(nativeReconciles,1);assert.equal(candidateChecks.length,1);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);assert.equal(fs.readFileSync(path.join(root,"native-fixture-repair-2","b.js"),"utf8"),"module.exports=43;\n");assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(nativeDispatches,2);return;
 }
 if(unknownNativeReply){
  assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify({st,calls}));
  assert.equal(st.development_graph.pending_reconciliation,true);
  assert.equal(nativeDispatches,1);assert.equal(nativeReconciles,3);assert.equal(candidateChecks.length,0);
  assert.equal(fs.readFileSync(path.join(root,"native-fixture","b.js"),"utf8"),"module.exports=43;\n");
  assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
  assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);
  assert.equal(nativeDispatches,1);
  return;
 }
 if(lostVerifyProgress){
  assert.equal(progressLoss,1);
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs,progressRefs=Object.entries(refs).filter(([k])=>k.startsWith("graph_verify_progress_"));
  if(lostVerifyProgress==="unknown_base")assert.equal(progressRefs.length,0);
  else{
   assert.equal(progressRefs.length,1);
   const p=authority.readDurableRecord(progressRefs[0][1]).payload;
   assert.equal(p.state,lostVerifyProgress==="unknown_repair"?"REPAIR_PENDING":lostVerifyProgress==="unknown_retest"?"REPAIR_RETEST_PENDING":"REPAIR_READY");
   if(lostVerifyProgress==="unknown_retest"){assert.equal(p.snapshot.candidateVerification,null);assert.equal(p.snapshot.graph_refix_history.at(-1).result_status,"RETEST_NOT_STARTED");assert.equal(p.snapshot.graph_refix_history.at(-1).previous_candidate_id,candidateChecks[0]);assert.equal(nativeDispatches,2);assert.equal(nativeReconciles,0);}
   else{
   assert.equal(p.snapshot.candidateVerification.patch_candidate_id,p.snapshot.candidate_id);
   assert.equal(p.snapshot.candidateVerification.patch_candidate_hash,p.snapshot.candidate_hash);
   assert.equal(p.initial_candidate_id,candidateChecks[0]);
   assert.equal(p.snapshot.candidate_id,candidateChecks.at(-1));
   assert.equal(p.snapshot.candidateVerification.status,lostVerifyProgress==="unknown_repair"?"FINAL_INVALID":"FINAL_VALID");
   }
  }
  if(["unknown_base","unknown_repair","unknown_retest"].includes(lostVerifyProgress)){
   assert.ok(st.development_graph?.pending_reconciliation===true,JSON.stringify({st,calls}));
   assert.equal(candidateChecks.length,1);assert.equal(calls.includes("repair"),lostVerifyProgress==="unknown_retest");return;
  }
 }

 if(lostCommandReceipt)assert.equal(injectedLoss,1);
 if(lostGraphResult)assert.equal(lostGraph,1);
 if(lostGraphResult==="verification")assert.ok(Object.keys(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs).some(k=>k.startsWith("graph_verified_")));
 if(lostCandidateReceipt==="before_persist"){
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
  const prepared=Object.entries(refs).filter(([k])=>k.startsWith("graph_prepared_"));
  const envelopes=Object.entries(refs).filter(([k])=>k.startsWith("native_coder_envelope_"));
  assert.equal(prepared.length,1);assert.equal(prepared[0][1],priorPreparedRef);assert.deepEqual(authority.readDurableRecord(priorPreparedRef),priorPrepared);
  if(!pydanticCandidate){
   assert.equal(envelopes.length,0);assert.equal(st.durable.job_status,"BLOCKED");assert.equal(result.pending_reconciliation,true);assert.equal(nativeDispatches,1);assert.equal(nativeReconciles,0);assert.equal(lostCandidate,1);assert.equal(candidateChecks.length,0);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);return;
  }
  assert.equal(envelopes.length,1);
  console.log("known Pydantic envelope before local candidate persist", JSON.stringify({job:st.durable.job_status,pending:result?.pending_reconciliation,dispatches:nativeDispatches,reconciles:nativeReconciles,persistAttempts:lostCandidate,checks:candidateChecks.length}));
  assert.equal(st.durable.job_status,"DONE",JSON.stringify({last:st.durable.last_execution_error,cursor:st.durable.workflow_cursor?.step_id,rows:result?.graph_results?.map(r=>({task_id:r.task_id,status:r.status,code:r.code}))}));
 }
 if(primarySecond){
  console.log("E07_PRIMARY_REFIX_ORDINAL",JSON.stringify({attempts:dispatchedAttempts,checks:candidateChecks.length,status:st.durable.job_status,calls,errors:fixtureErrors}));
  assert.deepEqual(dispatchedAttempts,[1,2,3]);assert.equal(candidateChecks.length,3);assert.equal(st.durable.job_status,"DONE");assert.equal(result.mission_complete,false);assert.equal(result.patch_applied,false);
  const verified=result.graph_results.find(r=>r.task_id==="verify_a").result;assert.deepEqual(verified.refix_history.map(h=>h.result_status),["FINAL_INVALID","FINAL_VALID"]);assert.deepEqual(verified.refix_history.map(h=>h.attempt),[1,2]);assert.equal(verified.verification.status,"FINAL_VALID");assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
  const before=calls.slice();await w.recoverStartup({awaitCompletion:true});assert.deepEqual(calls,before);assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(authority.listRunIds().length,1);return;
 }
 if(nativeCandidate){
  assert.equal(nativeDispatches,pydanticCandidate&&(redFirst||reviewFirst)?2:1);assert.equal(nativeReconciles,lostNativeReply||lostRepairReply||lostCandidateReceipt==="before_persist"?1:0);
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
  assert.equal(Object.keys(refs).filter(k=>k.startsWith("graph_native_mimo_")).length,pydanticCandidate&&(redFirst||reviewFirst)?2:1);
  if(pydanticCandidate&&(process.env.PYDANTIC_PARENT_FIXTURE_RUNNER||productionPort))assert.ok(Object.keys(refs).filter(k=>k.startsWith("native_mimo_budget_")).length>3);else assert.equal(Object.keys(refs).filter(k=>k.startsWith("native_mimo_budget_")).length,pydanticCandidate&&(redFirst||reviewFirst)?6:3);
  const native=result.graph_results.find(r=>r.task_id==="candidate").result.native_mimo_receipt;
  assert.equal(native.binding_digest,nativeBinding.binding_digest);if(pydanticCandidate)assert.deepEqual(native.public_asset,candidateAsset);assert.equal(native.authority,"CANDIDATE_ONLY_NOT_ACCEPTANCE");if(productionPort&&process.env.NATIVE_SKILL_SELECTION_FIXTURE==="1"){assert.ok(native.skill_observation.activated.includes("rollback-plan-builder"));assert.ok(!native.skill_observation.activated.includes("version-specific-research"));assert.equal(native.skill_observation.semantic_verified,false);}
  assert.doesNotMatch(JSON.stringify(result),/fixture private raw native transcript/);
 }
 if(lostCandidateReceipt){assert.equal(lostCandidate,lostCandidateReceipt==="before_persist"?2:1);assert.equal(calls.filter(x=>x==="candidate").length,1);assert.equal(candidateChecks.length,1);}
 assert.equal(st.durable.job_status,"DONE",JSON.stringify({durable:st.durable,graph:result?.graph_results?.map(r=>({task_id:r.task_id,status:r.status,code:r.code,diagnosis_performed:r.diagnosis_performed,diagnosis_review_complete:r.diagnosis_review_complete,result:r.result})),calls,fixtureErrors}));
 assert.equal(result.state,"CANDIDATE_TESTS_AND_REVIEW_OBSERVED",JSON.stringify({graph:result.graph_results,calls,fixtureErrors}));
 assert.equal(result.mission_complete,false);assert.equal(result.patch_applied,false);
 if(repairQuoteCase){assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n//"+"x".repeat(13400)+"\n"+exactScoutQuote+"\n");assert.equal(calls.filter(x=>x==="source").length,1);}
 assert.equal(result.graph_results.length,simple?3:graph.length);
 if(["external-replan","external-field-recovery"].includes(researchRed)){assert.equal(st.chat_execution.plan_revision,1);assert.ok(st.chat_execution.admitted_work_graph.some(t=>t.task_id==="external_more"));assert.ok(!st.chat_execution.admitted_work_graph.some(t=>t.task_id==="external"));assert.ok(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs.graph_plan_revision);assert.equal(result.graph_results.find(t=>t.task_id==="external_more").result.research_status,"SUPPORTED");assert.equal(calls.filter(x=>x==="source").length,1);}
 assert.ok(result.graph_results.every(r=>r.status==="RESULT"));
 if(!simple){assert.equal(result.graph_results.find(r=>r.task_id==="design_review").planning_completion.complete,true);
 assert.equal(result.graph_results.find(r=>r.task_id==="planning_review").planning_completion.complete,true);
 assert.deepEqual(calls.slice(0,2).sort(),["external","source"]);
 assert.deepEqual(calls.slice(2),[...(explicitDiagnosis?["initial_diagnosis","diagnosis_review"]:[]),...(["external-replan","external-field-recovery"].includes(researchRed)?["external","external_revision","external_revision","replan","external_replanned"]:researchRed==="external"?["external","external_revision"]:researchRed?[researchRed+"_revision"]:[]),"design","design_review",...(planningRed==="design"?["design","design_review"]:[]),"planning","planning_review",...(planningRed==="planning"?["planning","planning_review"]:[]),"candidate",...(redFirst?["diagnosis","diagnosis_review",...(dispute?["consult_select","consult_research","arbitrate","revised_diagnosis","diagnosis_review"]:[]),"repair"]:[]),"candidate_review",...(reviewFirst?["diagnosis","diagnosis_review","repair","candidate_review"]:[]),...(acceptanceRetry?["candidate_review"]:[])]);}else assert.deepEqual(calls,["candidate","candidate_review",...(candidateConflict?["candidate_arbitrate"]:[]),"diagnosis","diagnosis_review","repair","candidate_review"]);
 if(simple){assert.equal(result.acceptance_review.complete,true);assert.deepEqual(result.acceptance_review.covered,["export","isolated","single"]);}
 if(repairConfirmed==="GOOD"){
   const ref=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
   const stored=Object.entries(ref).filter(([key])=>key.startsWith("graph_verified_")).map(([,path])=>authority.readDurableRecord(path).payload.observation);
   assert.equal(stored.length,1);const outcome=stored[0].result.diagnosis_outcome,artifact=stored[0].records.find(r=>r.evidence_id===outcome.reviewed_diagnosis_ref);
   assert.ok(artifact);assert.equal(artifact.payload.kind,"graph_diagnosis_model_output");assert.equal(artifact.payload.value.authority,"MODEL_ASSESSMENT_NOT_RUNTIME_OBSERVATION");assert.deepEqual(artifact.payload.value.diagnosis,outcome.diagnosis);assert.ok(stored[0].evidence_refs.includes(artifact.evidence_id));assert.ok(outcome.review.claims[0].evidence_refs.includes(artifact.evidence_id));
 }
 if(acceptanceRetry){assert.equal(result.acceptance_review.complete,true);assert.deepEqual(result.acceptance_review.covered,["export"]);assert.equal(result.graph_results.find(r=>r.task_id==="candidate_review").acceptance_review_history.length,1);assert.equal(candidateChecks.length,1);}
 if(researchRed&&!["external-replan","external-field-recovery"].includes(researchRed)){assert.equal(result.research_correction_history.length,1);assert.equal(result.research_correction_history[0].qualified,true);assert.ok(result.research_correction_history[0].prior_refs);assert.equal(searches,1);if(researchRed==="source")assert.equal(reads,3);}
 if(planningRed){assert.equal(result.planning_correction_history.length,1);const c=result.planning_correction_history[0];assert.equal(c.task_id,planningRed);assert.notEqual(c.prior_deliverable_ref,c.corrected_deliverable_ref);assert.equal(c.reviews[0].verdict,"PASS");assert.ok(Object.keys(c.prior_refs).length>=2);assert.equal(result.graph_results.find(r=>r.task_id===planningRed).result.deliverable_ref,c.corrected_deliverable_ref);}
 if(reviewFirst){assert.ok(Object.keys(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs).some(k=>k.startsWith("graph_repair_")));assert.equal(result.review_correction_history.length,1);const h=result.review_correction_history[0];assert.equal(h.repair_status,"RESULT");assert.notEqual(h.original_candidate_id,h.corrected_candidate_id);assert.equal(h.rejections[0].review.verdict,"FAIL");assert.equal(h.reviews[0].verdict,"PASS");}
 if(candidateConflict){
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
  const records=Object.entries(refs).filter(([k])=>k.startsWith("graph_work_consult_")).map(([,ref])=>authority.readDurableRecord(ref).payload);
  const arbitration=records.filter(r=>r.outcome?.state==="ARBITRATED");assert.equal(arbitration.length,1);assert.equal(arbitration[0].outcome.arbitration.expected_decision,"DASD_ADVICE_SENTINEL");assert.equal(arbitration[0].arbitrator_model,"dasd4b");
  const repair=Object.entries(refs).filter(([k])=>k.startsWith("graph_repair_")).map(([,ref])=>authority.readDurableRecord(ref).payload);
  assert.equal(repair.length,1);assert.ok(repair[0].observation.records.some(r=>r.payload?.kind==="candidate_review_rejection"));assert.doesNotMatch(JSON.stringify(repair),/DASD_ADVICE_SENTINEL/);
 }
 if(repairEvidence){assert.deepEqual([...repairWorkCalls.entries()].sort(),[["diagnoser",3],["patch_engineer",3]]);const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;const supplemental=Object.entries(refs).filter(([k])=>k.startsWith("role_supplement_")).map(([,v])=>authority.readDurableRecord(v).payload);assert.equal(supplemental.length,2);assert.ok(supplemental.every(v=>v.status==="OBSERVED"&&v.state.observations.some(o=>o.results.some(r=>r.result.status==="OK"))));}
 if(redFirst||reviewFirst){const v=result.graph_results.find(r=>r.task_id===(simple?"verify":"verify_a")).result;assert.equal(v.diagnosis_outcome.state,"REVIEWED_CANDIDATE_DIAGNOSIS");if(dispute){assert.equal(v.diagnosis_outcome.feedback.consultation.state,"ARBITRATED");assert.equal(v.diagnosis_outcome.feedback.accepted,true);}assert.equal(v.refix_history.length,1);assert.notEqual(v.candidate_id,v.initial_candidate_id);if(pydanticCandidate){const repair=v.refix_history[0].native_repair_receipt;assert.deepEqual(repair.public_asset,candidateAsset);assert.equal(repair.authority,"CANDIDATE_ONLY_NOT_ACCEPTANCE");assert.notEqual(repair.binding_digest,nativeBinding.binding_digest);}}
 assert.equal(searches,simple?0:["external-replan","external-field-recovery"].includes(researchRed)?2:1);assert.equal(candidateChecks.length,redFirst||reviewFirst?2:1);
 assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
 if(explicitDiagnosis){assert.equal(baselineChecks,1);assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");assert.equal(result.graph_results.find(t=>t.task_id==="initial_review").diagnosis_review_complete,true);}
 if(explicitDiagnosis==="CONFIRMED_GOOD"){
   const {qualifyDevelopmentGraphDelivery}=require("../control/completion-gate.js");const verify=graph=>qualifyDevelopmentGraphDelivery({plan,graph,settled:true,strictPlanning:true});
   assert.equal(verify(result).status,"VERIFIED_CANDIDATE_AVAILABLE");
   const altered=structuredClone(result),row=altered.graph_results.find(t=>t.task_id==="initial_review");row.result.claims=[{type:"INFERENCE",statement:"Only the alternate check failed.",evidence_refs:[...row.reviewed_diagnosis.hypotheses[0].evidence_refs,row.reviewed_diagnosis_ref]}];assert.equal(row.diagnosis_review_complete,true);assert.equal(verify(altered).status,"CANDIDATE_UNVERIFIED");
 }

 if(viaApi){
  const receipt=await apiLookup();assert.equal(receipt.run_id,accepted.run_id);assert.equal(receipt.execution_finished,true);assert.equal(receipt.complete,false);assert.equal(receipt.followup_required,!(simple||acceptanceRetry));if(simple||acceptanceRetry)assert.equal(receipt.requested_result_complete,true);assert.equal(receipt.state,"CANDIDATE_TESTS_AND_REVIEW_OBSERVED");assert.deepEqual(receipt.run_status.development_graph,result);assert.equal((await apiStart()).run_id,accepted.run_id);assert.equal(plannerCalls,simple?0:1);assert.equal(receipt.candidate_delivery.status,"VERIFIED_CANDIDATE_AVAILABLE");assert.equal(receipt.candidate_delivery.candidate_id,result.candidate.candidate_id);assert.equal(receipt.candidate_delivery.candidate_hash,result.candidate.candidate_hash);assert.equal(receipt.candidate_delivery.apply_authority,"NONE");assert.equal(receipt.candidate_delivery.patch_applied,false);assert.equal(receipt.run_status.chat_execution.admitted_work_graph.length,simple?3:graph.length);
  if(candidateRetention){
   const runId=accepted.run_id,c=result.candidate,ownerBefore=authority.loadDurable(runId),callsBefore=calls.slice(),checksBefore=candidateChecks.slice();
   const call=async(name,args)=>{const reply=await retentionClient.callTool({name,arguments:args});return reply;};
   const lookup=async operation=>{const reply=await call("debugai_develop",{...retentionPayload,operation});assert.notEqual(reply.isError,true,reply.content[0].text);return JSON.parse(reply.content[0].text).result;};
   const before=await lookup("lookup"),saved=patchService.load(c.candidate_id),file=path.join(patchService.candidates,c.candidate_id+".json"),exact=fs.readFileSync(file);
   fs.writeFileSync(file,"{bad-json");
   const corrupt=await lookup("lookup");fs.writeFileSync(file,exact);
   fs.writeFileSync(file,Buffer.concat([Buffer.from("\ufeff"),exact]));const bom=await lookup("lookup");fs.writeFileSync(file,exact);
   const alternate=path.join(root,"fixture-candidate-copy.json");fs.writeFileSync(alternate,exact);fs.unlinkSync(file);fs.symlinkSync(alternate,file);const symlink=await lookup("lookup");fs.unlinkSync(file);fs.writeFileSync(file,exact,{mode:0o600});
   fs.writeFileSync(file,Buffer.alloc(2*1024*1024+1,32));const oversized=await lookup("lookup");fs.writeFileSync(file,exact);
   const {sweepPatchRetention}=require("../control/patch-retention-gc");
   const gc=sweepPatchRetention({runtimeRoot,now:saved.retain_until+1});assert.ok(gc.candidate_deleted.includes(c.candidate_id),JSON.stringify(gc));assert.equal(fs.existsSync(file),false);
   const after=await lookup("lookup");
   const verify=await call("debugai_verify",{repo,candidate_ref:{id:c.candidate_id,candidate_hash:c.candidate_hash},task:rawRequest});
   assert.equal(verify.isError,true);assert.equal(JSON.parse(verify.content[0].text).error,"PATCH_CANDIDATE_NOT_FOUND");
   assert.equal(after.run_id,runId);assert.equal(after.requested_result_complete,true);assert.equal(after.candidate_delivery.status,"VERIFIED_CANDIDATE_AVAILABLE");assert.deepEqual(after.candidate_delivery.candidate_evidence,before.candidate_delivery.candidate_evidence);
   console.log("CANDIDATE_RETENTION",JSON.stringify({before:before.candidate_delivery.candidate_reference_status,after:after.candidate_delivery.candidate_reference_status,corrupt:corrupt.candidate_delivery.candidate_reference_status,bom:bom.candidate_delivery.candidate_reference_status,symlink:symlink.candidate_delivery.candidate_reference_status,oversized:oversized.candidate_delivery.candidate_reference_status,verify:JSON.parse(verify.content[0].text).error,deleted:gc.candidate_deleted.includes(c.candidate_id)}));
   assert.equal(after.candidate_delivery.candidate_reference_status,"EXPIRED_OR_MISSING");assert.equal(before.candidate_delivery.candidate_reference_status,"RETAINED");assert.equal(corrupt.candidate_delivery.candidate_reference_status,"UNAVAILABLE");for(const negative of [bom,symlink,oversized])assert.equal(negative.candidate_delivery.candidate_reference_status,"UNAVAILABLE");
   assert.deepEqual(await lookup("start"),after);assert.deepEqual(authority.loadDurable(runId),ownerBefore);assert.deepEqual(calls,callsBefore);assert.deepEqual(candidateChecks,checksBefore);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);assert.equal(authority.listRunIds().length,1);
  }
  if(!simple){const {qualifyDevelopmentGraphDelivery}=require("../control/completion-gate.js");const altered=structuredClone(result);altered.graph_results.find(x=>x.task_id==="design_review").planning_deliverable_ref="EVI_unrelated";const admitted=structuredClone(plan);admitted.model_selection.work_graph=receipt.run_status.chat_execution.admitted_work_graph;assert.equal(qualifyDevelopmentGraphDelivery({plan:admitted,graph:altered,settled:true,strictPlanning:true}).status,"CANDIDATE_UNVERIFIED");}
 }else assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);
 assert.equal(candidateChecks.length,redFirst||reviewFirst?2:1);assert.equal(searches,simple?0:["external-replan","external-field-recovery"].includes(researchRed)?2:1);
 if(applyGraph){
  const c=result.candidate,approval={runId:accepted.run_id,candidateId:c.candidate_id,candidateHash:c.candidate_hash,decision:"approve",repo};
  assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
  await assert.rejects(w.approveAndVerify({...approval,candidateHash:"f".repeat(64)}),/GRAPH_APPROVAL_BINDING_MISMATCH/);
  assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
  const applied=await w.approveAndVerify(approval);
  assert.equal(applied.state,"COMPLETE",JSON.stringify(applied));assert.equal(applied.mission_complete,true);assert.equal(applied.effect_receipt_observed,true);
  assert.equal(require(path.join(repo,"b.js")),43);
  const terminal=w.status(accepted.run_id);assert.equal(terminal.state,"COMPLETE");assert.equal(terminal.chat_execution.patch_continuation.mission_complete,true);
  assert.deepEqual(await w.approveAndVerify(approval),applied);assert.equal(calls.filter(x=>x==="final_review").length,1);
 }
});
