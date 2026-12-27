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
