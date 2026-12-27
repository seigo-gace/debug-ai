import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

test('actual MCP/CLI preserves the original UUID and Run in status, inspection, recovery and candidate intake',{timeout:15000},async()=>{
  const request_id='11111111-1111-4111-8111-111111111111',other_id='22222222-2222-4222-8222-222222222222';
  const run_id='run_original',foreign='run_other',repo='/workspace/repo';
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lord-mcp-receipt-')),session=path.join(temp,'session.json'),calls=[];
  let mode='foreign-request';
  const server=http.createServer(async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk;const body=raw?JSON.parse(raw):null;
    calls.push({method:req.method,path:req.url,body});let v;
    if(req.url.startsWith('/v1/develop/'))v={schema:'debugai.personal-development/v1',request_id:mode==='foreign-request'?other_id:request_id,run_id,state:'COMPLETE',complete:true,run_status:{schema:'debugai.run-status/v1',run_id:mode==='foreign-nested'?foreign:run_id}};
    else if(req.url.startsWith('/v1/status/'))v={schema:'debugai.run-status/v1',run_id:mode==='foreign-status'?foreign:run_id,state:'COMPLETE',project_dir:mode==='foreign-status-repo'?'/workspace/other':mode==='invalid-status-repo'?'relative/repo':repo};
    else if(req.url.startsWith('/v1/inspect/'))v={schema:'debugai.run-inspection/v1',run:{run_id:mode==='foreign-inspect'?foreign:run_id,...(mode==='legacy-inspection'?{}:{schema:'debugai.run-status/v1',...(mode==='modern-missing-inspect-repo'?{}:{project_dir:mode==='foreign-inspect-repo'?'/workspace/other':mode==='invalid-inspect-repo'?null:repo})})},artifacts:{analysis:{run_id:mode==='foreign-artifact'?foreign:run_id,payload:{run_id,external_hypothesis_review:{json:{verdict:'PASS'}}}}}};
    else if(req.url==='/v1/runs/resume')v={schema:'debugai.run-accepted/v1',run_id:mode==='foreign-resume'?foreign:run_id,state:'RUNNING',resumed:true};
    else if(req.url==='/v1/analyze')v={run_id:mode==='foreign-analysis'?foreign:run_id,state:'HYPOTHESIS_APPROVED'};
    else if(req.url==='/v1/patch-candidate')v={run_id:mode==='foreign-patch'?foreign:run_id,state:'WAITING_APPROVAL',candidate:{id:'patch_fixture'}};
    else {res.writeHead(404,{'content-type':'application/json'});res.end(JSON.stringify({error:'NOT_FOUND'}));return;}
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(v));
  });server.listen(0,'127.0.0.1');await once(server,'listening');
  const client=new Client({name:'cursor-identity-test',version:'1.0.0'}),transport=new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),env:{DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:session}});
  const tool=(name,args)=>client.callTool({name,arguments:args});
  const develop=operation=>tool('debugai_develop',{operation,request_id,repo,request:'original task'});
  const err=async(p,code)=>{const r=await p;assert.equal(r.isError,true,code);assert.equal(JSON.parse(r.content[0].text).error,code);};
  const ok=async p=>{const r=await p;assert.notEqual(r.isError,true);return JSON.parse(r.content[0].text).result;};
  try{
    await client.connect(transport);
    await err(develop('lookup'),'DEVELOP_REQUEST_RECEIPT_MISMATCH');
    mode='foreign-nested';await err(develop('start'),'DEVELOP_RUN_RECEIPT_MISMATCH_OUTCOME_UNKNOWN');
    mode='valid';assert.equal((await ok(develop('lookup'))).run_id,run_id);
    mode='foreign-status';await err(tool('debugai_status',{run_id}),'STATUS_RUN_RECEIPT_MISMATCH');
    mode='foreign-inspect';await err(tool('debugai_inspect',{run_id}),'INSPECT_RUN_RECEIPT_MISMATCH');
    mode='foreign-resume';await err(tool('debugai_resume',{run_id}),'RESUME_RUN_RECEIPT_MISMATCH_OUTCOME_UNKNOWN');assert.equal(fs.existsSync(session),false);
    mode='foreign-status';await err(tool('debugai_patch_candidate',{run_id,purpose:'original correction',paths:['a.js']}),'PATCH_STATUS_RUN_RECEIPT_MISMATCH');
    mode='foreign-inspect';await err(tool('debugai_patch_candidate',{run_id,purpose:'original correction',paths:['a.js']}),'PATCH_INSPECT_RUN_RECEIPT_MISMATCH');
    mode='foreign-artifact';await err(tool('debugai_patch_candidate',{run_id,purpose:'original correction',paths:['a.js']}),'PATCH_ANALYSIS_RUN_RECEIPT_MISMATCH');
    for(const invalid of ['foreign-status-repo','foreign-inspect-repo','invalid-status-repo','invalid-inspect-repo','modern-missing-inspect-repo']){
      mode=invalid;
      const reply=await tool('debugai_patch_candidate',{run_id,purpose:'original correction',paths:['a.js']});
      console.log('MCP_PATCH_REPO_BINDING',JSON.stringify({mode,isError:reply.isError===true,posts:calls.filter(c=>c.path==='/v1/patch-candidate').map(c=>c.body.repo)}));
      await err(Promise.resolve(reply),'PATCH_REPOSITORY_RECEIPT_MISMATCH');
      assert.equal(calls.filter(c=>c.path==='/v1/patch-candidate').length,0);assert.equal(fs.existsSync(session),false);
    }
    assert.equal(calls.filter(c=>c.path==='/v1/patch-candidate').length,0);assert.equal(fs.existsSync(session),false);
    mode='foreign-patch';await err(tool('debugai_patch_candidate',{run_id,purpose:'original correction',paths:['a.js']}),'PATCH_RUN_RECEIPT_MISMATCH_OUTCOME_UNKNOWN');assert.equal(calls.filter(c=>c.path==='/v1/patch-candidate').length,1);assert.equal(fs.existsSync(session),false);
    mode='foreign-analysis';await err(tool('debugai_analyze',{run_id,repo,request:'original task'}),'ANALYSIS_RUN_RECEIPT_MISMATCH_OUTCOME_UNKNOWN');assert.equal(fs.existsSync(session),false);
    mode='valid';assert.equal((await ok(tool('debugai_resume',{run_id}))).run_id,run_id);
    const stored=fs.readFileSync(session,'utf8');assert.equal(JSON.parse(stored).run_id,run_id);
    assert.equal((await ok(tool('debugai_status',{run_id}))).run_id,run_id);
    assert.equal((await ok(tool('debugai_inspect',{run_id}))).run.run_id,run_id);
    assert.equal((await ok(tool('debugai_patch_candidate',{run_id,purpose:'original correction',paths:['a.js']}))).run_id,run_id);
    mode='legacy-inspection';assert.equal((await ok(tool('debugai_patch_candidate',{run_id,purpose:'original correction',paths:['a.js']}))).run_id,run_id);
    const posts=calls.filter(c=>c.path==='/v1/patch-candidate');assert.equal(posts.length,3);assert.ok(posts.every(c=>c.body.repo===repo));
    assert.equal(calls.filter(c=>c.path==='/v1/runs/resume').length,2);
    assert.equal(calls.filter(c=>c.path==='/v1/develop/start').length,1);
  }finally{await client.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
});
