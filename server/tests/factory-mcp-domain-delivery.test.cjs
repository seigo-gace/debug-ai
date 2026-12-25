"use strict";
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const {once}=require('node:events');
const {RepoPolicy}=require('../repo-policy.js'),{RunAuthority}=require('../run-authority.js'),{createWorkflow}=require('../workflow.js'),{createServer}=require('../http.js'),{createPersonalDevelopmentApi}=require('../personal-development-api.js');
const {DurableWriterLock}=require('../../orchestrator/durable-writer-lock.js'),{DurableFileIO}=require('../../orchestrator/durable-file-io.js'),{createSandboxVerificationLane}=require('../control/sandbox-verification.js'),{runPreparedSandboxJob}=require('../control/sandbox-runtime.js');
// Actual historical Lord entry and durable owner, actual Node domain checks
// against prepared snapshots. The selected model response and unavailable OS
// sandbox transport are explicit fixtures, not an actual model or isolation test.
for(const botDefective of [true,false])test('existing MCP entrance reaches real durable verification of API, DB, Bot and UI artifacts without mission/application claim; Bot defective='+botDefective,{timeout:30000},async()=>{
 const {Client}=await import('@modelcontextprotocol/client'),{StdioClientTransport}=await import('@modelcontextprotocol/client/stdio');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-mcp-domains-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime'),jobRoot=path.join(root,'jobs');
 for(const x of ['tests/api','tests/db','tests/bot','tests/ui','src','.git'])fs.mkdirSync(path.join(repo,x),{recursive:true});fs.mkdirSync(runtimeRoot,{mode:0o700});
 const originals={
  'package.json':JSON.stringify({name:'practical-fixture',private:true,scripts:{'test:api':'node --test tests/api/auth.test.cjs','test:db':'node --test tests/db/rollback.test.cjs','test:bot':'node --test tests/bot/retry.test.cjs','test:ui':'node --test tests/ui/form.test.cjs'}}),
  'src/handler.cjs':`exports.api=req=>new Response(req.headers.get('authorization')==='Bearer fixture'?'ok':'denied',{status:req.headers.get('authorization')==='Bearer fixture'?200:401});exports.bot=async(u,seen,reply)=>{if(seen.has(u.id))return 'DUPLICATE';await reply(u.id);${botDefective?'':'seen.add(u.id);'}return 'OK';};`,
  'tests/api/auth.test.cjs':`const test=require('node:test'),assert=require('node:assert/strict'),{api}=require('../../src/handler.cjs');test('local API authorization and response',async()=>{assert.equal(api(new Request('http://fixture/')).status,401);const r=api(new Request('http://fixture/',{headers:{authorization:'Bearer fixture'}}));assert.equal(r.status,200);assert.equal(await r.text(),'ok');});`,
  'tests/db/rollback.test.cjs':`const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');test('sqlite actual in-memory transactional rollback',()=>{const db=new DatabaseSync(':memory:');try{db.exec('CREATE TABLE t(id INTEGER); BEGIN; INSERT INTO t VALUES(1); ROLLBACK;');assert.equal(db.prepare('SELECT count(*) AS n FROM t').get().n,0);}finally{db.close();}});`,
  'src/form.cjs':`exports.submit=body=>new URLSearchParams(body).get('title')||'';exports.render=title=>'<output>'+title+'</output>';`,
  'tests/ui/form.test.cjs':`const test=require('node:test'),assert=require('node:assert/strict'),{submit,render}=require('../../src/form.cjs');test('form values survive URI decoding and appear in the correct output',()=>{assert.equal(render(submit('title=hello%20world')),'<output>hello world</output>');});test('blank form is rejected rather than creating a successful output',()=>{assert.equal(render(submit('title=')),'<output role="alert">Required</output>');});`,
  'tests/bot/retry.test.cjs':`const test=require('node:test'),assert=require('node:assert/strict'),{bot}=require('../../src/handler.cjs');test('retry must not duplicate local Bot reply',async()=>{const seen=new Set(),replies=[],u={id:42};assert.equal(await bot(u,seen,async id=>replies.push(id)),'OK');assert.equal(await bot(u,seen,async id=>replies.push(id)),'DUPLICATE');assert.deepEqual(replies,[42]);});`
 };
 for(const [name,v] of Object.entries(originals))fs.writeFileSync(path.join(repo,name),v);
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,'durable')});const policy=new RepoPolicy({workspaceRoot:root,allowlist:'repo'}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const checks=[],modelCalls=[];
 const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{const jobDir=path.join(jobRoot,'jobs',jobId);const input=JSON.parse(fs.readFileSync(path.join(jobDir,'request.json'),'utf8'));
  return runPreparedSandboxJob({jobDir,sandboxCommand:'TEST_ONLY_SYNTHETIC_OS_TRANSPORT',spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==='--probe')return {status:0,stdout:'LANDLOCK_ABI=4'};
   const i=argv.indexOf('--');assert.ok(i>=0);assert.equal(argv.includes('--allow-loopback-tcp'),false);assert.equal(argv.includes('--node-modules'),false);assert.equal(argv[i+1],process.execPath);assert.equal(opts.shell,false);
   const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,'repo'),env:opts.env,encoding:'utf8',timeout:10000,shell:false});assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));checks.push({action:input.action,code:r.status});return r;
  }});
 }});
 const aiCore={active_role_profile:'PERSONAL_DEVELOPMENT',planning_model:'deepseek4b',local_role_route_binding:'a'.repeat(64),commandModelStatus:()=>({configured_models:['deepseek4b','qwen38','mimo9b','dasd4b']}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,'local_reviewer');assert.equal(model,'qwen38');modelCalls.push([role,model]);const p=JSON.parse(opts.user);assert.match(opts.user,/original contract/);const records=p.verification_evidence;assert.ok(Array.isArray(records));const refs=records.filter(r=>['file_change_scope','deterministic_sandbox_check'].includes(r.payload?.kind)).map(r=>r.evidence_id);assert.ok(refs.length>=4);return {content:JSON.stringify({verdict:'FAIL',decision:'DONE',claims:[{type:'FACT',statement:'The recorded UI blank form check failed; API, DB and Bot checks were executed.',evidence_refs:[p.requirement_input.evidence_id,...refs]}]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,sandboxVerification:lane});const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail('direct role must not call planner')});const server=createServer({workflow,personalDevelopmentApi:api});const client=new Client({name:'lord-practical-domain-test',version:'1.0.0'});
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');const env={...Object.fromEntries(Object.entries(process.env).filter(([,v])=>typeof v==='string')),DEBUGAI_URL:'http://127.0.0.1:'+server.address().port,DEBUGAI_SERVER_WORKSPACE_ROOT:root,DEBUGAI_STATE_FILE:path.join(root,'session.json')};
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('bin/debugai-mcp.mjs')],cwd:process.cwd(),env}));
  const request={request_id:crypto.randomUUID(),repo,request:'Review the original contract for API authorization, DB rollback, Bot retry and UI blank form without mutation.',role:'local_reviewer'};
  async function call(op,overrides={}){const r=await client.callTool({name:'debugai_develop',arguments:{operation:op,...request,...overrides}});if(r.isError)return {error:true,payload:JSON.parse(r.content[0].text)};return JSON.parse(r.content[0].text).result;}
  const first=await call('start');assert.equal(first.state,'PLANNING');await call('start');
  let out;for(let i=0;i<400;i++){out=await call('lookup');if(out.execution_finished===true)break;await new Promise(r=>setTimeout(r,15));}
  assert.equal(out.state,'READ_ONLY_VERIFICATION_FAILED',JSON.stringify(out));assert.equal(out.complete,false);assert.equal(out.execution_finished,true);const runId=out.run_id;assert.ok(runId);
  const verification=out.run_status.read_only_verification.verification;assert.equal(verification.verdict,'FAIL');assert.equal(verification.read_only,true);assert.equal(verification.patch_applied,false);
  assert.deepEqual(checks,[{action:'package.test.api',code:0},{action:'package.test.db',code:0},{action:'package.test.bot',code:botDefective?1:0},{action:'package.test.ui',code:1}]);assert.deepEqual(modelCalls,[['local_reviewer','qwen38']]);
  const stored=verification.deterministic_verification.checks.filter(c=>['api','db','bot','ui'].includes(c.domain));assert.equal(stored.length,4);assert.equal(stored.find(c=>c.domain==='ui').node_domain_test_receipt.fail,1);assert.equal(stored.find(c=>c.domain==='bot').node_domain_test_receipt.fail,botDefective?1:0);assert.ok(typeof stored[0].snapshot_manifest_digest==='string'&&stored[0].snapshot_manifest_digest.length===64);assert.ok(stored.every(c=>c.executed&&c.snapshot_manifest_digest===stored[0].snapshot_manifest_digest));
  assert.equal((await call('start')).run_id,runId);assert.equal((await call('lookup',{request:'Different'})).error,true);assert.equal(checks.length,4);assert.equal(authority.personalDevelopmentRequests().length,1);assert.equal(authority.loadDurable(runId).state.run_id,runId);
  for(const [name,v] of Object.entries(originals))assert.equal(fs.readFileSync(path.join(repo,name),'utf8'),v);
 }finally{await client.close();if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}lock.close();fs.rmSync(root,{recursive:true,force:true});}
});
