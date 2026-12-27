"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http');
const {once}=require('node:events');
const {createAiCoreAdapter}=require('../adapters/ai-core.js'),{createEvidenceSearchAdapter,stableStringify}=require('../adapters/evidence-search.js');
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require('../roles.js');
const {createWorkflow}=require('../workflow.js'),{RunAuthority}=require('../run-authority.js'),{RepoPolicy}=require('../repo-policy.js');
const {DurableWriterLock}=require('../../orchestrator/durable-writer-lock.js'),{DurableFileIO}=require('../../orchestrator/durable-file-io.js');
const {RuntimeEvidenceStore}=require('../runtime-evidence.js');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const missingQuote="--fixture-flag selects the undocumented preview mode.";
const exact='--fixture-flag enables strict input validation.',version='v1.2.3',url='https://official.example.invalid/v1.2.3/cli';
const requirement='Verify official v1.2.3 --fixture-flag strict input validation.';
function signedReply(req,edition=version){
 const primary={schema_version:'astera.evidence-candidate.v1',candidate_id:'primary',title:'Fixture official CLI',excerpt:exact,canonical_record_id:'primary-original',canonical_locator:{url,replayable:true},content_hash:sha(exact),version:edition,revision_id:'fixture-revision-123',cost:{class:'FREE'},source_class:'FREE_GENERAL_WEB',retrieval_trace:{fetched_actual_page:true},registered_kb_source:{target_id:'fixture-official',official_url:url}};
 const otherUrl='https://second.example.invalid/v1.2.3/guide',otherText='--fixture-flag documentation describes configuration only.';
 const ref={...primary,candidate_id:'primary-two',canonical_record_id:'second-original',canonical_locator:{url:otherUrl,replayable:true},excerpt:otherText,content_hash:sha(otherText),revision_id:'fixture-second-revision-234',registered_kb_source:{target_id:'second-official',official_url:otherUrl}};
 const conditions=req.conditions.map((c,i)=>({condition_id:c.condition_id??'condition_'+(i+1),status:'KB_SUPPORTED',supporting_candidate_ids:['primary','primary-two'],contradicting_candidate_ids:[],registered_kb_candidate_ids:['primary','primary-two'],general_agreement_candidate_ids:[],independent_pairs:[]}));
 const envelope={schema_version:'astera.evidence-search.result.v1',request_id:req.request_id,caller_id:req.caller_id,status:'COLLECTION_COMPLETE',result_mode:'COLLECT_ONLY',ai_used:false,payment_executed:false,evidence:[],quality:{final:{status:'SOURCE_ASSESSED',score_bp:null}},collection:{decision_authority:'CALLER_AI',adoption_status:'ASSESSED',status:'COLLECTED',candidate_count:2,candidates:[primary,ref],maximum_results:req.maximum_results,result_limit_reached:false,measurements:{},assessment:{policy:'REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1',decision_authority:'CALLER_AI',semantic_truth_confirmed:false,conditions,accepted_candidate_ids:['primary','primary-two'],candidate_decisions:[{candidate_id:'primary',status:'ACCEPTED_AS_SOURCE',reasons:['REGISTERED_PUBLIC_KB']},{candidate_id:'primary-two',status:'ACCEPTED_AS_SOURCE',reasons:['REGISTERED_PUBLIC_KB']}]}}};
 return {...envelope,result_hash:sha(stableStringify(envelope))};
}

for(const negative of [true,false])test('Qwen exact multi-original literal checks and fresh independent review; negative='+negative,{timeout:30000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-qwen-multi-literal-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime');fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,'a.js'),'module.exports=42;\n');fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,'durable')}),policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let acquisitions=0,correction=false;const calls=[],errors=[],answer=negative?missingQuote:exact;
 const server=http.createServer(async(req,res)=>{try{
  const model=PERSONAL_MODEL_IDS.qwen38;let output;if(req.url==='/v1/models'){output={object:'list',data:[{object:'model',id:model}]};}else{let raw='';for await(const x of req)raw+=x;const body=JSON.parse(raw);
  if(req.url==='/internal/v1/evidence/search'){acquisitions++;assert.equal(body.result_mode,'COLLECT_ONLY');assert.equal(body.paid_search.enabled,false);assert.ok(req.headers['x-astera-signature']);output=signedReply(body);}
  else{assert.equal(req.url,'/v1/chat/completions');assert.equal(body.model,model);const text=body.messages.at(-1).content,system=body.messages[0].content,p=JSON.parse(text.split(/\n\nRUNTIME_[A-Z_]+=/)[0]),review=system.includes('Local Reviewer'),refs=(p.official||p.evidence||[]).filter(r=>r.source_type==='OFFICIAL_EXTERNAL');calls.push({review});
   assert.equal(refs.length,2);assert.equal(new Set(refs.map(r=>r.evidence_id)).size,2);assert.ok(refs.every(r=>r.payload.version===version&&sha(r.payload.excerpt)===r.payload.content_hash));
   const ordinal=calls.filter(c=>c.review===review).length;let content;
   if(ordinal===1){
    content={tool_requests:refs.map(ref=>({tool:'source.verify',arguments:{evidence_id:ref.evidence_id,expected_source_ref:ref.payload.url,expected_version:version,required_quote:answer,claim:answer},reason:'Check this same exact literal against this admitted original'}))};
   }else if(!review){
    if(ordinal===3){assert.equal(negative,true);assert.match(system,/RESEARCH_BOUND_QUOTE_UNVERIFIED/);correction=true;}
    content={research_status:ordinal===3?'INSUFFICIENT_EVIDENCE':'SUPPORTED',answer:ordinal===3?'UNKNOWN':answer,evidence_refs:refs.map(r=>r.evidence_id),rejected_source_refs:[],contradictions:[],bound_version:version};
   }else{
    assert.equal(ordinal,2);assert.doesNotMatch(system,/RESEARCH_PROCEDURE_CATALOG/);
    content={verdict:negative?'INSUFFICIENT_EVIDENCE':'PASS',decision:negative?'INSUFFICIENT_EVIDENCE':'DONE',claims:[{type:negative?'UNKNOWN':'FACT',statement:negative?'This literal was not verified in either bounded source; unseen pages remain unknown.':'First original contains the exact requested literal; other original does not prove absence.',evidence_refs:refs.map(r=>r.evidence_id)}]};
   }
   output={model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}],usage:{prompt_tokens:250,completion_tokens:80,total_tokens:330}};res.setHeader('X-AI-Core-Local-Token-Budget',JSON.stringify({context_tokens:32768,effective_max_tokens:body.max_tokens}));
  }}
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(output));
 }catch(e){errors.push(e);res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:e.message}));}});
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
  const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([id,model_id])=>[id,{model_id,origin:'http://127.0.0.1:'+PERSONAL_MODEL_PORTS[id],runtime_context_tokens:32768,max_output_tokens:4096}]));const fetchImpl=(u,o)=>{const a=new URL(u);assert.equal(a.origin,gates.qwen38.origin);return fetch(base+a.pathname,{...o,dispatcher:undefined});};
  const aiCore=createAiCoreAdapter({baseUrl:'http://127.0.0.1:18187',apiKey:'fixture-no-live-key',personalDevelopment:true,commandModelGates:gates,dispatchMode:'model_gates',runtimeContextTokens:32768,dispatcher:{},fetchImpl}),evidenceSearch=createEvidenceSearchAdapter({baseUrl:base,internalCredential:'x'.repeat(32)}),workflow=createWorkflow({aiCore,authority,repoPolicy:policy,evidenceSearch,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
  const node=(id,kind,role,depends_on=[])=>({task_id:id,kind,role,depends_on,paths:[],deliverable:requirement,verification:'Actual edition and literal checks',acceptance_ids:['source']});
  const plan={disposition:'PLAN',expected_decision:'Exact read-only source',action_plan:['Research','Review'],model_selection:{roles:['researcher','local_reviewer'],policy:'Only existing read-only tools',work_graph:[node('research','research','researcher'),node('review','review','local_reviewer',['research'])]},tool_selection:'source.verify',correction:'none',verification:'original evidence',completion_criteria:'exact source and independent review',evidence_refs:[],unknowns:[]};
  const opts={chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:'QWEN_ONLY',researchRoles:['researcher','local_reviewer'],commandPlan:{case_id:'chat_dev_0123456789abcdef',planning_deadline_at:null,candidate:plan,graph_execution:'READ_ONLY_V1'}};
  const input={repo,rawRequest:requirement,executionProfile:'PERSONAL_DEVELOPMENT'},accepted=await workflow.startAnalysis(input,opts);let st;for(let i=0;i<400;i++){st=workflow.status(accepted.run_id);if(['DONE','BLOCKED','FAILED'].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,20));}
  assert.deepEqual(errors,[]);assert.equal(acquisitions,1);
  const result=st.read_only_research;assert.ok(result,JSON.stringify(st.durable));assert.equal(result.research.research_status,negative?'INSUFFICIENT_EVIDENCE':'SUPPORTED',JSON.stringify({calls,observed:result.research}));
  assert.equal(result.research.answer,negative?'UNKNOWN':answer);assert.equal(result.local_review.verdict,negative?'INSUFFICIENT_EVIDENCE':'PASS');assert.equal(correction,negative);
  assert.deepEqual(calls.map(c=>c.review),negative?[false,false,false,true,true]:[false,false,true,true]);assert.equal(result.patch_applied,false);assert.equal(result.mission_complete,false);
  const durable=authority.loadDurable(accepted.run_id),refs=durable.manifest.workflow_input_refs;
  const acq=Object.entries(refs).find(([k])=>k.startsWith('graph_external_'));assert.ok(acq);const saved=authority.readDurableRecord(acq[1]).payload;assert.equal(saved.acquisition.collection.coverage,null);
  const stages=Object.entries(refs).filter(([k])=>k.startsWith('graph_task_')).map(([,r])=>authority.readDurableRecord(r).payload);
  const receipts=stages.flatMap(x=>x.observation.tool_evidence).filter(r=>r.tool==='source.verify');assert.equal(receipts.length,4);
  for(const role of ['researcher','local_reviewer']){
   const own=receipts.filter(r=>r.data.request_binding.actor_role===role);assert.equal(own.length,2);assert.equal(new Set(own.map(r=>r.data.request_binding.task_context_sha256)).size,1);assert.equal(new Set(own.map(r=>r.data.evidence_id)).size,2);assert.equal(own.filter(r=>r.data.required_quote_status==='VERIFIED').length,negative?0:1);assert.equal(own.filter(r=>r.data.required_quote_status==='UNKNOWN').length,negative?2:1);
  }
  assert.notEqual(receipts.find(r=>r.data.request_binding.actor_role==='researcher').data.request_binding.task_context_sha256,receipts.find(r=>r.data.request_binding.actor_role==='local_reviewer').data.request_binding.task_context_sha256);
  const counts=[acquisitions,calls.length];assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);await workflow.recoverStartup({awaitCompletion:true});assert.deepEqual([acquisitions,calls.length],counts);assert.equal(fs.readFileSync(path.join(repo,'a.js'),'utf8'),'module.exports=42;\n');
  console.log('B17_QWEN_MULTI_LITERAL',JSON.stringify({run_id:accepted.run_id,negative,acquisitions,research_calls:calls.filter(x=>!x.review).length,review_calls:calls.filter(x=>x.review).length,actual_quote_checks:receipts.length,independent_context:true,correction,no_repeat:true,semantic_formal_acceptance:false,physical:false}));
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}lock.close();fs.rmSync(root,{recursive:true,force:true});}
});

for(const acceptance of ['legacy','all-source','one-each','model-only','one-edition','corrected'])test('existing read-only WorkGraph independently acquires exact versions for a comparison, retains both on same Run, and sends both to review; acceptance='+acceptance, {timeout:30000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-qwen-edition-graph-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime');fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,'a.js'),'module.exports=42;\n');fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,'durable')}),policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const editions=['v1.2.3','v2.0.0'],original='Compare official --fixture-flag input validation in v1.2.3 and v2.0.0.',calls=[],acquisitions=[],errors=[],ordinals=new Map();
 const quote=edition=>edition===editions[0]?'--fixture-flag enables strict input validation.':'--fixture-flag enables relaxed input validation.';
 const server=http.createServer(async(req,res)=>{try{
  const model=PERSONAL_MODEL_IDS.qwen38;let output;
  if(req.url==='/v1/models'){output={object:'list',data:[{object:'model',id:model}]};}else{let raw='';for await(const x of req)raw+=x;const body=JSON.parse(raw);
   if(req.url==='/internal/v1/evidence/search'){
    assert.equal(body.result_mode,'COLLECT_ONLY');assert.equal(body.paid_search.enabled,false);assert.ok(req.headers['x-astera-signature']);
    const edition=body.conditions.find(c=>c.field==='version').expected_value;assert.ok(editions.includes(edition));assert.equal(editions.filter(v=>body.context.includes(v)).length,1);acquisitions.push(edition);
    const envelope=signedReply(body,edition);delete envelope.result_hash;
    for(const item of envelope.collection.candidates){item.canonical_locator.url=item.canonical_locator.url.replace(version,edition);item.registered_kb_source.official_url=item.canonical_locator.url; item.excerpt=quote(edition);item.content_hash=sha(item.excerpt);item.canonical_record_id+='-'+edition;item.revision_id+='-'+edition;}
    output={...envelope,result_hash:sha(stableStringify(envelope))};
   }else{
    assert.equal(req.url,'/v1/chat/completions');assert.equal(body.model,model);
    const system=body.messages[0].content, text=body.messages.at(-1).content,p=JSON.parse(text.split(/\n\nRUNTIME_[A-Z_]+=/)[0]);
    const review=system.includes('Local Reviewer'),task=p.assigned_task?.task_id??(review?'review':null), refs=(p.official||p.evidence||[]).filter(r=>r.source_type==='OFFICIAL_EXTERNAL');assert.equal(p.raw_request,original);assert.ok(task);
    const key=review?'review':task, ordinal=(ordinals.get(key)||0)+1;ordinals.set(key,ordinal);calls.push({key,versions:[...new Set(refs.map(r=>r.payload.version))]});
    let content;
    if(review){assert.equal(new Set(refs.map(r=>r.payload.version)).size,2);assert.equal(refs.length,4);}
    else{assert.equal(refs.length,2);assert.ok(refs.every(r=>r.payload.version===editions[Number(task.slice(1))]));}
    if(ordinal===1){content={tool_requests:refs.map(r=>({tool:'source.verify',arguments:{evidence_id:r.evidence_id,expected_source_ref:r.payload.url,expected_version:r.payload.version,required_quote:quote(r.payload.version),claim:quote(r.payload.version)},reason:'Independently verify exact version-specific original.'}))};}
    else if(review){
      const anchors=(p.evidence||[]).filter(r=>['research_original_requirement','research_deliverable_model_output'].includes(r.payload?.kind)).map(r=>r.evidence_id);
      const sourceRefs=acceptance==='model-only'||acceptance==='corrected'&&ordinal===2?[]:acceptance==='one-each'?editions.map(v=>refs.find(r=>r.payload.version===v).evidence_id):refs.filter(r=>acceptance!=='one-edition'||r.payload.version===editions[0]).map(r=>r.evidence_id);
      content={verdict:'PASS',decision:'DONE',claims:[{type:'INFERENCE',statement:(acceptance==='legacy'?'':'ACCEPTANCE source: ')+'The two exact releases explicitly describe different modes of input validation.',evidence_refs:[...anchors,...sourceRefs]}]};
    }
    else{const edition=editions[Number(task.slice(1))];content={research_status:'SUPPORTED',answer:quote(edition),evidence_refs:refs.map(r=>r.evidence_id),rejected_source_refs:[],contradictions:[],bound_version:edition};}
    output={model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}],usage:{prompt_tokens:250,completion_tokens:80,total_tokens:330}};res.setHeader('X-AI-Core-Local-Token-Budget',JSON.stringify({context_tokens:32768,effective_max_tokens:body.max_tokens}));
   }
  }
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(output));
 }catch(e){errors.push(e);res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:e.message}));}});
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
  const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([id,model_id])=>[id,{model_id,origin:'http://127.0.0.1:'+PERSONAL_MODEL_PORTS[id],runtime_context_tokens:32768,max_output_tokens:4096}]));
  const fetchImpl=(u,o)=>{const a=new URL(u);assert.equal(a.origin,gates.qwen38.origin);return fetch(base+a.pathname,{...o,dispatcher:undefined});};
  const aiCore=createAiCoreAdapter({baseUrl:'http://127.0.0.1:18187',apiKey:'fixture-no-live-key',personalDevelopment:true,commandModelGates:gates,dispatchMode:'model_gates',runtimeContextTokens:32768,dispatcher:{},fetchImpl}),evidenceSearch=createEvidenceSearchAdapter({baseUrl:base,internalCredential:'x'.repeat(32)}),workflow=createWorkflow({aiCore,authority,repoPolicy:policy,evidenceSearch,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
  const node=(id,kind,role,deliverable,depends_on=[])=>({task_id:id,kind,role,depends_on,paths:[],deliverable,verification:'Actual edition and literal checks',acceptance_ids:['source']});
  const tasks=editions.map((v,i)=>node('r'+i,'research','researcher','Acquire official --fixture-flag documentation for '+v));
  const review=node('review','review','local_reviewer',original,tasks.map(t=>t.task_id));
  const plan={disposition:'PLAN',expected_decision:'Exact read-only source comparison',action_plan:['Research both exact editions','Review comparison'],model_selection:{roles:['researcher','local_reviewer'],policy:'Only existing read-only tools',work_graph:[...tasks,review],...(acceptance==='legacy'?{}:{acceptance_catalog:[{acceptance_id:'source',requirement:original,verification:'Compare the original documents for both versions'}]})},tool_selection:'source.verify',correction:'none',verification:'original evidence',completion_criteria:original,evidence_refs:[],unknowns:[]};
  const opts={chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:'QWEN_ONLY',researchRoles:['researcher','local_reviewer'],commandPlan:{case_id:'chat_dev_0123456789abcdef',planning_deadline_at:null,candidate:plan,graph_execution:'READ_ONLY_V1'}};
  const input={repo,rawRequest:original,executionProfile:'PERSONAL_DEVELOPMENT'},accepted=await workflow.startAnalysis(input,opts);let st;
  for(let i=0;i<400;i++){st=workflow.status(accepted.run_id);if(['DONE','BLOCKED','FAILED'].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,20));}
  assert.deepEqual(errors,[]);assert.deepEqual([...acquisitions].sort(),editions);const result=st.read_only_research;assert.ok(result,JSON.stringify(st.durable));const incomplete=['model-only','one-edition'].includes(acceptance);assert.equal(result.evidence_gap,incomplete,JSON.stringify({calls,observed:result.graph_results}));
  assert.deepEqual(result.graph_results.filter(r=>r.task_id.startsWith('r')&&r.task_id!=='review').map(r=>r.result.bound_version).sort(),editions);
  assert.equal(result.local_review.verdict,'PASS');assert.equal(result.patch_applied,false);
  if(acceptance!=='legacy'){
    assert.equal(result.requested_result_complete,!incomplete,JSON.stringify(result.acceptance_review));
    assert.equal(st.durable.job_status,incomplete?'BLOCKED':'DONE');
    const reviewed=result.graph_results.find(r=>r.task_id==='review');
    const proof=reviewed.acceptance_review;
    assert.equal(proof.complete,!incomplete);
    assert.deepEqual(proof.required_source_groups.map(g=>[g.acceptance_id,g.task_id,g.evidence_ids.length]).sort(),[['source','r0',2],['source','r1',2]]);
    if(acceptance==='corrected')assert.equal(reviewed.acceptance_review_history.length,1);
  }else assert.equal(result.requested_result_complete,undefined);
  const counts=[acquisitions.length,calls.length];assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);await workflow.recoverStartup({awaitCompletion:true});assert.deepEqual([acquisitions.length,calls.length],counts);
  const {graphEditionCollectionRequest}=require('../adapters/evidence-search.js');
  assert.equal(graphEditionCollectionRequest({rawRequest:original,task:tasks[0],graph:[tasks[0],{...review,depends_on:['r0']}]}),null);
  assert.equal(graphEditionCollectionRequest({rawRequest:original,task:tasks[0],graph:[...tasks,{...review,depends_on:['r0']}]}),null);
  assert.equal(graphEditionCollectionRequest({rawRequest:'Compare official --fixture-flag >=v1.2.3 and v2.0.0',task:tasks[0],graph:[...tasks,review]}),null);
  for(const range of ['Compare all releases from v1.2.3 to v2.0.0','Compare versions v1.2.3 - v2.0.0','Compare versions between v1.2.3 and v2.0.0','Compare all versions v1.2.3 and v2.0.0','v1.2.3からv2.0.0までの比較','v1.2.3〜v2.0.0の差異'])assert.equal(graphEditionCollectionRequest({rawRequest:range,task:tasks[0],graph:[...tasks,review]}),null,range);
  await assert.rejects(evidenceSearch.collect({query:original,topics:[original]}),{code:'EVIDENCE_SEARCH_EDITION_AMBIGUOUS'});
  console.log('QWEN_GRAPH_VERSION_COMPARISON',JSON.stringify({acceptance,acquisitions,roles:calls,requested_result_complete:result.requested_result_complete,evidence_gap:result.evidence_gap,no_repeat:true,physical:false}));
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}lock.close();fs.rmSync(root,{recursive:true,force:true});}
});

for(const {reviewerReject=false,loss=null,duplicate=false} of [{},{reviewerReject:true},{loss:'stored-result',duplicate:true},{loss:'stored-result'},{loss:'unknown-result'},{loss:'downstream-unknown'},{loss:'legacy'}])test('DASD native advisory returns to original conflicting Qwen research and fresh source review; reviewerReject='+reviewerReject+'; loss='+loss+'; duplicate='+duplicate,{timeout:30000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-dasd-qwen-research-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime');fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,'a.js'),'module.exports=42;\n');fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,'durable')}),policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const original='Compare official v1.2.3 --fixture-flag strict validation at the CLI and associated configuration guide; explain the apparently conflicting scope.',sentinel='DASD_ADVISORY_SCOPE: distinguish CLI validation from configuration documentation.',answer='The CLI flag enables strict input validation; the separate guide describes configuration only. The two statements have different scopes.';
 let acquisitions=0,research=0,review=0,arbitrations=0,adviceSeen=null;const errors=[],calls=[];
 let lost=0,downstreamLost=0,legacyStripped=0,handoffRef=null,handoffWrites=0,receiptRef=null,receipt=null;
 {const commit=authority.commitDurable.bind(authority);authority.commitDurable=async args=>{
  const rows=args.immutableRecords||[];
  if(loss==='legacy'){
   const row=rows.find(r=>r.record.refs?.stage?.startsWith('graph_research_cycle_')&&r.record.payload?.status==='DISPATCHED'&&r.record.payload.research_advisory_handoff_v1===true);
   if(row){legacyStripped++;const {makeDurableWorkflowStage}=require('../control/durable-workflow-stage.js'),p={...row.record.payload};delete p.research_advisory_handoff_v1;const old=makeDurableWorkflowStage({runId:args.runId,key:row.record.refs.stage,payload:p});return commit({...args,manifestPatch:{...args.manifestPatch,workflow_input_refs:{...args.manifestPatch.workflow_input_refs,[old.key]:old.path}},immutableRecords:rows.map(r=>r===row?{path:old.path,record:old.record}:r)});}
  }
  const advisory=rows.find(r=>r.record.refs?.stage?.startsWith('graph_command_')&&r.record.payload?.status==='RESULT'&&r.record.payload.evaluation?.calls?.some(c=>c.model==='dasd4b'));
  if(loss&&advisory&&!lost){
   lost++;if(loss!=='unknown-result'){await commit(args);receiptRef=advisory.path;receipt=authority.readDurableRecord(receiptRef);}
   throw Object.assign(Error('AI_CORE_TIMEOUT'),{code:'AI_CORE_TIMEOUT',outcome_unknown:true});
  }
  if(loss==='downstream-unknown'&&research===2&&!downstreamLost&&rows.some(r=>r.record.refs?.stage?.startsWith('role_result_')&&r.record.payload?.role==='researcher')){downstreamLost++;throw Object.assign(Error('AI_CORE_TIMEOUT'),{code:'AI_CORE_TIMEOUT',outcome_unknown:true});}
  const handoff=rows.find(r=>r.record.refs?.stage?.startsWith('graph_research_handoff_'));
  if(handoff){
   handoffWrites++;assert.equal(handoffWrites,1);await commit(args);handoffRef=handoff.path;
   const observed=authority.readDurableRecord(handoffRef).payload;assert.equal(observed.status,'DISPATCHED');assert.equal(observed.task_id,'research');
   const cycle=authority.readDurableRecord(observed.cycle_ref).payload;
   assert.equal(cycle.research_advisory_handoff_v1,true);assert.equal(cycle.binding,observed.binding);
   const advisory=authority.readDurableRecord(observed.advisory_ref).payload;
   assert.equal(advisory.outcome.state,'ARBITRATED');assert.equal(advisory.outcome.advisory_model_receipt.reported_model_id,PERSONAL_MODEL_IDS.dasd4b);
   const {contentHash}=require('../../orchestrator/durable-contracts.js');const {tool_evidence,...advice}=advisory.outcome;
   assert.equal(observed.advice_digest,contentHash(advice));return;
  }
  return commit(args);
 };}

 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([id,model_id])=>[id,{model_id,origin:'http://127.0.0.1:'+PERSONAL_MODEL_PORTS[id],runtime_context_tokens:32768,max_output_tokens:4096}]));
 const server=http.createServer(async(req,res)=>{try{
 let output;const model=PERSONAL_MODEL_IDS[req.headers['x-fixture-model']];
 if(req.url==='/v1/models'){assert.ok(model);output={object:'list',data:[{object:'model',id:model}]};}
 else {let raw='';for await(const x of req)raw+=x;const body=JSON.parse(raw);
 if(req.url==='/internal/v1/evidence/search'){acquisitions++;assert.equal(body.result_mode,'COLLECT_ONLY');assert.equal(body.paid_search.enabled,false);output=signedReply(body);}
 else {
 assert.equal(req.url,'/v1/chat/completions');assert.equal(body.model,model);
 const system=body.messages[0].content,user=body.messages.at(-1).content,p=JSON.parse(user.split(/\n\nRUNTIME_[A-Z_]+=/)[0]);
 if(model===PERSONAL_MODEL_IDS.dasd4b){
   arbitrations++;calls.push('dasd');assert.equal(body.stream,true);assert.equal(body.max_tokens,4096);assert.equal(body.reasoning_budget_tokens,3328);assert.ok(!Object.hasOwn(body,'tools'));
   const packet=p.task,ctx=JSON.parse(packet.context);assert.equal(ctx.assigned_work.task_id,'research');assert.equal(ctx.assigned_work.role,'researcher');assert.equal(ctx.prior_work.research_status,'CONTRADICTORY_EVIDENCE');assert.ok(packet.evidence.filter(r=>JSON.parse(r.observation).source_type==='OFFICIAL_EXTERNAL').length===2);
   const content={disposition:'PLAN',expected_decision:'Source conditions differ; advisory only.',action_plan:['Compare the exact original conditions'],model_selection:{roles:['researcher'],policy:'advisory only',work_graph:[{...ctx.assigned_work,depends_on:[]}]},tool_selection:'existing source',correction:sentinel,verification:'independent original review',completion_criteria:'original requested source comparison',evidence_refs:packet.evidence.map(r=>r.evidence_id),unknowns:[]};
   res.writeHead(200,{'content-type':'text/event-stream','X-AI-Core-Local-Token-Budget':JSON.stringify({context_tokens:32768,effective_max_tokens:4096})});
   const outputWire=duplicate?JSON.stringify(content).replace('"disposition":"PLAN"','"disposition":"NEEDS_EVIDENCE","disposition":"PLAN"'):JSON.stringify(content);
   const rows=[{model,choices:[{delta:{reasoning_content:'PRIVATE_FIXTURE_REASONING'},finish_reason:null}]},{model,choices:[{delta:{content:outputWire},finish_reason:'stop'}]},{model,choices:[],usage:{prompt_tokens:100,completion_tokens:1200,total_tokens:1300,thinking_tokens:1030}}];
   res.end(rows.map(r=>'data: '+JSON.stringify(r)+'\n\n').join('')+'data: [DONE]\n\n');return;
 }
 assert.equal(model,PERSONAL_MODEL_IDS.qwen38);
 const refs=(p.official||p.evidence||[]).filter(r=>r.source_type==='OFFICIAL_EXTERNAL');assert.equal(refs.length,2);
 assert.ok(refs.every(r=>r.payload.version===version&&sha(r.payload.excerpt)===r.payload.content_hash));
 let result;
 if(system.includes('Local Reviewer')){
   review++;calls.push('review');assert.doesNotMatch(user,/DASD_ADVISORY_SCOPE|PRIVATE_FIXTURE_REASONING/);assert.equal(p.dependencies[0].answer,answer);
   const anchors=p.evidence.filter(r=>['research_original_requirement','research_deliverable_model_output'].includes(r.payload?.kind)).map(r=>r.evidence_id);
   result={verdict:reviewerReject?'INSUFFICIENT_EVIDENCE':'PASS',decision:reviewerReject?'INSUFFICIENT_EVIDENCE':'DONE',claims:[{type:reviewerReject?'UNKNOWN':'INFERENCE',statement:'ACCEPTANCE source: '+(reviewerReject?'The independent reviewer cannot settle the complete scope.':answer),evidence_refs:[...anchors,...refs.map(r=>r.evidence_id)]}]};
 }else {
   research++;calls.push('research');assert.equal(p.assigned_task.task_id,'research');assert.equal(p.raw_request,original);
   if(research===2){assert.ok(handoffRef);assert.equal(handoffWrites,1);adviceSeen=p.research_revision_data_only?.consultation_advice_data_only;assert.ok(adviceSeen);assert.equal(adviceSeen.state,'ARBITRATED');assert.equal(adviceSeen.arbitration.correction,sentinel);assert.equal(adviceSeen.authority,'ADVISORY_ONLY');assert.equal(adviceSeen.advisory_model_receipt.execution_authority,'NONE');assert.doesNotMatch(user,/PRIVATE_FIXTURE_REASONING/);}
   result={research_status:research===1?'CONTRADICTORY_EVIDENCE':'SUPPORTED',answer:research===1?'The observed descriptions appear to conflict until their scopes are distinguished.':answer,evidence_refs:refs.map(r=>r.evidence_id),rejected_source_refs:[],contradictions:research===1?['The same flag has a strict CLI description and a configuration-only guide.']:[],bound_version:version};
 }
 output={model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}],usage:{prompt_tokens:250,completion_tokens:80,total_tokens:330}};res.setHeader('X-AI-Core-Local-Token-Budget',JSON.stringify({context_tokens:32768,effective_max_tokens:body.max_tokens}));
 }}
 res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(output));
 }catch(e){errors.push(e);res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:e.message}));}});
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
  const fetchImpl=(u,o)=>{const a=new URL(u),id=Object.keys(gates).find(k=>gates[k].origin===a.origin);assert.ok(id);return fetch(base+a.pathname,{...o,dispatcher:undefined,headers:{...o.headers,'x-fixture-model':id}});};
  const aiCore=createAiCoreAdapter({baseUrl:'http://127.0.0.1:18187',apiKey:'fixture-no-live-key',personalDevelopment:true,commandModelGates:gates,dispatchMode:'model_gates',runtimeContextTokens:32768,dispatcher:{},fetchImpl,dasdNativeAdvisory:true}),evidenceSearch=createEvidenceSearchAdapter({baseUrl:base,internalCredential:'x'.repeat(32)}),workflow=createWorkflow({aiCore,authority,repoPolicy:policy,evidenceSearch,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
  const node=(task_id,kind,role,depends_on=[])=>({task_id,kind,role,depends_on,paths:[],deliverable:original,verification:'Actual original conditions and their scopes',acceptance_ids:['source']});
  const plan={disposition:'PLAN',expected_decision:'Compare original conditions',action_plan:['Research','Review'],model_selection:{roles:['researcher','local_reviewer'],policy:'Read-only',work_graph:[node('research','research','researcher'),node('review','review','local_reviewer',['research'])],acceptance_catalog:[{acceptance_id:'source',requirement:original,verification:'Compare original source conditions'}]},tool_selection:'source.verify',correction:'existing research correction',verification:'original evidence and independent review',completion_criteria:original,evidence_refs:[],unknowns:[]};
  const opts={chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:'QWEN_ONLY',researchRoles:['researcher','local_reviewer'],commandPlan:{case_id:'chat_dev_0123456789abcdef',planning_deadline_at:null,candidate:plan,graph_execution:'READ_ONLY_V1'}};
  const input={repo,rawRequest:original,executionProfile:'PERSONAL_DEVELOPMENT'},accepted=await workflow.startAnalysis(input,opts);let st;
  for(let i=0;i<400;i++){st=workflow.status(accepted.run_id);if(['DONE','BLOCKED','FAILED'].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,20));}
  assert.deepEqual(errors,[]);assert.equal(acquisitions,1);
  if(loss){
   assert.equal(lost,1);assert.equal(arbitrations,1);
   if(receiptRef)assert.deepEqual(authority.readDurableRecord(receiptRef),receipt);
   if(duplicate){
    // Complete native HTTP response, known invalid inner advisory, then
    // simulated loss after the original command result is durably committed.
    // Recovery must not accept the contradictory advice or start a different
    // model/candidate on the authority of this invalid result.
    assert.ok(receipt);assert.equal(receipt.payload.evaluation.state,"BLOCKED");
    assert.equal(receipt.payload.evaluation.calls[0].error_code,"COMMAND_DASD_NATIVE_ADVISORY_RESPONSE_INVALID");
    assert.equal(receipt.payload.evaluation.calls[0].output,null);
    assert.equal(handoffWrites,0);assert.deepEqual(calls,["research","dasd"]);
    assert.notEqual(st.read_only_research?.requested_result_complete,true);
    const count=calls.length;assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);await workflow.recoverStartup({awaitCompletion:true});assert.equal(calls.length,count);assert.equal(acquisitions,1);assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
    console.log("DASD_DUPLICATE_RETAINED_INVALID",JSON.stringify({run:accepted.run_id,job:st.durable.job_status,calls,acquisitions,handoffWrites,no_repeat:true,physical:false}));return;
   }
   if(loss!=='stored-result'){
    assert.equal(legacyStripped,loss==='legacy'?1:0);assert.equal(handoffWrites,loss==='downstream-unknown'?1:0);assert.equal(downstreamLost,loss==='downstream-unknown'?1:0);
    assert.deepEqual(calls,loss==='downstream-unknown'?['research','dasd','research']:['research','dasd']);
    assert.notEqual(st.read_only_research?.requested_result_complete,true);assert.equal(st.read_only_research?.pending_reconciliation,true);
    const count=calls.length;assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);await workflow.recoverStartup({awaitCompletion:true});assert.equal(calls.length,count);assert.equal(acquisitions,1);
    console.log('C32_RESEARCH_RECOVERY_BLOCKED',JSON.stringify({loss,calls,acquisitions,no_repeat:true,physical:false}));return;
   }
  }
  assert.equal(st.read_only_research?.research?.answer,answer,JSON.stringify({calls,status:st.durable,result:st.read_only_research}));assert.equal(st.read_only_research.requested_result_complete,!reviewerReject);assert.equal(st.read_only_research.patch_applied,false);
  assert.deepEqual(calls,['research','dasd','research','review']);assert.equal(handoffWrites,1);assert.equal(adviceSeen.advisory_model_receipt.physical_qualification,'NOT_VERIFIED');
  const counts=[acquisitions,research,review,arbitrations];assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);await workflow.recoverStartup({awaitCompletion:true});assert.deepEqual([acquisitions,research,review,arbitrations],counts);
  console.log('C32_DASD_RESEARCH_RETURN',JSON.stringify({reviewerReject,calls,acquisitions,requested_result_complete:st.read_only_research.requested_result_complete,no_repeat:true,physical:false}));
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}lock.close();fs.rmSync(root,{recursive:true,force:true});}
});
