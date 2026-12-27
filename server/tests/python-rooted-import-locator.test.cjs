"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {createReadOnlyToolRuntime,assertToolResultIntegrity}=require("../control/read-only-tool-runtime-base.js");
const {RepoPolicy}=require("../repo-policy.js");
const hash=s=>crypto.createHash("sha256").update(s).digest("hex");
const interpreter=process.env.DEBUG_AI_PYTHON_AST_COMMAND||"/opt/lord-pydantic/bin/python";
const actual=require("node:child_process").spawnSync(interpreter,["-I","-S","-B","-c","import sys; print('%d.%d'%sys.version_info[:2])"],{encoding:"utf8",timeout:3000});
test("registered Python AST tool traces actual bounded absolute module candidates with explicit source root, forward and reverse",{skip:actual.status!==0||actual.stdout.trim()!=="3.11"?"Pinned CP311 parser unavailable; no qualification claimed":false},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"rooted-python-locator-")),repo=path.join(root,"repo");fs.mkdirSync(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const files={"src/pkg/consumer.py":"from pkg.service import value\nimport pkg.service as service\nfrom . import helper\nimport pkg.safe\n","src/pkg/service.py":"raise RuntimeError('This module must never execute during source inspection')\ndef value(): return 42\n","src/pkg/helper.py":"value=1\n","src/pkg/__init__.py":"","src/pkg/other.py":"import pkg.other\n","rootutil.py":"X=1\n","rootcaller.py":"import rootutil\n","secrets/hidden.py":"PRIVATE_DO_NOT_EXPOSE\n"};
 for(const [p,s] of Object.entries(files)){const f=path.join(repo,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s);}
 fs.symlinkSync("../../secrets/hidden.py",path.join(repo,"src/pkg/safe.py"));fs.symlinkSync("src",path.join(repo,"alias"));
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),runtime=createReadOnlyToolRuntime({repo,repoPolicy:policy,publicGitHubFetch:null});
 const args={role:"code_scout",selectedSkillIds:["failure-scope-reduction"],tool:"dependency.map"};
 const run=async arguments_=>{const result=await runtime.execute({...args,arguments:arguments_});assertToolResultIntegrity(result);return result.data;};
 const input={language:"python",path:"src/pkg/consumer.py",expected_sha256:hash(files["src/pkg/consumer.py"])};
 const old=await run(input);assert.equal(old.imports[0].status,"ABSOLUTE_IMPORT_UNRESOLVED");assert.deepEqual(old.imports[0].candidates,[]);
 const out=await run({...input,source_root:"src"});assert.equal(out.coverage.absolute_candidate_source_root,"src");assert.equal(out.coverage.runtime_import_verified,false);assert.equal(out.coverage.repository_absence_proven,false);
 for(const row of out.imports.slice(0,2)){assert.equal(row.status,"BOUNDED_EXPLICIT_ROOT_ABSOLUTE_MODULE_CANDIDATES");assert.deepEqual(row.candidates,[{path:"src/pkg/service.py",sha256:hash(files["src/pkg/service.py"])}]);}
 assert.equal(out.imports[2].status,"BOUNDED_RELATIVE_MODULE_CANDIDATES");assert.ok(out.imports[2].candidates.some(r=>r.path==="src/pkg/helper.py"));
 assert.equal(out.imports[3].status,"BLOCKED_OR_UNVERIFIED");assert.deepEqual(out.imports[3].candidates,[]);assert.doesNotMatch(JSON.stringify(out),/PRIVATE_DO_NOT_EXPOSE/);
 const incoming=await run({language:"python",direction:"incoming",path:"src/pkg/service.py",expected_sha256:hash(files["src/pkg/service.py"]),path_prefix:"src/pkg",source_root:"src",max_files:12,limit:12});
 assert.equal(incoming.incoming_candidates.length,2);assert.ok(incoming.incoming_candidates.every(x=>x.source_path==="src/pkg/consumer.py"&&x.source_sha256===input.expected_sha256&&x.target_sha256===hash(files["src/pkg/service.py"])&&x.authority==="STATIC_AST_ABSOLUTE_MODULE_CANDIDATE_NOT_RUNTIME_IMPORT"));
 assert.equal(incoming.coverage.call_edges_verified,false);assert.equal(incoming.coverage.repository_absence_proven,false);
 const noRootIncoming=await run({language:"python",direction:"incoming",path:"src/pkg/service.py",expected_sha256:hash(files["src/pkg/service.py"]),path_prefix:"src/pkg",max_files:12});assert.equal(noRootIncoming.incoming_candidates.length,0);
 const atRoot=await run({language:"python",path:"rootcaller.py",expected_sha256:hash(files["rootcaller.py"]),source_root:"."});assert.deepEqual(atRoot.imports[0].candidates,[{path:"rootutil.py",sha256:hash(files["rootutil.py"])}]);
 for(const source_root of ["..","secrets","alias","/tmp","src/../secrets"])await assert.rejects(run({...input,source_root}),/SOURCE_SEARCH_PREFIX/);
 await assert.rejects(run({...input,source_root:"src",expected_sha256:"0".repeat(64)}),/PYTHON_IMPORT_SOURCE_HASH_MISMATCH/);
 await assert.rejects(run({path:"rootcaller.py",source_root:"."}),/DEPENDENCY_MAP_LANGUAGE_INVALID/);
 for(const [n,s] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,n),"utf8"),s);
 console.log("PYTHON_ABSOLUTE_LOCATOR",JSON.stringify({forward:out.imports.slice(0,2).map(x=>x.candidates),incoming:incoming.incoming_candidates.map(x=>x.source_path),runtime_verified:false}));
});

test("Python from-import names retain actual bounded submodule candidates and reverse importers, not attribute execution",{skip:actual.status!==0||actual.stdout.trim()!=="3.11"?"Pinned CP311 parser unavailable; no qualification claimed":false},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"from-python-locator-")),repo=path.join(root,"repo");fs.mkdirSync(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const files={"src/pkg/consumer.py":"from pkg import service as renamed\nfrom .nested import helper\nfrom pkg.service import value\nfrom pkg import *\nfrom pkg import blocked\n","src/pkg/__init__.py":"","src/pkg/service.py":"raise RuntimeError('Not executed by AST inspection')\ndef value():return 42\n","src/pkg/nested/__init__.py":"","src/pkg/nested/helper.py":"X=1\n","root_pkg/__init__.py":"","root_pkg/member.py":"X=2\n","rootcaller.py":"from root_pkg import member\nfrom root_pkg import __init__ as one, __init__ as two\n","src/capped/caller.py":"from pkg import "+Array.from({length:130},(_,i)=>"m"+i).join(", ")+", service\n","secrets/hidden.py":"PRIVATE_FROM_IMPORT_DO_NOT_EXPOSE\n"};
 for(const [p,text] of Object.entries(files)){const f=path.join(repo,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);}
 fs.symlinkSync("../../secrets/hidden.py",path.join(repo,"src/pkg/blocked.py"));
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),runtime=createReadOnlyToolRuntime({repo,repoPolicy:policy,publicGitHubFetch:null}),scope={role:"code_scout",selectedSkillIds:["failure-scope-reduction"]};
 const read=async p=>{const r=await runtime.execute({...scope,tool:"source.read",arguments:{path:p}});assertToolResultIntegrity(r);assert.equal(r.data.sha256,hash(files[p]));return r.data.sha256;};
 const run=async args=>{const r=await runtime.execute({...scope,tool:"dependency.map",arguments:args});assertToolResultIntegrity(r);return r.data;};
 const input={language:"python",path:"src/pkg/consumer.py",expected_sha256:await read("src/pkg/consumer.py"),source_root:"src"};
 const out=await run(input),paths=row=>row.candidates.map(x=>x.path).sort();
 await t.test("forward from-import",async()=>{
 assert.deepEqual(paths(out.imports[0]),["src/pkg/__init__.py","src/pkg/service.py"]);assert.equal(out.imports[0].names[0],"service");
 assert.deepEqual(paths(out.imports[1]),["src/pkg/nested/__init__.py","src/pkg/nested/helper.py"]);
 assert.deepEqual(paths(out.imports[2]),["src/pkg/service.py"]);assert.deepEqual(paths(out.imports[3]),["src/pkg/__init__.py"]);
 assert.equal(out.imports[4].status,"BLOCKED_OR_UNVERIFIED");assert.deepEqual(out.imports[4].candidates,[]);assert.doesNotMatch(JSON.stringify(out),/PRIVATE_FROM_IMPORT_DO_NOT_EXPOSE/);
 assert.equal(out.coverage.runtime_import_verified,false);assert.equal(out.coverage.repository_absence_proven,false);assert.ok(out.coverage.candidate_probes<=128);
 });
 const target="src/pkg/service.py",targetHash=await read(target),base={language:"python",direction:"incoming",path:target,expected_sha256:targetHash,path_prefix:"src/pkg",max_files:12,limit:12};
 const incoming=await run({...base,source_root:"src"});await t.test("reverse absolute from-import",async()=>{assert.equal(incoming.incoming_candidates.length,2);assert.ok(incoming.incoming_candidates.every(r=>r.source_path===input.path&&r.source_sha256===input.expected_sha256&&r.target_sha256===targetHash&&r.authority==="STATIC_AST_ABSOLUTE_MODULE_CANDIDATE_NOT_RUNTIME_IMPORT"));
 assert.equal(incoming.coverage.call_edges_verified,false);assert.equal(incoming.coverage.repository_absence_proven,false);assert.equal((await run(base)).incoming_candidates.length,0);});
 const relative="src/pkg/nested/helper.py",relativeIncoming=await run({...base,path:relative,expected_sha256:await read(relative)});await t.test("reverse relative from-import",async()=>{assert.equal(relativeIncoming.incoming_candidates.length,1);assert.equal(relativeIncoming.incoming_candidates[0].authority,"STATIC_AST_RELATIVE_MODULE_CANDIDATE_NOT_RUNTIME_IMPORT");});
 const rootImport=await run({language:"python",path:"rootcaller.py",expected_sha256:await read("rootcaller.py"),source_root:"."});await t.test("root from-import",async()=>{assert.deepEqual(paths(rootImport.imports[0]),["root_pkg/__init__.py","root_pkg/member.py"]);assert.deepEqual(paths(rootImport.imports[1]),["root_pkg/__init__.py"]);});
 await t.test("literal candidate budget remains bounded and omitted child does not prove absence",async()=>{
  const capped="src/capped/caller.py",cappedInput={language:"python",path:capped,expected_sha256:await read(capped),source_root:"src"};
  const forward=await run(cappedInput);assert.equal(forward.coverage.candidate_limit_reached,true);assert.ok(forward.coverage.candidate_probes<=128);assert.equal(forward.imports[0].candidate_limit_reached,true);assert.equal(forward.coverage.repository_absence_proven,false);
  const reverse=await run({...base,path_prefix:"src/capped",source_root:"src"});assert.deepEqual(reverse.incoming_candidates,[]);assert.equal(reverse.coverage.source_candidate_limit_files,1);assert.equal(reverse.coverage.unverified_target_statements,1);assert.ok(reverse.coverage.candidate_probes<=128);assert.equal(reverse.coverage.repository_absence_proven,false);
 });
 for(const [p,text] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,p),"utf8"),text);
 console.log("PYTHON_FROM_IMPORT_LOCATOR",JSON.stringify({outgoing:out.imports.slice(0,4).map(paths),reverse:incoming.incoming_candidates.length,relative:relativeIncoming.incoming_candidates.length,runtime_verified:false}));
});

if(process.env.B32_NATIVE_FIXTURE==="1")test("actual pinned Scout SDK exposes and executes explicit-root dependency.map via existing registered read-only owner",{timeout:30000},async t=>{
 const http=require("node:http"),{once}=require("node:events"),{createPydanticCandidatePort,scoutSkillCatalog}=require("../control/pydantic-candidate-port.js"),{PERSONAL_MODEL_IDS}=require("../roles.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{contentHash}=require("../../orchestrator/durable-contracts.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-rooted-python-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(path.join(repo,"src/pkg"),{recursive:true});fs.mkdirSync(rt,{mode:0o700});t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const fromName=process.env.B32_FROM_IMPORT_SUBMODULE==="1",source=fromName?"from pkg import service\n":"from pkg.service import value\n",target="def value(): return 42\n";
 if(fromName)fs.writeFileSync(path.join(repo,"src/pkg/__init__.py"),"");
 fs.writeFileSync(path.join(repo,"src/pkg/caller.py"),source);fs.writeFileSync(path.join(repo,"src/pkg/service.py"),target);
 const errors=[],posts=[],records=[],events=new Set();
 const model=PERSONAL_MODEL_IDS.mimo9b;
 const backend=http.createServer(async(req,res)=>{try{
  assert.equal(req.url,"/v1/chat/completions");let raw="";for await(const c of req)raw+=c;const d=JSON.parse(raw);assert.equal(d.model,model);posts.push(d);
  const n=posts.length,tool=d.tools.find(x=>x.function?.name==="dependency_map");assert.ok(tool.function.parameters.properties.source_root);
  const seen=d.messages.filter(m=>m.role==="tool").map(m=>JSON.parse(m.content));
  let call;
  if(n===1)call=["source_read",{path:"src/pkg/caller.py"}];
  if(n===2){assert.equal(seen.at(-1).data.sha256,hash(source));call=["dependency_map",{language:"python",path:"src/pkg/caller.py",expected_sha256:seen.at(-1).data.sha256,source_root:"src"}];}
  if(n===3){if(fromName)console.log("B32_NATIVE_FROM_CANDIDATES",JSON.stringify(seen.at(-1).data.imports[0].candidates.map(row=>row.path)));assert.ok(seen.at(-1).data.imports[0].candidates.some(row=>row.path==="src/pkg/service.py"));call=["source_read",{path:"src/pkg/service.py"}];}
  if(n===4){assert.equal(seen.at(-1).data.sha256,hash(target));call=["dependency_map",{language:"python",direction:"incoming",path:"src/pkg/service.py",expected_sha256:seen.at(-1).data.sha256,source_root:"src",path_prefix:"src/pkg",max_files:12,limit:12}];}
  const msg=call?{role:"assistant",content:null,tool_calls:[{id:"call_"+n,type:"function",function:{name:call[0],arguments:JSON.stringify(call[1])}}]}:{role:"assistant",content:JSON.stringify({relevant_files:["src/pkg/caller.py","src/pkg/service.py"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:["Python runtime resolution and execution unverified"]})};
  if(!call){assert.equal(n,5);assert.equal(seen.at(-1).data.incoming_candidates[0].source_path,"src/pkg/caller.py");}
  const finish=call?"tool_calls":"stop",usage={prompt_tokens:200,completion_tokens:20,total_tokens:220},body={id:"chatcmpl-"+n,created:1,model,object:"chat.completion",choices:[{index:0,message:msg,finish_reason:finish}],usage};
  if(d.stream){const delta={...msg};if(call)delta.tool_calls=delta.tool_calls.map((c,i)=>({index:i,...c}));const meta={id:body.id,created:1,model,object:"chat.completion.chunk"};res.writeHead(200,{"content-type":"text/event-stream"});res.end([ {...meta,choices:[{index:0,delta,finish_reason:null}]},{...meta,choices:[{index:0,delta:{},finish_reason:finish}]},{...meta,choices:[],usage}].map(x=>"data: "+JSON.stringify(x)+"\n\n").join("")+"data: [DONE]\n\n");}
  else{res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(body));}
 }catch(e){errors.push(String(e.stack||e));res.writeHead(500);res.end();}});
 backend.listen(0,"127.0.0.1");await once(backend,"listening");t.after(async()=>{backend.closeAllConnections();await new Promise(r=>backend.close(r));});
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),runtime=createReadOnlyToolRuntime({repo,repoPolicy:policy,publicGitHubFetch:null});
 const port=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(rt),gate:{origin:"http://127.0.0.1:"+backend.address().port,model_id:model,max_output_tokens:1024},apiKey:"fixture-only-not-live",python:interpreter,workerEnv:{PYTHONPATH:""},requestLimit:8});
 const system="Read only. Trace the explicit Python root source candidates; not runtime proof.",user="Inspect src/pkg/caller.py and src/pkg/service.py within source root src, preserve original hashes and unknowns.",selectedSkillIds=["failure-scope-reduction"],tools=["source.read","dependency.map"];
 const base={owner_route_binding:port.route_binding,model,input_digest:contentHash({system,user,selectedSkillIds,tools,skillCatalog:scoutSkillCatalog(user)})},binding={...base,binding_digest:contentHash(base)};
 let saved=null;
 const receipt=await port.dispatchScout({binding,system,user,selectedSkillIds,tools,executeScoutTool:async(tool,arguments_)=>{
  const result=await runtime.execute({role:"code_scout",selectedSkillIds,tool,arguments:arguments_});assertToolResultIntegrity(result);
  const request={tool,arguments:arguments_},record={request,effect_id:"fixture-effect-"+records.length,request_fingerprint:contentHash(request),result};records.push(record);return record;
 },accountDispatch:async id=>{assert.ok(!events.has(id));events.add(id);return{authorized:true};},loadEnvelope:()=>saved,settleEnvelope:async value=>{assert.equal(saved,null);saved=structuredClone(value);return saved;}});
 assert.deepEqual(errors,[]);assert.equal(posts.length,5);assert.equal(records.length,4);assert.equal(receipt.model_calls,5);assert.equal(receipt.tool_calls,4);assert.equal(receipt.authority,"MODEL_ASSESSMENT_ONLY");assert.deepEqual(port.reconcileScout({binding,loadEnvelope:()=>saved}),receipt);assert.equal(posts.length,5);
 assert.equal(records[1].result.data.imports[0].candidates.find(row=>row.path==="src/pkg/service.py").sha256,hash(target));assert.equal(records[3].result.data.incoming_candidates[0].source_sha256,hash(source));
 assert.equal(fs.readFileSync(path.join(repo,"src/pkg/caller.py"),"utf8"),source);assert.equal(fs.readFileSync(path.join(repo,"src/pkg/service.py"),"utf8"),target);
 console.log("B32_NATIVE_SDK",JSON.stringify({posts:posts.length,actual_registered_tools:records.length,physical_model:false,actual_source:true,no_repeat:true}));
});
