"use strict";
// Private owner-only stdio entry. Never an HTTP route or a paid teaching call.
// The pinned KB authority supplies the rubric; its caller must re-read that
// authority before and after this operation. This process cannot grant rights.
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {evaluateAndPersistCaseTeacherCandidate}=require("./teaching-kb-store.js");
const MAX_BYTES=16*1024*1024;
async function main(){
  const mode=process.argv[2];
  if(process.argv.length!==3||!["evaluate","read","read-failure"].includes(mode))throw Error("CASE_EVAL_MODE_INVALID");
  const chunks=[];let size=0;
  for await(const chunk of process.stdin){size+=chunk.length;if(size>MAX_BYTES)throw Error("CASE_EVAL_INPUT_TOO_LARGE");chunks.push(chunk);}
  const input=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if(!input||Object.keys(input).sort().join(",")!=="packet,rubric")throw Error("CASE_EVAL_INPUT_INVALID");
  const {packet,rubric}=input;
  // Match the independent application's existing two-model profile.
  const commandModelGates=JSON.parse(process.env.DEBUG_AI_COMMAND_MODEL_GATES||"{}");
  const twoModel=process.env.DEBUG_AI_CHAT_ENABLED==="true"&&Boolean(commandModelGates.qwen35);
  const gateKeys=twoModel?["coder"]:["coder","qwen3","granite","ministral"];
  const aiCore=createAiCoreAdapter({
    dispatchMode:"model_gates",
    modelGateBaseUrls:Object.fromEntries(gateKeys.map(k=>[k,process.env["DEBUG_AI_CORE_GATE_"+k.toUpperCase()+"_URL"]])),
    commandModelGates,
    commandExternalQualification:false,maxTransportTimeoutAttempts:1,requireRuntimeContextQualification:true
  });
  const runtimeRoot=process.env.DEBUG_AI_RUNTIME_ROOT||"/app/runtime";
  const {hasActiveUserWork}=require("./teaching-coordinator.js");
  const proof=await evaluateAndPersistCaseTeacherCandidate({
    runtimeRoot,packet,rubric,aiCore,admitEvaluation:()=>!hasActiveUserWork({runtimeRoot}),
    readRubric:async()=>rubric,readOnly:mode!=="evaluate",readFailure:mode==="read-failure"
  });
  // Only the verification receipt, not private KB content or model output.
  process.stdout.write(JSON.stringify(proof)+"\n");
}
main().catch(e=>{const code=e?.code||e?.message;process.stderr.write((typeof code==="string"&&/^[A-Z0-9_]{1,100}$/.test(code)?code:"CASE_EVAL_FAILED")+"\n");process.exitCode=1;});
