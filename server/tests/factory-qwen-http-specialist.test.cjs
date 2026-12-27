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
 const ref={...primary,candidate_id:'reference-only',canonical_record_id:'reference-only',canonical_locator:{url:'https://general.example.invalid/doc',replayable:true},excerpt:'Reference-only unrelated claim.',content_hash:sha('Reference-only unrelated claim.'),registered_kb_source:null};
 const conditions=req.conditions.map((c,i)=>({condition_id:c.condition_id??'condition_'+(i+1),status:'KB_SUPPORTED',supporting_candidate_ids:['primary'],contradicting_candidate_ids:[],registered_kb_candidate_ids:['primary'],general_agreement_candidate_ids:[],independent_pairs:[]}));
 const envelope={schema_version:'astera.evidence-search.result.v1',request_id:req.request_id,caller_id:req.caller_id,status:'COLLECTION_COMPLETE',result_mode:'COLLECT_ONLY',ai_used:false,payment_executed:false,evidence:[],quality:{final:{status:'SOURCE_ASSESSED',score_bp:null}},collection:{decision_authority:'CALLER_AI',adoption_status:'ASSESSED',status:'COLLECTED',candidate_count:2,candidates:[primary,ref],maximum_results:req.maximum_results,result_limit_reached:false,measurements:{},assessment:{policy:'REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1',decision_authority:'CALLER_AI',semantic_truth_confirmed:false,conditions,accepted_candidate_ids:['primary'],candidate_decisions:[{candidate_id:'primary',status:'ACCEPTED_AS_SOURCE',reasons:['REGISTERED_PUBLIC_KB']},{candidate_id:'reference-only',status:'REFERENCE_ONLY',reasons:['INSUFFICIENT_OR_OUT_OF_SCOPE']}]}}};
 return {...envelope,result_hash:sha(stableStringify(envelope))};
}
// Scripted provider fixture only. Real HTTP request bodies, model ID and token
// contract pass through the existing adapters. No physical model/network use.
for(const {defective,wrongEdition=false,unsupportedQuote=false} of [{defective:false},{defective:true},{defective:false,wrongEdition:true},{defective:false,unsupportedQuote:true}])test('Qwen source graph retains exact edition and fresh independent review over actual scripted HTTP; defective='+defective+(wrongEdition?'; rejected edition correction':unsupportedQuote?'; absent literal quote correction':''),{timeout:30000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-qwen-http-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime');fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,'a.js'),'module.exports=42;\n');fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,'durable')}),policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let acquisitions=0,edition=version;const calls=[],errors=[];
 const server=http.createServer(async(req,res)=>{try{const model=PERSONAL_MODEL_IDS.qwen38;let output,status=200;if(req.url==='/v1/models'){output={object:'list',data:[{object:'model',id:model}]};}else{let raw='';for await(const x of req)raw+=x;const body=JSON.parse(raw);if(req.url==='/internal/v1/evidence/search'){
  acquisitions++;assert.equal(body.result_mode,'COLLECT_ONLY');assert.equal(body.paid_search.enabled,false);assert.ok(req.headers['x-astera-signature']);assert.ok(body.conditions.some(c=>c.field==='version'&&c.expected_value===version));output=signedReply(body,edition);
 }else{assert.equal(req.url,'/v1/chat/completions');assert.equal(body.model,model);const text=body.messages.at(-1).content,system=body.messages[0].content,p=JSON.parse(text.split(/\n\nRUNTIME_[A-Z_]+=/)[0]);const review=system.includes('Local Reviewer'),refs=(p.official||p.evidence||[]).filter(r=>r.source_type==='OFFICIAL_EXTERNAL');calls.push({review,text,system,refs});
 assert.equal(refs.length,1);const ref=refs[0];if(review)assert.doesNotMatch(system,/RESEARCH_PROCEDURE_CATALOG|contradictory-source-detection: Find and retain/);assert.equal(ref.payload.version,version);assert.equal(ref.payload.content_hash,sha(exact));assert.equal(ref.payload.excerpt,exact);assert.equal(ref.payload.source_ref,'primary');
 let content;
 if(!review&&calls.filter(c=>!c.review).length===1){
  assert.match(system,/RESEARCH_PROCEDURE_CATALOG=.*contradictory-source-detection/);
  assert.doesNotMatch(system,/Detect incompatible claims about the same target/);
  content={procedure_request:"contradictory-source-detection"};
 }
 else if(!review&&calls.filter(c=>!c.review).length===2){
  assert.match(system,/contradictory-source-detection: Find and retain/);
  assert.match(system,/Detect incompatible claims about the same target/);
  assert.doesNotMatch(system,/RESEARCH_PROCEDURE_CATALOG=/);
  assert.equal(system.match(/ADMITTED_TOOL_SCOPE=[^\n]+/)[0],calls[0].system.match(/ADMITTED_TOOL_SCOPE=[^\n]+/)[0]);
  content={tool_requests:[{tool:'source.verify',arguments:{evidence_id:ref.evidence_id,expected_source_ref:url,expected_version:version,required_quote:unsupportedQuote?missingQuote:exact,claim:unsupportedQuote?missingQuote:exact},reason:'Check the exact original edition and claim'}]};
 }
 else if(!text.includes('RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY'))content={tool_requests:[{tool:'source.verify',arguments:{evidence_id:ref.evidence_id,expected_source_ref:url,expected_version:version,required_quote:unsupportedQuote?missingQuote:exact,claim:unsupportedQuote?missingQuote:(review&&defective?'--fixture-flag disables authentication.':exact)},reason:'Check the exact original edition and claim'}]};
 else if(!review){const ordinal=calls.filter(c=>!c.review).length;if(wrongEdition&&ordinal===4)assert.match(system,/RESEARCH_BOUND_EDITION_MISMATCH/);if(unsupportedQuote&&ordinal===4)assert.match(system,/RESEARCH_BOUND_QUOTE_UNVERIFIED/);content={research_status:unsupportedQuote&&ordinal===4?'INSUFFICIENT_EVIDENCE':'SUPPORTED',answer:unsupportedQuote?(ordinal===4?'UNKNOWN':missingQuote):defective?'--fixture-flag disables authentication.':exact,evidence_refs:[ref.evidence_id],rejected_source_refs:[],contradictions:[],bound_version:wrongEdition&&ordinal===3?'V1.2.3':version};}
 else content={verdict:defective||unsupportedQuote?'INSUFFICIENT_EVIDENCE':'PASS',decision:defective||unsupportedQuote?'INSUFFICIENT_EVIDENCE':'DONE',claims:[{type:defective||unsupportedQuote?'UNKNOWN':'FACT',statement:unsupportedQuote?'Requested literal is not in this observed source excerpt; full source absence is unknown.':defective?'Original quote does not establish the assertion that authentication is disabled.':'Independent source check confirmed exact original quote and edition.',evidence_refs:[ref.evidence_id]}]};
 output={model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}],usage:{prompt_tokens:250,completion_tokens:80,total_tokens:330}};res.setHeader('X-AI-Core-Local-Token-Budget',JSON.stringify({context_tokens:32768,effective_max_tokens:body.max_tokens}));
 }}res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(output));}catch(e){errors.push(e);res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:e.message}));}});
 try{server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([id,model_id])=>[id,{model_id,origin:'http://127.0.0.1:'+PERSONAL_MODEL_PORTS[id],runtime_context_tokens:32768,max_output_tokens:4096}]));
 const fetchImpl=(u,o)=>{const a=new URL(u);assert.equal(a.origin,gates.qwen38.origin);return fetch(base+a.pathname,{...o,dispatcher:undefined});};
 const aiCore=createAiCoreAdapter({baseUrl:'http://127.0.0.1:18187',apiKey:'fixture-no-live-key',personalDevelopment:true,commandModelGates:gates,dispatchMode:'model_gates',runtimeContextTokens:32768,dispatcher:{},fetchImpl});
 const evidenceSearch=createEvidenceSearchAdapter({baseUrl:base,internalCredential:'x'.repeat(32)});const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,evidenceSearch,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const node=(id,kind,role,depends_on=[])=>({task_id:id,kind,role,depends_on,paths:[],deliverable:requirement,verification:'Actual edition and literal evidence check',acceptance_ids:['source']});
 const plan={disposition:'PLAN',expected_decision:'Exact read-only source',action_plan:['Research','Review'],model_selection:{roles:['researcher','local_reviewer'],policy:'Only existing read-only tools',work_graph:[node('research','research','researcher'),node('review','review','local_reviewer',['research'])]},tool_selection:'source.verify',correction:'none',verification:'original evidence',completion_criteria:'exact source and independent review',evidence_refs:[],unknowns:[]};
 const opts={chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:'QWEN_ONLY',researchRoles:['researcher','local_reviewer'],commandPlan:{case_id:'chat_dev_0123456789abcdef',planning_deadline_at:null,candidate:plan,graph_execution:'READ_ONLY_V1'}};
 const accepted=await workflow.startAnalysis({repo,rawRequest:requirement,executionProfile:'PERSONAL_DEVELOPMENT'},opts);let st;for(let i=0;i<400;i++){st=workflow.status(accepted.run_id);if(['DONE','BLOCKED','FAILED'].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,20));}
 assert.deepEqual(errors,[]);assert.equal(st.durable.job_status,'DONE',JSON.stringify({durable:st.durable,result:st.read_only_research,calls:calls.map(c=>({review:c.review,system:c.system.slice(0,300),text:c.text.slice(0,300)}))}));assert.equal(acquisitions,1);assert.deepEqual(calls.map(c=>c.review),wrongEdition||unsupportedQuote?[false,false,false,false,true,true]:[false,false,false,true,true],JSON.stringify(st.read_only_research?.graph_results));assert.equal(st.read_only_research.research.bound_version,version);assert.equal(st.read_only_research.local_review.verdict,defective||unsupportedQuote?'INSUFFICIENT_EVIDENCE':'PASS');if(unsupportedQuote){assert.equal(st.read_only_research.research.research_status,'INSUFFICIENT_EVIDENCE');assert.equal(st.read_only_research.research.answer,'UNKNOWN');assert.equal(st.read_only_research.evidence_gap,true);}assert.equal(st.read_only_research.mission_complete,false);assert.equal(st.read_only_research.patch_applied,false);assert.equal(fs.readFileSync(path.join(repo,'a.js'),'utf8'),'module.exports=42;\n');
 const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;const acq=Object.entries(refs).find(([k])=>k.startsWith('graph_external_'));assert.ok(acq);const saved=authority.readDurableRecord(acq[1]).payload;assert.ok(JSON.stringify(saved).includes(sha(exact)));assert.equal(saved.acquisition.collection.coverage,null);const graphStages=Object.entries(refs).filter(([k])=>k.startsWith('graph_task_')).map(([,r])=>authority.readDurableRecord(r).payload);const receipts=graphStages.flatMap(x=>x.observation.tool_evidence).filter(r=>r.tool==='source.verify');assert.equal(receipts.length,2);const research=receipts.find(r=>r.data.request_binding.actor_role==='researcher'),review=receipts.find(r=>r.data.request_binding.actor_role==='local_reviewer');assert.ok(research&&review);assert.notEqual(research.evidence_id,review.evidence_id);assert.notEqual(research.data.request_binding.task_context_sha256,review.data.request_binding.task_context_sha256);assert.equal(research.data.usable_for_supported_claim,!unsupportedQuote);assert.equal(review.data.usable_for_supported_claim,!defective&&!unsupportedQuote);if(unsupportedQuote){assert.equal(research.data.required_quote_status,'UNKNOWN');assert.equal(review.data.required_quote_status,'UNKNOWN');}assert.equal(review.data.version_applicability_status,'VERIFIED');assert.equal(review.data.claim_support_status,defective||unsupportedQuote?'UNKNOWN':'SUPPORTED');assert.equal((await workflow.startAnalysis({repo,rawRequest:requirement,executionProfile:'PERSONAL_DEVELOPMENT'},opts)).run_id,accepted.run_id);assert.equal(acquisitions,1);assert.equal(calls.length,wrongEdition||unsupportedQuote?6:5);
 edition='V1.2.3';await assert.rejects(evidenceSearch.collect({query:requirement,conditions:[{class:'CORE',field:'text',operator:'CONTAINS',expected_value:'--fixture-flag'},{class:'REQUIRED_CONTEXT',field:'version',operator:'EQ',expected_value:version}]}),{code:'EVIDENCE_SEARCH_COLLECTION_CONTRACT'});assert.equal(acquisitions,2);edition=version;const retry=await evidenceSearch.collect({query:requirement,conditions:[{class:'CORE',field:'text',operator:'CONTAINS',expected_value:'--fixture-flag'},{class:'REQUIRED_CONTEXT',field:'version',operator:'EQ',expected_value:version}]});assert.equal(retry.official.length,1);assert.equal(retry.official[0].version,version);assert.equal(acquisitions,3);
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}lock.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('direct Qwen procedure selection resumes the exact accepted role state without fabricating evidence or Tool dispatch',async()=>{
 const {runRoleWithReadOnlyTools}=require('../control/tool-loop.js');
 let calls=0,tools=0,saved;
 const runtime={availableTools:['source.verify','evidence.read'],execute:async()=>{tools++;throw Error('unexpected dispatch');}};
 const input={role:'researcher',executionModel:'qwen38',user:'verify source',toolRuntime:runtime,strictEvidenceRefs:true,maxToolRounds:3};
 const aiCore={active_role_profile:'PERSONAL_DEVELOPMENT',call:async(_,opts)=>{
  calls++;
  if(calls===1){assert.ok(!opts.selectedSkillIds.includes('contradictory-source-detection'));return {content:JSON.stringify({procedure_request:'contradictory-source-detection'})};}
  assert.ok(opts.selectedSkillIds.includes('contradictory-source-detection'));
  assert.doesNotMatch(opts.system,/RESEARCH_PROCEDURE_CATALOG=/);
  assert.deepEqual(opts.availableTools,['evidence.read','source.verify']);
  return {content:JSON.stringify({research_status:'INSUFFICIENT_EVIDENCE',answer:'UNKNOWN',evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:null})};
 }};
 await assert.rejects(runRoleWithReadOnlyTools({...input,aiCore,durableHooks:{onRoundCommitted:async ({continuationState})=>{saved=continuationState;throw Error('simulated process interruption');}}}),/simulated process interruption/);
 assert.equal(saved.rounds_completed,1);assert.equal(saved.total_calls,0);assert.deepEqual(saved.observations,[]);assert.deepEqual(saved.completed_effect_ids,[]);
 const result=await runRoleWithReadOnlyTools({...input,aiCore,continuationState:saved});
 assert.equal(result.validated_output.research_status,'INSUFFICIENT_EVIDENCE');
 assert.equal(result.tool_loop.total_calls,0);assert.deepEqual(result.tool_loop.evidence_ids,[]);assert.equal(calls,3);assert.equal(tools,0);
});

for(const [name,role,executionModel,output] of [
 ['foreign role skill','researcher','qwen38',{procedure_request:'cross-refutation'}],
 ['unknown skill','researcher','qwen38',{procedure_request:'unknown'}],
 ['mixed activation and tool','researcher','qwen38',{procedure_request:'contradictory-source-detection',tool_requests:[{tool:'source.verify',arguments:{},reason:'mixed'}]}],
 ['independent reviewer isolation','local_reviewer','qwen38',{procedure_request:'contradictory-source-detection'}],
 ['MiMo route isolation','researcher','mimo9b',{procedure_request:'contradictory-source-detection'}],
])test('procedure request rejects '+name+' before any Tool dispatch',async()=>{
 const {runRoleWithReadOnlyTools}=require('../control/tool-loop.js');let tools=0;
 const runtime={availableTools:['source.verify','evidence.read'],execute:async()=>{tools++;throw Error('unexpected dispatch');}};
 await assert.rejects(runRoleWithReadOnlyTools({role,executionModel,user:'verify source',toolRuntime:runtime,aiCore:{active_role_profile:'PERSONAL_DEVELOPMENT',call:async()=>({content:JSON.stringify(output)})}}),/RESEARCH_PROCEDURE_NOT_ADMITTED/);
 assert.equal(tools,0);
});

test('direct Qwen procedure activation cannot be repeated or expand the preselected tool scope',async()=>{
 const {runRoleWithReadOnlyTools}=require('../control/tool-loop.js');let calls=0,tools=0;
 const runtime={availableTools:['source.verify','evidence.read'],execute:async()=>{tools++;throw Error('unexpected dispatch');}};
 await assert.rejects(runRoleWithReadOnlyTools({role:'researcher',executionModel:'qwen38',user:'verify source',toolRuntime:runtime,aiCore:{active_role_profile:'PERSONAL_DEVELOPMENT',call:async(_,opts)=>{
  calls++;
  if(calls===2){assert.ok(opts.selectedSkillIds.includes('contradictory-source-detection'));assert.doesNotMatch(opts.system,/RESEARCH_PROCEDURE_CATALOG=/);}
  return {content:JSON.stringify({procedure_request:'contradictory-source-detection'})};
 }}}),/RESEARCH_PROCEDURE_NOT_ADMITTED/);
 assert.equal(calls,2);assert.equal(tools,0);
 // With only foundation selected, the extra evidence.read capability is
 // outside the initial allowed scope. A procedure cannot admit that tool.
 await assert.rejects(runRoleWithReadOnlyTools({role:'researcher',executionModel:'qwen38',user:'x',toolRuntime:runtime,aiCore:{active_role_profile:'PERSONAL_DEVELOPMENT',call:async(_,opts)=>{
  assert.deepEqual(opts.availableTools,['source.verify']);
  return {content:JSON.stringify({procedure_request:'contradictory-source-detection'})};
 }}}),/RESEARCH_PROCEDURE_NOT_ADMITTED/);
 assert.equal(tools,0);
});
