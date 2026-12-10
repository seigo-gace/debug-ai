'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {test}=require('node:test');
const {makeToolResult}=require('../control/read-only-tool-runtime-base.js');
const {createReadOnlyToolRuntime}=require('../control/read-only-tool-runtime.js');
const {RepoPolicy}=require('../repo-policy.js');
const {compileInvocation}=require('../control/invocation-compiler.js');
const {runScoutProofAcquire}=require('../control/scout-proof-acquire-port.js');
const {makeScoutContinuationInvoke,beginScoutSourceProofRepair,scoutProofAcquireTargets,invokeScoutProofAcquire}=require('../control/role-work-item/adapters/code-scout-work-item-adapter.js');
const {scoutSourceIssues,toolFingerprint,TOOL_OBSERVATION_MAX_EXCERPT_CHARS}=require('../control/tool-loop.js');

const repo=path.resolve(__dirname,'fixtures/scout-proof-acquire');
const relPath='a.js';
const source=fs.readFileSync(path.join(repo,relPath),'utf8');
const sha=crypto.createHash('sha256').update(source,'utf8').digest('hex');

function makeWorkflowStylePort(repoPath){
  const skills=compileInvocation('code_scout',{task:'Trace bindModel call path'}).selected_skill_ids;
  const runtime=createReadOnlyToolRuntime({repo:repoPath,repoPolicy:new RepoPolicy({workspaceRoot:path.dirname(repoPath),allowlist:path.basename(repoPath)})});
  return async({issues,observations})=>runScoutProofAcquire({
    execute:({tool,arguments:args})=>runtime.execute({role:'code_scout',selectedSkillIds:skills,tool,arguments:args}),
    repoPath:runtime.repo,
    issues,
    observations,
  });
}

test('scoutProofAcquireTargets selects only open unsupported symbol issues',()=>{
  const partial=makeToolResult('source.read',{path:relPath,content:source.slice(0,400),sha256:sha,size:Buffer.byteLength(source,'utf8'),truncated:true,offset_chars:0,next_offset_chars:400,source_length_chars:source.length});
  const observations=[{round:1,results:[{request:{tool:'source.read'},result:partial}]}];
  const issues=[{reason:'UNSUPPORTED_SYMBOL',path:relPath,symbol:'bindModel'},{reason:'MISSING_SOURCE_READ',path:'other.js'}];
  assert.deepEqual(scoutProofAcquireTargets(issues,observations,[]).map(x=>x.symbol),['bindModel']);
});

test('deterministic acquisition admits bindModel span before proof repair model call',async()=>{
  const partial=makeToolResult('source.read',{path:relPath,content:source.slice(0,400),sha256:sha,size:Buffer.byteLength(source,'utf8'),truncated:true,offset_chars:0,next_offset_chars:400,source_length_chars:source.length});
  const task={original_system:'Trace bindModel',original_user:JSON.stringify({task:'Trace bindModel call path'}),completed_tool_observations:[{round:1,results:[{request:{tool:'source.read',arguments:{path:relPath}},result:partial}]}],registered_tool_evidence:[]};
  const ids=[partial.evidence_id],prompt={system:'Continue',user:JSON.stringify({task,registered_evidence:[]})};
  const bad={relevant_files:[relPath],call_path:[`${relPath}:bindModel`],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
  assert.ok(scoutSourceIssues(bad,task.completed_tool_observations).some(x=>x.reason==='UNSUPPORTED_SYMBOL'));
  const progress=beginScoutSourceProofRepair(prompt,ids,[],bad);
  let modelCalls=0;
  const invoke=makeScoutContinuationInvoke(async()=>{modelCalls++;return {status:'COMPLETE',result:bad};},ids,[],makeWorkflowStylePort(repo));
  const out=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(progress))});
  assert.equal(modelCalls,0);
  assert.equal(out.status,'COMPLETE');
  assert.deepEqual(out.result,bad);
});

test('injected port can supply offset read without workflow runtime',async()=>{
  const partial=makeToolResult('source.read',{path:relPath,content:source.slice(0,400),sha256:sha,size:Buffer.byteLength(source,'utf8'),truncated:true,offset_chars:0,next_offset_chars:400,source_length_chars:source.length});
  const observations=[{round:1,results:[{request:{tool:'source.read'},result:partial}]}];
  const issues=[{reason:'UNSUPPORTED_SYMBOL',path:relPath,symbol:'bindModel'}];
  const offset=source.indexOf('function bindModel');
  const fullRead=makeToolResult('source.read',{path:relPath,content:source.slice(Math.max(0,offset-20),offset+200),sha256:sha,size:Buffer.byteLength(source,'utf8'),truncated:true,offset_chars:Math.max(0,offset-20),next_offset_chars:Math.max(0,offset-20)+220,source_length_chars:source.length});
  const port=async()=>({observations:[...observations,{round:2,results:[{request:{tool:'source.read',arguments:{path:relPath,offset_chars:Math.max(0,offset-400),max_chars:TOOL_OBSERVATION_MAX_EXCERPT_CHARS}},result:fullRead,request_fingerprint:toolFingerprint('source.read',{path:relPath,offset_chars:Math.max(0,offset-400),max_chars:TOOL_OBSERVATION_MAX_EXCERPT_CHARS})}]}],evidence_ids:[fullRead.evidence_id],acquired_spans:[{path:relPath,symbol:'bindModel',evidence_id:fullRead.evidence_id}]});
  const prompt={system:'Continue',user:JSON.stringify({task:{original_system:'s',original_user:'{}',completed_tool_observations:observations},registered_evidence:[]})};
  const admitted=[partial.evidence_id];
  const applied=await invokeScoutProofAcquire({prompt,admittedIds:admitted,records:[],issues,observations,port});
  assert.ok(applied.acquired>=1);
  const probe={relevant_files:[relPath],call_path:[`${relPath}:bindModel`],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
  assert.equal(scoutSourceIssues(probe,applied.observations).length,0);
});

test('workflow port integrates read-only runtime over fixture repo',async()=>{
  const partial=makeToolResult('source.read',{path:relPath,content:source.slice(0,400),sha256:sha,size:Buffer.byteLength(source,'utf8'),truncated:true,offset_chars:0,next_offset_chars:400,source_length_chars:source.length});
  const observations=[{round:1,results:[{request:{tool:'source.read'},result:partial}]}];
  const issues=[{reason:'UNSUPPORTED_SYMBOL',path:relPath,symbol:'bindModel'}];
  const acquired=await makeWorkflowStylePort(repo)({issues,observations});
  assert.ok(acquired.evidence_ids.length>=1);
  const probe={relevant_files:[relPath],call_path:[`${relPath}:bindModel`],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
  assert.equal(scoutSourceIssues(probe,acquired.observations).length,0);
});

test('proof repair still requires model when acquisition cannot satisfy symbol',async()=>{
  const partial=makeToolResult('source.read',{path:relPath,content:source.slice(0,400),sha256:sha,size:Buffer.byteLength(source,'utf8'),truncated:true,offset_chars:0,next_offset_chars:400,source_length_chars:source.length});
  const task={original_system:'Trace',original_user:JSON.stringify({task:'Trace'}),completed_tool_observations:[{round:1,results:[{request:{tool:'source.read'},result:partial}]}],registered_tool_evidence:[]};
  const ids=[partial.evidence_id],prompt={system:'Continue',user:JSON.stringify({task,registered_evidence:[]})};
  const bad={relevant_files:[relPath],call_path:[`${relPath}:bindModel`,`${relPath}:missingSymbol`],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
  const progress=beginScoutSourceProofRepair(prompt,ids,[],bad);
  const fixed={...bad,call_path:[`${relPath}:bindModel`,`${relPath}:outer`]};
  let calls=0;
  const invoke=makeScoutContinuationInvoke(async p=>{calls++;assert.equal(p.scoutPageFinal,true);return {status:'COMPLETE',result:{relevant_files:[],call_path:fixed.call_path,excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]}};},ids,[],makeWorkflowStylePort(repo));
  const out=await invoke(prompt,{previousProgress:progress});
  assert.equal(calls,1);
  assert.equal(out.status,'COMPLETE');
  assert.deepEqual(out.result.call_path,fixed.call_path);
});
test('proof receipts are append-only, exact-ID-bound and reusable after continuation restart',async()=>{
  const {validateScoutProofExtension}=require('../control/scout-proof-acquire-port.js');
  const partial=makeToolResult('source.read',{path:relPath,content:source.slice(0,400),sha256:sha,size:Buffer.byteLength(source,'utf8'),truncated:true,offset_chars:0,next_offset_chars:400,source_length_chars:source.length});
  const observations=[{round:1,results:[{request:{tool:'source.read',arguments:{path:relPath}},result:partial}]}];
  const ids=[partial.evidence_id],prompt={system:'Continue',user:JSON.stringify({task:{original_system:'Trace',original_user:JSON.stringify({task:'Trace bindModel'}),completed_tool_observations:observations,registered_tool_evidence:[]},registered_evidence:[]})};
  const candidate={relevant_files:[relPath],call_path:[relPath+':bindModel'],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
  const progress=beginScoutSourceProofRepair(prompt,ids,[],candidate);
  const issues=scoutSourceIssues(candidate,observations);
  const saved=await makeWorkflowStylePort(repo)({issues,observations});
  assert.deepEqual(validateScoutProofExtension(observations,saved.observations),saved.evidence_ids);
  let acquisitions=0,modelCalls=0;
  const restored=makeScoutContinuationInvoke(async()=>{modelCalls++;throw Error('must not infer')},ids,[],async()=>{acquisitions++;throw Error('must not reread')},null,()=>JSON.parse(JSON.stringify(saved.observations)));
  assert.deepEqual(await restored(prompt,{previousProgress:JSON.parse(JSON.stringify(progress))}),{status:'COMPLETE',result:candidate});
  assert.equal(acquisitions,0);assert.equal(modelCalls,0);
  const changed=structuredClone(saved.observations);changed[0].round=0;
  assert.throws(()=>validateScoutProofExtension(observations,changed),/SCOUT_PROOF_OBSERVATION_BINDING_MISMATCH/);
  const forged=async()=>({...saved,evidence_ids:[...saved.evidence_ids,'TRE_'+'f'.repeat(24)]});
  await assert.rejects(invokeScoutProofAcquire({prompt,admittedIds:[...ids],records:[],issues,observations,port:forged}),/SCOUT_RECOVERY_EVIDENCE_NOT_ADMITTED/);
});
