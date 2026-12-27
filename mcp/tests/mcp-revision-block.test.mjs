import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import test from 'node:test';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {execFile,execFileSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
const require=createRequire(import.meta.url);
const {RunAuthority}=require('../../server/run-authority');
const {RepoPolicy}=require('../../server/repo-policy');
const {createWorkflow}=require('../../server/workflow');
const {createServer}=require('../../server/http');
const {DurableWriterLock}=require('../../orchestrator/durable-writer-lock');
const {DurableFileIO}=require('../../orchestrator/durable-file-io');
const {repositorySnapshotId}=require('../../server/control/repository-snapshot');
const {execute}=require('../../bin/debugai.js');

test('actual protected resume carries exact revision block through HTTP and MCP without mutating the admitted Run',{timeout:15000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-revision-block-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime'),session=path.join(root,'session.json');
 fs.mkdirSync(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});fs.writeFileSync(path.join(repo,'source.js'),'module.exports=42;\n');
 const git=(...argv)=>execFileSync('git',['-C',repo,...argv],{stdio:'pipe'});git('init','-q');git('add','.');git('-c','user.email=fixture@example.invalid','-c','user.name=Fixture','commit','-qm','original');
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,'durable')}),policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let modelCalls=0;const workflow=createWorkflow({authority,repoPolicy:policy,aiCore:{call:async()=>{modelCalls++;throw Error('MODEL_MUST_NOT_DISPATCH');}}});
 const run=authority.start({rawRequest:'existing original task',repo,projectId:'fixture'});await authority.initializeDurable(run);
 const run_id=run.run_id,before=authority.loadDurable(run_id),expected=repositorySnapshotId(repo);assert.equal(before.manifest.snapshot_refs.repository_snapshot_id,expected);
 fs.writeFileSync(path.join(repo,'source.js'),'module.exports=43;\n');const current=repositorySnapshotId(repo);assert.notEqual(current,expected);
 const gate={schema:'debugai.repository-revision-gate/v1',status:'BLOCKED',reason:'REPOSITORY_REVISION_MISMATCH',expected_snapshot_id:expected,current_snapshot_id:current};
 const server=createServer({workflow});server.listen(0,'127.0.0.1');await once(server,'listening');
 const env={DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:session},client=new Client({name:'cursor-revision-block',version:'1.0.0'}),transport=new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),env});
 try{
  const post=await fetch(env.DEBUGAI_URL+'/v1/runs/resume',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({runId:run_id})});
  assert.equal(post.status,400);const error=await post.json();
  assert.equal(error.error,'DURABLE_REPOSITORY_REVISION_BLOCKED:REPOSITORY_REVISION_MISMATCH');assert.equal(error.code,'DURABLE_REPOSITORY_REVISION_BLOCKED');assert.equal(error.run_id,run_id);assert.deepEqual(error.repository_revision_gate,gate);
  await client.connect(transport);const reply=await client.callTool({name:'debugai_resume',arguments:{run_id}});
  assert.equal(reply.isError,true);const actual=JSON.parse(reply.content[0].text);assert.equal(actual.error,error.error);assert.equal(actual.run_id,run_id);assert.deepEqual(actual.repository_revision_gate,gate);
  const cli=await new Promise(resolve=>execFile(process.execPath,['bin/debugai.js','resume','--run-id',run_id],{cwd:process.cwd(),env:{...process.env,...env},encoding:'utf8',timeout:5000},(failure,stdout,stderr)=>resolve({exit:failure?.code??0,stdout,stderr})));
  assert.equal(cli.exit,1);const cliError=JSON.parse(cli.stdout);assert.equal(cliError.run_id,run_id);assert.deepEqual(cliError.repository_revision_gate,gate);assert.equal(cliError.status,400);
  assert.equal(fs.existsSync(session),false);assert.equal(modelCalls,0);assert.deepEqual(authority.loadDurable(run_id),before);assert.equal(fs.readFileSync(path.join(repo,'source.js'),'utf8'),'module.exports=43;\n');
  // No source path or other private response omitted from the admitted diagnostic.
  assert.doesNotMatch(JSON.stringify(actual),new RegExp(root.replace(/[.*+?^$\{\}()|[\]\\]/g,'\\$&')));
  const startup=await workflow.recoverStartup({awaitCompletion:true});
  assert.ok(startup.incompatible.some(x=>x.run_id===run_id&&x.error===error.error),JSON.stringify(startup));
  const retained=workflow.status(run_id);assert.equal(retained.durable.job_status,'BLOCKED');assert.equal(retained.durable.active_in_process,false);assert.deepEqual(retained.durable.last_execution_failure.repository_revision_gate,gate);
  const postStartup=authority.loadDurable(run_id);
  const status=await client.callTool({name:'debugai_status',arguments:{run_id}}),inspect=await client.callTool({name:'debugai_inspect',arguments:{run_id}});
  assert.deepEqual(JSON.parse(status.content[0].text).result.durable.last_execution_failure.repository_revision_gate,gate);
  assert.deepEqual(JSON.parse(inspect.content[0].text).result.run.durable.last_execution_failure.repository_revision_gate,gate);
  assert.deepEqual(authority.loadDurable(run_id),postStartup);assert.equal(modelCalls,0);
  console.log('REVISION_BLOCK_LOCAL',JSON.stringify({run_id,expected_snapshot:expected,current_snapshot:current,modelCalls,direct_generation:before.state.generation,retained_generation:postStartup.state.generation,retained_status:retained.durable.job_status}));

 }finally{await client.close().catch(()=>{});server.closeAllConnections();await new Promise(r=>server.close(r));lock.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('revision block diagnostic rejects foreign, malformed or inconsistent error metadata and preserves generic errors',{timeout:15000},async()=>{
 const run_id='run_fixture',expected='git_'+'a'.repeat(64),current='git_'+'b'.repeat(64),gate={schema:'debugai.repository-revision-gate/v1',status:'BLOCKED',reason:'REPOSITORY_REVISION_MISMATCH',expected_snapshot_id:expected,current_snapshot_id:current};
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-revision-untrusted-')),session=path.join(root,'session.json');let response,requests=0;
 const server=http.createServer(async(req,res)=>{requests++;for await(const ignored of req){}res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify(response));});server.listen(0,'127.0.0.1');await once(server,'listening');
 const env={DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:session};
 const valid={error:'DURABLE_REPOSITORY_REVISION_BLOCKED:REPOSITORY_REVISION_MISMATCH',code:'DURABLE_REPOSITORY_REVISION_BLOCKED',run_id,repository_revision_gate:gate};
 try{
  response=valid;await assert.rejects(execute(['resume','--run-id',run_id],{env}),e=>e.run_id===run_id&&JSON.stringify(e.repository_revision_gate)===JSON.stringify(gate));
  for(const variant of [{...valid,run_id:'run_foreign'},{...valid,code:'ERROR'},{...valid,error:'GENERIC_FAILURE'},{...valid,repository_revision_gate:{...gate,status:'PASS'}},{...valid,repository_revision_gate:{...gate,current_snapshot_id:expected}},{...valid,repository_revision_gate:{...gate,current_snapshot_id:'/private/source.js'}},{...valid,repository_revision_gate:{...gate,raw_private:'deny'}},{error:'GENERIC_FAILURE',code:'ERROR'}]){
   response=variant;await assert.rejects(execute(['resume','--run-id',run_id],{env}),e=>e.repository_revision_gate===undefined&&e.run_id===undefined);
  }
  assert.equal(requests,9);assert.equal(fs.existsSync(session),false);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});}
});
