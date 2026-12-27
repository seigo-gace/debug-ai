"use strict";
// Temporary isolated-test instrumentation only. No production server or model.
const path=require("node:path");
const root=path.resolve(process.env.LORD_DIAGNOSTIC_TEST_ROOT||"/app");
const mod=require(path.join(root,"server/control/sandbox-verification.js"));
const create=mod.createSandboxVerificationLane;
if(typeof create!=="function")throw Error("EXPECTED_EXISTING_VERIFICATION_LANE");
let emitted=false;
const statuses=new Set(["PASS","FAIL","UNKNOWN","NOT_CONFIGURED","FINAL_VALID","FINAL_INVALID","INSUFFICIENT_EVIDENCE"]);
const oracles=new Set(["MATCH","MISMATCH","UNKNOWN"]);
const cleanStatus=v=>statuses.has(v)?v:"OTHER";
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=10000?v:null;
function summarize(row){
 if(!row)return {present:false};
 const err=typeof row.stderr==="string"?row.stderr:"";
 const failure=/(ModuleNotFoundError|ImportError)/.test(err)?"IMPORT":/SyntaxError/.test(err)?"SYNTAX":/PermissionError|Permission denied/.test(err)?"PERMISSION":/FileNotFoundError|No such file/.test(err)?"MISSING_FILE":/AssertionError|FAILED \(/.test(err)?"ASSERTION":/Ran 0 tests/.test(err)?"EMPTY_SUITE":"OTHER_OR_NONE";
 return {present:true,status:cleanStatus(row.status),exit:count(row.process_exit_code),oracle:oracles.has(row.python_original_oracle_integrity)?row.python_original_oracle_integrity:"OTHER",executed:count(row.python_test_receipt?.file_coverage?.successfully_executed),failure};
}
mod.createSandboxVerificationLane=(options)=>{
 const lane=create(options),collect=lane.collectCandidate;
 return {...lane,collectCandidate:async(...args)=>{
   const result=await collect.apply(lane,args);
   if(!emitted){
    emitted=true;const rows=Array.isArray(result.checks)?result.checks:[];
    const orig=rows.find(r=>r.name==="sandbox:test");
    const generated=rows.find(r=>r.test_origin==="GENERATED_CANDIDATE_TEST"&&!r.generated_syntax);
    const syntax=rows.filter(r=>r.generated_syntax||String(r.name||"").startsWith("sandbox:syntax"));
    console.log("PY_VERIFY_DIAG "+JSON.stringify({status:cleanStatus(result.status),original:summarize(orig),generated:summarize(generated),syntax_count:syntax.length,syntax_fail:syntax.filter(r=>r.status==="FAIL").length,checks:rows.length}));
   }
   return result;
 }};
};
