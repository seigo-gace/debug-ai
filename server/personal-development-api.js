"use strict";
// Thin local API transport; the existing command module and RunAuthority own
// all planning, execution and accepted-run state. No additional worker/store.
const crypto=require("node:crypto");
const {runDevelopTurn}=require("./chat/develop-lane.js");
const {PERSONAL_MODEL_IDS,PERSONAL_PLANNER,ROLE_EXECUTION_PROFILES}=require("./roles.js");
const hash=v=>crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function fail(code){throw Object.assign(Error(code),{code});}
function createPersonalDevelopmentApi({aiCore,workflow,repoPolicy,authority,develop=runDevelopTurn}={}){
  if(aiCore?.active_role_profile!=="PERSONAL_DEVELOPMENT")return null;
  if(!workflow||typeof workflow.findChatAnalysis!=="function"||!repoPolicy||typeof authority?.bindPersonalDevelopmentRequest!=="function")fail("PERSONAL_DEVELOPMENT_API_CONFIG_INVALID");
  const pending=new Map();
  // Only pre-admission transport receipts. Accepted runs remain exclusively
  // owned by the existing durable RunAuthority. Bound inactive receipts.
  const outcomes=new Map();
  function remember(key,value){outcomes.set(key,value);while(outcomes.size>128)outcomes.delete(outcomes.keys().next().value);}
  function normalize(input){
    if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>!["request_id","request","repo"].includes(k))||
      typeof input.request_id!=="string"||!UUID.test(input.request_id)||typeof input.request!=="string"||!input.request.trim()||typeof input.repo!=="string"||!input.repo.trim())fail("PERSONAL_DEVELOPMENT_REQUEST_INVALID");
    const repo=repoPolicy.assertRepo(input.repo),request=input.request.trim();
    const origin={chat_id:input.request_id,turn_id:hash([repo,request]).slice(0,36)};
    return {repo,request,rawRequest:input.request,origin,id:input.request_id,key:hash(origin)};
  }
  function bind(task,claim=false){return authority.bindPersonalDevelopmentRequest({requestId:task.id,repo:task.repo,rawRequest:task.rawRequest,claim});}
  function receipt(task,found){return {schema:"debugai.personal-development/v1",request_id:task.id,state:found.state??"ACCEPTED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false};}
  function capabilities(){return {schema:"debugai.personal-development-capabilities/v1",profile:"PERSONAL_DEVELOPMENT",planner:PERSONAL_PLANNER,models:Object.keys(PERSONAL_MODEL_IDS),roles:ROLE_EXECUTION_PROFILES.PERSONAL_DEVELOPMENT,transport:"local_api",external_teacher:false,continuation:"existing_run_authority",patch_apply:"existing_approval_required"};}
  async function lookup(input){
    const task=normalize(input);bind(task);const found=await workflow.findChatAnalysis(task.origin);
    return found?receipt(task,found):outcomes.get(task.key)??{schema:"debugai.personal-development/v1",request_id:task.id,state:pending.has(task.key)?"PLANNING":"NO_ACCEPTED_RUN",run_id:null,complete:false};
  }
  async function start(input){
    const task=normalize(input);bind(task);
    const planning={schema:"debugai.personal-development/v1",request_id:task.id,state:"PLANNING",run_id:null,complete:false};
    if(pending.has(task.key))return planning;
    if(outcomes.has(task.key))return outcomes.get(task.key);
    const operation=async()=>{
      try{
        const found=await workflow.findChatAnalysis(task.origin);
        if(found){remember(task.key,receipt(task,found));return;}
        const result=await develop({aiCore,workflow,instruction:task.request,targetRepo:task.repo,chatOrigin:task.origin,commandMode:"QWEN_ONLY",deadlineAt:Date.now()+600000,collectHostEvidence:false});
        remember(task.key,{schema:"debugai.personal-development/v1",request_id:task.id,state:result.develop?.workflow_state??"PLAN_ONLY",run_id:result.develop?.run_id??null,plan:result.content,development:result.develop,execution_profile:"PERSONAL_DEVELOPMENT",complete:false});
      }catch(error){
        const code=typeof error?.code==="string"&&/^[A-Z0-9_]{1,120}$/.test(error.code)?error.code:"PERSONAL_DEVELOPMENT_PLANNING_FAILED";
        remember(task.key,{schema:"debugai.personal-development/v1",request_id:task.id,state:"PLANNING_FAILED_OR_UNCERTAIN",run_id:null,error_code:code,complete:false});
      }
    };
    // Return promptly to MCP/HTTP; the existing workflow runs autonomously
    // after plan admission. Never start a duplicate on transport timeout.
    if(pending.size>=16)fail("PERSONAL_DEVELOPMENT_PLANNING_BUSY");
    bind(task,true);
    const promise=operation();pending.set(task.key,promise);
    void promise.finally(()=>{if(pending.get(task.key)===promise)pending.delete(task.key);}).catch(()=>{});
    return planning;
  }
  return {capabilities,start,lookup};
}
module.exports={createPersonalDevelopmentApi};
