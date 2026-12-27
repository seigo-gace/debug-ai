"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http');
const {once}=require('node:events');
const {createAiCoreAdapter}=require('../adapters/ai-core.js'),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require('../roles.js');
const {createWorkflow}=require('../workflow.js'),{RunAuthority}=require('../run-authority.js'),{RepoPolicy}=require('../repo-policy.js');
const {DurableWriterLock}=require('../../orchestrator/durable-writer-lock.js'),{DurableFileIO}=require('../../orchestrator/durable-file-io.js');
const {RuntimeEvidenceStore}=require('../runtime-evidence.js'),{verifiedPublicSourceReceipt}=require('../control/source-verifier.js');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const version='v1.2.3',revision='a'.repeat(40),repository='example/project',sourcePaths=['README.md','GUIDE.md'],quote='The --fixture-flag enables strict validation.',missing='The --fixture-flag disables validation.';
const texts={[sourcePaths[0]]:quote+'\n',[sourcePaths[1]]:'The --fixture-flag is documented here.\n'};
const githubPath='/repos/'+repository,sourceRef=p=>'https://github.com/'+repository+'/blob/'+revision+'/'+p;
const blob=p=>crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob '+Buffer.byteLength(texts[p])+'\0'),Buffer.from(texts[p])])).digest('hex');
const original='Inspect https://github.com/example/project/blob/v1.2.3/README.md and https://github.com/example/project/blob/v1.2.3/GUIDE.md and independently verify the exact --fixture-flag literal in edition v1.2.3.';
function tools(toolArgs){return{tool_requests:toolArgs.map(([tool,args])=>({tool,arguments:args,reason:'Check this exact admitted original and edition.'}))};}
function observed(text){const tail=text.split('\n\nRUNTIME_TOOL_OBSERVATIONS_DATA_ONLY=')[1];return tail?JSON.parse(tail.split(/\n\nRUNTIME_[A-Z_]+=/)[0]):null;}
for(const mode of ["both-negative","one-support"])test('Qwen exact two direct Git original literal checks; '+mode,{timeout:30000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-qwen-git-multi-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime');
 fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,'a.js'),'module.exports=42;\n');fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,'durable')}),policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let ids=[],researchCalls=0,reviewCalls=0,wrongReview=0;const answer=mode==="one-support"?quote:missing;
 const errors=[],githubGets=[],realFetch=globalThis.fetch;let base;
 const server=http.createServer(async(req,res)=>{try{
  const model=PERSONAL_MODEL_IDS.qwen38;let output;
  if(req.method==='GET'&&req.url.startsWith(githubPath)){
   githubGets.push(req.url);assert.equal(req.headers.authorization,undefined);
   if(req.url===githubPath)output={private:false,visibility:'public',full_name:repository};
   else if(req.url===githubPath+'/commits/'+version)output={sha:revision};
   else{const p=sourcePaths.find(p=>req.url===githubPath+'/contents/'+p+'?ref='+revision);assert.ok(p,req.url);output={type:'file',path:p,encoding:'base64',content:Buffer.from(texts[p]).toString('base64'),size:Buffer.byteLength(texts[p]),sha:blob(p)};}
  }else if(req.url==='/v1/models')output={object:'list',data:[{object:'model',id:model}]};
  else{
   assert.equal(req.url,'/v1/chat/completions');let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);assert.equal(body.model,model);
   const system=body.messages[0].content,text=body.messages.at(-1).content,p=JSON.parse(text.split(/\n\nRUNTIME_[A-Z_]+=/)[0]),review=system.includes('Local Reviewer'),history=observed(text);
   let content;
   if(!review){
    researchCalls++;assert.ok(p.assigned_task,'unexpected existing recovery input '+JSON.stringify({keys:Object.keys(p),system:system.slice(0,350)}));assert.equal(p.assigned_task.task_id,'research');
    if(researchCalls===1)content=tools(sourcePaths.map(path=>['authority.github.read',{repository,ref:version,path}]));
    else {
     const pages=history.evidence_window.items.filter(i=>i.evidence_kind==='TOOL_RESULT:authority.github.read');
     assert.equal(pages.length,2,JSON.stringify(pages));
     ids=sourcePaths.map(p=>{const row=pages.find(i=>i.excerpt===texts[p]);assert.ok(row);assert.equal(row.range.blob_sha,blob(p));assert.equal(row.range.content_sha256,sha(texts[p]));return row.parent_evidence_id;});
     if(researchCalls===2)content=tools(sourcePaths.map(p=>['source.verify',{evidence_id:ids[sourcePaths.indexOf(p)],expected_source_ref:sourceRef(p),expected_version:version,required_quote:answer}]));
     else{
      if(researchCalls===4){assert.equal(mode,"both-negative");assert.match(system,/RESEARCH_BOUND_QUOTE_UNVERIFIED/);}
      content={research_status:mode==='both-negative'&&researchCalls>=4?'INSUFFICIENT_EVIDENCE':'SUPPORTED',answer:mode==='both-negative'&&researchCalls>=4?'UNKNOWN':answer,evidence_refs:ids,rejected_source_refs:[],contradictions:[],bound_version:version};
     }
    }
   }else{
    reviewCalls++;assert.equal(p.assigned_task.task_id,'review');if(mode==="both-negative"&&p.dependencies[0].answer!=="UNKNOWN")wrongReview++;
    assert.ok(ids.every(id=>p.tool_evidence.some(r=>r.evidence_id===id||r.parent_evidence_id===id)));
    const anchors=p.evidence.filter(r=>['research_original_requirement','research_deliverable_model_output'].includes(r.payload?.kind)).map(r=>r.evidence_id);
    if(reviewCalls===1)content=tools(sourcePaths.map((p,i)=>['source.verify',{evidence_id:ids[i],expected_source_ref:sourceRef(p),expected_version:version,required_quote:answer}]));
    else{
     const admitted=p.dependencies[0].research_status==="SUPPORTED";
     content={verdict:admitted?'PASS':'INSUFFICIENT_EVIDENCE',decision:admitted?'DONE':'INSUFFICIENT_EVIDENCE',claims:[{type:admitted?'INFERENCE':'UNKNOWN',statement:'ACCEPTANCE source: both exact Git originals considered, literal support remains bounded.',evidence_refs:[...anchors,...ids]}]};
    }
   }
   output={model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}],usage:{prompt_tokens:220,completion_tokens:60,total_tokens:280}};
   res.setHeader('X-AI-Core-Local-Token-Budget',JSON.stringify({context_tokens:32768,effective_max_tokens:body.max_tokens}));
  }
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(output));
 }catch(e){errors.push(e);res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:e.message}));}});
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port;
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
  const result=st?.read_only_research;
  if(errors.length||!result?.research){
   // Keep the precise failed stage observable before the fixture deletes its
   // isolated authority. Only finite non-secret classifications, never source
   // text, prompts, tool payloads or arbitrary provider error messages.
   const code=v=>typeof v==='string'&&/^[A-Z][A-Z0-9_]{0,119}$/.test(v)?v:null;
   const cursor=st?.durable?.workflow_cursor;
   console.log("QWEN_MULTI_DIRECT_FAILURE",JSON.stringify({mode,researchCalls,reviewCalls,githubGets:githubGets.length,fixtureErrors:errors.length,
    job:code(st?.durable?.job_status),step:code(cursor?.step_id),phase:code(cursor?.step_phase),error:code(st?.durable?.last_execution_error),
    failure:code(st?.durable?.last_execution_failure?.code),active:st?.durable?.active_in_process===true,result_present:Boolean(result),research_present:Boolean(result?.research)}));
  }
  assert.deepEqual(errors,[]);assert.ok(result?.research,"QWEN_MULTI_DIRECT_RESEARCH_MISSING");
  console.log("QWEN_MULTI_DIRECT_GIT",JSON.stringify({mode,researchCalls,reviewCalls,wrongReview,githubGets:githubGets.length,answer:result.research.answer,status:st.durable.job_status,complete:result.requested_result_complete,evidence_gap:result.evidence_gap}));
  assert.equal(researchCalls,mode==='both-negative'?5:3);assert.equal(reviewCalls,mode==='both-negative'?0:2);assert.equal(wrongReview,0);
  assert.equal(result.research.research_status,mode==="both-negative"?"INSUFFICIENT_EVIDENCE":"SUPPORTED");
  assert.equal(result.requested_result_complete,mode!=="both-negative");assert.equal(st.durable.job_status,mode==="both-negative"?"BLOCKED":"DONE");
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs,stages=Object.entries(refs).filter(([k])=>k.startsWith('graph_task_')).map(([,r])=>authority.readDurableRecord(r).payload);
  const receipts=stages.flatMap(x=>x.observation.tool_evidence).map(r=>({schema:'debugai.tool-result/v1',status:'OK',...r}));
  for(const [i,id] of ids.entries()){
   const original=receipts.find(r=>r.evidence_id===id);assert.equal(original.data.blob_sha,blob(sourcePaths[i]));assert.equal(original.data.content_sha256,sha(texts[sourcePaths[i]]));
   const own=receipts.filter(r=>r.tool==='source.verify'&&r.data.evidence_id===id&&r.data.request_binding.actor_role==="researcher");
   const other=receipts.filter(r=>r.tool==='source.verify'&&r.data.evidence_id===id&&r.data.request_binding.actor_role==="local_reviewer");
   assert.ok(own.some(v=>verifiedPublicSourceReceipt(original,v)));if(mode==='both-negative')assert.equal(other.length,0);else{assert.ok(other.length);assert.notEqual(own[0].data.request_binding.task_context_sha256,other[0].data.request_binding.task_context_sha256);}
   if(mode==="both-negative")assert.ok(own.some(r=>r.data.required_quote_status==="FAIL"));
  }
  assert.equal(githubGets.length,6);const before=[githubGets.length,researchCalls,reviewCalls];assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);await workflow.recoverStartup({awaitCompletion:true});assert.deepEqual([githubGets.length,researchCalls,reviewCalls],before);assert.equal(fs.readFileSync(path.join(repo,'a.js'),'utf8'),'module.exports=42;\n');
 }finally{globalThis.fetch=realFetch;if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}lock.close();fs.rmSync(root,{recursive:true,force:true});}
});

test("multi-direct negative guard requires same verified researcher context, exact edition and every cited original checked",()=>{
 const {makeToolResult}=require("../control/read-only-tool-runtime-base"),{verifySourceBoundary,researchPublicQuoteUnverified}=require("../control/source-verifier");
 const fixture=(p,v=version)=>makeToolResult("authority.github.read",{retrieval_status:"VERIFIED_BLOB",source_ref:sourceRef(p),version:v,revision,excerpt:texts[p],offset_chars:0,next_offset_chars:null,source_length_chars:texts[p].length});
 const check=(r,literal,context="1".repeat(64),actor="researcher")=>makeToolResult("source.verify",verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,verificationActor:actor,verificationTaskContextDigest:context,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote:literal}}));
 const a=fixture(sourcePaths[0]),b=fixture(sourcePaths[1]),ap=check(a,a.data.excerpt),bp=check(b,b.data.excerpt),an=check(a,missing),bn=check(b,missing);
 const out={research_status:"SUPPORTED",answer:missing,bound_version:version,evidence_refs:[a.evidence_id,b.evidence_id]};
 assert.equal(researchPublicQuoteUnverified(out,[a,b,ap,bp,an,bn]),true);
 assert.equal(researchPublicQuoteUnverified(out,[a,b,ap,bp,an]),false);
 assert.equal(researchPublicQuoteUnverified(out,[a,b,ap,check(b,b.data.excerpt,"2".repeat(64)),an,check(b,missing,"2".repeat(64))]),false);
 assert.equal(researchPublicQuoteUnverified(out,[a,b,ap,bp,an,check(b,missing,"1".repeat(64),"local_reviewer")]),false);
 const v2=fixture(sourcePaths[1],"v2.0.0");
 assert.equal(researchPublicQuoteUnverified({...out,evidence_refs:[a.evidence_id,v2.evidence_id]},[a,v2,ap,an,check(v2,v2.data.excerpt),check(v2,missing)]),false);
 assert.equal(researchPublicQuoteUnverified({...out,evidence_refs:[...out.evidence_refs,"UNRELATED_ADMITTED_ID"]},[a,b,ap,bp,an,bn]),false);
 assert.equal(researchPublicQuoteUnverified({...out,answer:quote},[a,b,ap,bp,check(a,quote),check(b,quote)]),false);
});
