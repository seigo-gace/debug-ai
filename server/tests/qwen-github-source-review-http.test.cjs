"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http');
const {once}=require('node:events');
const {createAiCoreAdapter}=require('../adapters/ai-core.js'),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require('../roles.js');
const {createWorkflow}=require('../workflow.js'),{RunAuthority}=require('../run-authority.js'),{RepoPolicy}=require('../repo-policy.js');
const {DurableWriterLock}=require('../../orchestrator/durable-writer-lock.js'),{DurableFileIO}=require('../../orchestrator/durable-file-io.js');
const {RuntimeEvidenceStore}=require('../runtime-evidence.js'),{verifiedPublicSourceReceipt}=require('../control/source-verifier.js');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const version='v1.2.3',revision='a'.repeat(40),repository='example/project',sourcePath='README.md',quote='The --fixture-flag enables strict validation.',source=quote+'\n';
const githubPath='/repos/'+repository,sourceRef='https://github.com/'+repository+'/blob/'+revision+'/'+sourcePath;
const blob=crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob '+Buffer.byteLength(source)+'\0'),Buffer.from(source)])).digest('hex');
const original='Inspect https://github.com/example/project/blob/v1.2.3/README.md and independently verify the exact --fixture-flag meaning in edition v1.2.3.';
function toolRequest(tool,args){return{tool_requests:[{tool,arguments:args,reason:'Check the exact admitted original source and edition.'}]};}
function observed(text){const tail=text.split('\n\nRUNTIME_TOOL_OBSERVATIONS_DATA_ONLY=')[1];return tail?JSON.parse(tail.split(/\n\nRUNTIME_[A-Z_]+=/)[0]):null;}
for(const mode of ['primary','artifact-only','verification-only','misbound-artifact-only','misbound-corrected','corrected','quote-corrected'])test('Qwen exact Git original independent acceptance; mode='+mode,{timeout:30000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-qwen-github-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime');
 fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,'a.js'),'module.exports=42;\n');fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,'durable')}),policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let sourceId=null,researchVerificationId=null,reviewVerificationId=null,researchCalls=0,reviewCalls=0,wrongReview=0;const absentQuote='The --fixture-flag disables validation.';
 const errors=[],githubGets=[],realFetch=globalThis.fetch;let base;
 const server=http.createServer(async(req,res)=>{try{
  const model=PERSONAL_MODEL_IDS.qwen38;let output;
  if(req.method==='GET'&&req.url.startsWith(githubPath)){
   githubGets.push(req.url);assert.equal(req.headers.authorization,undefined);
   if(req.url===githubPath)output={private:false,visibility:'public',full_name:repository};
   else if(req.url===githubPath+'/commits/'+version)output={sha:revision};
   else if(req.url===githubPath+'/contents/'+sourcePath+'?ref='+revision)output={type:'file',path:sourcePath,encoding:'base64',content:Buffer.from(source).toString('base64'),size:Buffer.byteLength(source),sha:blob};
   else throw Error('unexpected test GitHub URL '+req.url);
  }else if(req.url==='/v1/models')output={object:'list',data:[{object:'model',id:model}]};
  else{
   assert.equal(req.url,'/v1/chat/completions');let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);assert.equal(body.model,model);
   const system=body.messages[0].content,text=body.messages.at(-1).content,p=JSON.parse(text.split(/\n\nRUNTIME_[A-Z_]+=/)[0]),review=system.includes('Local Reviewer'),history=observed(text);
   let content;
   if(!review){
    researchCalls++;assert.equal(p.assigned_task.task_id,'research');
    if(researchCalls===1)content=toolRequest('authority.github.read',{repository,ref:version,path:sourcePath});
    else{
     const originalPage=history.evidence_window.items.find(i=>i.evidence_kind==='TOOL_RESULT:authority.github.read');
     assert.ok(originalPage);sourceId=originalPage.parent_evidence_id;assert.equal(originalPage.excerpt,source);assert.equal(originalPage.range.blob_sha,blob);assert.equal(originalPage.range.content_sha256,sha(source));
     researchVerificationId=history.registered_tool_evidence_ids.find(id=>id!==sourceId);assert.ok(researchVerificationId);
     if(mode==='quote-corrected'&&researchCalls===2)content=toolRequest('source.verify',{evidence_id:sourceId,expected_source_ref:sourceRef,expected_version:version,required_quote:absentQuote});
     else content={research_status:'SUPPORTED',answer:mode==='quote-corrected'&&researchCalls===3?absentQuote:quote,evidence_refs:[sourceId],rejected_source_refs:[],contradictions:[],bound_version:mode.startsWith('misbound-')&&researchCalls===2?'v9.9.9':version};
     if(mode==='quote-corrected'&&researchCalls===4)assert.match(system,/RESEARCH_BOUND_QUOTE_UNVERIFIED/);
     if(mode.startsWith('misbound-')&&researchCalls===3)assert.match(system,/RESEARCH_BOUND_EDITION_MISMATCH/);
    }
   }else{
    reviewCalls++;assert.equal(p.assigned_task.task_id,'review');if(mode==='quote-corrected'&&p.dependencies[0].answer!==quote)wrongReview++;else assert.equal(p.dependencies[0].answer,quote);assert.ok(p.tool_evidence.some(r=>r.evidence_id===sourceId||r.parent_evidence_id===sourceId));
    const anchors=p.evidence.filter(r=>['research_original_requirement','research_deliverable_model_output'].includes(r.payload?.kind)).map(r=>r.evidence_id);
    if(reviewCalls===1)content=toolRequest('source.verify',{evidence_id:sourceId,expected_source_ref:sourceRef,expected_version:version,required_quote:quote});
    else{
     reviewVerificationId=history.registered_tool_evidence_ids.find(id=>id!==sourceId&&id!==researchVerificationId);assert.ok(reviewVerificationId);
     const extra=mode==='primary'||mode==='misbound-corrected'||mode==='quote-corrected'||mode==='corrected'&&reviewCalls>=3?[sourceId]:mode==='verification-only'?[reviewVerificationId]:[];
     content={verdict:'PASS',decision:'DONE',claims:[{type:'INFERENCE',statement:'ACCEPTANCE source: The original tagged Git source states the exact flag behavior.',evidence_refs:[...anchors,...extra]}]};
    }
   }
   output={model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}],usage:{prompt_tokens:220,completion_tokens:60,total_tokens:280}};
   res.setHeader('X-AI-Core-Local-Token-Budget',JSON.stringify({context_tokens:32768,effective_max_tokens:body.max_tokens}));
  }
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(output));
 }catch(e){errors.push(e);res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:e.message}));}});
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port;
  // Test-only exact URL routing. Every network call stays on localhost.
  globalThis.fetch=(u,o)=>{const a=new URL(u);if(a.origin==='https://api.github.com'&&a.pathname.startsWith(githubPath))return realFetch(base+a.pathname+a.search,o);if(a.origin===base)return realFetch(u,o);throw Error('fixture external destination denied');};
  const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([id,model_id])=>[id,{model_id,origin:'http://127.0.0.1:'+PERSONAL_MODEL_PORTS[id],runtime_context_tokens:32768,max_output_tokens:4096}]));
  const fetchImpl=(u,o)=>{const a=new URL(u);assert.equal(a.origin,gates.qwen38.origin);return realFetch(base+a.pathname,{...o,dispatcher:undefined});};
  const aiCore=createAiCoreAdapter({baseUrl:'http://127.0.0.1:18187',apiKey:'fixture-no-live-key',personalDevelopment:true,commandModelGates:gates,dispatchMode:'model_gates',runtimeContextTokens:32768,dispatcher:{},fetchImpl});
  const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
  const node=(task_id,kind,role,depends_on=[])=>({task_id,kind,role,depends_on,paths:[],deliverable:original,verification:'Exact tagged Git original and claim',acceptance_ids:['source']});
  const plan={disposition:'PLAN',expected_decision:'Exact source',action_plan:['Research','Review'],model_selection:{roles:['researcher','local_reviewer'],policy:'Read only',work_graph:[node('research','research','researcher'),node('review','review','local_reviewer',['research'])],acceptance_catalog:[{acceptance_id:'source',requirement:original,verification:'Original tagged documentation'}]},tool_selection:'authority.github.read and source.verify',correction:'same original',verification:'original evidence',completion_criteria:original,evidence_refs:[],unknowns:[]};
  const opts={chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:'QWEN_ONLY',researchRoles:['researcher','local_reviewer'],commandPlan:{case_id:'chat_dev_0123456789abcdef',planning_deadline_at:null,candidate:plan,graph_execution:'READ_ONLY_V1'}};
  const input={repo,rawRequest:original,executionProfile:'PERSONAL_DEVELOPMENT'},accepted=await workflow.startAnalysis(input,opts);let st;
  for(let i=0;i<400;i++){st=workflow.status(accepted.run_id);if(['DONE','BLOCKED','FAILED'].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,20));}
  if(mode==='quote-corrected')console.log('QWEN_LITERAL_QUOTE_BOUNDARY',JSON.stringify({researchCalls,reviewCalls,wrongReview,status:st.durable.job_status,research:st.read_only_research?.research?.answer,complete:st.read_only_research?.requested_result_complete}));
  assert.deepEqual(errors,[]);assert.equal(researchCalls,mode==='quote-corrected'?4:mode.startsWith('misbound-')?3:2);assert.equal(wrongReview,0);assert.deepEqual(githubGets,[githubPath,githubPath+'/commits/'+version,githubPath+'/contents/'+sourcePath+'?ref='+revision]);
  const result=st.read_only_research;assert.ok(result,JSON.stringify(st.durable));assert.equal(result.research.answer,quote);assert.equal(result.local_review.verdict,'PASS');assert.equal(result.research.bound_version,version);
  const expected=['primary','corrected','misbound-corrected','quote-corrected'].includes(mode);assert.equal(result.requested_result_complete,expected,JSON.stringify(result.acceptance_review));assert.equal(result.evidence_gap,!expected);assert.equal(st.durable.job_status,expected?'DONE':'BLOCKED');
  const reviewRow=result.graph_results.find(r=>r.task_id==='review');assert.deepEqual(reviewRow.acceptance_review.required_source_groups,[{acceptance_id:'source',task_id:'research',evidence_ids:[sourceId]}]);
  assert.equal(reviewCalls,['primary','misbound-corrected','quote-corrected'].includes(mode)?2:3);if(mode==='corrected')assert.equal(reviewRow.acceptance_review_history.length,1);
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs,stages=Object.entries(refs).filter(([k])=>k.startsWith('graph_task_')).map(([,r])=>authority.readDurableRecord(r).payload);
  const receipts=stages.flatMap(x=>x.observation.tool_evidence).map(r=>({schema:'debugai.tool-result/v1',status:'OK',...r}));
  const sourceReceipt=receipts.find(r=>r.evidence_id===sourceId),researchVerify=receipts.find(r=>r.evidence_id===researchVerificationId),reviewVerify=receipts.find(r=>r.evidence_id===reviewVerificationId);
  assert.equal(sourceReceipt.data.blob_sha,blob);assert.equal(sourceReceipt.data.content_sha256,sha(source));assert.equal(sourceReceipt.data.revision,revision);assert.equal(sourceReceipt.data.version,version);
  if(mode==='quote-corrected'){const negative=receipts.find(r=>r.tool==='source.verify'&&r.data?.request_binding?.actor_role==='researcher'&&r.data?.required_quote_status==='FAIL');assert.ok(negative);assert.equal(negative.data.evidence_id,sourceId);assert.equal(negative.data.integrity_digest,sourceReceipt.integrity.result_sha256);}
  assert.ok(verifiedPublicSourceReceipt(sourceReceipt,researchVerify));assert.ok(verifiedPublicSourceReceipt(sourceReceipt,reviewVerify));assert.notEqual(researchVerify.data.request_binding.task_context_sha256,reviewVerify.data.request_binding.task_context_sha256);assert.notEqual(researchVerify.data.request_binding.actor_role,reviewVerify.data.request_binding.actor_role);
  const before=[githubGets.length,researchCalls,reviewCalls];assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);await workflow.recoverStartup({awaitCompletion:true});assert.deepEqual([githubGets.length,researchCalls,reviewCalls],before);assert.equal(fs.readFileSync(path.join(repo,'a.js'),'utf8'),'module.exports=42;\n');
  console.log('C34_QWEN_GIT_SOURCE',JSON.stringify({mode,githubGets:githubGets.length,researchCalls,reviewCalls,requested_result_complete:result.requested_result_complete,evidence_gap:result.evidence_gap,no_repeat:true,physical:false}));
 }finally{globalThis.fetch=realFetch;if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}lock.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('Direct Git edition correction is limited to verified sole-edition researcher evidence',()=>{
 const {makeToolResult}=require('../control/read-only-tool-runtime-base.js'),{verifySourceBoundary,researchPublicEditionMismatch}=require('../control/source-verifier.js');
 const fixture=(edition,rev,actor='researcher')=>{
  const r=makeToolResult('authority.github.read',{retrieval_status:'VERIFIED_BLOB',source_ref:'https://github.com/example/project/blob/'+rev+'/README.md',version:edition,revision:rev,excerpt:source});
  const v=makeToolResult('source.verify',verifySourceBoundary({evidenceId:r.evidence_id,sourceType:'TOOL_RESULT:authority.github.read',sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{evidence_id:r.evidence_id,expected_source_ref:r.data.source_ref,expected_version:edition,required_quote:quote},verificationActor:actor,verificationTaskContextDigest:'1'.repeat(64)}));
  assert.ok(verifiedPublicSourceReceipt(r,v));return [r,v];
 };
 const [r,v]=fixture(version,revision),[other,otherVerify]=fixture('v2.0.0','b'.repeat(40)),[reviewSource,reviewVerify]=fixture(version,'c'.repeat(40),'local_reviewer');
 const output=(ids,bound_version='v9.9.9')=>({research_status:'SUPPORTED',evidence_refs:ids,bound_version});
 assert.equal(researchPublicEditionMismatch(output([r.evidence_id]),[r,v]),true);
 assert.equal(researchPublicEditionMismatch(output([r.evidence_id,v.evidence_id]),[r,v]),true);
 assert.equal(researchPublicEditionMismatch(output([r.evidence_id],version),[r,v]),false);
 assert.equal(researchPublicEditionMismatch(output([r.evidence_id,other.evidence_id]),[r,v,other,otherVerify]),false);
 assert.equal(researchPublicEditionMismatch(output([r.evidence_id,'OTHER_ADMITTED_EVIDENCE']),[r,v]),false);
 assert.equal(researchPublicEditionMismatch(output([r.evidence_id]),[r]),false);
 assert.equal(researchPublicEditionMismatch(output([reviewSource.evidence_id]),[reviewSource,reviewVerify]),false);
 assert.equal(researchPublicEditionMismatch({...output([r.evidence_id]),research_status:'INSUFFICIENT_EVIDENCE'},[r,v]),false);
});

test('Direct Git literal negative guard binds exact cited source, verified researcher context and checked literal',()=>{
 const {makeToolResult}=require('../control/read-only-tool-runtime-base.js'),{verifySourceBoundary,researchPublicQuoteUnverified}=require('../control/source-verifier.js');
 const missing='The --fixture-flag disables validation.';
 const fixture=(data={})=>makeToolResult('authority.github.read',{retrieval_status:'VERIFIED_BLOB',source_ref:sourceRef,version,revision,blob_sha:blob,content_sha256:sha(source),excerpt:source,offset_chars:0,next_offset_chars:null,source_length_chars:source.length,...data});
 const verify=(r,required_quote,actor='researcher',context='1'.repeat(64),args={})=>makeToolResult('source.verify',verifySourceBoundary({evidenceId:r.evidence_id,sourceType:'TOOL_RESULT:authority.github.read',sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote,...args},verificationActor:actor,verificationTaskContextDigest:context}));
 const r=fixture(),positive=verify(r,quote),negative=verify(r,missing);
 const out={research_status:'SUPPORTED',answer:missing,bound_version:version,evidence_refs:[r.evidence_id]};
 assert.equal(negative.data.required_quote_status,'FAIL');
 assert.equal(researchPublicQuoteUnverified(out,[r,positive,negative]),true);
 assert.equal(researchPublicQuoteUnverified({...out,evidence_refs:[r.evidence_id,negative.evidence_id,positive.evidence_id]},[r,positive,negative]),true);
 assert.equal(researchPublicQuoteUnverified({...out,answer:quote},[r,positive,negative]),false);
 assert.equal(researchPublicQuoteUnverified({...out,research_status:'INSUFFICIENT_EVIDENCE'},[r,positive,negative]),false);
 assert.equal(researchPublicQuoteUnverified({...out,evidence_refs:[r.evidence_id,'UNRELATED_ADMITTED_ID']},[r,positive,negative]),false);
 assert.equal(researchPublicQuoteUnverified(out,[r,negative]),false);
 assert.equal(researchPublicQuoteUnverified(out,[r,positive,verify(r,missing,'local_reviewer')]),false);
 assert.equal(researchPublicQuoteUnverified(out,[r,positive,verify(r,missing,'researcher','2'.repeat(64))]),false);
 assert.equal(researchPublicQuoteUnverified(out,[r,positive,verify(r,missing,'researcher','1'.repeat(64),{expected_version:'v9.0.0'})]),false);
 assert.equal(researchPublicQuoteUnverified(out,[r,positive,verify(r,'other quote')]),false);
 const truncated=fixture({next_offset_chars:source.length,source_length_chars:source.length+6}),tPositive=verify(truncated,quote),tNegative=verify(truncated,missing);
 assert.equal(tNegative.data.required_quote_status,'UNKNOWN');
 assert.equal(researchPublicQuoteUnverified({...out,evidence_refs:[truncated.evidence_id]},[truncated,tPositive,tNegative]),true);
 // A bounded page UNKNOWN refuses this asserted exact quote, not whole source absence.
 const other=fixture({source_ref:'https://github.com/example/other/blob/'+revision+'/README.md'}),otherPositive=verify(other,quote);
 assert.equal(researchPublicQuoteUnverified({...out,evidence_refs:[r.evidence_id,other.evidence_id]},[r,positive,negative,other,otherPositive]),false);
 const forged=structuredClone(negative);forged.data.required_quote_status='UNKNOWN';
 assert.throws(()=>researchPublicQuoteUnverified(out,[r,positive,forged]),/TOOL_RESULT_HASH_MISMATCH/);
});
