import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

test('real MCP stdio -> CLI -> HTTP verify preserves isolated candidate, paths and literal task, rejects ambiguous input without dispatch', {timeout:20000}, async t=>{
  const requests=[];
  const server=http.createServer(async(req,res)=>{
    let raw='';for await(const piece of req)raw+=piece;
    const body=JSON.parse(raw||'{}');requests.push({url:req.url,body});
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({schema:'debugai.verify-result/v1',verdict:'UNKNOWN',read_only:true,patch_applied:false,candidate:body.candidateRef??null}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lord-mcp-verify-'));
  const client=new Client({name:'verify-exact',version:'1.0.0'});
  const transport=new StdioClientTransport({command:process.execPath,args:['bin/debugai-mcp.mjs'],cwd:process.cwd(),env:{
    ...Object.fromEntries(Object.entries(process.env).filter(([,v])=>typeof v==='string')),
    DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_STATE_FILE:path.join(temp,'session.json'),DEBUGAI_SERVER_WORKSPACE_ROOT:'/workspace',DEBUGAI_WORKSPACE_HOST_PATH:'/host/projects',
  }});
  try{
    await client.connect(transport);
    const candidate_ref={id:'patch_'+'a'.repeat(24),candidate_hash:'b'.repeat(64)};
    const input={repo:'/host/projects/repo',paths:['src/one,two.js','src/ a b.js'],change_scope:['src/one,two.js'],task:'--repo /workspace/wrong\nPreserve literal task ',candidate_ref};
    const result=await client.callTool({name:'debugai_verify',arguments:input});
    assert.notEqual(result.isError,true); // UNKNOWN verdict remains result, not transport error.
    const output=JSON.parse(result.content[0].text);
    assert.equal(output.exit_code,2);assert.equal(output.result.verdict,'UNKNOWN');assert.equal(output.result.patch_applied,false);
    assert.deepEqual(requests,[{url:'/v1/verify',body:{repo:'/workspace/repo',selectedPaths:input.paths,changeScope:input.change_scope,task:input.task,candidateRef:candidate_ref}}]);
    assert.deepEqual(output.result.candidate,candidate_ref);
    for(const bad of [
      {...input,repo:'/unmapped/repo'}, {...input,repo:'relative'},
      {...input,candidate_ref:{...candidate_ref,candidate_hash:'bad'}},
      {...input,candidate_ref:{...candidate_ref,apply:true}},
      {...input,reviewMode:'SOURCE_ONLY'}, {...input,paths:['']},
      {...input,paths:['bad\u0000path']},
    ]){
      const failed=await client.callTool({name:'debugai_verify',arguments:bad});
      assert.equal(failed.isError,true);
      assert.equal(requests.length,1);
    }
    const simple=await client.callTool({name:'debugai_verify',arguments:{repo:'/workspace/repo'}});
    assert.notEqual(simple.isError,true);assert.deepEqual(requests[1],{url:'/v1/verify',body:{repo:'/workspace/repo',selectedPaths:[],changeScope:[],task:''}});
  }finally{await client.close();await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{force:true,recursive:true});}
});
