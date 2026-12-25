"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js");
const bats=path.join(__dirname,"../../vendor/bats-core/bin/bats"),pathToHelper="scripts/ci-helper.sh",original='#!/usr/bin/env bash\nprintf "fixture ready\\n"\n';
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"factory-shell-syntax-")),repo=path.join(root,"repo");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const rel of ["scripts","src","tests/shell"])fs.mkdirSync(path.join(repo,rel),{recursive:true});
 fs.writeFileSync(path.join(repo,pathToHelper),original);
 fs.writeFileSync(path.join(repo,"src/cli.sh"),'#!/usr/bin/env bash\nprintf "unrelated CLI\\n"\n');
 fs.writeFileSync(path.join(repo,"tests/shell/cli.bats"),'@test "unrelated CLI returns expected output" { run bash src/cli.sh; [ "$status" -eq 0 ]; [ "$output" = "unrelated CLI" ]; }\n');
 return {root,repo,jobRoot:path.join(root,"jobs")};
}
function candidate(f,body,hash="5"){
 return preparePatchCandidate({repo:f.repo,selectedPaths:[pathToHelper],task:"correct selected CI helper",requestHash:hash.repeat(64),stage:"debug",result:{operations:[{type:"replace",path:pathToHelper,old:'printf "fixture ready\\n"',new:body}]}});
}
function lane(f,commands=[]){return createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{
 const jobDir=path.join(f.jobRoot,"jobs",jobId),q=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
 return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
  if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
  const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(argv.includes("--node-modules"),false);assert.equal(opts.shell,false);
  if(q.action==="shell.check"){assert.equal(argv[i+1],"/bin/bash");assert.deepEqual(argv.slice(i+2),["--noprofile","--norc","-n","--",q.args.path]);assert.equal(opts.env.BASH_ENV,undefined);}
  else assert.equal(argv[i+1],"/usr/local/lib/debugai-bats/bin/bats");
  const r=cp.spawnSync(q.action==="shell.bats"?bats:argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),encoding:"utf8",timeout:15000,shell:false,env:opts.env});
  assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));assert.equal(fs.existsSync(path.join(jobDir,"repo","should-not-execute.txt")),false);commands.push([q.action,r.status]);return r;
 }});
}});}
test("invalid explicitly selected CI shell helper cannot pass unrelated Bats oracle; fixed parse does not execute source",async t=>{
 const f=fixture(t),commands=[],l=lane(f,commands);
 const broken=candidate(f,"if then"),bad=await l.collectCandidate(broken);assert.equal(bad.status,"FINAL_INVALID","invalid selected shell code must not be hidden by unrelated original test");
 assert.deepEqual(commands,[["shell.check",2]]);assert.equal(bad.checks[0].shell_syntax_receipt.status,"FAIL");assert.equal(require("../control/sandbox-patch-candidate.js").qualifiedCandidateFailures(broken,bad).length,1);
 const corrected=candidate(f,'printf "fixture ready\\n"\nprintf "never executed" > should-not-execute.txt',"6"),good=await l.collectCandidate(corrected);
 assert.equal(good.status,"FINAL_VALID");assert.deepEqual(commands,[["shell.check",2],["shell.check",0],["shell.bats",0]]);assert.equal(good.checks[0].shell_syntax_receipt.status,"COMPLETED");assert.equal(good.checks[0].semantic_verification,"UNKNOWN");
 assert.equal(fs.readFileSync(path.join(f.repo,pathToHelper),"utf8"),original);assert.equal(fs.existsSync(path.join(f.repo,"should-not-execute.txt")),false);
});

test("syntax-only selected shell source actually parses without execution but cannot become behavioral verification; warning and path admission fail closed",async t=>{
 const f=fixture(t),{resolveAction}=require("../control/sandbox-runtime.js"),{operationKind}=require("../../orchestrator/effect-ledger.js"),commands=[],l=lane(f,commands);
 assert.equal(operationKind("shell.check"),"SANDBOX_EXECUTION");
 const here=candidate(f,"cat <<EOF\nunterminated","7"),warning=await l.collectCandidate(here);
 assert.equal(warning.status,"FINAL_INVALID");assert.equal(warning.checks[0].exit_code,0);assert.equal(warning.checks[0].shell_syntax_receipt.reason,"BASH_HEREDOC_WARNING");assert.deepEqual(require("../control/sandbox-patch-candidate.js").qualifiedCandidateFailures(here,warning),[]);assert.deepEqual(commands,[["shell.check",0]]);
 // Explicit syntax gate still provides useful evidence without Bats, but a
 // static parse cannot prove behavioral correctness of a CI/Host script.
 fs.rmSync(path.join(f.repo,"tests"),{recursive:true});
 const clean=candidate(f,'printf "ready\\n"\nprintf "never executed" > should-not-execute.txt',"8"),pending=await l.collectCandidate(clean);
 assert.equal(pending.status,"NOT_CONFIGURED");assert.equal(pending.checks[0].status,"PASS");assert.ok(pending.pending_checks.some(c=>c.reason==="SHELL_BEHAVIORAL_ORACLE_NOT_CONFIGURED"));assert.deepEqual(commands,[["shell.check",0],["shell.check",0]]);
 const created=preparePatchCandidate({repo:f.repo,selectedPaths:["scripts/new-helper.bash"],task:"new bounded shell helper",requestHash:"9".repeat(64),stage:"debug",result:{operations:[{type:"create",path:"scripts/new-helper.bash",content:'printf "never executed" > should-not-execute.txt\n'}]}});
 const newResult=await l.collectCandidate(created);assert.equal(newResult.status,"NOT_CONFIGURED");assert.equal(newResult.checks[0].shell_syntax_receipt.path,"scripts/new-helper.bash");assert.equal(newResult.checks[0].status,"PASS");assert.equal(fs.existsSync(path.join(f.repo,"scripts/new-helper.bash")),false);
 for(const args of [{path:pathToHelper,command:"bash -c"},{path:pathToHelper,flags:["-c"]},{path:"../outside.sh"},{path:"/tmp/outside.sh"},{path:"scripts/../ci-helper.sh"},{path:"src/file.txt"},{path:"scripts\\ci-helper.sh"}])assert.throws(()=>resolveAction(f.repo,"shell.check",args));
 fs.symlinkSync("ci-helper.sh",path.join(f.repo,"scripts/linked.sh"));assert.throws(()=>resolveAction(f.repo,"shell.check",{path:"scripts/linked.sh"}),/SANDBOX_SHELL_SYNTAX_SOURCE_NOT_QUALIFIED/);
 assert.equal(fs.readFileSync(path.join(f.repo,pathToHelper),"utf8"),original);assert.equal(fs.existsSync(path.join(f.repo,"should-not-execute.txt")),false);
});
