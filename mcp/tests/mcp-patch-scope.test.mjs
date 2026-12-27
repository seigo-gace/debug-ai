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
const require=createRequire(import.meta.url);
const {execute}=require('../../bin/debugai.js');
const {RepoPolicy}=require('../../server/repo-policy.js');
const {readText}=require('../../server/control/read-only-tool-runtime-base.js');
const {makePatchPacket}=require('../../server/control/runtime-packets.js');

test('actual MCP preserves exact candidate path array and purpose through existing CLI and HTTP',{timeout:15000},async()=>{
 const run_id='run_exact_scope',requests=[];
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lord-mcp-patch-scope-')),session=path.join(temp,'session.json'),repo=path.join(temp,'repo');
 const policy=new RepoPolicy({workspaceRoot:temp,allowlist:'repo'}),files=['src/a,b.js','src/a','b.js','src/my file.js','src/β.js','a.js'];
 for(const f of files){const full=path.join(repo,f);fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,'// fixture '+f+'\n');}
 const server=http.createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;const body=raw?JSON.parse(raw):null;requests.push({method:req.method,path:req.url,body});
  let v;if(req.url==='/v1/status/'+run_id)v={schema:'debugai.run-status/v1',run_id,project_dir:repo,state:'COMPLETE'};
  else if(req.url==='/v1/inspect/'+run_id)v={schema:'debugai.run-inspection/v1',run:{run_id,project_dir:repo},artifacts:{analysis:{run_id,payload:{run_id,external_hypothesis_review:{json:{verdict:'PASS'}}}}}};
  else if(req.url==='/v1/patch-candidate'){
    const target=policy.assertRepo(body.repo),sourceExcerpts=body.selectedPaths.map(p=>readText(target,p)),packet=makePatchPacket({runId:run_id,diagnosisRef:'fixture',repositoryRevision:'fixture',paths:body.selectedPaths,sourceExcerpts,preconditionHashes:Object.fromEntries(sourceExcerpts.map(s=>[s.path,s.sha256]))});
    v={run_id,state:'WAITING_APPROVAL',candidate:{id:'patch_fixture'},patch_applied:false,observed_paths:packet.payload.paths,source_hashes:packet.payload.precondition_hashes};
  }else{res.writeHead(404);return res.end();}
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(v));
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const env={DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:session};
 const client=new Client({name:'cursor-exact-patch-scope',version:'1.0.0'}),transport=new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),env});
 const patchPosts=()=>requests.filter(x=>x.path==='/v1/patch-candidate'&&x.method==='POST');
 const call=async args=>{const reply=await client.callTool({name:'debugai_patch_candidate',arguments:args});assert.notEqual(reply.isError,true,reply.content[0].text);return JSON.parse(reply.content[0].text).result;};
 try{
  await client.connect(transport);
  const paths=['src/a,b.js','src/my file.js','src/β.js'];
  const task='Correct only the selected files';
  const observed=await call({run_id,purpose:task,paths});assert.equal(observed.run_id,run_id);
  assert.equal(patchPosts().length,1);assert.deepEqual(patchPosts()[0].body.selectedPaths,paths);
  assert.deepEqual(observed.observed_paths,paths);assert.deepEqual(observed.source_hashes,Object.fromEntries(paths.map(p=>[p,readText(repo,p).sha256])));
  const commandLike='--literal correction purpose';
  assert.equal((await call({run_id,purpose:commandLike,paths:['src/a,b.js']})).run_id,run_id);
  assert.equal(patchPosts()[1].body.task,commandLike);assert.equal(patchPosts()[1].body.context,commandLike);assert.deepEqual(patchPosts()[1].body.selectedPaths,['src/a,b.js']);
  const r=await execute(['patch','legacy purpose','--run-id',run_id,'--paths','a.js,b.js'],{env});assert.equal(r.exitCode,0);assert.deepEqual(patchPosts()[2].body.selectedPaths,['a.js','b.js']);
  const before=requests.length;
  for(const body of [{run_id,purpose:task,paths:'a.js'},{run_id,purpose:task,paths:['a\0.js']},{run_id,purpose:task,paths:['']},{run_id,purpose:task,paths:[' src/a.js']},{run_id,purpose:task,paths:['a.js ']},{run_id,purpose:task,paths:Array(201).fill('a.js')},{run_id,purpose:task,paths,repo:'/foreign'},{run_id:'',purpose:task,paths},{run_id,purpose:' ',paths}]){
   await assert.rejects(execute(['patch','--input-json',JSON.stringify(body)],{env}),/PATCH_STRUCTURED_INPUT_INVALID/);
  }
  await assert.rejects(execute(['patch','--input-json',JSON.stringify({run_id,purpose:task,paths}),'--paths','foreign.js'],{env}),/PATCH_STRUCTURED_FLAG_CONFLICT/);
  assert.equal(requests.length,before);assert.equal(patchPosts().length,3);
 }finally{await client.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
});
