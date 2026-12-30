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

test('saved independent Scout supplement is digest and snapshot bound, without repeating source acquisition',()=>{
  const {restoreSavedScoutProofSpans}=require('../control/scout-proof-acquire-port.js');
  const {readText}=require('../control/read-only-tool-runtime-base.js');
  const partial=makeToolResult('source.read',readText(repo,relPath,{maxChars:400,offsetChars:0}));
  const span=makeToolResult('source.read',readText(repo,relPath,{maxChars:200,offsetChars:source.indexOf('function bindModel')}));
  const original=[{round:1,results:[{request:{tool:'source.read',arguments:{path:relPath}},result:partial}]}];
  const saved={kind:'R2_PINNED_MISSING_SOURCE_SPANS',run_id:'original_run',revision:'original_revision',observations:[{symbol:'function bindModel',result:span}]};
  const bytes=Buffer.from(JSON.stringify(saved)),sha256=crypto.createHash('sha256').update(bytes).digest('hex');
  const input={observations:original,bytes,sha256,runId:saved.run_id,revision:saved.revision};
  const restored=restoreSavedScoutProofSpans(input);
  assert.deepEqual(restored.evidence_ids,[span.evidence_id]);
  assert.deepEqual(restored.observations[0],original[0]);
  const candidate={relevant_files:[relPath],call_path:[relPath+':bindModel'],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
  assert.equal(scoutSourceIssues(candidate,restored.observations).length,0);
  assert.throws(()=>restoreSavedScoutProofSpans({...input,revision:'other'}),/SCOUT_SAVED_PROOF_BINDING_MISMATCH/);
  assert.throws(()=>restoreSavedScoutProofSpans({...input,bytes:Buffer.concat([bytes,Buffer.from(' ')])}),/SCOUT_SAVED_PROOF_BINDING_MISMATCH/);
  const wrong={...saved,observations:[{symbol:'function bindModel',result:makeToolResult('source.read',{...span.data,sha256:'f'.repeat(64)})}]};
  const wrongBytes=Buffer.from(JSON.stringify(wrong));
  assert.throws(()=>restoreSavedScoutProofSpans({...input,bytes:wrongBytes,sha256:crypto.createHash('sha256').update(wrongBytes).digest('hex')}),/SCOUT_SAVED_PROOF_BINDING_MISMATCH/);
});

test("wrong-file Scout symbol retains actual cross-file call and definition excerpts; LSP locators do not assert an edge",async()=>{
 const a="const m=require('./b.js'); function entry(){return m.invokeDirect();}",b="function bindModel(){return 1;} exports.invokeDirect=()=>bindModel();";
 const read=(path,content)=>makeToolResult("source.read",{path,content,sha256:crypto.createHash("sha256").update(content).digest("hex"),size:Buffer.byteLength(content),offset_chars:0,source_length_chars:content.length,next_offset_chars:null,truncated:false});
 const ar=read("a.js",a),br=read("b.js",b);
 const lsp=makeToolResult("symbol.lookup",{path:"b.js",symbol:"bindModel",mode:"references",source_sha256:br.data.sha256,source_offset_chars:b.indexOf("bindModel"),authority:"EXACT_SOURCE_LOCATION_NOT_CALL_EDGE",locations:[{path:"b.js",range:{start:{line:0,character:9},end:{line:0,character:18}}}]});
 const observations=[{round:1,results:[ar,br,lsp].map(result=>({request:{tool:result.tool},result}))}];
 const ids=[ar,br,lsp].map(r=>r.evidence_id),task={original_system:"Trace call",original_user:JSON.stringify({task:"Trace entry to bindModel"}),completed_tool_observations:observations,registered_tool_evidence:[]};
 const candidate={relevant_files:["a.js","b.js"],call_path:["a.js:entry","a.js:bindModel"],excluded_files:[],unknowns:[],claims:[],contract_mismatch:null};
 const prompt={system:"Continue",user:JSON.stringify({task,registered_evidence:[]})};
 let calls=0;
 const invoke=makeScoutContinuationInvoke(async p=>{
  calls++;const input=JSON.parse(p.user);
  assert.ok(input.unresolved_source_spans.some(s=>s.path==="a.js"&&s.content.includes("m.invokeDirect()")));
  assert.ok(input.unresolved_source_spans.some(s=>s.path==="b.js"&&s.location_kind==="ALTERNATE_OBSERVED_SYMBOL_LOCATION"&&s.content.includes("()=>bindModel()")));
  assert.equal(input.relationship_locators[0].authority,"SOURCE_NAVIGATION_ONLY_NOT_DYNAMIC_CALL_EDGE");
  return {status:"COMPLETE",result:{relevant_files:[],call_path:["a.js:entry","b.js:invokeDirect","b.js:bindModel"],excluded_files:[],unknowns:[],claims:[],contract_mismatch:null}};
 },ids,[]);
 const out=await invoke(prompt,{previousProgress:beginScoutSourceProofRepair(prompt,ids,[],candidate)});
 assert.equal(calls,1);assert.equal(out.status,"COMPLETE");assert.deepEqual(out.result.call_path,["a.js:entry","b.js:invokeDirect","b.js:bindModel"]);
});

test("restored exact navigation rejects modified position, unrelated source and unbound dependency without re-acquisition",()=>{
 const {restoreSavedScoutNavigation}=require('../control/scout-proof-acquire-port.js');
 const content='function bindModel(){return 1;}';
 const r=makeToolResult('source.read',{path:'a.js',content,sha256:crypto.createHash('sha256').update(content).digest('hex'),size:content.length,offset_chars:0,truncated:false});
 const base=[{round:1,results:[{request:{tool:'source.read'},result:r}]}];
 const data={path:'a.js',symbol:'bindModel',mode:'definition',source_sha256:r.data.sha256,source_offset_chars:9,authority:'EXACT_SOURCE_LOCATION_NOT_CALL_EDGE',locations:[]};
 const nav={authority:'PINNED_ORIGINAL_SOURCE_NAVIGATION_NOT_DYNAMIC_CALL_PROOF',run_id:'old',results:[{file:'a.js',symbol:'bindModel',mode:'definition',source_evidence_id:r.evidence_id,receipt:makeToolResult('symbol.lookup',data)},{file:'a.js',tool:'dependency.map',receipt:makeToolResult('dependency.map',{path:'a.js',sha256:r.data.sha256,local_candidates:[]})}]};
 function restore(v){const bytes=Buffer.from(JSON.stringify(v));return restoreSavedScoutNavigation({observations:base,bytes,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),runId:'old'});}
 const got=restore(nav);assert.equal(got.evidence_ids.length,2);assert.deepEqual(got.observations[0],base[0]);
 const wrong=structuredClone(nav);wrong.results[0].receipt=makeToolResult('symbol.lookup',{...data,source_offset_chars:0});assert.throws(()=>restore(wrong),/SCOUT_SAVED_NAVIGATION_BINDING_MISMATCH/);
 const dep=structuredClone(nav);dep.results[1].receipt=makeToolResult('dependency.map',{path:'a.js',sha256:'f'.repeat(64),local_candidates:[]});assert.throws(()=>restore(dep),/SCOUT_SAVED_NAVIGATION_BINDING_MISMATCH/);
});

test("navigation-assisted Scout repair supplies contiguous local windows instead of resending entire source pages",async()=>{
 const padding="// "+ "unrelated ".repeat(160)+"\n",a=padding+"function entry(){return m.invokeDirect();}\n"+padding,b=padding+"function bindModel(){return 1;} exports.invokeDirect=()=>bindModel();\n"+padding;
 const read=(path,content)=>makeToolResult("source.read",{path,content,sha256:crypto.createHash("sha256").update(content).digest("hex"),size:Buffer.byteLength(content),offset_chars:0,source_length_chars:content.length,next_offset_chars:null,truncated:false});
 const ar=read("a.js",a),br=read("b.js",b);
 const lsp=makeToolResult("symbol.lookup",{path:"a.js",symbol:"invokeDirect",mode:"definition",source_sha256:ar.data.sha256,source_offset_chars:a.indexOf("invokeDirect"),authority:"EXACT_SOURCE_LOCATION_NOT_CALL_EDGE",locations:[{path:"b.js",range:{start:{line:1,character:40},end:{line:1,character:52}}}]});
 const observations=[{round:1,results:[ar,br,lsp].map(result=>({request:{tool:result.tool},result}))}];
 const ids=[ar,br,lsp].map(r=>r.evidence_id),task={original_system:"Trace call",original_user:JSON.stringify({task:"Trace entry to bindModel"}),completed_tool_observations:observations,registered_tool_evidence:[]};
 const candidate={relevant_files:["a.js","b.js"],call_path:["a.js:entry","a.js:bindModel"],excluded_files:[],unknowns:[],claims:[],contract_mismatch:null};
 const prompt={system:"Continue",user:JSON.stringify({task,registered_evidence:[]})};
 const invoke=makeScoutContinuationInvoke(async p=>{
  const data=JSON.parse(p.user),spans=data.unresolved_source_spans;
  assert.ok(spans.some(s=>s.path==="a.js"&&s.content.includes("m.invokeDirect()")));
  assert.ok(spans.some(s=>s.path==="b.js"&&s.content.includes("()=>bindModel()")));
  assert.ok(spans.reduce((sum,s)=>sum+s.content.length,0)<1500);
  for(const s of spans)assert.equal(s.content,(s.path==="a.js"?a:b).slice(s.offset_chars,s.offset_chars+s.content.length));
  assert.ok(data.actual_source_locators.every(r=>!Object.hasOwn(r,"exact_symbol_locators")));
  return {status:"COMPLETE",result:{relevant_files:[],call_path:["a.js:entry","b.js:invokeDirect","b.js:bindModel"],excluded_files:[],unknowns:[],claims:[],contract_mismatch:null}};
 },ids,[]);
 const out=await invoke(prompt,{previousProgress:beginScoutSourceProofRepair(prompt,ids,[],candidate)});
 assert.equal(out.status,"COMPLETE");
});

test('quote-only Scout repair preserves ordered call path and supplements one actual file at a time',async()=>{
  const a=makeToolResult('source.read',{path:'a.js',content:'function invokeDirect(){ return bindModel(); }',sha256:'a'.repeat(64),truncated:false});
  const b=makeToolResult('source.read',{path:'b.js',content:'function bindModel(){ return 1; }',sha256:'b'.repeat(64),truncated:false});
  const observations=[{round:1,results:[{result:a},{result:b}]}],ids=[a.evidence_id,b.evidence_id];
  const task={original_system:'Trace actual call edges',original_user:JSON.stringify({task:'Trace exact file:symbol nodes and exact source quotes'}),completed_tool_observations:observations,registered_tool_evidence:[]};
  const prompt={system:'Continue',user:JSON.stringify({task,registered_evidence:[]})};
  const candidate={relevant_files:['a.js','b.js'],call_path:['a.js:invokeDirect','b.js:bindModel'],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
  const initial=beginScoutSourceProofRepair(prompt,ids,[],candidate);
  const part=(r,statement,quote)=>({relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[{type:'INFERENCE',statement,evidence_refs:[r.evidence_id],comparison:{condition:'read-only source trace',expected:'trace exact invocation',observed:quote,requirement_quote:'exact source quotes',source_ref:r.evidence_id,source_quote:quote}}]});
  let calls=0,fixedSystem=null;
  const invoke=makeScoutContinuationInvoke(async p=>{
    const x=JSON.parse(p.user);calls++;assert.equal(p.scoutPageFinal,true);assert.deepEqual(x.ordered_call_path,candidate.call_path);assert.equal(typeof x.step_policy,"string");assert.ok(x.step_policy.length>0);if(fixedSystem!==null)assert.equal(p.system,fixedSystem);fixedSystem=p.system;
    if(calls===1){assert.equal(x.implementation_file,'a.js');assert.equal(x.source_spans[0].content,a.data.content);return{status:'COMPLETE',result:part(a,'a.js contains the invocation','return bindModel();')};}
    assert.equal(x.implementation_file,'b.js');return{status:'COMPLETE',result:part(b,'b.js contains the definition','function bindModel(){ return 1; }')};
  },ids,[]);
  const mid=await invoke(prompt,{previousProgress:initial});assert.equal(mid.status,'CONTINUE');assert.deepEqual(mid.progress.scout_recovery.proof_repair.candidate.call_path,candidate.call_path);
  const malicious=makeScoutContinuationInvoke(async()=>({status:'COMPLETE',result:{...part(b,'b.js','return 1;'),call_path:['b.js:bindModel']}}),ids,[]);
  await assert.rejects(malicious(prompt,{previousProgress:structuredClone(mid.progress)}),/SCOUT_RECOVERY_SOURCE_PROOF_INCOMPLETE/);
  const out=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(mid.progress))});assert.equal(out.status,'COMPLETE');assert.equal(calls,2);assert.deepEqual(out.result.call_path,candidate.call_path);assert.deepEqual(out.result.relevant_files,candidate.relevant_files);assert.equal(out.result.claims.length,2);
});

test("file-only Scout repair supplies actual source bytes for symbol and quote correction",async()=>{
 const source="function entry(){return worker();} function worker(){return 1;}";
 const read=makeToolResult("source.read",{path:"a.js",content:source,sha256:crypto.createHash("sha256").update(source).digest("hex"),size:Buffer.byteLength(source),offset_chars:0,source_length_chars:source.length,next_offset_chars:null,truncated:false});
 const observations=[{round:1,results:[{result:read}]}],ids=[read.evidence_id];
 const task={original_system:"Trace source",original_user:JSON.stringify({task:"Trace exact file:symbol nodes and exact source quotes"}),completed_tool_observations:observations,registered_tool_evidence:[]};
 const prompt={system:"Continue",user:JSON.stringify({task,registered_evidence:[]})},candidate={relevant_files:["a.js"],call_path:["a.js"],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const previousProgress=beginScoutSourceProofRepair(prompt,ids,[],candidate);
 let calls=0;
 const invoke=makeScoutContinuationInvoke(async p=>{
  calls++;const x=JSON.parse(p.user),locator=x.actual_source_locators.find(v=>v.evidence_id===read.evidence_id);
  assert.equal(locator.source_span.content,source);assert.equal(locator.source_span.offset_chars,0);assert.equal(locator.source_span.sha256,read.data.sha256);
  return {status:"COMPLETE",result:{...candidate,call_path:["a.js:entry","a.js:worker"],claims:[{type:"INFERENCE",statement:"entry invokes worker",evidence_refs:ids,comparison:{condition:"source trace",expected:"qualified invocation",observed:"return worker();",requirement_quote:"exact source quotes",source_ref:read.evidence_id,source_quote:"return worker();"}}]}};
 },ids,[]);
 const out=await invoke(prompt,{previousProgress});
 assert.equal(out.status,"COMPLETE");assert.equal(calls,1);assert.deepEqual(out.result.call_path,["a.js:entry","a.js:worker"]);
});


test("authenticated file-only repair projects exact saved excerpts without replaying surrounding receipts",async()=>{
 const a="function entry(){return worker();}",b="function worker(){return 1;}",padding="// "+"z".repeat(1200)+"\n";
 const read=(path,content)=>makeToolResult("source.read",{path,content,sha256:crypto.createHash("sha256").update(content).digest("hex"),size:Buffer.byteLength(content),offset_chars:0,source_length_chars:content.length,next_offset_chars:null,truncated:false});
 const ar=read("a.js",padding+a+padding),br=read("b.js",padding+b+padding);
 const observations=[{round:1,results:[{result:ar},{result:br}]}],ids=[ar.evidence_id,br.evidence_id];
 const projection=[[ar,a],[br,b]].map(([r,excerpt])=>({evidence_id:r.evidence_id,path:r.data.path,source_sha256:r.data.sha256,offset_chars:r.data.content.indexOf(excerpt),source_excerpt:excerpt}));
 const task={original_system:"Trace actual call edges",original_user:JSON.stringify({task:"Trace exact file:symbol nodes and exact source quotes"}),completed_tool_observations:observations,registered_tool_evidence:[]};
 const prompt={system:"Continue",user:JSON.stringify({task,registered_evidence:[]})},candidate={relevant_files:["a.js","b.js"],call_path:["a.js","b.js"],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const initial=beginScoutSourceProofRepair(prompt,ids,[],candidate);
 const claim=(r,quote,statement)=>({type:"INFERENCE",statement,evidence_refs:[r.evidence_id],comparison:{condition:"source trace",expected:"qualified source path",observed:quote,requirement_quote:"exact source quotes",source_ref:r.evidence_id,source_quote:quote}});
 let calls=0;
 const fn=async p=>{calls++;const x=JSON.parse(p.user);
  const empty={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],claims:[],contract_mismatch:null};
  if(calls===1){assert.equal(p.scoutRepairScope,"call_path");assert.deepEqual(x.actual_source_locators.map(v=>v.source_span.content),[a,b]);assert.equal(p.user.includes("z".repeat(100)),false);return {status:"COMPLETE",result:{...empty,call_path:["a.js:entry","b.js:worker"]}};}
  assert.equal(p.scoutRepairScope,"quote");assert.deepEqual(x.ordered_call_path,["a.js:entry","b.js:worker"]);
  return {status:"COMPLETE",result:{...empty,claims:[x.implementation_file==="a.js"?claim(ar,"return worker();","entry invokes worker"):claim(br,b,"worker definition is present")]}};
 };
 const invoke=makeScoutContinuationInvoke(fn,ids,[],null,null,null,projection);
 let out=await invoke(prompt,{previousProgress:initial});assert.equal(out.status,"CONTINUE");assert.equal(calls,1);
 assert.ok(out.progress.scout_recovery.proof_repair.issues.every(i=>i.reason==="REQUIRED_SOURCE_QUOTE_MISSING"));
 while(out.status==="CONTINUE")out=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(out.progress))});
 assert.equal(out.status,"COMPLETE");assert.equal(calls,3);assert.deepEqual(out.result.relevant_files,candidate.relevant_files);assert.equal(out.result.claims.length,2);
 const forged=structuredClone(projection);forged[0].source_excerpt="invented";
 await assert.rejects(makeScoutContinuationInvoke(fn,ids,[],null,null,null,forged)(prompt,{previousProgress:initial}),/SCOUT_RECOVERY_PROJECTION_INVALID/);
 await assert.rejects(makeScoutContinuationInvoke(fn,ids,[],null,null,null,projection.slice(0,1))(prompt,{previousProgress:initial}),/SCOUT_RECOVERY_PROJECTION_INVALID/);
 assert.equal(calls,3);
});
