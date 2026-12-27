import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

test('real stdio retrieves bounded, hash-linked authorized retained inspection without losing bytes or errors', { timeout: 20000 }, async()=>{
  const run_id='run_exact';
  let generation=26,reads=0,other=0;
  const analysis={type:'analysis',payload:{original_task:'Original exact requirement: preserve UTF-8 情報 😀',result:'a'.repeat(254)+'😀'+('検証結果😀\n\"'.repeat(5000)),unknowns:['No semantic acceptance']},run_id};
  const snapshot=()=>({schema:'debugai.run-inspection/v1',run:{run_id,state:'BLOCKED'},durable:{job_status:'BLOCKED',active_in_process:false,generation},artifacts:{analysis,execution_failure:{type:'execution_failure',payload:{code:'ORIGINAL_ERROR',generation}}}});
  const server=http.createServer((req,res)=>{
    if(req.method==='GET'&&req.url==='/v1/inspect/'+run_id){reads++;res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(snapshot()));return;}
    other++;
    res.writeHead(403,{'content-type':'application/json'});res.end(JSON.stringify({error:'INSPECT_FORBIDDEN'}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lord-mcp-inspection-'));
  const client=new Client({name:'inspection-page-test',version:'1.0.0'});
  const transport=new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),
    env:{...Object.fromEntries(Object.entries(process.env).filter(([,v])=>typeof v==='string')),DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:path.join(temp,'session.json')}});
  const call=async args=>{const r=await client.callTool({name:'debugai_inspect',arguments:args});return {raw:r,text:r.content[0].text,body:JSON.parse(r.content[0].text)};};
  try{
    await client.connect(transport);
    const full=await call({run_id});assert.deepEqual(full.body.result,snapshot());assert.equal(full.raw.isError,undefined);
    const first=await call({run_id,page:{artifact:'analysis',max_chars:256}});
    assert.equal(first.body.result.schema,'debugai.mcp-inspection-page/v1');assert.equal(first.body.result.job_status,'BLOCKED');
    assert.deepEqual(first.body.result.available_artifacts,['analysis','execution_failure']);
    const target=JSON.stringify(analysis);const expected=createHash('sha256').update(target).digest('hex');
    let r=first.body.result, combined=r.json_fragment,pages=1;
    assert.equal(r.snapshot_sha256,expected);
    while(r.next_offset_chars!==null){
      const page=await call({run_id,page:{artifact:'analysis',offset_chars:r.next_offset_chars,expected_sha256:expected,max_chars:8192}});
      r=page.body.result;assert.equal(r.snapshot_sha256,expected);assert.ok(r.json_fragment.length<=8192);combined+=r.json_fragment;pages++;
    }
    assert.equal(combined,target);assert.deepEqual(JSON.parse(combined),analysis);assert.equal(r.page_complete,true);
    const emoji=target.indexOf('😀',512);assert.ok(emoji>255);
    const edge=await call({run_id,page:{artifact:'analysis',offset_chars:emoji-255,expected_sha256:expected,max_chars:256}});
    assert.equal(edge.body.result.next_offset_chars,emoji);assert.equal(edge.body.result.json_fragment.length,255);
    const split=await call({run_id,page:{artifact:'analysis',offset_chars:emoji+1,expected_sha256:expected}});
    assert.equal(split.raw.isError,true);assert.equal(split.body.error,'MCP_INSPECTION_OFFSET_INVALID');
    const original=await call({run_id,page:{max_chars:256}});generation++;
    const stale=await call({run_id,page:{offset_chars:original.body.result.next_offset_chars,expected_sha256:original.body.result.snapshot_sha256}});
    assert.equal(stale.raw.isError,true);assert.equal(stale.body.error,'MCP_INSPECTION_SNAPSHOT_CHANGED');
    const fail=await call({run_id,page:{artifact:'execution_failure'}});
    assert.match(fail.body.result.json_fragment,/ORIGINAL_ERROR/);
    const missing=await call({run_id,page:{artifact:'not_observed'}});assert.equal(missing.raw.isError,true);assert.equal(missing.body.error,'MCP_INSPECTION_ARTIFACT_NOT_OBSERVED');
    const count=reads;const malformed=await client.callTool({name:'debugai_inspect',arguments:{run_id,page:{offset_chars:1}}});
    assert.equal(malformed.isError,true);assert.equal(reads,count);
    const denied=await call({run_id:'run_other',page:{max_chars:256}});
    assert.equal(denied.raw.isError,true);assert.equal(denied.body.error,'INSPECT_FORBIDDEN');assert.equal(other,1);
    assert.ok(Buffer.byteLength(first.text)<Buffer.byteLength(full.text)/8);
    console.log('MCP_INSPECT_CONTEXT_BYTES',JSON.stringify({legacy_full:Buffer.byteLength(full.text),first_page:Buffer.byteLength(first.text),artifact_pages:pages,exact_reassembly:true,stale_rejected:true,authorized_reads:reads,model_requests:0}));
  }finally{await client.close().catch(()=>{});await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{recursive:true,force:true});}
});

test('actual stdio compact polling preserves original input, status and terminal invariants without extra calls', {timeout:20000}, async()=>{
  const run_id='run_poll',request_id='11111111-1111-4111-8111-111111111111';
  const request='Original user requirement, exact scope and test oracle 情報 😀';
  const repo='/workspace/debug-ai';
  const bulk='原要求と実証資料😀'.repeat(3000);
  const graph={schema:'debugai.development-graph/v1',run_id,state:'CANDIDATE_TESTS_AND_REVIEW_OBSERVED',evidence_gap:false,pending_reconciliation:false,mission_complete:false,patch_applied:false,
    candidate:{candidate_id:'patch_123',candidate_hash:'a'.repeat(64),files:['src/value.js'],patch_applied:false},
    graph_results:[{task_id:'candidate',status:'RESULT',result:{description:bulk}},{task_id:'verify',status:'RESULT',result:{verdict:'PASS',description:bulk}}],
    result_evidence:[{payload:{kind:'source',text:bulk}}],acceptance_review:{complete:true}};
  const current=(job='RUNNING')=>({schema:'debugai.run-status/v1',run_id,state:job==='DONE'?'CONTEXT_READY':'VERIFYING',project_id:'project',project_dir:repo,created_at:1,updated_at:2,
    durable:{generation:27,execution_epoch:1,job_status:job,active_in_process:job!=='DONE',last_execution_error:null,last_execution_failure:null,workflow_cursor:{step_id:'CODE_SCOUT',step_phase:'RUNNING'},role_invocations:[],role_executions:{}},
    development_graph:job==='DONE'?graph:null,chat_execution:{execution_stage:'DEVELOPMENT_GRAPH',execution_profile:'PERSONAL_DEVELOPMENT',input_digest:'b'.repeat(64),selected_roles:['patch_engineer'],admitted_work_graph:[{task_id:'candidate',task:bulk}],admitted_acceptance_catalog:[{acceptance_id:'a',requirement:bulk}],admitted_delivery_intent:{mode:'CANDIDATE_ONLY',acceptance_id:'a'}}});
  const pending=()=>({schema:'debugai.personal-development/v1',request_id,run_id,state:'VERIFYING',run_status:current(),execution_profile:'PERSONAL_DEVELOPMENT',complete:false});
  const success=()=>({...pending(),state:'CANDIDATE_TESTS_AND_REVIEW_OBSERVED',run_status:current('DONE'),complete:false,requested_result_complete:true,execution_finished:true,followup_required:false,
    candidate_delivery:{status:'VERIFIED_CANDIDATE_AVAILABLE',candidate_id:graph.candidate.candidate_id,candidate_hash:graph.candidate.candidate_hash,files:graph.candidate.files,candidate_evidence:{evidence_id:'E1',payload:{kind:'isolated_candidate_change'}},patch_applied:false,apply_authority:'NONE'}});
  let status=current(),receipt=pending(),httpError=false;const requests=[];
  const server=http.createServer(async(req,res)=>{
    const body=req.method==='POST'?JSON.parse(await Array.fromAsync(req).then(chunks=>Buffer.concat(chunks).toString())):null;
    requests.push({method:req.method,url:req.url,body});
    res.writeHead(httpError?409:200,{'content-type':'application/json'});
    res.end(JSON.stringify(httpError?{error:'PERSONAL_DEVELOPMENT_REQUEST_CONFLICT'}:req.url.startsWith('/v1/develop/')?receipt:status));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lord-mcp-compact-'));
  const client=new Client({name:'compact-poll-test',version:'1.0.0'});
  const transport=new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),
    env:{...Object.fromEntries(Object.entries(process.env).filter(([,v])=>typeof v==='string')),DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:path.join(temp,'session.json')}});
  const call=async(name,args)=>{const r=await client.callTool({name,arguments:args});return {raw:r,text:r.content[0].text,body:JSON.parse(r.content[0].text)};};
  const compactResult=x=>{assert.equal(x.body.result.compact_view.schema,'debugai.mcp-compact-poll/v1');return x.body.result;};
  try{
    await client.connect(transport);
    const full=await call('debugai_status',{run_id});
    assert.deepEqual(full.body.result,status);
    const c=compactResult(await call('debugai_status',{run_id,compact:true}));
    assert.deepEqual(c.durable,status.durable);assert.equal(c.state,status.state);
    assert.deepEqual(c.chat_execution.admitted_delivery_intent,status.chat_execution.admitted_delivery_intent);
    assert.deepEqual(c.compact_view.omitted_paths,['chat_execution.admitted_work_graph','chat_execution.admitted_acceptance_catalog']);
    assert.deepEqual(c.compact_view.detail_read.arguments,{run_id,page:{max_chars:4096}});
    assert.equal(requests.length,2);assert.deepEqual(requests[0],requests[1]);
    const rf=await call('debugai_develop',{operation:'start',request_id,repo,request,role:'patch_engineer'});
    const rc=await call('debugai_develop',{operation:'start',request_id,repo,request,role:'patch_engineer',compact:true});
    const p=compactResult(rc);
    assert.equal(p.complete,false);assert.equal(p.request_id,request_id);assert.equal(p.run_id,run_id);
    const originalBody={request_id,repo,request,role:'patch_engineer'};
    assert.deepEqual(requests[2],{method:'POST',url:'/v1/develop/start',body:originalBody});
    assert.deepEqual(requests[3],requests[2]);assert.deepEqual(rf.body.result,receipt);
    assert.ok(Buffer.byteLength(rc.text)<Buffer.byteLength(rf.text)/8);
    status=current('DONE');receipt=success();
    const final=compactResult(await call('debugai_develop',{operation:'lookup',request_id,repo,request,role:'patch_engineer',compact:true}));
    assert.deepEqual(requests.at(-1),{method:'POST',url:'/v1/develop/lookup',body:originalBody});
    for(const field of ['state','complete','requested_result_complete','execution_finished','followup_required','candidate_delivery'])assert.deepEqual(final[field],receipt[field]);
    assert.deepEqual(final.run_status.development_graph.candidate,graph.candidate);
    assert.deepEqual(final.compact_view.graph_task_statuses.development_graph,[{task_id:'candidate',status:'RESULT'},{task_id:'verify',status:'RESULT'}]);
    assert.equal(final.run_status.development_graph.mission_complete,false);assert.equal(final.run_status.development_graph.patch_applied,false);
    const n=requests.length,wait=compactResult(await call('debugai_wait',{run_id,compact:true,interval_ms:10,timeout_ms:1000}));
    assert.equal(wait.durable.job_status,'DONE');assert.equal(wait.state,'CONTEXT_READY');assert.equal(requests.length,n+1);
    assert.deepEqual(requests.at(-1),{method:'GET',url:'/v1/status/'+run_id,body:null});
    status={...current("QUEUED"),durable:{...current("QUEUED").durable,active_in_process:false}};
    const queued=compactResult(await call("debugai_status",{run_id,compact:true}));
    assert.equal(queued.durable.job_status,"QUEUED");assert.equal(queued.durable.active_in_process,false);
    // Exact raw fallback for error/unknown, blocked, explicit follow-up and plan-only.
    for(const variant of [
      {...current(),state:'FUTURE_UNKNOWN_STATE'},
      {...current(),durable:{...current().durable,last_execution_error:'ORIGINAL_FAILURE'}},
      {...current(),durable:{...current().durable,active_in_process:false}}, // actual persisted RUNNING after native-owner crash
      {...current('DONE'),development_graph:{...graph,graph_results:[{status:'RESULT',result:{verdict:'FAIL'}}]}},
      {...current('DONE'),development_graph:{...graph,evidence_gap:true}},
      {...current('DONE'),development_graph:{...graph,evidence_gap:false,graph_reasoning_followup_required:[{task_id:'candidate',acceptance_id:'A1',phase:'revision',reason:'AUXILIARY_REVISION_UNASSESSED'}]}},
      {...current('DONE'),development_graph:{...graph,evidence_gap:false,graph_reasoning_followup_required:null}},
      {...current('DONE'),development_graph:{...graph,graph_results:[{task_id:'candidate',status:'FUTURE_NEW_STATE'}]}},
      {...current('DONE'),durable:{...current('DONE').durable,job_status:'BLOCKED'}},
    ]){
      status=variant;const raw=await call('debugai_status',{run_id,compact:true});assert.deepEqual(raw.body.result,status);
    }
    for(const variant of [
      {schema:'debugai.personal-development/v1',request_id,run_id:null,state:'PLAN_ONLY',complete:false,plan:bulk,development:{state:'PLAN_ONLY'}},
      {...success(),state:'FUTURE_UNKNOWN_STATE'},
      {...success(),requested_result_complete:false,followup_required:true},
      {...success(),error_code:'ORIGINAL_FAILURE'},
    ]){
      receipt=variant;const raw=await call('debugai_develop',{operation:'lookup',request_id,repo,request,role:'patch_engineer',compact:true});assert.deepEqual(raw.body.result,receipt);
    }
    // Canonical claim type UNKNOWN is uncertainty even when the Run is DONE
    // and the outer record has no "unknowns", "error", or failed state.
    const unknownResearch={...current('DONE'),development_graph:null,read_only_research:{
      schema:'debugai.read-only-research/v1',run_id,state:'READ_ONLY_RESEARCH_RESULT',
      evidence_gap:false,pending_reconciliation:false,mission_complete:false,patch_applied:false,
      scouts:[{claims:[{type:'UNKNOWN',statement:'Original dynamic call binding remains unobserved.'}]}]}};
    status=unknownResearch;let unknownCount=requests.length;
    const unknownStatus=await call('debugai_status',{run_id,compact:true});
    assert.deepEqual(unknownStatus.body.result,unknownResearch);assert.equal(requests.length,unknownCount+1);
    unknownCount=requests.length;
    const unknownWait=await call('debugai_wait',{run_id,compact:true,interval_ms:10,timeout_ms:1000});
    assert.deepEqual(unknownWait.body.result,unknownResearch);assert.equal(requests.length,unknownCount+1);
    receipt={...pending(),state:'READ_ONLY_RESULT_REVIEWED',run_status:unknownResearch,
      requested_result_complete:true,execution_finished:true,followup_required:false};
    unknownCount=requests.length;
    const unknownDevelop=await call('debugai_develop',{operation:'lookup',request_id,repo,request,role:'patch_engineer',compact:true});
    assert.deepEqual(unknownDevelop.body.result,receipt);assert.equal(requests.length,unknownCount+1);
    assert.deepEqual(requests.at(-1),{method:'POST',url:'/v1/develop/lookup',body:originalBody});
    const conflictCount=requests.length;httpError=true;
    const bad=await call('debugai_develop',{operation:'lookup',request_id,repo,request,role:'patch_engineer',compact:true});
    assert.equal(bad.raw.isError,true);assert.equal(bad.body.error,'PERSONAL_DEVELOPMENT_REQUEST_CONFLICT');
    assert.equal(requests.length,conflictCount+1);
    console.log('MCP_COMPACT_POLL_CONTEXT_BYTES',JSON.stringify({legacy_full:Buffer.byteLength(rf.text),compact:Buffer.byteLength(rc.text),same_request:true,extra_http_calls:0,blocked_unknown_plan_error_raw:true,model_requests:0}));
  }finally{await client.close().catch(()=>{});await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{recursive:true,force:true});}
});
