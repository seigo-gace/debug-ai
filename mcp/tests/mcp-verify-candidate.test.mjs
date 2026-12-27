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
  const requests=[];let replacement=null;
  const server=http.createServer(async(req,res)=>{
    let raw='';for await(const piece of req)raw+=piece;
    const body=JSON.parse(raw||'{}');requests.push({url:req.url,body});
    res.writeHead(200,{'content-type':'application/json'});
    const receipt={schema:'debugai.verify-result/v1',verification_id:'verify_fixture',repo:body.repo,verdict:'UNKNOWN',read_only:true,patch_applied:false,review_target:body.candidateRef?{kind:'ISOLATED_CANDIDATE',candidate_id:body.candidateRef.id,candidate_hash:body.candidateRef.candidate_hash}:{kind:'BASELINE_SOURCE'},...(body.candidateRef?{candidate_ref:{...body.candidateRef,diff_hash:'c'.repeat(64),files:['src/one,two.js']}}:{})};
    res.end(JSON.stringify(replacement?replacement(receipt):receipt));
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
    assert.deepEqual(output.result.candidate_ref,{...candidate_ref,diff_hash:'c'.repeat(64),files:['src/one,two.js']});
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
    const badReceipts=[
      x=>({...x,verdict:'PASS',repo:'/workspace/other'}),
      x=>({...x,verdict:'PASS',candidate_ref:{...x.candidate_ref,id:'patch_'+'e'.repeat(24)}}),
      x=>({...x,verdict:'PASS',candidate_ref:{...x.candidate_ref,candidate_hash:'e'.repeat(64)}}),
      x=>({...x,verdict:'PASS',candidate_ref:undefined}),
      x=>({...x,verdict:'PASS',read_only:false}),
      x=>({...x,verdict:'PASS',patch_applied:true}),
      x=>({...x,verdict:'PASS',schema:'debugai.unknown/v1'}),
      x=>({...x,verdict:'PASS',repo:undefined}),
      x=>({...x,verdict:'PASS',candidate_ref:[]}),
      x=>({...x,verdict:'PASS',candidate_ref:{...x.candidate_ref,diff_hash:'invalid'}}),
      x=>({...x,verdict:'PASS',candidate_ref:{...x.candidate_ref,files:null}}),
      x=>({...x,verdict:'PASS',candidate_ref:{...x.candidate_ref,files:[null]}}),
      x=>({...x,verdict:'PASS',review_target:{kind:'BASELINE_SOURCE'}}),
      x=>({...x,verdict:'PASS',review_target:{kind:'ISOLATED_CANDIDATE',candidate_id:x.candidate_ref.id,candidate_hash:'e'.repeat(64)}}),
    ];
    for(const respond of badReceipts){
      replacement=respond;const count=requests.length;
      const denied=await client.callTool({name:'debugai_verify',arguments:input});
      assert.equal(denied.isError,true,denied.content[0].text);
      assert.match(denied.content[0].text,/VERIFY_.*RECEIPT_.*OUTCOME_UNKNOWN/);
      assert.equal(requests.length,count+1,'one verify POST, no replay');
    }
    const count=requests.length;replacement=x=>({...x,verdict:'PASS',candidate_ref:{...candidate_ref,diff_hash:'c'.repeat(64),files:['foreign.js']}});
    const denied=await client.callTool({name:'debugai_verify',arguments:{repo:'/workspace/repo'}});
    assert.equal(denied.isError,true);assert.match(denied.content[0].text,/VERIFY_.*RECEIPT_.*OUTCOME_UNKNOWN/);assert.equal(requests.length,count+1);
    replacement=x=>({...x,verdict:'PASS'});
    const accepted=await client.callTool({name:'debugai_verify',arguments:input});
    assert.notEqual(accepted.isError,true);assert.equal(JSON.parse(accepted.content[0].text).exit_code,0);assert.equal(requests.length,count+2);
    assert.equal(fs.existsSync(path.join(temp,'session.json')),false);

  }finally{await client.close();await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{force:true,recursive:true});}
});
