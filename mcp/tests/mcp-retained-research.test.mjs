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
const {makeDurableWorkflowStage}=require('../../server/control/durable-workflow-stage');
const {makeDurableAnalysisInput}=require('../../server/control/durable-workflow-input');

test('settled direct Qwen research result has its own retained MCP inspection pages',{timeout:20000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-retained-research-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime');
 fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,'a.js'),'module.exports=42;\n');fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,'durable')}),policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(runtimeRoot);
 const calls=[],roles=['researcher','local_reviewer'];
 const aiCore={active_role_profile:'PERSONAL_DEVELOPMENT',planning_model:'deepseek4b',local_role_route_binding:'a'.repeat(64),commandModelStatus:()=>({configured_models:['deepseek4b','qwen38','mimo9b','dasd4b']}),call:async()=>assert.fail('legacy route'),callRoleModel:async(role,model)=>{
   calls.push(role);assert.equal(model,'qwen38');
   if(role==='researcher')return{content:JSON.stringify({research_status:'INSUFFICIENT_EVIDENCE',answer:'Prior source evidence remains insufficient',evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:'test/v1'})};
   assert.equal(role,'local_reviewer');return{content:JSON.stringify({verdict:'INSUFFICIENT_EVIDENCE',decision:'INSUFFICIENT_EVIDENCE',claims:[]})};
 }};
 const workflow=createWorkflow({authority,repoPolicy:policy,aiCore,runtimeEvidence});
 const server=createServer({workflow}),client=new Client({name:'retained-research-test',version:'1.0.0'});
 try{
  const plan={disposition:'PLAN',expected_decision:'Read source',action_plan:['Research','Review'],model_selection:{roles,policy:'read only'},tool_selection:'source.read',correction:'none',verification:'evidence',completion_criteria:'source facts',evidence_refs:[],unknowns:[]};
  const input={repo,rawRequest:'Read a.js and independently review; no changes.',executionProfile:'PERSONAL_DEVELOPMENT'};
  const opts={chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:'QWEN_ONLY',researchRoles:roles,commandPlan:{case_id:'chat_dev_0123456789abcdef',planning_deadline_at:null,candidate:plan}};
  const {run_id}=await workflow.startAnalysis(input,opts);
  for(let i=0;i<400;i++){const s=workflow.status(run_id);if(s.durable.job_status==='DONE'&&!s.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
  const before=authority.loadDurable(run_id),ref=before.manifest.workflow_input_refs.read_only_research_result,final=authority.readDurableRecord(ref);
  assert.equal(before.state.job_status,'DONE');assert.equal(final.payload.run_id,run_id);assert.equal(final.payload.local_review.verdict,'INSUFFICIENT_EVIDENCE');assert.equal(final.payload.mission_complete,false);
  const measured=calls.slice();
  new RuntimeEvidenceStore(runtimeRoot,{retentionMs:0}).rotate(Date.now()+1000);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  await client.connect(new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),env:{DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:path.join(root,'cli.json')}}));
  const call=async(args)=>client.callTool({name:'debugai_inspect',arguments:args});
  const firstResponse=await call({run_id,page:{artifact:'read_only_research_result',max_chars:256}});
  assert.notEqual(firstResponse.isError,true,firstResponse.content[0].text);
  const first=JSON.parse(firstResponse.content[0].text).result,parts=[first.json_fragment];let offset=first.next_offset_chars;
  // Unrelated volatile observations change the whole inspection response,
  // but not the exact committed specialist result selected by artifact.
  runtimeEvidence.write(run_id,'workflow_progress',{step:'OTHER',phase:'RUNNING',fixture:true});
  while(offset!==null){
   const next=await call({run_id,page:{artifact:'read_only_research_result',max_chars:256,offset_chars:offset,expected_sha256:first.snapshot_sha256}});
   assert.notEqual(next.isError,true,next.content[0].text);const page=JSON.parse(next.content[0].text).result;parts.push(page.json_fragment);offset=page.next_offset_chars;
  }
  const wrongHash=await call({run_id,page:{artifact:'read_only_research_result',offset_chars:1,expected_sha256:'0'.repeat(64)}});
  assert.equal(wrongHash.isError,true);assert.match(wrongHash.content[0].text,/MCP_INSPECTION_SNAPSHOT_CHANGED/);
  const invalidOffset=await call({run_id,page:{artifact:'read_only_research_result',offset_chars:first.total_chars+1,expected_sha256:first.snapshot_sha256}});
  assert.equal(invalidOffset.isError,true);assert.match(invalidOffset.content[0].text,/MCP_INSPECTION_OFFSET_INVALID/);
  const overCap=await call({run_id,page:{artifact:'read_only_research_result',max_chars:8193}});
  assert.equal(overCap.isError,true);
  const artifact=JSON.parse(parts.join(''));
  assert.equal(artifact.schema,'debugai.retained-research-view/v1');assert.equal(artifact.run_id,run_id);assert.equal(artifact.id,final.workflow_data_id);
  assert.equal(artifact.provenance.stage_payload_digest,final.payload_digest);assert.equal(contentHash(artifact.payload),contentHash(final.payload));
  assert.deepEqual(artifact.payload,workflow.status(run_id).read_only_research);assert.equal(artifact.payload.mission_complete,false);
  assert.equal(artifact.payload.local_review.verdict,'INSUFFICIENT_EVIDENCE');
  assert.deepEqual(calls,measured);assert.deepEqual(authority.loadDurable(run_id),before);
  assert.equal(fs.readFileSync(path.join(repo,'a.js'),'utf8'),'module.exports=42;\n');
  // A malformed or foreign payload inside an apparently final stage,
  // or a final-looking stage not selected by the actual cursor, is not
  // delivered as a specialist result artifact. No model is dispatched.
  for(const scenario of ['foreign','malformed','cursor','context','unsettled','digest','missing']){
   const originalInput=authority.readDurableRecord(before.manifest.workflow_input_refs.analysis_input).payload;
   const negative=authority.start({rawRequest:input.rawRequest,repo}),id=negative.run_id;
   const sealedInput=makeDurableAnalysisInput({runId:id,rawRequest:originalInput.raw_request,executionProfile:originalInput.execution_profile,executionRouteBinding:originalInput.execution_route_binding,researchRoles:originalInput.research_roles,commandMode:originalInput.command_mode,commandPlan:originalInput.command_plan,chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()}});
   await authority.initializeDurable(negative,{initialAnalysisInput:sealedInput});
   const originalContext=authority.readDurableRecord(before.manifest.workflow_input_refs.research_context).payload;
   const context=makeDurableWorkflowStage({runId:id,key:'research_context',payload:{...originalContext,...(scenario==='context'?{repo_snapshot_id:'tree_'+'f'.repeat(64)}:{})}});
   const bad=makeDurableWorkflowStage({runId:id,key:'read_only_research_result',payload:{...final.payload,run_id:scenario==='foreign'?run_id:id,...(scenario==='malformed'?{schema:'debugai.other/v1'}:{})}});
   if(scenario==='digest')bad.record.payload_digest='f'.repeat(64);
   const job=scenario==='unsettled'?'RUNNING':'DONE';
   await authority.commitDurable({runId:id,manifestPatch:{job:{status:job},workflow_input_refs:{research_context:context.path,read_only_research_result:bad.path},workflow_cursor:{step_id:'FINAL_ANALYSIS',step_phase:'DONE',step_input_ref:null,step_result_ref:scenario==='cursor'?context.path:bad.path,active_role_execution_id:null}},runStatePatch:{job_status:job},immutableRecords:(scenario==='missing'?[context]:[context,bad]).map(x=>({path:x.path,record:x.record}))});
   const snapshot=authority.loadDurable(id),reply=await call({run_id:id,page:{artifact:'read_only_research_result'}});
   assert.equal(reply.isError,true,scenario);if(scenario==='digest')assert.match(JSON.parse(reply.content[0].text).error,/DURABLE_STAGE_DIGEST_MISMATCH/);
   else if(scenario==='missing')assert.match(JSON.parse(reply.content[0].text).error,/DURABLE_FILE_MISSING/);
   else assert.equal(JSON.parse(reply.content[0].text).error,'MCP_INSPECTION_ARTIFACT_NOT_OBSERVED',scenario);
   assert.deepEqual(authority.loadDurable(id),snapshot);
  }
  assert.deepEqual(calls,measured);
  console.log('RETAINED_RESEARCH',JSON.stringify({run_id,record_id:artifact.id,payload_digest:artifact.provenance.stage_payload_digest,model_calls_delta:calls.length-measured.length,mission_complete:artifact.payload.mission_complete}));
 }finally{await client.close().catch(()=>{});if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}lock.close();fs.rmSync(root,{recursive:true,force:true});}
});
