"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {failureClass,shouldCollectDapEvidence,deriveDebugTarget,hintOnlyEvidence,assertDapEvidenceBoundary}=require("../control/dap-evidence-policy.js");

test("DAP admission matches historical Runtime/E2E-only failure policy",()=>{
  assert.equal(failureClass([{status:"FAIL",check_type:"typecheck",name:"typecheck",stderr:"TypeError: x"}]),"TYPECHECK");
  assert.equal(shouldCollectDapEvidence([{status:"FAIL",check_type:"typecheck",name:"typecheck",stderr:"TypeError: x"}]),false);
  assert.equal(failureClass([{status:"FAIL",check_type:"unit",name:"test",stderr:"AssertionError: no"}]),"TEST_ASSERTION");
  assert.equal(shouldCollectDapEvidence([{status:"FAIL",check_type:"unit",name:"test",stderr:"AssertionError: no"}]),false);
  assert.equal(failureClass([{status:"FAIL",check_type:"unit",name:"test",stderr:"TypeError: undefined at src/a.js:9:2"}]),"RUNTIME");
  assert.equal(shouldCollectDapEvidence([{status:"FAIL",check_type:"unit",name:"test",stderr:"TypeError: undefined at src/a.js:9:2"}]),true);
  assert.equal(failureClass([{status:"FAIL",check_type:"e2e",name:"e2e",stderr:"failed"}]),"E2E");
  assert.equal(shouldCollectDapEvidence([{status:"FAIL",check_type:"e2e",name:"e2e",stderr:"failed"}]),true);
});

test("deriveDebugTarget accepts only existing repo-local supported files",()=>{
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-dap-policy-"));
  try{
    fs.mkdirSync(path.join(repo,"src"));
    fs.writeFileSync(path.join(repo,"src","a.js"),"throw new Error('x');\n");
    const target=deriveDebugTarget(repo,[{status:"FAIL",check_type:"unit",stderr:"TypeError at src/a.js:1:1"}],"");
    assert.equal(target.file,path.join(repo,"src","a.js"));
    assert.equal(target.line,1);
    assert.equal(target.configurationName,"node");
    const outside=path.join(path.dirname(repo),"outside.js");
    fs.writeFileSync(outside,"x\n");
    assert.equal(deriveDebugTarget(repo,[{status:"FAIL",check_type:"unit",stderr:`TypeError at ${outside}:1:1`}],""),null);
    fs.rmSync(outside,{force:true});
  }finally{fs.rmSync(repo,{recursive:true,force:true});}
});

test("DAP evidence can never become completion authority",()=>{
  const ev=hintOnlyEvidence({status:"PASS",reason:"RUNTIME_DEBUG_SESSION_EXECUTED",target:{file:"/tmp/a.js",line:1},records:[{tool:"get_debug_status"}]});
  assert.equal(ev.authority,"HINT_ONLY");
  assert.equal(ev.local_only,true);
  assert.equal(ev.configured,true);
  assert.equal(ev.executed,true);
  assert.equal(assertDapEvidenceBoundary(ev),true);
  assert.throws(()=>assertDapEvidenceBoundary({...ev,authority:"FACT"}),/DAP_EVIDENCE_AUTHORITY_INVALID/);
});

test("DAP derives a genuine CPython runtime traceback frame without widening target authority",()=>{
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-dap-python-traceback-"));
  const foreign=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-dap-python-foreign-"));
  try{
    const deepest=path.join(repo,"src with spaces","target.py");
    fs.mkdirSync(path.dirname(deepest));fs.writeFileSync(deepest,"def f():\n    raise TypeError('x')\n");fs.writeFileSync(path.join(repo,"main.py"),"f()\n");
    const outside=path.join(foreign,"outside.py");fs.writeFileSync(outside,"raise TypeError('x')\n");
    const fail=stderr=>({status:"FAIL",check_type:"unit",stderr});
    const frame=(file,line)=>'  File "'+file+'", line '+line+', in f';
    const err="TypeError: x";
    const traceback=["Traceback (most recent call last):",frame("main.py",1),frame("src with spaces/target.py",2),err].join("\n");
    assert.equal(shouldCollectDapEvidence([fail(traceback)]),true);
    assert.deepEqual(deriveDebugTarget(repo,[fail(traceback)]),{file:deepest,line:2,configurationName:"python",source:"failure-location"});
    assert.equal(deriveDebugTarget(repo,[fail(frame(outside,1)+"\n"+err)]),null);
    assert.equal(deriveDebugTarget(repo,[fail(frame("../"+path.basename(foreign)+"/outside.py",1)+"\n"+err)]),null);
    fs.symlinkSync(outside,path.join(repo,"escape.py"));
    assert.equal(deriveDebugTarget(repo,[fail(frame("escape.py",1)+"\n"+err)]),null);
    assert.equal(deriveDebugTarget(repo,[{...fail(traceback),status:"PASS"}]),null);
    assert.equal(deriveDebugTarget(repo,[fail(err)],traceback),null);
    assert.equal(deriveDebugTarget(repo,[fail(frame("main.py",Number.MAX_SAFE_INTEGER+1)+"\n"+err)]),null);
    assert.equal(deriveDebugTarget(repo,[fail(frame("missing.py",1)+"\n"+err)]),null);
    assert.equal(deriveDebugTarget(repo,[fail("TypeError: main.py:1:1\n"+traceback)]).file,path.join(repo,"main.py"));
  }finally{fs.rmSync(repo,{recursive:true,force:true});fs.rmSync(foreign,{recursive:true,force:true});}
});
