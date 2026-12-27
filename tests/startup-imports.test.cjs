"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"..");
test("actual server startup import preflight fails syntax-valid missing exports without starting runtime",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-startup-imports-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const name of ["server","orchestrator","scripts"])fs.cpSync(path.join(root,name),path.join(dir,name),{recursive:true});
  fs.symlinkSync(path.join(root,"node_modules"),path.join(dir,"node_modules"),"dir");
  const run=(...args)=>spawnSync(process.execPath,args,{cwd:dir,env:{PATH:process.env.PATH||""},encoding:"utf8",timeout:10000});
  const verify=()=>run("server/main.js","--check-imports");
  const good=verify();assert.equal(good.status,0,good.stderr);assert.equal(good.stdout.trim(),"STARTUP_IMPORTS_LOADED");
  assert.equal(fs.existsSync(path.join(dir,"runtime")),false);
  const file=path.join(dir,"server/control/sandbox-verification.js"),old=fs.readFileSync(file,"utf8");
  // A syntax-valid unresolved exported local identifier reproduces the
  // startup import failure class, independently of any live environment.
  fs.writeFileSync(file,old+"\nmodule.exports.candidateFocusedTestChecks=candidateFocusedTestChecks;\n");
  assert.equal(run("--check",file).status,0);
  const missing=verify();assert.notEqual(missing.status,0);assert.match(missing.stderr,/candidateFocusedTestChecks is not defined/);assert.doesNotMatch(missing.stdout,/STARTUP_IMPORTS_LOADED/);
  // CommonJS also allows silently missing destructured exports; check the
  // actual main entry's callable instead of merely resolving the module.
  fs.writeFileSync(file,old+"\ndelete module.exports.createSandboxVerificationLane;\n");
  assert.equal(run("--check",file).status,0);
  const silent=verify();assert.notEqual(silent.status,0);assert.match(silent.stderr,/STARTUP_IMPORT_INVALID:createSandboxVerificationLane/);assert.doesNotMatch(silent.stdout,/STARTUP_IMPORTS_LOADED/);
  assert.equal(fs.existsSync(path.join(dir,"runtime")),false);
});
