"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {teachingTopics,selectTopic,canTeach,testSyntheticCode,runTeaching}=require("../command-module/teaching.js");
const {persistTeachingCandidate}=require("../command-module/teaching-kb-store.js");
const {TeachingCoordinator,hasActiveUserWork,readTeachingAuthorization,createCoreReconciliationAdapter}=require("../command-module/teaching-coordinator.js");
const {runDevelopTurn}=require("./develop-lane.js");
const {runConversation}=require("./conversation-continuation.js");
const turnMode=t=>t.mode==="teaching"?"teaching":(t.interaction_mode==="develop"||t.mode==="develop")?"develop":"converse";
const MAX_BODY=128*1024,ID=/^[a-f0-9-]{36}$/;
function json(res,status,body){res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"});res.end(JSON.stringify(body));}
function error(code,status=400){const e=new Error(code);e.code=code;e.status=status;throw e;}
async function body(req){let n=0,parts=[];for await(const chunk of req){n+=chunk.length;if(n>MAX_BODY)error("CHAT_INPUT_TOO_LARGE",413);parts.push(chunk);}try{return JSON.parse(Buffer.concat(parts));}catch{error("CHAT_INVALID_JSON");}}
function equal(a,b){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y);}
function createChatHandler({aiCore,runtimeRoot,token,access=null,teachingBudgets=null,teachingSandbox=null,serverCommand=null,workflow=null,repoPolicy=null,teachingAuthorization=readTeachingAuthorization()}){
  if(access!==null&&(typeof access.verify!=="function"||!/^https:\/\/[a-z0-9.-]+$/.test(access.origin||"")))throw new Error("CHAT_ACCESS_CONFIG_INVALID");
  if(!access&&(typeof token!=="string"||token.length<32))throw new Error("CHAT_ACCESS_TOKEN_REQUIRED");
  if(!aiCore.commandModelStatus().configured_models.includes(aiCore.planning_model??"qwen35"))throw new Error("CHAT_QWEN_GATE_REQUIRED");
  const chatModels=()=>aiCore.chatModelStatus?.().configured_models??["qwen35"];
  const dir=path.join(runtimeRoot,"chat");fs.mkdirSync(dir,{mode:0o700,recursive:true});
  const stat=fs.lstatSync(dir);if(!stat.isDirectory()||stat.isSymbolicLink()||(stat.mode&0o077))throw new Error("CHAT_STORE_PERMISSIONS_INVALID");
  let teachingTg=null;
  try{if(process.env.DEBUG_AI_TGSERVER_URL)teachingTg=require("../adapters/tgserver.js").createTgserverAdapter();}catch{}
  let active=null;
  function targets(){
    if(!workflow||!repoPolicy||typeof workflow.startAnalysis!=="function"||!(repoPolicy.allowlist instanceof Set))return [];
    return [...repoPolicy.allowlist].filter(name=>/^[A-Za-z0-9_.-]+$/.test(name)&&![".",".."].includes(name)).filter(name=>{try{repoPolicy.assertRepo(path.join(repoPolicy.workspaceRoot,name));return true;}catch{return false;}}).sort();
  }
  function clearCurrentRunProjection(meta){
    for(const key of ["patch_continuation","auto_assessment","read_only_research","read_only_verification","development_graph"])delete meta[key];
  }
  function markStatusUnavailable(meta){
    meta.workflow_state="STATUS_UNAVAILABLE";meta.job_status=null;
    clearCurrentRunProjection(meta);
  }
  async function refreshLinkedRuns(item,selected=null){
    for(const turn of item.turns){
      if(selected&&!selected.has(turn.id))continue;
      let observed=null;
      if(!turn.develop_meta?.run_id&&turn.development_target&&turn.state!=="running"&&typeof workflow?.findChatAnalysis==="function"){
        try{const linked=await workflow.findChatAnalysis({chat_id:item.id,turn_id:turn.id});
          if(linked?.run_id){observed=linked;turn.develop_meta={...turn.develop_meta,run_id:linked.run_id,workflow_state:linked.state,execution_profile:null,execution_stage:null};}
        }catch{/* read-only recovery; never launch another run */}
      }
      const meta=turn.develop_meta;
      if(!meta?.run_id)continue;
      if(!observed&&typeof workflow?.status!=="function"){markStatusUnavailable(meta);continue;}
      try{
        const status=observed||await workflow.status(meta.run_id);
        if(!status||typeof status.state!=="string"||!status.state||(status.run_id!=null&&status.run_id!==meta.run_id)){markStatusUnavailable(meta);continue;}
        meta.workflow_state=status.state;meta.job_status=status.durable?.job_status??null;
        if(["STATUS_UNAVAILABLE","ACCEPTED_STATUS_UNAVAILABLE"].includes(status.state)){clearCurrentRunProjection(meta);continue;}
        if(status.chat_execution){Object.assign(meta,status.chat_execution);if(!status.chat_execution.patch_continuation)delete meta.patch_continuation;}else delete meta.patch_continuation;
        if(status.auto_assessment)meta.auto_assessment=status.auto_assessment;else delete meta.auto_assessment;
        if(status.read_only_research)meta.read_only_research=status.read_only_research;else delete meta.read_only_research;
        if(status.read_only_verification)meta.read_only_verification=status.read_only_verification;else delete meta.read_only_verification;
        if(status.development_graph)meta.development_graph=status.development_graph;else delete meta.development_graph;
      }catch{markStatusUnavailable(meta);}
    }
    return item;
  }
  const file=id=>{if(!ID.test(id))error("CHAT_ID_INVALID");return path.join(dir,id+".json");};
  function read(id){const p=file(id);if(!fs.existsSync(p))error("CHAT_NOT_FOUND",404);const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.size>2*1024*1024)error("CHAT_STORE_INVALID",500);return JSON.parse(fs.readFileSync(p,"utf8"));}
  function save(item){const p=file(item.id),tmp=p+"."+crypto.randomUUID()+".tmp";const raw=JSON.stringify(item);if(Buffer.byteLength(raw)>2*1024*1024)error("CHAT_HISTORY_LIMIT",413);let fd;try{fd=fs.openSync(tmp,"wx",0o600);fs.writeFileSync(fd,raw);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(tmp,p);const d=fs.openSync(dir,"r");try{fs.fsyncSync(d);}finally{fs.closeSync(d);}}finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(tmp))fs.unlinkSync(tmp);}}
  // A crash can leave a durable in-progress marker. Never replay that turn.
  for(const n of fs.readdirSync(dir)){
    if(!n.endsWith(".json")||!ID.test(n.slice(0,-5)))continue;
    const item=read(n.slice(0,-5));let changed=false;
    for(const t of item.turns)if(t.state==="running"){t.state="interrupted";t.error="CHAT_RESTART_INTERRUPTED";changed=true;}
    if(changed)save(item);
  }
  const staticFiles={"/chat":["index.html","text/html"],"/chat/ui.js":["ui.js","text/javascript"],"/chat/ui.css":["ui.css","text/css"]};
  return async function chat(req,res,url){
    const p=url.pathname;
    if(!Object.hasOwn(staticFiles,p)&&p!=="/chat/api"&&!p.startsWith("/chat/api/")&&!(access&&p==="/"))return false;
    try{
      if(access){
        if(!await access.verify(req))error("CHAT_AUTH_REQUIRED",401);
        if(req.headers.host!==new URL(access.origin).host)error("CHAT_HOST_DENIED",403);
        if(!["GET","HEAD"].includes(req.method)&&req.headers.origin!==access.origin)error("CHAT_ORIGIN_DENIED",403);
        if(p==="/"&&req.method==="GET"){res.writeHead(302,{location:"/chat","cache-control":"no-store"});res.end();return true;}
      }
      if(req.method==="GET"&&Object.hasOwn(staticFiles,p)){
        const [name,type]=staticFiles[p];res.writeHead(200,{"content-type":type+"; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","content-security-policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(fs.readFileSync(path.join(__dirname,name)));return true;
      }
      if(!access&&!equal(String(req.headers.authorization||""),"Bearer "+token))error("CHAT_AUTH_REQUIRED",401);
      if(!access&&req.headers.origin){const expected=(req.socket.encrypted?"https://":"http://")+req.headers.host;if(req.headers.origin!==expected)error("CHAT_ORIGIN_DENIED",403);}
      if(req.method==="GET"&&(p==="/chat/api/weights/qwen35"||p==="/chat/api/weights/coder")){
        if(typeof aiCore.readWeightStatus!=="function")error("CORE_WEIGHT_READBACK_UNAVAILABLE",503);
        try{json(res,200,await aiCore.readWeightStatus(p.split("/").at(-1)));}
        catch{error("CORE_WEIGHT_READBACK_UNAVAILABLE",503);}
        return true;
      }
      if(req.method==="GET"&&p==="/chat/api"){
        const items=fs.readdirSync(dir).filter(n=>n.endsWith(".json")&&ID.test(n.slice(0,-5))).map(n=>{const {id,title,updated_at,archived}=read(n.slice(0,-5));return {id,title,updated_at,archived:!!archived};}).sort((a,b)=>b.updated_at.localeCompare(a.updated_at));
        json(res,200,{items,active:active?.id||null,teaching:{available:canTeach(aiCore)&&teachingBudgets!==null&&teachingAuthorization!==null,topics:teachingTopics()},development:{targets:targets(),profile:aiCore.active_role_profile??null},chat_models:chatModels()});return true;
      }
      const patchRoute=/^\/chat\/api\/([a-f0-9-]{36})\/turn\/([a-f0-9-]{36})\/patch$/.exec(p);
      if(patchRoute&&["GET","POST"].includes(req.method)){
        const item=read(patchRoute[1]),turn=item.turns.find(t=>t.id===patchRoute[2]);
        if(!turn||turnMode(turn)!=="develop"||!turn.development_target||item.archived)error("CHAT_PATCH_TURN_DENIED",404);
        if(typeof workflow?.findChatAnalysis!=="function"||typeof workflow?.chatPatchPreview!=="function"||typeof workflow?.approveChatPatch!=="function")error("CHAT_PATCH_WORKFLOW_UNAVAILABLE",503);
        const origin={chat_id:item.id,turn_id:turn.id};
        const linked=await workflow.findChatAnalysis(origin);
        if(!linked?.run_id)error("CHAT_PATCH_RUN_NOT_FOUND",404);
        if(req.method==="GET"){json(res,200,{run_id:linked.run_id,candidate:await workflow.chatPatchPreview({runId:linked.run_id,chatOrigin:origin})});return true;}
        const input=await body(req);
        if(!input||Object.keys(input).sort().join("|")!=="candidate_hash|candidate_id|decision"||input.decision!=="approve"||typeof input.candidate_id!=="string"||! /^[a-f0-9]{64}$/.test(input.candidate_hash||""))error("CHAT_PATCH_APPROVAL_INVALID");
        // Reuse the authenticated owner, origin and exact existing run/candidate.
        // No generic management API or caller-supplied repository is exposed.
        let acknowledge;
        const accepted=new Promise(resolve=>{acknowledge=resolve;});
        const operation=workflow.approveChatPatch({runId:linked.run_id,chatOrigin:origin,candidateId:input.candidate_id,candidateHash:input.candidate_hash,onAccepted:value=>acknowledge({accepted:true,value})});
        const first=await Promise.race([accepted,operation.then(value=>({accepted:false,value}))]);
        if(first.accepted)void operation.catch(()=>console.error("CHAT_PATCH_APPROVAL_OUTCOME_UNAVAILABLE"));
        json(res,first.accepted?202:200,first.value);return true;
      }
      const match=/^\/chat\/api\/([a-f0-9-]{36})$/.exec(p);
      if(req.method==="GET"&&match){
        const item=read(match[1]);
        // Automatic status polling addresses existing chat turn IDs, never
        // caller-supplied run IDs. The ordinary GET remains the full refresh.
        if(url.searchParams.has("watch_turn")){
          const ids=url.searchParams.getAll("watch_turn"),selected=new Set(ids);
          if(ids.length>64||ids.length!==selected.size||ids.some(id=>!ID.test(id)))error("CHAT_WATCH_TURNS_INVALID");
          const turns=item.turns.filter(t=>selected.has(t.id)&&turnMode(t)==="develop"&&t.development_target);
          if(turns.length!==ids.length)error("CHAT_WATCH_TURNS_INVALID");
          await refreshLinkedRuns(item,selected);
          json(res,200,{schema:"debugai.chat-linked-run-status/v1",id:item.id,turns:turns.map(t=>({id:t.id,develop_meta:t.develop_meta??null}))});return true;
        }
        if(active?.id===item.id){const t=item.turns.find(t=>t.id===active.turnId&&t.state==="running");if(t&&t.mode!=="teaching")t.answer=active.preview;}
        json(res,200,await refreshLinkedRuns(item));return true;
      }
      if(req.method==="PATCH"&&match){
        if(active?.id===match[1])error("CHAT_BUSY",409);
        const item=read(match[1]),input=await body(req);
        if(!input||typeof input!=="object"||Array.isArray(input))error("CHAT_INPUT_INVALID");
        if(input.title!==undefined){if(typeof input.title!=="string"||!input.title.trim()||input.title.length>120)error("CHAT_TITLE_INVALID");item.title=input.title.trim();}
        if(input.archived!==undefined){if(typeof input.archived!=="boolean")error("CHAT_INPUT_INVALID");item.archived=input.archived;}
        if(input.feedback!==undefined){
          const f=input.feedback,t=item.turns.find(t=>t.id===f?.turn_id);
          if(!t||!["up","down",null].includes(f.value)||!["complete","partial"].includes(t.state))error("CHAT_FEEDBACK_INVALID");
          t.feedback=f.value;
        }
        item.updated_at=new Date().toISOString();save(item);json(res,200,item);return true;
      }
      if(req.method==="DELETE"&&match){if(active?.id===match[1])error("CHAT_BUSY",409);read(match[1]);fs.unlinkSync(file(match[1]));json(res,200,{deleted:true});return true;}
      if(req.method==="POST"&&p==="/chat/api/cancel"){const input=await body(req);if(active&&active.id===input.id){active.controller.abort();json(res,200,{cancel_requested:true});}else json(res,409,{error:"CHAT_NOT_RUNNING"});return true;}
      if(req.method==="POST"&&p==="/chat/api"){
        const input=await body(req);
        if(!input||typeof input.text!=="string"||!input.text.trim()||!ID.test(input.turn_id||"")||(input.id!=null&&!ID.test(input.id)))error("CHAT_INPUT_INVALID");
        const mode=(input.mode==null||input.mode==="chat")?"converse":input.mode;if(!["converse","develop","teaching"].includes(mode))error("CHAT_MODE_INVALID");
        const chatModel=mode==="converse"?(input.chat_model??(aiCore.planning_model??"qwen35")):null;
        if(mode==="converse"&&(!chatModels().includes(chatModel)))error("CHAT_MODEL_NOT_CONFIGURED",503);
        if(mode!=="converse"&&input.chat_model!=null)error("CHAT_MODEL_INVALID");
        const developmentTarget=input.development_target??null;
        const commandMode=mode==="develop"?(input.command_mode??"QWEN_ONLY"):null;
        if(commandMode!==null&&!["QWEN_ONLY","AUTO"].includes(commandMode))error("CHAT_COMMAND_MODE_INVALID");
        if(developmentTarget!==null&&(mode!=="develop"||typeof developmentTarget!=="string"||!targets().includes(developmentTarget)))error("CHAT_DEVELOP_TARGET_DENIED",403);
        const targetRepo=developmentTarget===null?null:repoPolicy.assertRepo(path.join(repoPolicy.workspaceRoot,developmentTarget));
        if(mode==="teaching"){if(!canTeach(aiCore)||!teachingBudgets)error("TEACHING_DEEPSEEK_NOT_CONFIGURED",503);if(!teachingAuthorization)error("TEACHING_TOTAL_BUDGET_REQUIRED",503);try{selectTopic(input.topic);}catch{error("TEACHING_TOPIC_INVALID");}if(input.text!==teachingTopics().find(x=>x.id===input.topic).label)error("TEACHING_SYNTHETIC_TOPIC_REQUIRED");}
        const existing=input.id?read(input.id):null;
        const maxTokens=input.max_tokens??256;
        if(mode==="converse"&&(!Number.isSafeInteger(maxTokens)||maxTokens<1))error("CHAT_CONTEXT_LIMIT");
        const item=existing||{id:input.turn_id,title:input.text.trim().slice(0,80),updated_at:new Date().toISOString(),turns:[]};
        if(!existing&&fs.existsSync(file(item.id))){const prev=read(item.id);const t=prev.turns.find(t=>t.id===input.turn_id);if(t&&t.user===input.text&&turnMode(t)===mode&&(mode!=="converse"||(t.chat_model??"qwen35")===chatModel)&&(t.development_target??null)===developmentTarget&&(mode!=="develop"||(t.command_mode??t.develop_meta?.command_mode??"QWEN_ONLY")===commandMode)&&(mode!=="teaching"||t.topic===input.topic)){json(res,200,await refreshLinkedRuns(prev));return true;}error("CHAT_TURN_CONFLICT",409);}
        if(item.archived)error("CHAT_ARCHIVED",409);
        const prior=item.turns.find(t=>t.id===input.turn_id);let resume=false;if(prior){if(prior.user!==input.text||turnMode(prior)!==mode||(mode==="converse"&&(prior.chat_model??"qwen35")!==chatModel)||(prior.development_target??null)!==developmentTarget||(mode==="develop"&&(prior.command_mode??prior.develop_meta?.command_mode??"QWEN_ONLY")!==commandMode)||(mode==="teaching"&&prior.topic!==input.topic))error("CHAT_TURN_CONFLICT",409);resume=input.resume===true&&mode==="converse"&&["interrupted","failed"].includes(prior.state)&&prior.continuation?.status==="CONTINUE"&&prior.max_tokens===maxTokens&&item.turns.at(-1)===prior;if(!resume){if(input.resume===true)error("CHAT_RESUME_DENIED",409);json(res,200,await refreshLinkedRuns(item));return true;}}
        else if(input.resume===true)error("CHAT_RESUME_DENIED",409);
        if(active)error("CHAT_BUSY",409);
        const controller=new AbortController();let coordinator=null,binding=null;
        if(mode==="teaching"){
          coordinator=new TeachingCoordinator({root:path.join(runtimeRoot,"teaching-coordinator"),legacyRoot:runtimeRoot,...teachingAuthorization,perTopicDeadlineMs:600000,reconciliationAdapter:createCoreReconciliationAdapter(aiCore),
            activeWork:()=>hasActiveUserWork({runtimeRoot,chatRoot:dir,excludeChatTurn:binding}),
            runTopic:({topic,deadlineAt,signal,resume,priorFeedback,onStage})=>runTeaching({aiCore,topic,deadlineAt,signal,resume,priorFeedback,onStage,maxTokensByModel:teachingBudgets,evidenceBound:true,maxReviews:4,repairFormat:true,studentFirst:true,persistKb:payload=>persistTeachingCandidate({runtimeRoot,tgserver:teachingTg,batchId:null,chatId:item.id,topic:payload.topic,result:payload.result}),sandbox:teachingSandbox||((code,{executionUnit})=>testSyntheticCode(code,{runtimeRoot,executionUnit}))})});
          try{coordinator.initialize();await coordinator.reconcileOutstanding();binding=coordinator.bindInteractiveTurn({chatId:item.id,turnId:input.turn_id,topic:input.topic});}
          catch(e){coordinator.release();e.status=e.code==="TEACHING_COORDINATOR_ALREADY_RUNNING"||e.code==="TEACHING_TOPIC_NOT_ELIGIBLE"||e.code==="TEACHING_INTERACTIVE_REPLAY"?409:503;throw e;}
        }
        active={id:item.id,turnId:input.turn_id,controller,preview:resume?(prior.answer||""):""};
        const turn=resume?prior:{id:input.turn_id,user:input.text,state:"running",interaction_mode:mode,...(mode==="converse"?{max_tokens:maxTokens,...(chatModel!=="qwen35"?{chat_model:chatModel}:{})}:{}),...(mode==="develop"?{development_target:developmentTarget,command_mode:commandMode}:{}),...(mode==="teaching"?{mode,topic:input.topic,teaching_coordinator:binding.work_item_id,teaching:{stages:[],phase:null,kb_status:"NOT_CONNECTED",weight_update:false}}:{})};if(resume){turn.state="running";delete turn.error;}else item.turns.push(turn);item.updated_at=new Date().toISOString();
        try{save(item);}catch(e){active=null;coordinator?.release();throw e;}
        const run=async()=>{
        try{
          if(mode==="teaching"){
            const before=coordinator.state.work_items[input.topic].attempts;
            const state=await coordinator.step({topic:input.topic,signal:controller.signal,onStage:stage=>{turn.teaching.phase=stage.phase;if(stage.state!=="running")turn.teaching.stages.push(stage);item.updated_at=new Date().toISOString();save(item);}});
            const work=state.work_items[input.topic];
            if(work.attempts===before||!work.result)error(work.last_error?.code||state.status,409);
            const result=work.result;
            Object.assign(turn,{state:"complete",teaching:result,answer:result.verdict==="TEACHER_PASS"?"教師評価PASS（"+result.verification+"）。KB:"+result.kb_status:"学習継続（"+result.verdict+" / "+result.verification+" / KB:"+result.kb_status+"）"});
            return;
          }
          if(mode==="develop"){
            active.preview="Contaboサーバー状態を読み取り中...\n";
            // Use the existing Personal scoped selection on this entry too.
            // The shared lane still admits only exact caller scope and QWEN_ONLY.
            const result=await runDevelopTurn({aiCore,serverCommand,instruction:turn.user,commandMode,deadlineAt:Date.now()+600000,signal:controller.signal,workflow,targetRepo,compactScopedDevelopment:commandMode==="QWEN_ONLY",chatOrigin:{chat_id:item.id,turn_id:turn.id},onAccepted:meta=>{turn.develop_meta=meta;item.updated_at=new Date().toISOString();save(item);}});
            Object.assign(turn,{state:result.finish_reason==="length"?"partial":"complete",answer:result.content,model_id:result.model_id,weight_identity:result.weight_identity??null,develop_meta:result.develop,queue_wait_ms:null,elapsed_ms:null});
            active.preview=result.content;return;
          }
          const messages=item.turns.slice(0,item.turns.indexOf(turn)).filter(t=>t.state==="complete"&&turnMode(t)==="converse").flatMap(t=>[{role:"user",content:t.user},{role:"assistant",content:t.answer}]);messages.push({role:"user",content:turn.user});
          await runConversation({aiCore,turn,chatId:item.id,messages,maxTokens,deadlineAt:Date.now()+600000,signal:controller.signal,save:()=>{item.updated_at=new Date().toISOString();save(item);},preview:value=>{active.preview=value;}});
        }catch(e){turn.state=controller.signal.aborted?"cancelled":"failed";if(mode!=="converse"&&active.preview)turn.answer=active.preview;turn.error=/^[A-Z0-9_]{1,100}$/.test(e.code||"")?e.code:"CHAT_INFERENCE_FAILED";}
        finally{try{item.updated_at=new Date().toISOString();save(item);}finally{try{coordinator?.release();}finally{active=null;}}}
        };
        if(access){void run().catch(()=>console.error("CHAT_PERSISTENCE_FAILED"));json(res,202,item);return true;}
        await run();json(res,200,item);return true;
      }
      error("CHAT_ROUTE_NOT_FOUND",404);
    }catch(e){json(res,e.status||500,{error:/^[A-Z0-9_]{1,100}$/.test(e.code||"")?e.code:"CHAT_INTERNAL_ERROR"});return true;}
  };
}
module.exports={createChatHandler};
