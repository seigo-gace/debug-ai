import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

test('real Cursor MCP stdio wait follows the same durable Run, not the legacy terminal projection', {timeout:15000}, async()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lord-wait-authority-')),calls=[];
  const states=[
    {state:'COMPLETE',durable:{job_status:'RUNNING',active_in_process:true,generation:12}},
    {state:'COMPLETE',durable:{job_status:'DONE',active_in_process:true,generation:13}},
    {state:'COMPLETE',durable:{job_status:'DONE',active_in_process:false,generation:14}},
  ];
  const server=http.createServer((req,res)=>{
    calls.push([req.method,req.url]);const match=/^\/v1\/status\/(run_original|run_foreign|run_legacy|run_held|run_blocked|run_invalid)$/.exec(req.url);
    if(req.method!=='GET'||!match){res.writeHead(405);res.end();return;}
    const run=match[1],v=run==='run_foreign'?{run_id:'run_other',state:'COMPLETE',durable:{job_status:'DONE',active_in_process:false,generation:1}}:run==='run_legacy'?{run_id:run,state:'COMPLETE',durable:null}:run==='run_held'?{run_id:run,state:'COMPLETE',durable:{job_status:'DONE',active_in_process:true,generation:15}}:run==='run_blocked'?{run_id:run,state:'BLOCKED',durable:{job_status:'BLOCKED',active_in_process:false,generation:16}}:run==='run_invalid'?{run_id:run,state:'COMPLETE',durable:{job_status:'UNKNOWN',active_in_process:false,generation:17}}:{run_id:run,...states[Math.min(calls.filter(x=>x[1].endsWith('/run_original')).length-1,2)]};
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({schema:'debugai.run-status/v1',...v}));
  });server.listen(0,'127.0.0.1');await once(server,'listening');
  const client=new Client({name:'cursor-wait-test',version:'1.0.0'}),transport=new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),env:{DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:path.join(temp,'session.json'),DEBUGAI_HTTP_TIMEOUT_MS:'3000'}});
  try{
    await client.connect(transport);
    const wait=run_id=>client.callTool({name:'debugai_wait',arguments:{run_id,interval_ms:10,timeout_ms:3000}});
    const out=await wait('run_original');assert.notEqual(out.isError,true);const result=JSON.parse(out.content[0].text).result;
    assert.equal(result.run_id,'run_original');assert.equal(result.durable.generation,14);assert.equal(result.durable.active_in_process,false);
    assert.deepEqual(calls,[['GET','/v1/status/run_original'],['GET','/v1/status/run_original'],['GET','/v1/status/run_original']]);
    const foreign=await wait('run_foreign');assert.equal(foreign.isError,true);assert.equal(JSON.parse(foreign.content[0].text).error,'WAIT_RUN_ID_MISMATCH');
    const legacy=await wait('run_legacy');assert.notEqual(legacy.isError,true);assert.equal(JSON.parse(legacy.content[0].text).result.state,'COMPLETE');
    assert.deepEqual(calls.slice(3),[['GET','/v1/status/run_foreign'],['GET','/v1/status/run_legacy']]);
    const held=await client.callTool({name:'debugai_wait',arguments:{run_id:'run_held',interval_ms:5000,timeout_ms:1000}});assert.equal(held.isError,true);assert.equal(JSON.parse(held.content[0].text).error,'WAIT_TIMEOUT');
    const blocked=await wait('run_blocked');assert.notEqual(blocked.isError,true);assert.equal(JSON.parse(blocked.content[0].text).result.durable.job_status,'BLOCKED');
    const invalid=await wait('run_invalid');assert.equal(invalid.isError,true);assert.equal(JSON.parse(invalid.content[0].text).error,'WAIT_DURABLE_STATUS_INVALID');
    assert.deepEqual(calls.slice(5),[['GET','/v1/status/run_held'],['GET','/v1/status/run_blocked'],['GET','/v1/status/run_invalid']]);
    assert.equal(fs.existsSync(path.join(temp,'session.json')),false);
  }finally{await client.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
});
