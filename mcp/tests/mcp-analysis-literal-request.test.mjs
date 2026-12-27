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
const require=createRequire(import.meta.url),{execute}=require('../../bin/debugai.js');

test('MCP analyze/start preserves literal flag-like request and exact Run receipt', {timeout:15000}, async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mcp-analysis-literal-')),session=path.join(tmp,'session.json'),calls=[];
 let foreign=false;
 const server=http.createServer(async(req,res)=>{
  let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);calls.push({route:req.url,body});
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({run_id:foreign?'run_foreign':body.runId||'run_fresh',state:'RECEIVED'}));
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const env={DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:session,DEBUGAI_SERVER_WORKSPACE_ROOT:'/workspace',DEBUGAI_WORKSPACE_HOST_PATH:'/host/projects'};
 const client=new Client({name:'literal-request',version:'1.0.0'}),transport=new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),env});
 const call=(name,input)=>client.callTool({name,arguments:input}),ok=async p=>{const r=await p;assert.notEqual(r.isError,true,r.content[0].text);const data=JSON.parse(r.content[0].text);assert.equal(data.exit_code,0);return data.result;};
 try{
   await client.connect(transport);
   for(const [name,route,request,run_id] of [
     ['debugai_analyze','/v1/analyze','--help','run_exact'],
     ['debugai_start','/v1/runs/start','--url=http://127.0.0.1:1'],
     ['debugai_analyze','/v1/analyze','  first\n--repo literal\n日本語  ','run_exact'],
     ['debugai_start','/v1/runs/start','--run-id=not-a-flag']
   ]){
    const count=calls.length,result=await ok(call(name,{request,repo:'/host/projects/nested/repo',...(run_id?{run_id}:{})}));
    assert.equal(calls.length,count+1);
    assert.deepEqual(calls.at(-1),{route,body:{repo:'/workspace/nested/repo',projectId:'repo',failure:{message:request},localEvidence:[],...(run_id?{runId:run_id}:{})}});
    assert.equal(result.run_id,run_id||'run_fresh');
   }
   const saved=fs.readFileSync(session,'utf8'),count=calls.length;foreign=true;
   const bad=await call('debugai_analyze',{request:'--help',repo:'/host/projects/nested/repo',run_id:'run_exact'});
   assert.equal(bad.isError,true);assert.equal(JSON.parse(bad.content[0].text).error,'ANALYSIS_RUN_RECEIPT_MISMATCH_OUTCOME_UNKNOWN');
   assert.equal(calls.length,count+1);assert.equal(fs.readFileSync(session,'utf8'),saved);
   foreign=false;
   await execute(['analyze','  ordinary request  ','--repo','/host/projects/nested/repo','--run-id','run_legacy'],{env});
   assert.equal(calls.at(-1).body.failure.message,'ordinary request');
   assert.equal(calls.at(-1).body.runId,'run_legacy');
   assert.equal(calls.at(-1).body.repo,'/workspace/nested/repo');
   const beforeInvalid=calls.length;
   for(const args of [['start','--input-json','{"request":"x","repo":"/workspace/repo","run_id":"run_forbidden"}'],['analyze','--input-json','{"request":"x","repo":"/workspace/repo"}','--repo','/workspace/other'],['analyze','--input-json','{"request":"   ","repo":"/workspace/repo"}']]){
    await assert.rejects(()=>execute(args,{env}),/ANALYSIS_STRUCTURED_(?:INPUT_INVALID|FLAG_CONFLICT)/);
   }
   assert.equal(calls.length,beforeInvalid);
   console.log('MCP_ANALYSIS_LITERAL',JSON.stringify({actual_requests:calls.length,same_route:true,legacy_mapping:true,foreign_receipt_session_unchanged:true}));
 }finally{await client.close();await new Promise(r=>server.close(r));fs.rmSync(tmp,{recursive:true,force:true});}
});
