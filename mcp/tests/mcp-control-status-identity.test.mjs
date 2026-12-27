import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
const {execute}=createRequire(import.meta.url)('../../bin/debugai.js');

test('actual CLI and MCP control status refuse foreign receipts and preserve exact producer states',{timeout:15000},async t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'control-status-identity-')),session=path.join(temp,'session.json'),calls=[];
 const config={
  'server-command':{id:'cmd_'+'a'.repeat(24),other:'cmd_'+'b'.repeat(24),tool:'debugai_server_status',schema:'debugai.server-command-status/v1',code:'SERVER_COMMAND_STATUS_RECEIPT_MISMATCH'},
  gitops:{id:'gitops_'+'a'.repeat(24),other:'gitops_'+'b'.repeat(24),tool:'debugai_gitops_status',schema:'debugai.gitops-status/v1',code:'GITOPS_STATUS_RECEIPT_MISMATCH'}
 };
 let reply,replyStatus=200;
 const server=http.createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;calls.push({method:req.method,url:req.url,body:JSON.parse(raw)});
  res.writeHead(replyStatus,{'content-type':'application/json'});res.end(JSON.stringify(reply));
 });server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port,env={...process.env,DEBUGAI_URL:base,DEBUGAI_STATE_FILE:session};
 const client=new Client({name:'control-status-fixture',version:'1.0.0'}),transport=new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),env:{DEBUGAI_URL:base,DEBUGAI_STATE_FILE:session}});
 try{
  await client.connect(transport);
  for(const [command,c] of Object.entries(config)){
   const input={id:c.id,...(command==='gitops'?{repo:'/workspace/debug-ai'}:{})};
   // Same normalization already performed by both authoritative services.
   const padded={...input,id:' '+c.id+' '};
   const valid=(state)=>({schema:command==='gitops'&&state==='QUEUED'?'debugai.gitops-request/v1':c.schema,id:c.id,state,...(state==='PASS'?{result:{fixture:'local-only'}}:{})});
   const cli=body=>execute([command,'status','--input-json',JSON.stringify(body)],{env});
   const mcp=body=>client.callTool({name:c.tool,arguments:body});
   for(const [label,wire] of [['foreign-id',{...valid('PASS'),id:c.other,result:{secret:'FOREIGN_CONTROL_RESULT'}}],['wrong-schema',{...valid('PASS'),schema:command==='gitops'?'debugai.server-command-status/v1':'debugai.gitops-status/v1'}],['missing-id',{...valid('PASS'),id:undefined}],['nonobject',null],['request-schema-pass',{...valid('PASS'),schema:`debugai.${command}-request/v1`}]]){
    await t.test(`${command} CLI ${label}`,async()=>{reply=wire;await assert.rejects(cli(input),{message:c.code});});
    await t.test(`${command} MCP ${label}`,async()=>{reply=wire;const r=await mcp(input);assert.equal(r.isError,true);assert.equal(JSON.parse(r.content[0].text).error,c.code);assert.doesNotMatch(r.content[0].text,/FOREIGN_CONTROL_RESULT/);});
   }
   for(const state of ['QUEUED','RUNNING','PASS','FAIL']){
    reply=valid(state);assert.deepEqual((await cli(padded)).result,reply);const r=await mcp(input);assert.notEqual(r.isError,true);assert.deepEqual(JSON.parse(r.content[0].text).result,reply);
   }
   replyStatus=400;reply={error:'EXISTING_OWNER_REJECTION',code:'EXISTING_OWNER_REJECTION'};
   await assert.rejects(cli(input),/EXISTING_OWNER_REJECTION/);const r=await mcp(input);assert.equal(r.isError,true);assert.equal(JSON.parse(r.content[0].text).error,'EXISTING_OWNER_REJECTION');replyStatus=200;
  }
  assert.equal(calls.length,40);assert.ok(calls.every(c=>c.method==='POST'&&['/v1/server-command/status','/v1/gitops/status'].includes(c.url)));assert.equal(fs.existsSync(session),false);
 }finally{await client.close();server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
});

test('actual control queue request receipts bind normalized command/action/branch/head before external caller follows ID',{timeout:15000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'control-request-binding-')),repo=path.join(root,'debug-ai'),session=path.join(root,'session.json');
 fs.mkdirSync(repo);const alias=path.join(root,"alias");fs.symlinkSync(repo,alias);
 const load=createRequire(import.meta.url);
 const {RepoPolicy}=load('../../server/repo-policy.js'),{ServerCommandRequestService}=load('../../server/control/server-command-request.js'),{GitOpsRequestService}=load('../../server/control/gitops-request.js'),{createServer}=load('../../server/http.js');
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:'debug-ai'}),serverCommands=new ServerCommandRequestService({repoPolicy:policy,defaultRepo:repo}),gitOps=new GitOpsRequestService({repoPolicy:policy});
 let mutate=x=>x,posts=0;
 const server=createServer({workflow:{},serverCommand:{request:body=>{posts++;return mutate(serverCommands.request(body));}},gitOps:{request:body=>{posts++;return mutate(gitOps.request(body));}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const env={...process.env,DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:session};
 const client=new Client({name:'control-request-fixture',version:'1.0.0'}),transport=new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),env:{DEBUGAI_URL:env.DEBUGAI_URL,DEBUGAI_STATE_FILE:session}});
 try{
  await client.connect(transport);
  const defs=[
   {command:'server-command',tool:'debugai_server_read',input:{command_id:'system.projects_inventory',repo},code:'SERVER_COMMAND_REQUEST_RECEIPT_MISMATCH_OUTCOME_UNKNOWN',getCount:()=>fs.readdirSync(path.join(serverCommands.queueRoot(),'requests')).length,
    valid:r=>{assert.equal(r.action,'read');assert.equal(r.command_id,'system.projects_inventory');assert.deepEqual(r.arguments,['0']);},
    reject:[r=>({...r,id:'invalid'}),r=>({...r,id:[r.id]}),r=>({...r,state:'PASS'}),r=>({...r,action:'write'}),r=>({...r,command_id:'project.pwd'}),r=>({...r,arguments:['1']})]},
   {command:'gitops',tool:'debugai_gitops_request',input:{action:'publish',repo,branch:' main ',expected_head:'A'.repeat(40),human_approved:true,files:['src.js'],commit_message:'fixture',candidate_id:'patch_'+'b'.repeat(24),candidate_hash:'b'.repeat(64)},code:'GITOPS_REQUEST_RECEIPT_MISMATCH_OUTCOME_UNKNOWN',getCount:()=>fs.readdirSync(path.join(gitOps.queueRoot(repo),'requests')).length,
    valid:r=>{assert.equal(r.action,'publish');assert.equal(r.branch,'main');assert.equal(r.expected_head,'a'.repeat(40));},
    reject:[r=>({state:'QUEUED'}),r=>({...r,id:'invalid'}),r=>({...r,id:[r.id]}),r=>({...r,schema:'debugai.gitops-status/v1'}),r=>({...r,state:'PASS'}),r=>({...r,action:'deploy'}),r=>({...r,branch:'other'}),r=>({...r,expected_head:'e'.repeat(40)})]}
  ];
  const observed=[];
  for(const d of defs){
   const call=()=>client.callTool({name:d.tool,arguments:d.input});
   mutate=r=>r;const valid=await call();assert.notEqual(valid.isError,true,valid.content[0].text);d.valid(JSON.parse(valid.content[0].text).result);assert.equal(d.getCount(),1);
   const aliased=await client.callTool({name:d.tool,arguments:{...d.input,repo:alias}});
   assert.notEqual(aliased.isError,true,aliased.content[0].text);
   assert.equal(JSON.parse(aliased.content[0].text).result.repo,repo);
   assert.equal(d.getCount(),2);
   for(const invalid of d.reject){
    mutate=invalid;
    const count=d.getCount(),before=posts,reply=await call();
    observed.push(reply.isError===true&&JSON.parse(reply.content[0].text).error===d.code);
    assert.equal(posts,before+1);assert.equal(d.getCount(),count+1,'one original queue request only; no replay');
   }
   mutate=d.reject.at(-1);
   const count=d.getCount(),before=posts;
   try{await execute([d.command,'request','--input-json',JSON.stringify(d.input)],{env});observed.push(false);}catch(e){observed.push(e.message===d.code);}
   assert.equal(posts,before+1);assert.equal(d.getCount(),count+1);
  }
  console.log('CONTROL_REQUEST_RECEIPT_CONTRADICTIONS',JSON.stringify(observed));
  assert.ok(observed.every(Boolean));
  assert.equal(fs.existsSync(session),false);
 }finally{await client.close();server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});}
});
