"use strict";
// Thin local API transport; the existing command module and RunAuthority own
// all planning, execution and accepted-run state. No additional worker/store.
const crypto=require("node:crypto");
const {runDevelopTurn}=require("./chat/develop-lane.js");
const {PERSONAL_MODEL_IDS,PERSONAL_PLANNER,ROLE_EXECUTION_PROFILES}=require("./roles.js");
const hash=v=>crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function fail(code){throw Object.assign(Error(code),{code});}
function createPersonalDevelopmentApi({aiCore,workflow,repoPolicy,develop=runDevelopTurn}={}){
  if(aiCore?.active_role_profile!=="PERSONAL_DEVELOPMENT")return null;
  if(!workflow||typeof workflow.findChatAnalysis!=="function"||!repoPolicy)fail("PERSONAL_DEVELOPMENT_API_CONFIG_INVALID");
  const pending=new Map();
  function normalize(input){
    if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>!["request_id","request","repo"].includes(k))||
      typeof input.request_id!=="string"||!UUID.test(input.request_id)||typeof input.request!=="string"||!input.request.trim()||typeof input.repo!=="string"||!input.repo.trim())fail("PERSONAL_DEVELOPMENT_REQUEST_INVALID");
    const repo=repoPolicy.assertRepo(input.repo),request=input.request.trim();
    const origin={chat_id:input.request_id,turn_id:hash([repo,request]).slice(0,36)};
    return {repo,request,origin,id:input.request_id,key:hash(origin)};
  }
  function receipt(task,found){return {schema:"debugai.personal-development/v1",request_id:task.id,state:found.state??"ACCEPTED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false};}
  function capabilities(){return {schema:"debugai.personal-development-capabilities/v1",profile:"PERSONAL_DEVELOPMENT",planner:PERSONAL_PLANNER,models:Object.keys(PERSONAL_MODEL_IDS),roles:ROLE_EXECUTION_PROFILES.PERSONAL_DEVELOPMENT,transport:"local_api",external_teacher:false,continuation:"existing_run_authority",patch_apply:"existing_approval_required"};}
  async function lookup(input){
    const task=normalize(input),found=await workflow.findChatAnalysis(task.origin);
    return found?receipt(task,found):{schema:"debugai.personal-development/v1",request_id:task.id,state:pending.has(task.key)?"PLANNING":"NO_ACCEPTED_RUN",run_id:null,complete:false};
  }
  async function start(input){
    const task=normalize(input);
    if(pending.has(task.key))return {schema:"debugai.personal-development/v1",request_id:task.id,state:"PLANNING",run_id:null,complete:false};
    const operation=async()=>{
      const found=await workflow.findChatAnalysis(task.origin);
      if(found)return receipt(task,found);
      const result=await develop({aiCore,workflow,instruction:task.request,targetRepo:task.repo,chatOrigin:task.origin,commandMode:"QWEN_ONLY",deadlineAt:Date.now()+600000,collectHostEvidence:false});
      return {schema:"debugai.personal-development/v1",request_id:task.id,state:result.develop?.workflow_state??"PLAN_ONLY",run_id:result.develop?.run_id??null,plan:result.content,development:result.develop,execution_profile:"PERSONAL_DEVELOPMENT",complete:false};
    };
    const promise=operation();pending.set(task.key,promise);
    try{return await promise;}finally{if(pending.get(task.key)===promise)pending.delete(task.key);}
  }
  return {capabilities,start,lookup};
}
module.exports={createPersonalDevelopmentApi};
