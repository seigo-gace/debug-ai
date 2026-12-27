"use strict";
const path=require("node:path");
const {shouldCollectDapEvidence,deriveDebugTarget,hintOnlyEvidence,assertDapEvidenceBoundary}=require("./dap-evidence-policy.js");
const {prepareDapSandboxJob,waitDapSandboxResult}=require("./dap-sandbox-runtime.js");

function createDapEvidenceLane({jobRoot=process.env.DEBUG_AI_SANDBOX_JOB_ROOT||"/sandbox-jobs",prepare=prepareDapSandboxJob,wait=waitDapSandboxResult,timeoutMs=90000}={}){
  return {
    async collect({repo,checks=[],task="",variableNames=[]}={}){
      if(!shouldCollectDapEvidence(checks))return hintOnlyEvidence({status:"NOT_CONFIGURED",reason:"DAP_FAILURE_CLASS_NOT_RUNTIME_OR_E2E"});
      const target=deriveDebugTarget(repo,checks,task);if(!target)return hintOnlyEvidence({status:"NOT_CONFIGURED",reason:"DAP_SAFE_TARGET_NOT_FOUND"});
      try{
        const job=prepare({sourceRepo:repo,jobRoot,targetFile:target.file,line:target.line,configurationName:target.configurationName,variableNames,timeoutMs});
        const result=await wait({jobRoot,jobId:job.job_id,timeoutMs:timeoutMs+30000,pollMs:100});
        const evidence=result?.evidence||hintOnlyEvidence({status:"FAIL",reason:"DAP_RESULT_EVIDENCE_MISSING",target:{file:path.relative(repo,target.file).split(path.sep).join("/"),line:target.line,configurationName:target.configurationName}});
        assertDapEvidenceBoundary(evidence);
        // Preserve old completed job receipts, but never expose an inconsistent
        // successful hint from a failed/foreign result as a valid observation.
        if(evidence.status==="PASS"&&(result.pass===false||(Number.isInteger(result.code)&&result.code!==0)||result.timed_out===true||evidence.target?.file!==path.relative(repo,target.file).split(path.sep).join("/")||evidence.target?.line!==target.line||evidence.target?.configurationName!==target.configurationName)){
          return hintOnlyEvidence({status:"FAIL",reason:"DAP_TERMINAL_OBSERVATION_MISMATCH",target:{file:path.relative(repo,target.file).split(path.sep).join("/"),line:target.line,configurationName:target.configurationName}});
        }
        return evidence;
      }catch(error){const evidence=hintOnlyEvidence({status:"FAIL",reason:`DAP_RUNTIME_FAILED:${String(error?.message||error)}`,target:{file:path.relative(repo,target.file).split(path.sep).join("/"),line:target.line,configurationName:target.configurationName}});assertDapEvidenceBoundary(evidence);return evidence;}
    }
  };
}
module.exports={createDapEvidenceLane};
