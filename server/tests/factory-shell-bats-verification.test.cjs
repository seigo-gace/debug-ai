"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime,assertToolResultIntegrity}=require("../control/read-only-tool-runtime-base.js");
const {createSandboxVerificationLane,configuredChecks}=require("../control/sandbox-verification.js");
const {prepareSandboxJob,runPreparedSandboxJob,resolveAction}=require("../control/sandbox-runtime.js");
const {preparePatchCandidate}=require("../../orchestrator/patch-core.js");
const {operationKind}=require("../../orchestrator/effect-ledger.js");
const bats=process.env.DEBUGAI_TEST_BATS_BIN||path.join(__dirname,"../../vendor/bats-core/bin/bats");
const vulnerable='#!/usr/bin/env bash\nif [ "$1" = "--check" ]; then printf "%s\\n" "wrong"; else exit 0; fi\n';
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"factory-bats-")),repo=path.join(root,"repo");
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const dir of ["src","tests/shell",".git"])fs.mkdirSync(path.join(repo,dir),{recursive:true});
 fs.writeFileSync(path.join(repo,"src/cli.sh"),vulnerable);
 fs.writeFileSync(path.join(repo,"tests/shell/cli.bats"),'@test "CLI configured result" { run bash src/cli.sh --check; [ "$status" -eq 0 ]; [ "$output" = "ready" ]; }\n');
 fs.writeFileSync(path.join(repo,"tests/shell/exit.bats"),'@test "invalid CLI request rejected" { run bash src/cli.sh invalid; [ "$status" -eq 2 ]; }\n');
 return {root,repo,jobRoot:path.join(root,"jobs")};
}
function lane(f,observed=[]){return createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{
 const jobDir=path.join(f.jobRoot,"jobs",jobId),snapshot=path.join(jobDir,"repo"),request=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
 return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
  if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
  const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(argv.includes("--node-modules"),false);assert.equal(opts.shell,false);
  const args=argv.slice(i+2);
  if(request.action==="shell.bats"){assert.equal(argv[i+1],"/usr/local/lib/debugai-bats/bin/bats");assert.deepEqual(args.slice(0,2),["--formatter","tap"]);}
  else if(request.action==="shell.check"){assert.equal(argv[i+1],"/bin/bash");assert.deepEqual(args,["--noprofile","--norc","-n","--","src/cli.sh"]);}
  else assert.equal(argv[i+1],process.execPath);
  const r=cp.spawnSync(request.action==="shell.bats"?bats:argv[i+1],args,{cwd:snapshot,encoding:"utf8",timeout:15000,shell:false,env:opts.env});
  assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));observed.push({action:request.action,code:r.status,command:args});return r;
 }});
}});}
test("actual authorized shell inventory and native Bats red to green candidate; baseline retained",async t=>{
 const f=fixture(t),runtime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.root})});
 const inv=await runtime.execute({role:"code_scout",selectedSkillIds:["evidence-pack-builder"],tool:"test.inventory"});
 assertToolResultIntegrity(inv);assert.deepEqual(inv.data.checks.filter(x=>x.configured).map(x=>x.name),["shell:tests/shell/cli.bats","shell:tests/shell/exit.bats"]);
 assert.ok(inv.data.checks.every(x=>x.execution==="NOT_EXECUTED"));
 await assert.rejects(()=>runtime.execute({role:"code_scout",selectedSkillIds:["failure-scope-reduction"],tool:"test.inventory"}),/TOOL_NOT_IN_SELECTED_SKILLS/);
 const actions=[],l=lane(f,actions),baseline=await l.collect(f.repo);
 assert.equal(baseline.status,"FINAL_INVALID");assert.deepEqual(baseline.checks.map(c=>c.status),["FAIL","FAIL"]);
 const patch=preparePatchCandidate({repo:f.repo,selectedPaths:["src/cli.sh"],task:"correct CLI result and invalid exit",requestHash:"8".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/cli.sh",old:"wrong",new:"ready"},{type:"replace",path:"src/cli.sh",old:"else exit 0;",new:"else exit 2;"}]}});
 const ready=await l.collectCandidate(patch);assert.equal(ready.status,"FINAL_VALID");
 assert.deepEqual(ready.checks.filter(c=>c.shell_bats_receipt).map(c=>c.shell_bats_receipt.status),["COMPLETED","COMPLETED"]);assert.equal(ready.checks[0].shell_syntax_receipt.status,"COMPLETED");
 assert.equal(fs.readFileSync(path.join(f.repo,"src/cli.sh"),"utf8"),vulnerable);
 assert.equal(operationKind("shell.bats"),"SANDBOX_EXECUTION");assert.equal(actions.length,5);
 assert.ok(ready.checks.every(c=>c.semantic_verification==="UNKNOWN"&&c.sandbox.network==="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"));
});
test("reject non-inventory paths, unknown args, links and empty or skipped Bats tests",async t=>{
 const f=fixture(t),rows=configuredChecks(f.repo);assert.equal(rows.length,2);
 for(const args of [{path:"src/cli.sh"},{path:"tests/shell/cli.bats",command:"bash"},{path:"tests/shell/../shell/cli.bats"},{}])assert.throws(()=>resolveAction(f.repo,"shell.bats",args));
 for(const text of ["# no tests\n",'@test "skip" { skip "unavailable"; }\n']){
  fs.writeFileSync(path.join(f.repo,"tests/shell/cli.bats"),text);
  const result=await lane(f).collect(f.repo);assert.equal(result.status,"FINAL_INVALID");assert.notEqual(result.checks[0].shell_bats_receipt.status,"COMPLETED");
 }
 fs.unlinkSync(path.join(f.repo,"tests/shell/cli.bats"));fs.symlinkSync("exit.bats",path.join(f.repo,"tests/shell/cli.bats"));
 const blocked=await createSandboxVerificationLane({prepare:()=>assert.fail("no dispatch of linked oracle")}).collect(f.repo);
 assert.equal(blocked.status,"NOT_CONFIGURED");
});
test("oracle changes and receipt command/network mismatches fail closed",async t=>{
 const f=fixture(t),file=path.join(f.repo,"tests/shell/cli.bats"),old=fs.readFileSync(file,"utf8");
 const patch=preparePatchCandidate({repo:f.repo,selectedPaths:["tests/shell/cli.bats"],task:"oracle replace",requestHash:"7".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"tests/shell/cli.bats",old,new:'@test "false green" { true; }\n'}]}});
 const blocked=await createSandboxVerificationLane({jobRoot:f.jobRoot,wait:()=>assert.fail("oracle edits blocked")}).collectCandidate(patch);
 assert.equal(blocked.reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
 for(const drift of ["command","network"]){
  const l=createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{
   const r=JSON.parse(fs.readFileSync(path.join(f.jobRoot,"jobs",jobId,"request.json")));return {schema:"debugai.sandbox-result/v1",job_id:jobId,action:r.action,code:0,pass:true,timed_out:false,snapshot:r.source_snapshot,snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",command:drift==="command"?"wrong":"bats --formatter tap tests/shell/cli.bats",isolation:{backend:"sidecar+landlock+seccomp",network:drift==="network"?"BAD":"LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"}};
  }});await assert.rejects(()=>l.collect(f.repo),/SANDBOX_READ_ONLY_RESULT_BINDING_INVALID/);
 }
});

test("Bats TAP integrity and mixed dependency obligations cannot become green",async t=>{
 const {shellBatsReceipt}=require("../../orchestrator/shell-bats-verification.js");
 for(const raw of ["1..2\nok 1 only\n","1..2\nok 1 one\nok 1 duplicate\n","1..1\nok 1 skip # skip unavailable\n","1..1\nok 1 todo # TODO later\n","1..1\nok 1 fake\n1..2\n","1..0\n"])assert.notEqual(shellBatsReceipt(raw).status,"COMPLETED");
 const f=fixture(t);fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({name:"mixed",dependencies:{unavailable:"1.0.0"}}));
 const patch=preparePatchCandidate({repo:f.repo,selectedPaths:["src/cli.sh"],task:"correct shell; preserve pending Node",requestHash:"9".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/cli.sh",old:"wrong",new:"ready"},{type:"replace",path:"src/cli.sh",old:"else exit 0;",new:"else exit 2;"}]}});
 const result=await lane(f).collectCandidate(patch);assert.equal(result.status,"NOT_CONFIGURED");
 assert.deepEqual(result.checks.map(c=>c.status),["PASS","PASS","PASS"]);
 assert.ok(result.pending_checks.some(x=>x.reason==="CANDIDATE_DEPENDENCIES_NOT_QUALIFIED"));
});

test("conventional test/*.bats and tests/*.bats are not silently omitted behind an unrelated passing API oracle",async t=>{
 const f=fixture(t);fs.mkdirSync(path.join(f.repo,"test"));fs.renameSync(path.join(f.repo,"tests/shell/cli.bats"),path.join(f.repo,"test/cli.bats"));fs.renameSync(path.join(f.repo,"tests/shell/exit.bats"),path.join(f.repo,"tests/exit.bats"));fs.rmdirSync(path.join(f.repo,"tests/shell"));
 fs.mkdirSync(path.join(f.repo,"tests/api"));fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({name:"mixed-cli",scripts:{"test:api":"node --test tests/api/route.test.cjs"}}));fs.writeFileSync(path.join(f.repo,"tests/api/route.test.cjs"),"require('node:test')('unrelated API passes',()=>require('node:assert/strict').equal(new Response('ok').status,200));");
 const actions=[],l=lane(f,actions),baseline=await l.collect(f.repo);assert.equal(baseline.status,"FINAL_INVALID");assert.deepEqual(actions.map(c=>[c.action,c.code]),[["package.test.api",0],["shell.bats",1],["shell.bats",1]]);
 const inv=await createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.root})}).execute({role:"code_scout",selectedSkillIds:["evidence-pack-builder"],tool:"test.inventory"});assertToolResultIntegrity(inv);assert.deepEqual(inv.data.checks.filter(c=>c.name.startsWith("shell:")).map(c=>c.name),["shell:test/cli.bats","shell:tests/exit.bats"]);
 const patch=preparePatchCandidate({repo:f.repo,selectedPaths:["src/cli.sh"],task:"correct original CLI output and exit",requestHash:"8".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/cli.sh",old:"wrong",new:"ready"},{type:"replace",path:"src/cli.sh",old:"else exit 0;",new:"else exit 2;"}]}});
 const ready=await l.collectCandidate(patch);assert.equal(ready.status,"FINAL_VALID");assert.equal(ready.checks.filter(c=>c.shell_bats_receipt).length,2);assert.ok(ready.checks.filter(c=>c.shell_bats_receipt).every(c=>c.shell_bats_receipt.status==="COMPLETED"));assert.equal(fs.readFileSync(path.join(f.repo,"src/cli.sh"),"utf8"),vulnerable);
});

test("actual shell candidate may not pass after changing its original Bats helper during a successful command",async t=>{
 const f=fixture(t),l=lane(f),helper="tests/shell/helpers.bash",helperSource="# original test helper\n";
 fs.writeFileSync(path.join(f.repo,helper),helperSource);
 const candidate=(replacement,hash)=>preparePatchCandidate({repo:f.repo,selectedPaths:["src/cli.sh"],task:"fix CLI without altering original test helper",requestHash:hash.repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/cli.sh",old:"printf \"%s\\n\" \"wrong\"",new:replacement},{type:"replace",path:"src/cli.sh",old:"else exit 0;",new:"else exit 2;"}]}});
 const {qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js");
 const failed=candidate('printf "%s\\n" "still wrong"',"3"),failedResult=await l.collectCandidate(failed);assert.equal(failedResult.status,"FINAL_INVALID");assert.equal(qualifiedCandidateFailures(failed,failedResult).length,1);
 const good=candidate('printf "%s\\n" "ready"',"4");const clean=await l.collectCandidate(good);assert.equal(clean.status,"FINAL_VALID");assert.ok(clean.checks.filter(c=>c.shell_bats_receipt).every(c=>c.shell_oracle_postflight==="MATCH"&&c.shell_original_oracle_integrity==="MATCH"));
 const drift=candidate('printf "\\n" >> tests/shell/helpers.bash; printf "%s\\n" "ready"',"5"),result=await l.collectCandidate(drift);
 assert.equal(result.status,"FINAL_INVALID");const row=result.checks.find(c=>c.name.includes("cli.bats"));assert.equal(row.process_exit_code,0);assert.equal(row.shell_bats_receipt.status,"COMPLETED");assert.equal(row.shell_oracle_postflight,"MISMATCH");assert.equal(row.shell_original_oracle_integrity,"MISMATCH");assert.deepEqual(qualifiedCandidateFailures(drift,result),[]);
 const failDrift=candidate('printf "\\n" >> tests/shell/helpers.bash; printf "%s\\n" "still wrong"',"6"),failDriftResult=await l.collectCandidate(failDrift);assert.equal(failDriftResult.status,"FINAL_INVALID");assert.deepEqual(qualifiedCandidateFailures(failDrift,failDriftResult),[]);
 assert.equal(fs.readFileSync(path.join(f.repo,helper),"utf8"),helperSource);assert.equal(fs.readFileSync(path.join(f.repo,"src/cli.sh"),"utf8"),vulnerable);
});

test("unsupported nested or linked Bats tests are pending, not executed or omitted",async t=>{
 const f=fixture(t);fs.mkdirSync(path.join(f.repo,"test/nested"),{recursive:true});fs.writeFileSync(path.join(f.repo,"test/nested/unsupported.bats"),'@test "must not dispatch" { false; }\n');
 const l=createSandboxVerificationLane({jobRoot:f.jobRoot,prepare:()=>assert.fail("unqualified shell scope must never dispatch")});
 assert.equal((await l.collect(f.repo)).status,"NOT_CONFIGURED");assert.deepEqual(configuredChecks(f.repo),[]);assert.throws(()=>resolveAction(f.repo,"shell.bats",{path:"test/nested/unsupported.bats"}),/SANDBOX_SHELL_BATS_ARGS_INVALID/);
 fs.rmSync(path.join(f.repo,"test/nested"),{recursive:true});fs.symlinkSync("../tests/shell/cli.bats",path.join(f.repo,"test/linked.bats"));
 assert.equal((await l.collect(f.repo)).status,"NOT_CONFIGURED");assert.deepEqual(configuredChecks(f.repo),[]);
 fs.unlinkSync(path.join(f.repo,"test/linked.bats"));fs.renameSync(path.join(f.repo,"tests/shell"),path.join(f.repo,"other"));fs.symlinkSync("../other",path.join(f.repo,"tests/shell"));
 assert.equal((await l.collect(f.repo)).status,"NOT_CONFIGURED");assert.deepEqual(configuredChecks(f.repo),[]);
});

test("unrelated standalone link cannot create a shell obligation without actual Bats evidence; discovered Bats remains pending",async t=>{
 const f=fixture(t);fs.rmSync(path.join(f.repo,"tests/shell"),{recursive:true});fs.mkdirSync(path.join(f.repo,"tests/api"));
 fs.writeFileSync(path.join(f.repo,"tests/api/route.test.cjs"),"require('node:test')('unrelated API passes',()=>require('node:assert/strict').equal(new Response('ok').status,200));");
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({name:"api-only",scripts:{"test:api":"node --test tests/api/route.test.cjs"}}));
 fs.symlinkSync("api/route.test.cjs",path.join(f.repo,"tests/unrelated-link"));
 const actions=[],l=lane(f,actions);assert.equal((await l.collect(f.repo)).status,"FINAL_VALID");assert.deepEqual(actions.map(c=>c.action),["package.test.api"]);
 fs.writeFileSync(path.join(f.repo,"tests/cli.bats"),'@test "must not dispatch with ambiguous linked scope" { true; }\n');
 const pending=await l.collect(f.repo);assert.equal(pending.status,"NOT_CONFIGURED");assert.ok(pending.pending_checks.some(c=>c.reason==="SHELL_BATS_SCOPE_NOT_QUALIFIED"));assert.deepEqual(actions.map(c=>c.action),["package.test.api","package.test.api"]);
});
