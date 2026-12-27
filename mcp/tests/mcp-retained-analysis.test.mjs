import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import crypto from 'node:crypto';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
const require=createRequire(import.meta.url);
const {RunAuthority}=require('../../server/run-authority');
const {RepoPolicy}=require('../../server/repo-policy');
const {createWorkflow}=require('../../server/workflow');
const {createServer}=require('../../server/http');
const {DurableWriterLock}=require('../../orchestrator/durable-writer-lock');
const {DurableFileIO}=require('../../orchestrator/durable-file-io');
const {RuntimeEvidenceStore}=require('../../server/runtime-evidence');
const {contentHash}=require('../../orchestrator/durable-contracts');
const {makeDurableAnalysisInput}=require('../../server/control/durable-workflow-input');
const {makeDurableWorkflowStage}=require('../../server/control/durable-workflow-stage');

test('existing accepted durable final analysis remains accessible in MCP after runtime evidence retention',{timeout:20000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-retained-analysis-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime');
 fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,'a.js'),'module.exports=42;\n');fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,'durable')}),policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(runtimeRoot);
 const calls=[];
 const aiCore={call:async(role)=>{calls.push(role);if(role==='researcher')return {content:JSON.stringify({research_status:'INSUFFICIENT_EVIDENCE',answer:'fixture insufficiency',evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:'test/v1'})};if(role==='diagnoser')return {content:JSON.stringify({diagnoses:[{hypothesis:'original fixture analysis',status:'unknown'}],public_statement:'fixture diagnosis token=do_not_leak'})};return {content:JSON.stringify({authority:'HINT_ONLY'})};}};
 const workflow=createWorkflow({authority,repoPolicy:policy,aiCore,runtimeEvidence,externalReview:{hypothesis:async()=>({provider:'fixture',json:{verdict:'PASS'}})}});
 const server=createServer({workflow}),client=new Client({name:'retained-analysis-test',version:'1.0.0'});
 try{
  const accepted=await workflow.startAnalysis({repo,rawRequest:'Review the existing module',failure:{message:'fixture failure'}},{chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:'QWEN_ONLY'});
  const run_id=accepted.run_id;
  for(let i=0;i<500;i++){const s=workflow.status(run_id);if(s.durable.job_status==='DONE'&&!s.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
  const before=authority.loadDurable(run_id),ref=before.manifest.workflow_input_refs.chat_final_analysis,final=authority.readDurableRecord(ref);
  assert.equal(before.state.job_status,'DONE');assert.equal(final.payload.analysis.run_id,run_id);assert.equal(final.payload.analysis.state,'HYPOTHESIS_APPROVED');
  const initial=workflow.inspect(run_id).artifacts.analysis;assert.ok(initial);assert.equal(contentHash(initial.payload),contentHash(final.payload.analysis));
  const measured=calls.slice();
  // Existing actual rotation removes runtime logs, not the durable owner stage.
  new RuntimeEvidenceStore(runtimeRoot,{retentionMs:0}).rotate(Date.now()+1000);
  assert.equal(runtimeEvidence.list(run_id,{types:['analysis']}).length,0);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  await client.connect(new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),env:{DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:path.join(root,'cli.json')}}));
  const call=async(name,args)=>await client.callTool({name,arguments:args});
  const inspect=await call('debugai_inspect',{run_id});assert.notEqual(inspect.isError,true,inspect.content[0].text);
  const artifact=JSON.parse(inspect.content[0].text).result.artifacts.analysis;
  assert.ok(artifact,'original immutable final analysis missing after ordinary retention');
  assert.equal(artifact.schema,'debugai.retained-analysis-view/v1');assert.equal(artifact.run_id,run_id);assert.equal(artifact.id,final.workflow_data_id);assert.equal(artifact.provenance.stage_payload_digest,final.payload_digest);assert.equal(artifact.provenance.repository_revision,final.payload.repository_revision);
  assert.equal(contentHash(artifact.payload),contentHash(final.payload.analysis));assert.doesNotMatch(JSON.stringify(artifact),/do_not_leak/);
  const p=await call('debugai_inspect',{run_id,page:{artifact:'analysis',max_chars:256}});assert.notEqual(p.isError,true,p.content[0].text);
  const first=JSON.parse(p.content[0].text).result,parts=[first.json_fragment];let offset=first.next_offset_chars;
  while(offset!==null){const next=await call('debugai_inspect',{run_id,page:{artifact:'analysis',max_chars:256,offset_chars:offset,expected_sha256:first.snapshot_sha256}});assert.notEqual(next.isError,true,next.content[0].text);const piece=JSON.parse(next.content[0].text).result;parts.push(piece.json_fragment);offset=piece.next_offset_chars;}
  assert.deepEqual(JSON.parse(parts.join('')),artifact);
  // A newer volatile observation may be stale relative to the sealed owner.
  runtimeEvidence.write(run_id,'analysis',{run_id,state:'HYPOTHESIS_NOT_REVIEWABLE',fixture:'stale prior observation'});
  const stale=await call('debugai_inspect',{run_id});assert.deepEqual(JSON.parse(stale.content[0].text).result.artifacts.analysis,artifact);
  assert.deepEqual(createWorkflow({authority,repoPolicy:policy,aiCore}).inspect(run_id).artifacts.analysis,artifact);

  // Inspection is not authority: existing Run deliberately has no admitted patch role.
  const denied=await call('debugai_patch_candidate',{run_id,purpose:'change original source',paths:['a.js']});assert.equal(denied.isError,true);assert.equal(JSON.parse(denied.content[0].text).error,'CHAT_PATCH_ROLE_NOT_ADMITTED');
  assert.deepEqual(calls,measured);assert.deepEqual(authority.loadDurable(run_id),before);assert.equal(fs.readFileSync(path.join(repo,'a.js'),'utf8'),'module.exports=42;\n');assert.equal(authority.listRunIds().length,1);
  // Negative fixture states: exact original stage but unsettled; sealed
  // foreign analysis payload; mismatched source pin. None qualifies as current
  // settled retained output, no new runtime evidence or dispatch.
  for(const scenario of ['unsettled','foreign','revision']){
   const negative=authority.start({rawRequest:'negative fixture '+scenario,repo}),id=negative.run_id;
   const input=makeDurableAnalysisInput({runId:id,rawRequest:'negative fixture '+scenario,chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()}});
   await authority.initializeDurable(negative,{initialAnalysisInput:input});
   const bad=makeDurableWorkflowStage({runId:id,key:'chat_final_analysis',payload:{input_digest:input.record.payload_digest,repository_revision:scenario==='revision'?'tree_'+'f'.repeat(64):final.payload.repository_revision,analysis:{...final.payload.analysis,run_id:scenario==='foreign'?run_id:id}}});
   const job=scenario==='unsettled'?'RUNNING':'DONE';
   await authority.commitDurable({runId:id,manifestPatch:{job:{status:job},workflow_input_refs:{chat_final_analysis:bad.path},workflow_cursor:{step_id:'FINAL_ANALYSIS',step_phase:'DONE',step_input_ref:input.path,step_result_ref:bad.path,active_role_execution_id:null}},runStatePatch:{job_status:job},immutableRecords:[{path:bad.path,record:bad.record}]});
   const snapshot=authority.loadDurable(id),negativeReply=await call('debugai_inspect',{run_id:id});assert.notEqual(negativeReply.isError,true,negativeReply.content[0].text);assert.equal(JSON.parse(negativeReply.content[0].text).result.artifacts.analysis,undefined,scenario);assert.deepEqual(authority.loadDurable(id),snapshot);
  }
  assert.deepEqual(calls,measured);
  console.log('RETAINED_ANALYSIS',JSON.stringify({run_id,record_id:artifact.id,payload_digest:artifact.provenance.stage_payload_digest,model_calls_delta:calls.length-measured.length}));
 }finally{await client.close().catch(()=>{});if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}lock.close();fs.rmSync(root,{recursive:true,force:true});}
});
