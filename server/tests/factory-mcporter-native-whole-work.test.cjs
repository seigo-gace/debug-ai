"use strict";
// Optional whole-work qualification: actual complete original MCPorter CLI,
// existing MCP/CLI/HTTP, native Pydantic Coder + real Core Gate with a scripted
// model, actual sandbox-job commands over an explicit synthetic OS transport,
// independent Qwen adapter HTTP response fixture. No production endpoints.
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto"),http=require("node:http"),{once}=require("node:events"),{promisify}=require("node:util");
const execFile=promisify(cp.execFile);
const {RepoPolicy}=require("../repo-policy"),{RunAuthority}=require("../run-authority"),{PatchService}=require("../patch-service"),{RuntimeEvidenceStore}=require("../runtime-evidence");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock"),{DurableFileIO}=require("../../orchestrator/durable-file-io");
const {createWorkflow}=require("../workflow"),{createServer}=require("../http"),{createPersonalDevelopmentApi}=require("../personal-development-api");
const {createSandboxVerificationLane}=require("../control/sandbox-verification"),{runPreparedSandboxJob}=require("../control/sandbox-runtime");
const {createPydanticCandidatePort}=require("../control/pydantic-candidate-port"),{createAiCoreAdapter}=require("../adapters/ai-core"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles");
const parseEnvelope=stdout=>{const stack=[JSON.parse(stdout)];while(stack.length){const item=stack.pop();if(!item)continue;if(typeof item==="object"){if(["debugai.mcp-result/v1","debugai.mcp-error/v1"].includes(item.schema))return item;stack.push(...Object.values(item));}else if(typeof item==="string"){try{stack.push(JSON.parse(item));}catch{}}}throw Error("MCP_LORD_ENVELOPE_MISSING");};
test("whole direct original MCPorter -> MCP/CLI/HTTP -> native Coder -> actual cross-domain red/green -> independent review and durable candidate-only delivery",{timeout:180000,skip:process.env.MCPORTER_NATIVE_WHOLE_FIXTURE!=="1"?"optional exact MCPorter/native Core fixture not enabled":false},async t=>{
 const pythonPackage=process.env.MCPORTER_WHOLE_PYTHON_PACKAGE==="1",mixed=process.env.MCPORTER_WHOLE_MIXED==="1",batsMode=mixed||process.env.MCPORTER_WHOLE_BATS==="1",ts7=process.env.MCPORTER_WHOLE_TS7==="1",ui=process.env.MCPORTER_WHOLE_UI==="1",phase=process.env.MCPORTER_WHOLE_RESTART_PHASE||null;
 assert.ok(!pythonPackage||mixed,"package fixture requires mixed whole-work lane");
 assert.ok([batsMode,ts7,ui].filter(Boolean).length<=1&&!(mixed&&process.env.MCPORTER_WHOLE_BATS==="1"),"whole-work fixture modes are exclusive");
 if(process.env.MCPORTER_WHOLE_RESTART==="1"&&!phase){
  const shared=fs.mkdtempSync(path.join(os.tmpdir(),"lord-mcporter-native-restart-"));
  try{
   const {NODE_TEST_CONTEXT,...childEnv}=process.env;const spawn=async phase=>{try{return await execFile(process.execPath,[__filename],{cwd:process.cwd(),env:{...childEnv,MCPORTER_WHOLE_RESTART_PHASE:phase,MCPORTER_WHOLE_RESTART_ROOT:shared},timeout:120000,maxBuffer:16*1024*1024});}catch(e){return e;}};
   const initial=await spawn("initial");assert.equal(initial.code,73,initial.stdout+initial.stderr);
   const marker=JSON.parse(fs.readFileSync(path.join(shared,"restart.json"),"utf8"));assert.equal(marker.nativeCalls,2);assert.equal(marker.model_dispatches,mixed?12:8);assert.equal(marker.reviewCalls.length,0);assert.equal(marker.checks.filter(x=>x.action===(batsMode?"shell.bats":ts7?"typescript.typecheck":ui?"package.test.ui":"package.test.bot")).at(-1).code,1);if(mixed){assert.equal(marker.checks.filter(x=>x.action==="python.unittest").at(-1).code,1);console.log(initial.stdout);}
   const recovery=await spawn("recover");assert.equal(recovery.code,undefined,recovery.stdout+recovery.stderr);console.log(recovery.stdout);
  }finally{fs.rmSync(shared,{recursive:true,force:true});}
  return;
 }
 const root=phase?process.env.MCPORTER_WHOLE_RESTART_ROOT:fs.mkdtempSync(path.join(os.tmpdir(),"lord-mcporter-native-whole-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime"),jobRoot=path.join(root,"jobs"),home=path.join(root,"home");
 if(phase!=="recover"){for(const dir of mixed?["src","tests","test",...(pythonPackage?["tests/api","tests/db"]:[])]:["src","tests/api","tests/db","tests/bot",...(ui?["tests/ui"]:[]),...(batsMode?["test"]:[])])fs.mkdirSync(path.join(repo,dir),{recursive:true});fs.mkdirSync(rt,{mode:0o700});fs.mkdirSync(home,{mode:0o700});}
 const shellSource=(output,exit)=>'#!/usr/bin/env bash\nif [ "$1" = "--check" ]; then printf "%s\\n" "'+output+'"; else exit '+exit+'; fi\n';
 const originals=batsMode?{
  "src/cli.sh":shellSource("wrong",0),
  "test/cli.bats":'@test "valid CLI contract" { run bash src/cli.sh --check; [ "$status" -eq 0 ]; [ "$output" = "ready" ]; }\n',
  "tests/exit.bats":'@test "invalid CLI contract" { run bash src/cli.sh invalid; [ "$status" -eq 2 ]; }\n'
 }:ts7?{
  "package.json":JSON.stringify({name:"ts-fixture",version:"1.0.0",private:true,scripts:{typecheck:"tsc --noEmit"},devDependencies:{typescript:"7.0.2"}}),
  "tsconfig.json":JSON.stringify({compilerOptions:{strict:true,noEmit:true,target:"ES2022",module:"CommonJS",types:[]},files:["src/value.ts","src/consumer.ts"]}),
  "src/value.ts":'export const value: number = "wrong";\n',
  "src/consumer.ts":'import {value} from "./value"; export const result: number = value+1;\n'
 }:{
  "package.json":JSON.stringify({name:"fixture",private:true,scripts:{"test:api":"node --test tests/api/auth.test.cjs","test:db":"node --test tests/db/rollback.test.cjs","test:bot":"node --test tests/bot/retry.test.cjs"}}),
  "src/handler.cjs":"exports.api=req=>new Response(req.headers.get('authorization')===('Bearer'+' fixture')?'ok':'denied',{status:req.headers.get('authorization')===('Bearer'+' fixture')?200:401});exports.bot=async(u,seen,reply)=>{if(seen.has(u.id))return 'DUPLICATE';await reply(u.id);return 'OK';};\n",
  "tests/api/auth.test.cjs":"const test=require('node:test'),assert=require('node:assert/strict'),{api}=require('../../src/handler.cjs');test('actual API auth boundary',async()=>{assert.equal(api(new Request('http://fixture/')).status,401);const r=api(new Request('http://fixture/',{headers:{authorization:'Bearer fixture'}}));assert.equal(r.status,200);assert.equal(await r.text(),'ok');});",
  "tests/db/rollback.test.cjs":"const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');test('actual SQLite transactional rollback',()=>{const db=new DatabaseSync(':memory:');try{db.exec('CREATE TABLE t(id INTEGER); BEGIN; INSERT INTO t VALUES(1); ROLLBACK;');assert.equal(db.prepare('SELECT count(*) AS n FROM t').get().n,0);}finally{db.close();}});",
  "tests/bot/retry.test.cjs":"const test=require('node:test'),assert=require('node:assert/strict'),{bot}=require('../../src/handler.cjs');test('same event must not duplicate local Bot reply',async()=>{const seen=new Set(),replies=[],u={id:42};assert.equal(await bot(u,seen,async id=>replies.push(id)),'OK');assert.equal(await bot(u,seen,async id=>replies.push(id)),'DUPLICATE');assert.deepEqual(replies,[42]);});"
 };
 if(mixed){
  originals["value.py"]="def value():\n    return 1\n";
  originals["tests/test_value.py"]="import unittest\nfrom value import value\nclass T(unittest.TestCase):\n def test_value(self): self.assertEqual(value(),2)\n";
  originals["tests/test_api.py"]="import unittest\nfrom urllib.parse import parse_qs\nfrom value import value\nclass T(unittest.TestCase):\n def test_query(self): self.assertEqual(parse_qs('answer='+str(value()))['answer'],['2'])\n";
  originals["tests/test_db.py"]="import sqlite3, unittest\nclass T(unittest.TestCase):\n def test_rollback(self):\n  with sqlite3.connect(':memory:') as con:\n   con.execute('create table t(n integer)')\n   con.execute('insert into t values(1)')\n   con.rollback()\n   self.assertEqual(con.execute('select count(*) from t').fetchone()[0],0)\n";
  if(pythonPackage){
   originals["tests/__init__.py"]="";
   originals["tests/api/__init__.py"]="";
   originals["tests/db/__init__.py"]="";
   originals["tests/api/test_contract.py"]=originals["tests/test_api.py"];
   originals["tests/db/test_contract.py"]=originals["tests/test_db.py"];
   delete originals["tests/test_api.py"];delete originals["tests/test_db.py"];
  }
 }
 if(ui){
  const pkg=JSON.parse(originals["package.json"]);pkg.scripts["test:ui"]="node --test tests/ui/form.test.cjs";originals["package.json"]=JSON.stringify(pkg);
  originals["src/handler.cjs"]+="exports.submit=body=>new URLSearchParams(body).get('title')||'';exports.render=title=>'<output>'+title+'</output>';\n";
  originals["tests/ui/form.test.cjs"]="const test=require('node:test'),assert=require('node:assert/strict'),{submit,render}=require('../../src/handler.cjs');test('deterministic form decoding',()=>assert.equal(render(submit('title=hello%20world')),'<output>hello world</output>'));test('blank form is rejected',()=>assert.equal(render(submit('title=')),'<output role=\"alert\">Required</output>'));";
 }
 if(phase!=="recover")for(const [name,text] of Object.entries(originals))fs.writeFileSync(path.join(repo,name),text);
 const git=(...args)=>cp.execFileSync("git",["-C",repo,...args],{stdio:"pipe"});if(phase!=="recover"){git("init","-q");git("add",".");git("-c","user.email=fixture@example.invalid","-c","user.name=Fixture","commit","-qm","original");}
 const batsRoot=batsMode?path.resolve("vendor/bats-core"):null,bats=batsRoot?path.join(batsRoot,"bin/bats"):null;
 if(batsMode){
  // Direct reuse of complete pinned upstream executable closure. Compare
  // every admitted original runtime byte/mode, not a version string alone.
  const provenance=JSON.parse(fs.readFileSync(path.join(batsRoot,"DEBUGAI_PROVENANCE.json"),"utf8")),sha=b=>crypto.createHash("sha256").update(b).digest("hex");
  assert.equal(provenance.tag,"v1.12.0");assert.equal(provenance.source,"https://github.com/bats-core/bats-core/tree/713504bc0224a19b3d7c7958c18dc07f64f54b44");
  const actualFiles=[];const walk=(rel="")=>{for(const ent of fs.readdirSync(path.join(batsRoot,rel),{withFileTypes:true})){const name=path.posix.join(rel,ent.name);if(ent.isDirectory())walk(name);else{assert.ok(ent.isFile());if(!["DEBUGAI_PROVENANCE.json",".gitattributes"].includes(name))actualFiles.push(name);}}};walk();assert.deepEqual(actualFiles.sort(),provenance.files.map(x=>x.path).sort());
  for(const f of provenance.files){const full=path.join(batsRoot,f.path),data=fs.readFileSync(full),st=fs.statSync(full);assert.equal(data.length,f.bytes);assert.equal(sha(data),f.sha256);assert.equal(st.mode&0o777,Number(f.mode));}
  assert.equal(sha(fs.readFileSync(bats)),"6b04c75d2657f2059dcd239a59be892d56c6b4603afdf1bc90a63f9ecbf70a7c");assert.match(cp.execFileSync(bats,["--version"],{encoding:"utf8"}),/Bats 1\.12\.0/);
  if(!mixed||phase!=="recover")for(const rel of ["test/cli.bats","tests/exit.bats"]){
    const original=cp.spawnSync(bats,["--formatter","tap",rel],{cwd:repo,encoding:"utf8",timeout:15000,shell:false,env:{PATH:process.env.PATH,HOME:home,LC_ALL:"C"}});
    assert.equal(original.status,1,original.stdout+original.stderr);const r=require("../../orchestrator/shell-bats-verification.js").shellBatsReceipt(original.stdout);
    assert.equal(r.status,"FAIL");assert.equal(r.planned,1);assert.equal(r.executed,1);assert.equal(r.failed,1);console.log("BATS_ORIGINAL_RED",JSON.stringify({path:rel,receipt:r,tap:original.stdout}));
  }
 }
 const pythonPaths=pythonPackage?["tests/api/test_contract.py","tests/db/test_contract.py","tests/test_value.py"]:["tests/test_api.py","tests/test_db.py","tests/test_value.py"];
 if(mixed&&phase!=="recover"){
  const py=require("../../orchestrator/python-verification.js"),action=py.resolvePythonTest(repo,{});assert.deepEqual(action.required_paths,pythonPaths);if(pythonPackage){const scope=py.discoverPythonChecks(repo);assert.equal(scope.package_scope,py.PACKAGE_SCOPE);assert.deepEqual([...scope.snapshot_required_paths].sort(),[...pythonPaths,"tests/__init__.py","tests/api/__init__.py","tests/db/__init__.py"].sort());assert.match(action.label,/one-level test package/);console.log("PYTHON_PACKAGE_ORIGINAL_SCOPE",JSON.stringify(scope));}
  const original=cp.spawnSync(action.command,action.args,{cwd:repo,encoding:"utf8",timeout:15000,shell:false,env:{PATH:process.env.PATH,HOME:home,LC_ALL:"C"}});assert.equal(original.status,1,original.stdout+original.stderr);
  const receipt=py.pythonTestReceipt(original.stdout,pythonPaths);assert.equal(receipt.status,"FAIL");assert.equal(receipt.failures,2);assert.equal(receipt.file_coverage.declared,3);assert.equal(receipt.file_coverage.fully_executed,3);console.log("PYTHON_ORIGINAL_RED",JSON.stringify(receipt));
 }
 const compilerRuntime=ts7?path.join(root,"compiler-owner"):undefined;
 if(ts7){
  const tsc=require("../../orchestrator/typescript-native-verification.js"),{writeSandboxDependencyProvenance}=require("../control/sandbox-artifact-provision.js");
  if(phase!=="recover"){fs.mkdirSync(compilerRuntime);fs.copyFileSync(path.resolve("package.json"),path.join(compilerRuntime,"package.json"));fs.symlinkSync(fs.realpathSync(path.resolve("node_modules")),path.join(compilerRuntime,"node_modules"),"dir");writeSandboxDependencyProvenance({repositoryRoot:compilerRuntime});}
  // Execute the exact validated native compiler against pristine original
  // scope before the whole-work candidate. No npm or repository command.
  const originalCheck=tsc.resolveTypeScriptCheck(repo,{},compilerRuntime);assert.ok(originalCheck.compiler,originalCheck.qualification_reason);
  const initial=cp.spawnSync(originalCheck.command,originalCheck.args,{cwd:repo,encoding:"utf8",timeout:15000,env:{PATH:process.env.PATH,HOME:home,LC_ALL:"C"},shell:false});assert.equal(initial.status,1,initial.stdout+initial.stderr);assert.match(initial.stdout,/TS2322/);
  const originalReceipt=tsc.compilerReceipt(originalCheck,repo,initial,1,false);assert.equal(originalReceipt.compiler_execution_verified,true);assert.equal(originalReceipt.diagnostics,1);assert.deepEqual(originalReceipt.observed_files,["src/value.ts","src/consumer.ts"]);console.log("TS7_ORIGINAL_RED",JSON.stringify(originalReceipt));
 }else if(!batsMode){const initial=cp.spawnSync(process.execPath,["--test","tests/bot/retry.test.cjs"],{cwd:repo,encoding:"utf8",timeout:10000,env:{PATH:process.env.PATH,HOME:home,LC_ALL:"C"}});assert.equal(initial.status,1,initial.stdout+initial.stderr);}
 if(ui){const initialUi=cp.spawnSync(process.execPath,["--test","tests/ui/form.test.cjs"],{cwd:repo,encoding:"utf8",timeout:10000,env:{PATH:process.env.PATH,HOME:home,LC_ALL:"C"}});assert.equal(initialUi.status,1,initialUi.stdout+initialUi.stderr);assert.match(initialUi.stdout,/blank form is rejected/);}
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")}),policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt),patchService=new PatchService({runtimeRoot:rt,repoPolicy:policy});
 const marker=phase==="recover"?JSON.parse(fs.readFileSync(path.join(root,"restart.json"),"utf8")):null;
 const checks=marker?[...marker.checks]:[],reviewCalls=[],errors=[];let nativeCalls=marker?.nativeCalls||0,nativeReconciles=0;
 if(phase==="initial"){const commit=authority.commitDurable.bind(authority);authority.commitDurable=async args=>{
  const target=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith("graph_verify_progress_")&&r.record?.payload?.state==="REPAIR_RETEST_PENDING");
  if(target){const snap=authority.loadDurable(args.runId),ref=Object.entries(snap.manifest.workflow_input_refs).find(([k])=>k.startsWith("graph_verify_progress_"))[1],ready=authority.readDurableRecord(ref).payload;
   assert.equal(ready.state,"REPAIR_CANDIDATE_READY");assert.equal(ready.snapshot.candidateVerification,null);
   fs.writeFileSync(path.join(root,"restart.json"),JSON.stringify({pid:process.pid,run_id:args.runId,candidate:ready.snapshot.candidate_id,original:ready.initial_candidate_id,model_dispatches:snap.manifest.job.model_dispatches,epoch:snap.state.execution_epoch,nativeCalls,reviewCalls,checks}));process.exit(73);
  }return commit(args);
 };}
 const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{const jobDir=path.join(jobRoot,"jobs",jobId),input=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json"),"utf8"));const checked=runPreparedSandboxJob({jobDir,...(ts7?{runtimeRoot:compilerRuntime}:{}),sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);if(input.action==="typescript.typecheck"){
     assert.equal(ts7,true);const mount=argv[argv.indexOf("--node-modules")+1];assert.match(mount,/\/typescript-linux-x64\/lib$/);assert.equal(argv[i+1],path.join(mount,"tsc"));assert.equal(opts.env.NODE_PATH,undefined);assert.deepEqual(argv.slice(i+2),["--project","tsconfig.json","--noEmit","--pretty","false","--listFiles"]);
   }else if(input.action==="python.check"||input.action==="python.unittest"){
     assert.equal(mixed,true);assert.equal(argv.includes("--node-modules"),false);assert.equal(argv[i+1],"python3");assert.deepEqual(argv.slice(i+2,i+6),["-I","-B","-S","-c"]);
     if(input.action==="python.check")assert.equal(argv.at(-1),"value.py");else assert.deepEqual(argv.slice(-3),pythonPaths);
   }else if(input.action==="shell.check"){
     assert.equal(batsMode,true);assert.equal(argv.includes("--node-modules"),false);assert.equal(argv[i+1],"/bin/bash");assert.deepEqual(argv.slice(i+2),["--noprofile","--norc","-n","--","src/cli.sh"]);assert.equal(opts.env.BASH_ENV,undefined);assert.equal(opts.env.ENV,undefined);
   }else if(input.action==="shell.bats"){
     assert.equal(batsMode,true);assert.equal(argv.includes("--node-modules"),false);assert.equal(argv[i+1],"/usr/local/lib/debugai-bats/bin/bats");assert.deepEqual(argv.slice(i+2),["--formatter","tap",input.args.path]);assert.ok(["test/cli.bats","tests/exit.bats"].includes(input.args.path));
   }else{assert.equal(argv.includes("--node-modules"),false);assert.equal(argv[i+1],process.execPath);}assert.equal(opts.shell,false);
   const r=cp.spawnSync(input.action==="shell.bats"?bats:argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),env:opts.env,encoding:"utf8",timeout:10000,shell:false});assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));checks.push({action:input.action,code:r.status,...(["shell.bats","shell.check","python.check"].includes(input.action)?{path:input.args.path}:{})});return r;
 }});
  if(ts7&&input.action==="typescript.typecheck"){const receipt=checked.typescript_typecheck_receipt;assert.equal(receipt.compiler_execution_verified,true);assert.equal(checked.typescript_oracle_postflight,"MATCH");assert.equal(checked.typescript_original_oracle_integrity,"MATCH");assert.deepEqual(receipt.observed_files,["src/value.ts","src/consumer.ts"]);assert.equal(receipt.status,checked.code===1?"FAIL":"COMPLETED");assert.equal(receipt.diagnostics,checked.code===1?1:0);if(checked.code===1)assert.match(checked.stdout,/TS2322/);console.log("TS7_ACTUAL_CANDIDATE_COMPILER",JSON.stringify({code:checked.code,receipt}));}
  if(mixed&&input.action==="python.check"){assert.equal(checked.code,0);console.log("PYTHON_ACTUAL_CANDIDATE_PARSER",JSON.stringify({code:checked.code,command:checked.command,behavior_verified:false}));}
  if(mixed&&input.action==="python.unittest"){
    assert.equal(checked.python_oracle_postflight,"MATCH");assert.equal(checked.python_original_oracle_integrity,"MATCH");
    const receipt=require("../../orchestrator/python-verification.js").pythonTestReceipt(checked.stdout,pythonPaths);assert.equal(receipt.status,checked.code===1?"FAIL":"COMPLETED");assert.equal(receipt.executed,3);assert.equal(receipt.file_coverage.fully_executed,3);assert.equal(receipt.failures,checked.code===1?2:0);console.log("PYTHON_ACTUAL_CANDIDATE",JSON.stringify({code:checked.code,receipt}));
  }
  if(batsMode&&input.action==="shell.check"){
    const syntax=require("../../orchestrator/shell-bats-verification.js").shellSyntaxReceipt(input.args.path,checked);
    assert.equal(checked.code,0);assert.deepEqual(syntax,{schema:"debugai.bash-syntax-receipt/v1",path:"src/cli.sh",parser_only:true,behavior_verified:false,status:"COMPLETED",reason:null});console.log("BASH_ACTUAL_CANDIDATE_SYNTAX",JSON.stringify({receipt:syntax,command:checked.command,code:checked.code}));
  }
  if(batsMode&&input.action==="shell.bats"){
    assert.equal(checked.shell_oracle_postflight,"MATCH");assert.equal(checked.shell_original_oracle_integrity,"MATCH");
    const receipt=require("../../orchestrator/shell-bats-verification.js").shellBatsReceipt(checked.stdout);assert.equal(receipt.status,checked.code===1?"FAIL":"COMPLETED");assert.equal(receipt.executed,1);assert.equal(receipt.skipped,0);assert.equal(receipt.failed,checked.code===1?1:0);console.log("BATS_ACTUAL_CANDIDATE",JSON.stringify({path:input.args.path,code:checked.code,receipt,tap:checked.stdout}));
  }
  return checked;
 }});
 const qwen=http.createServer(async(req,res)=>{try{if(req.url==="/v1/models"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.qwen38}]}));return;}assert.equal(req.url,"/v1/chat/completions");let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);assert.equal(body.model,PERSONAL_MODEL_IDS.qwen38);
 const p=JSON.parse(body.messages.at(-1).content.split(/\n\nRUNTIME_[A-Z_]+=/)[0]);
 const scope=p.verification_evidence.filter(e=>["file_change_scope","isolated_candidate_change","deterministic_sandbox_check"].includes(e.payload?.kind));
 assert.ok(scope.some(e=>e.payload.kind==="isolated_candidate_change"));assert.deepEqual(p.assigned_acceptance_requirements.map(r=>r.acceptance_id),mixed?["cli","exit","py","db","isolated"]:batsMode?["cli","exit","isolated"]:ts7?["ts7","isolated"]:["dedupe","api","db",...(ui?["ui"]:[]),"isolated"]);
 const seen=scope.filter(e=>e.payload.kind==="deterministic_sandbox_check");assert.ok(seen.some(e=>e.payload.status==="PASS"));const refs=scope.map(e=>e.evidence_id);
 reviewCalls.push({role:"local_reviewer",model:body.model,candidate:p.candidate_id??null,checks:seen.length});
 const output={verdict:"PASS",decision:"DONE",claims:[
  ...(batsMode?[{type:"INFERENCE",statement:"ACCEPTANCE cli: the actual final Bats CLI assertion observes exit 0 and exact ready output.",evidence_refs:refs},{type:"INFERENCE",statement:"ACCEPTANCE exit: the actual final Bats invalid invocation asserts exit 2.",evidence_refs:refs}]:ts7?[{type:"INFERENCE",statement:"ACCEPTANCE ts7: actual exact TS7 native compiler succeeded for both original declared source paths, preserving the number type.",evidence_refs:refs}]:[
  {type:"INFERENCE",statement:"ACCEPTANCE dedupe: the actual final Bot retry assertion observes a single reply.",evidence_refs:refs},
  {type:"INFERENCE",statement:"ACCEPTANCE api: the actual final authorization assertion passes.",evidence_refs:refs},
  {type:"INFERENCE",statement:"ACCEPTANCE db: the actual final SQLite rollback assertion passes.",evidence_refs:refs},
  ...(ui?[{type:"INFERENCE",statement:"ACCEPTANCE ui: actual deterministic form decoding and blank value rejection asserted.",evidence_refs:refs}]:[])]),
  ...(mixed?[{type:"INFERENCE",statement:"ACCEPTANCE py: actual original Python value/query assertions passed.",evidence_refs:refs},{type:"INFERENCE",statement:"ACCEPTANCE db: actual original SQLite rollback assertion passed.",evidence_refs:refs}]:[]),
  {type:"INFERENCE",statement:"ACCEPTANCE isolated: the exact candidate was tested without applying to the original repository.",evidence_refs:refs}
 ]};res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:32768,effective_max_tokens:body.max_tokens}));res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({model:body.model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(output)}}],usage:{prompt_tokens:500,completion_tokens:200,total_tokens:700}}));
 }catch(err){errors.push(String(err.stack||err));res.writeHead(500,{"content-type":"application/json"});res.end(JSON.stringify({error:err.message}));}});
 qwen.listen(0,"127.0.0.1");await once(qwen,"listening");
 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([id,model_id])=>[id,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[id],runtime_context_tokens:32768,max_output_tokens:4096}]));
 const aiCore=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"synthetic-only",personalDevelopment:true,commandModelGates:gates,dispatchMode:"model_gates",runtimeContextTokens:32768,dispatcher:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates.qwen38.origin);return fetch("http://127.0.0.1:"+qwen.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const native=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:process.env.PYTHONPATH},requestLimit:12,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}});
 const owner={...native,dispatch:async args=>{nativeCalls++;return native.dispatch(args);},reconcile:async args=>{nativeReconciles++;return native.reconcile(args);}};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,patchService,sandboxVerification:lane,runtimeEvidence,nativeMiMoCandidatePort:owner});
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("explicit direct role must not call planner")});const server=createServer({workflow,personalDevelopmentApi:api});
 try{
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const config=path.join(home,"mcporter.json"),pkg=process.env.MCPORTER_PINNED_PACKAGE,cli=path.join(pkg,"node_modules/mcporter/source-integrity/src/cli.ts");
  assert.equal(JSON.parse(fs.readFileSync(path.join(pkg,"node_modules/mcporter/package.json"))).version,"0.20.1");assert.ok(fs.statSync(cli).isFile());
  const sha=b=>crypto.createHash("sha256").update(b).digest("hex"),sourceRoot=path.join(pkg,"node_modules/mcporter/source-integrity"),rows=[];
  const visit=rel=>{for(const ent of fs.readdirSync(path.join(sourceRoot,rel),{withFileTypes:true})){const file=rel+"/"+ent.name;if(ent.isDirectory())visit(file);else{assert.ok(ent.isFile());rows.push([file,sha(fs.readFileSync(path.join(sourceRoot,file)))]);}}};visit("src");
  rows.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);assert.equal(rows.length,172);assert.equal(sha(JSON.stringify(rows)),"c32d47721d254a89c2a22a859453382d0dc328e65fbf8fdc1eafbcb2163878c8");assert.equal(sha(fs.readFileSync(cli)),"4fc15b2f93b96aee6bdfe0bb9b24992918f628f9da587c53a5f4f5d779c69c96");assert.equal(sha(fs.readFileSync(path.join(pkg,"package-lock.json"))),"8865ce83887001242c12644f1de3c846b4fee09b510bc570242b0b2875142902");

  fs.writeFileSync(config,JSON.stringify({imports:[],mcpServers:{lord:{command:process.execPath,args:["bin/debugai-mcp.mjs"],cwd:process.cwd(),env:{DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_SERVER_WORKSPACE_ROOT:root,DEBUGAI_STATE_FILE:path.join(home,"session.json")},lifecycle:"ephemeral",allowedTools:["debugai_develop","debugai_status","debugai_inspect"]}}}),{mode:0o600});
  const env={HOME:home,XDG_CONFIG_HOME:home,XDG_DATA_HOME:home,PATH:path.dirname(process.execPath)+":/usr/bin:/bin",TMPDIR:home};
  const invoke=async args=>execFile(process.execPath,["--import","tsx",cli,"--config",config,...args],{cwd:pkg,env,maxBuffer:16*1024*1024,timeout:30000});
  const listing=(await invoke(["list","lord","--schema","--json"])).stdout;assert.match(listing,/debugai_develop/);assert.doesNotMatch(listing,/debugai_gitops_request|debugai_patch_candidate|debugai_server_read/);
  const task=mixed?"Correct the shell CLI so --check prints ready and succeeds. Invalid invocation exits 2. Correct Python value to 2 and preserve query behavior. Preserve SQLite rollback. Test without applying.":batsMode?"Correct the shell CLI so --check prints ready and succeeds. Invalid invocation exits 2. Test without applying.":ts7?"Correct the TypeScript value to number 42 while preserving the explicit number type and consumer contract. Test without applying.":"Prevent duplicate local Bot replies for repeated event IDs. Preserve API authorization. Preserve DB transaction rollback."+(ui?" Ensure decoded form values render and blank form values show the required error.":"")+" Test without applying.";
  const criteria=(mixed?[["cli","Correct the shell CLI so --check prints ready and succeeds.","Actual Bats valid CLI test"],["exit","Invalid invocation exits 2.","Actual Bats invalid CLI test"],["py","Correct Python value to 2 and preserve query behavior.","Actual original Python value and API query tests"],["db","Preserve SQLite rollback.","Actual stdlib SQLite rollback"],["isolated","Test without applying.","Original sources and oracles unchanged"]]:batsMode?[["cli","Correct the shell CLI so --check prints ready and succeeds.","Actual Bats valid command exact output and status"],["exit","Invalid invocation exits 2.","Actual Bats invalid invocation status"],["isolated","Test without applying.","Original test and source unchanged"]]:ts7?[["ts7","Correct the TypeScript value to number 42 while preserving the explicit number type and consumer contract.","Actual fixed native TS7 typecheck of two declared source files"],["isolated","Test without applying.","Actual isolated candidate and unchanged source"]]:[["dedupe","Prevent duplicate local Bot replies for repeated event IDs.","Actual repeated event test"],["api","Preserve API authorization.","Actual valid and invalid auth test"],["db","Preserve DB transaction rollback.","Actual SQLite rollback test"],...(ui?[["ui","Ensure decoded form values render and blank form values show the required error.","Actual deterministic form test"]]:[]),["isolated","Test without applying.","Actual isolated candidate and unchanged source"]]).map(([acceptance_id,requirement,verification])=>({acceptance_id,requirement,verification}));
  const input={request_id:phase==="recover"?JSON.parse(fs.readFileSync(path.join(root,"request.json"),"utf8")).request_id:crypto.randomUUID(),repo,role:"patch_engineer",request:JSON.stringify({task,paths:mixed?["src/cli.sh","value.py"]:batsMode?["src/cli.sh"]:ts7?["src/value.ts"]:["src/handler.cjs"],acceptance_catalog:criteria})};
  const call=async(operation,more={})=>{const ret=await invoke(["call","lord.debugai_develop","--args",JSON.stringify({operation,...input,...more}),"--output","json"]);return parseEnvelope(ret.stdout);};
  if(phase==="recover"){const recovery=await workflow.recoverStartup({awaitCompletion:true});assert.deepEqual(recovery.claimed,[marker.run_id]);assert.equal(recovery.completed[0].status,"fulfilled",JSON.stringify(recovery));await api.recoverPending();}
  else {if(phase==="initial")fs.writeFileSync(path.join(root,"request.json"),JSON.stringify(input));const first=await call("start");assert.equal(first.result.state,"PLANNING");}
  let out;for(let i=0;i<30;i++){out=(await call("lookup")).result;if(out.execution_finished===true||out.run_status?.durable?.job_status==="BLOCKED")break;await new Promise(r=>setTimeout(r,200));}
  assert.deepEqual(errors,[]);assert.equal(out.state,"CANDIDATE_TESTS_AND_REVIEW_OBSERVED",JSON.stringify(out));assert.equal(out.complete,false);assert.equal(out.requested_result_complete,true);assert.equal(out.candidate_delivery.status,"VERIFIED_CANDIDATE_AVAILABLE");assert.equal(out.candidate_delivery.patch_applied,false);assert.equal(out.candidate_delivery.apply_authority,"NONE");
  const runId=out.run_id,graph=out.run_status.development_graph,verification=graph.graph_results.find(r=>r.task_id==="verify").result;assert.equal(verification.verification.status,"FINAL_VALID");assert.equal(verification.refix_history.length,1);for(const check of verification.verification.checks.filter(c=>c.domain)){assert.equal(check.domain_oracle_postflight,"MATCH");assert.equal(check.domain_original_oracle_integrity,"MATCH");assert.equal(check.sandbox.secret_mounts,"ABSENT");}assert.notEqual(verification.initial_candidate_id,verification.candidate_id);
  assert.equal(nativeCalls,2);assert.equal(nativeReconciles,0);assert.equal(reviewCalls.length,1);
  if(marker){const durable=authority.loadDurable(runId);assert.equal(runId,marker.run_id);assert.equal(durable.state.execution_epoch,marker.epoch+1);assert.equal(verification.candidate_id,marker.candidate);assert.equal(verification.initial_candidate_id,marker.original);assert.notEqual(process.pid,marker.pid);assert.equal(durable.manifest.job.model_dispatches,marker.model_dispatches+1);assert.deepEqual(checks.slice(marker.checks.length),mixed?[{action:"python.check",code:0,path:"value.py"},{action:"shell.check",code:0,path:"src/cli.sh"},{action:"shell.bats",code:0,path:"test/cli.bats"},{action:"shell.bats",code:0,path:"tests/exit.bats"},{action:"python.unittest",code:0}]:batsMode?[{action:"shell.check",code:0,path:"src/cli.sh"},{action:"shell.bats",code:0,path:"test/cli.bats"},{action:"shell.bats",code:0,path:"tests/exit.bats"}]:ts7?[{action:"typescript.typecheck",code:0}]:[{action:"node.check",code:0},{action:"package.test.api",code:0},{action:"package.test.db",code:0},{action:"package.test.bot",code:0},...(ui?[{action:"package.test.ui",code:0}]:[])]);console.log("RESTART_EVIDENCE",JSON.stringify({run_id:runId,initial_pid:marker.pid,recovery_pid:process.pid,initial_epoch:marker.epoch,final_epoch:durable.state.execution_epoch,candidate:marker.candidate,model_dispatches_before:marker.model_dispatches,model_dispatches_after:durable.manifest.job.model_dispatches,native_dispatches_after_restart:nativeCalls-marker.nativeCalls,actual_retests:checks.slice(marker.checks.length)}));}
  const final=patchService.load(out.candidate_delivery.candidate_id);assert.equal(final.candidate_hash,out.candidate_delivery.candidate_hash);assert.equal(final.requirement_binding.payload.run_id,runId);
  if(batsMode){
   const expected=(failure)=>[...(mixed?[{action:"python.check",code:0,path:"value.py"}]:[]),{action:"shell.check",code:0,path:"src/cli.sh"},{action:"shell.bats",code:0,path:"test/cli.bats"},{action:"shell.bats",code:failure?1:0,path:"tests/exit.bats"},...(mixed?[{action:"python.unittest",code:failure?1:0}]:[])];
   assert.deepEqual(checks,[...expected(true),...expected(false)]);
   const ops=require("../control/sandbox-patch-candidate.js").isolatedOperations,candidateBytes=c=>ops(c).operations.map(o=>[o.path,o.content_utf8]);
   assert.deepEqual(candidateBytes(patchService.load(verification.initial_candidate_id)),[["src/cli.sh",shellSource("ready",0)],...(mixed?[["value.py","def value():\n    return 3\n"]]:[])]);
   assert.deepEqual(candidateBytes(final),[["src/cli.sh",shellSource("ready",2)],...(mixed?[["value.py","def value():\n    return 2\n"]]:[])]);
   const syntax=verification.verification.checks.filter(c=>c.shell_syntax_receipt);assert.equal(syntax.length,1);assert.equal(syntax[0].executed,true);assert.deepEqual(syntax[0].shell_syntax_receipt,{schema:"debugai.bash-syntax-receipt/v1",path:"src/cli.sh",parser_only:true,behavior_verified:false,status:"COMPLETED",reason:null});
   const checked=verification.verification.checks.filter(c=>c.shell_bats_receipt);assert.equal(checked.length,2);
   for(const c of checked){assert.equal(c.executed,true);assert.equal(c.shell_oracle_postflight,"MATCH");assert.equal(c.shell_original_oracle_integrity,"MATCH");assert.deepEqual(c.shell_bats_receipt,{status:"COMPLETED",planned:1,executed:1,passed:1,skipped:0,failed:0,reason:null});}
   if(mixed){
    const py=verification.verification.checks.find(c=>c.python_test_receipt);assert.ok(py?.executed);assert.equal(py.python_oracle_postflight,"MATCH");assert.equal(py.python_original_oracle_integrity,"MATCH");assert.equal(py.python_test_receipt.status,"COMPLETED");assert.equal(py.python_test_receipt.passed,3);assert.deepEqual(py.python_test_receipt.file_coverage.files.map(f=>[f.path,f.executed,f.status]),pythonPaths.map(p=>[p,1,"COMPLETED"]));console.log("MIXED_PYTHON_CANDIDATE_SCOPE_GREEN",JSON.stringify(py.python_test_receipt));
   }
   console.log("BATS_CANDIDATE_SCOPE_GREEN",JSON.stringify(checked.map(c=>({name:c.name,receipt:c.shell_bats_receipt,oracle:c.shell_oracle_postflight,original_oracle:c.shell_original_oracle_integrity}))));
  }else if(ts7){
   assert.deepEqual(checks,[{action:"typescript.typecheck",code:1},{action:"typescript.typecheck",code:0}]);
   const ops=require("../control/sandbox-patch-candidate.js").isolatedOperations;
   const candidateBytes=c=>ops(c).operations.map(o=>[o.path,o.content_utf8]);
   assert.deepEqual(candidateBytes(patchService.load(verification.initial_candidate_id)),[["src/value.ts",'export const value: number = "still wrong";\n']]);
   assert.deepEqual(candidateBytes(final),[["src/value.ts","export const value: number = 42;\n"]]);
   const observed=verification.verification.checks.find(c=>c.typescript_typecheck_receipt);
   assert.ok(observed?.executed);assert.equal(observed.typescript_oracle_postflight,"MATCH");assert.equal(observed.typescript_original_oracle_integrity,"MATCH");
   const receipt=observed.typescript_typecheck_receipt;assert.equal(receipt.status,"COMPLETED");assert.equal(receipt.compiler_execution_verified,true);assert.equal(receipt.diagnostics,0);assert.deepEqual(receipt.observed_files,["src/value.ts","src/consumer.ts"]);assert.equal(receipt.binding.version,"7.0.2");assert.equal(receipt.binding.binary_sha256,require("../../orchestrator/typescript-native-verification.js").PIN.binary_sha256);
   console.log("TS7_CANDIDATE_SCOPE_GREEN",JSON.stringify(receipt));
  }else{assert.deepEqual(checks.filter(x=>x.action==="package.test.api").map(x=>x.code),[0,0]);assert.deepEqual(checks.filter(x=>x.action==="package.test.db").map(x=>x.code),[0,0]);assert.deepEqual(checks.filter(x=>x.action==="package.test.bot").map(x=>x.code),ui?[0,0]:[1,0]);if(ui){assert.deepEqual(checks.filter(x=>x.action==="package.test.ui").map(x=>x.code),[1,0]);const observed=verification.verification.checks.find(c=>c.domain==="ui");assert.ok(observed?.executed);assert.equal(observed.node_domain_test_receipt.fail,0);assert.equal(observed.node_domain_test_receipt.pass,2);}}
  assert.equal((await call("start")).result.run_id,runId);assert.equal((await call("lookup")).result.run_id,runId);assert.equal(nativeCalls,2);assert.equal(reviewCalls.length,1);assert.equal(authority.personalDevelopmentRequests().length,1);assert.equal(authority.loadDurable(runId).state.run_id,runId);
  const changed={...input,request:JSON.stringify({task:task+" Changed scope.",paths:mixed?["src/cli.sh","value.py"]:batsMode?["src/cli.sh"]:ts7?["src/value.ts"]:["src/handler.cjs"],acceptance_catalog:criteria})};
  let denied;try{denied=await call("lookup",changed);}catch(err){assert.equal(typeof err.code,"number");denied=parseEnvelope(err.stdout);}
  assert.equal(denied.schema,"debugai.mcp-error/v1");assert.equal(denied.error,"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT");assert.equal(nativeCalls,2);
  for(const [file,text] of Object.entries(originals))assert.equal(fs.readFileSync(path.join(repo,file),"utf8"),text);assert.equal(git("status","--porcelain").toString(),"");
  console.log("WHOLE_WORK_EVIDENCE",JSON.stringify({run_id:runId,candidate_id:final.id,candidate_hash:final.candidate_hash,model_dispatches:nativeCalls,review_calls:reviewCalls.length,checks,original_unchanged:true,formal_acceptance:false}));
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}qwen.closeAllConnections();await new Promise(r=>qwen.close(r));lock.close();if(!phase)fs.rmSync(root,{recursive:true,force:true});}
});
