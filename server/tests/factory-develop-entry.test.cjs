"use strict";
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {once}=require('node:events');
const {execute,summary}=require('../../bin/debugai.js');
const {createServer}=require('../http.js');
const {createPersonalDevelopmentApi}=require('../personal-development-api.js');
const {RepoPolicy}=require('../repo-policy.js');
const {RunAuthority}=require('../run-authority.js');
class FixtureDurableIO{
 constructor(){this.records=new Map();}
 readRecord(k,{allowMissing=false}={}){if(!this.records.has(k)){if(allowMissing)return null;throw Error('MISSING');}return structuredClone(this.records.get(k));}
 writeImmutableRecord(k,v){if(this.records.has(k))assert.deepEqual(this.records.get(k),v);else this.records.set(k,structuredClone(v));}
 replaceRecord(k,v){this.records.set(k,structuredClone(v));}
 listFiles(prefix){return [...this.records.keys()].filter(k=>k.startsWith(prefix+'/')).map(relative=>({relative}));}
}
test('actual MCP stdio, CLI, HTTP, API and RunAuthority intake bind explicit repo; no basename alias or false completion',{timeout:30000},async()=>{
 const {Client}=await import('@modelcontextprotocol/client');const {StdioClientTransport}=await import('@modelcontextprotocol/client/stdio');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-entry-')),workspace=path.join(root,'server'),host=path.join(root,'host');
 const repo=path.join(workspace,'target'),other=path.join(root,'unrelated','target');
 for(const dir of [repo,other,path.join(host,'target')])fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(repo,'source.js'),'module.exports=1;\n');
 const repoPolicy=new RepoPolicy({workspaceRoot:workspace,allowlist:'target'}),authority=new RunAuthority({runtimeRoot:path.join(root,'runtime'),repoPolicy,durableIo:new FixtureDurableIO()});
 let accepted=null,starts=0,seen=[];
 const workflow={findChatAnalysis:o=>JSON.stringify(accepted?.origin)===JSON.stringify(o)?accepted:null,startAnalysis:async(args,opts)=>{starts++;seen.push(args.repo);assert.equal(args.repo,repo);assert.deepEqual(opts.researchRoles,['code_scout']);assert.ok(opts.expectedRepositorySnapshotId);return accepted={origin:opts.chatOrigin,run_id:'scout_entry_1',state:'RESOLVING',durable:{job_status:'DONE',active_in_process:false},read_only_research:{schema:'debugai.read-only-research/v1',run_id:'scout_entry_1',evidence_gap:true,research:{research_status:'INSUFFICIENT_EVIDENCE'}}};}};
 const api=createPersonalDevelopmentApi({aiCore:{active_role_profile:'PERSONAL_DEVELOPMENT'},workflow,repoPolicy,authority});
 const server=createServer({workflow,personalDevelopmentApi:api});let requests=0;server.on('request',()=>requests++);
 const client=new Client({name:'factory-entry',version:'1.0.0'});
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const env={...Object.fromEntries(Object.entries(process.env).filter(([,v])=>typeof v==='string')),DEBUGAI_URL:`http://127.0.0.1:${server.address().port}`,DEBUGAI_SERVER_WORKSPACE_ROOT:workspace,DEBUGAI_WORKSPACE_HOST_PATH:host,DEBUGAI_STATE_FILE:path.join(root,'session.json')};
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('bin/debugai-mcp.mjs')],cwd:process.cwd(),env}));
  const original={request_id:'ab111111-1111-4111-8111-111111111111',repo,request:'Inspect the existing source only.',role:'code_scout'};
  const call=(operation,body=original)=>client.callTool({name:'debugai_develop',arguments:{operation,...body}});
  const cli=(operation,body)=>execute(['develop',operation,'--input-json',JSON.stringify(body)],{env});
  const wrong={...original,repo:other};
  const invalid=await call('start',wrong);assert.equal(invalid.isError,true,'an unrelated path with the same basename must not start the allowed repo');
  for(const bad of [undefined,'','target',workspace,path.join(other,'../target')])await assert.rejects(cli('start',{...original,repo:bad}),/DEVELOP_REPO_/);
  assert.equal(requests,0);assert.equal(starts,0);assert.deepEqual(authority.personalDevelopmentRequests(),[]);
  const valid=await call('start',{...original,repo:path.join(host,'target')});assert.notEqual(valid.isError,true);
  const same=await cli('lookup',original);assert.equal(same.result.run_id,'scout_entry_1');assert.equal(same.result.complete,false);assert.equal(same.result.execution_finished,true);assert.equal(same.result.followup_required,true);
  const repeat=await call('start');assert.notEqual(repeat.isError,true);assert.equal(starts,1);assert.deepEqual(seen,[repo]);
  const conflict=await call('lookup',{...original,request:'Different request'});assert.equal(conflict.isError,true);assert.equal(starts,1);
  assert.equal(authority.personalDevelopmentRequests().length,1);assert.equal(authority.personalDevelopmentRequests()[0].request,original.request);assert.equal(fs.readFileSync(path.join(repo,'source.js'),'utf8'),'module.exports=1;\n');
  assert.match(summary('develop',same.result),/READ_ONLY_INSUFFICIENT_EVIDENCE/);assert.doesNotMatch(summary('develop',same.result),/command complete/);
 }finally{await client.close();if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}fs.rmSync(root,{recursive:true,force:true});}
});
