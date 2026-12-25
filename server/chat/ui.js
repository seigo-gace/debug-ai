"use strict";
const $=id=>document.getElementById(id);let token="",current=null,items=[],busy=false,activeId=null,connected=false,accessMode=false,teachingAvailable=false,availableChatModels=new Set();
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,fn)=>{const n=el("button",text);n.type="button";n.onclick=fn;return n;};
async function api(path="",method="GET",body){const r=await fetch("/chat/api"+path,{method,headers:{...(token?{Authorization:"Bearer "+token}:{}),"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});const d=await r.json();if(!r.ok)throw new Error(d.error||"CHAT_HTTP");return d;}
function notice(s){$("notice").textContent=s;}
const savedTurnMode=t=>t.mode==="teaching"?"teaching":t.interaction_mode==="develop"||t.mode==="develop"?"develop":"converse";
const savedChatModel=t=>t.chat_model??"qwen35";
const modelLabels={qwen35:"Qwen3.5",coder:"Qwen2.5-Coder-7B",deepseek4b:"DeepSeek蒸留4B",qwen38:"Qwen3.8蒸留4B",mimo9b:"MiMo蒸留9B",dasd4b:"DASD蒸留4B"};
function canReuseModel(t){const m=savedChatModel(t);if(!Object.hasOwn(modelLabels,m)||!availableChatModels.has(m)){notice("元のモデル（"+(modelLabels[m]||m)+"）は現在利用できません。自動で別モデルへ変更しません。");return false;}return true;}
function selectSavedTurn(t){
 if(busy)return;
 const kind=savedTurnMode(t);let mode;
 if(kind==="teaching"){
  if(!teachingAvailable||![...$("topic").options].some(o=>o.value===t.topic)){notice("元の学習テーマは現在利用できません。");return;}mode="teaching";
 }else if(kind==="develop"){
  const target=t.development_target??"",command=t.command_mode??t.develop_meta?.command_mode??"QWEN_ONLY";
  if(![...$("development-target").options].some(o=>o.value===target)||![...$("command-mode").options].some(o=>o.value===command)){notice("元の開発対象または判断方式は現在利用できません。自動変更しません。");return;}mode="develop";$("development-target").value=target;$("command-mode").value=command;
 }else{
  if(!canReuseModel(t))return;const m=savedChatModel(t);mode=m==="qwen35"?"converse":m;
  if(![...$("mode").options].some(o=>o.value===mode&&!o.disabled)){notice("元のモデルは現在利用できません。");return;}
  if(Number.isSafeInteger(t.max_tokens)&&t.max_tokens>0){const budget=$("budget"),v=String(t.max_tokens);if(![...budget.options].some(o=>o.value===v)){const o=el("option",v);o.value=v;budget.append(o);}budget.value=v;}
 }
 $("mode").value=mode;if(kind==="teaching")$("topic").value=t.topic;syncMode();if(kind!=="teaching"){$("prompt").value=t.user;$("prompt").focus();}
}
function savedTurnLabel(t){const mode=savedTurnMode(t);return mode==="teaching"?"DeepSeek → Qwen 学習":mode==="develop"?"Lord":modelLabels[savedChatModel(t)]||"モデル不明";}
function savedTurnStatus(t){if(t.state==="running")return "応答生成中";if(t.state==="partial")return "出力上限に到達";if(t.state!=="complete")return t.error||t.state;if(savedTurnMode(t)==="develop")return t.develop_meta?.run_id?(t.develop_meta.patch_continuation?.mission_complete===true?"開発完了":"実行受付・工程状態は上記"):"計画応答・実行未確認";return "回答完了";}

function history(){const n=$("history");n.replaceChildren();const q=$("search").value.toLowerCase();for(const item of items.filter(i=>!!i.archived===$("archived").checked&&i.title.toLowerCase().includes(q))){const row=el("div",undefined,"history-row");const open=button(item.title,async()=>{if(busy)return;try{current=await api("/"+item.id);render();}catch(e){notice(e.message);}});row.append(open,button("名前変更",async()=>{if(busy)return;const title=prompt("チャット名",item.title);if(!title)return;try{await api("/"+item.id,"PATCH",{title});await refresh();}catch(e){notice(e.message);}}),button(item.archived?"戻す":"保管",async()=>{if(busy)return;try{await api("/"+item.id,"PATCH",{archived:!item.archived});if(current?.id===item.id)current=null;await refresh();render();}catch(e){notice(e.message);}}),button("削除",async()=>{if(busy||!confirm("この会話を削除しますか？"))return;try{await api("/"+item.id,"DELETE");if(current?.id===item.id)current=null;await refresh();render();}catch(e){notice(e.message);}}));n.append(row);}}
async function refresh(){const data=await api();items=data.items;availableChatModels=new Set(data.chat_models||[]);teachingAvailable=data.teaching?.available===true;const mode=$("mode"),topic=$("topic"),selected=topic.value,selectedMode=mode.value;mode.querySelector('option[value="teaching"]').disabled=!teachingAvailable;for(const o of [...mode.options])if(o.dataset.physicalModel) o.remove();const labels={deepseek4b:"DeepSeek蒸留4B 単独",qwen38:"Qwen3.8蒸留4B 単独",mimo9b:"MiMo蒸留9B 単独",dasd4b:"DASD蒸留4B 単独"};for(const m of data.chat_models||[]){if(!Object.hasOwn(labels,m))continue;const o=el("option",labels[m]);o.value=m;o.dataset.physicalModel="true";mode.append(o);}if([...mode.options].some(o=>o.value===selectedMode&&!o.disabled))mode.value=selectedMode;else if(Object.hasOwn(modelLabels,selectedMode))mode.value="";if(data.development?.profile==="PERSONAL_DEVELOPMENT"){document.querySelector("main header strong").textContent="Lord";mode.querySelector('option[value="converse"]').textContent="通常会話（DeepSeek蒸留4B）";$("command-mode").querySelector('option[value="QWEN_ONLY"]').textContent="指示役（ローカル）";}const coderOption=mode.querySelector('option[value="coder"]');if(coderOption){coderOption.disabled=!(data.chat_models||[]).includes("coder");if(coderOption.disabled&&selectedMode==="coder")mode.value="";}topic.replaceChildren();for(const t of data.teaching?.topics||[]){const opt=el("option",t.label);opt.value=t.id;topic.append(opt);}if([...topic.options].some(o=>o.value===selected))topic.value=selected;if(!teachingAvailable&&mode.value==="teaching")mode.value="converse";const target=$("development-target"),previous=target.value;target.replaceChildren();const none=el("option","計画のみ");none.value="";target.append(none);for(const name of data.development?.targets||[]){const opt=el("option",name);opt.value=name;target.append(opt);}if([...target.options].some(o=>o.value===previous))target.value=previous;syncMode();history();}
function syncMode(){const teaching=$("mode").value==="teaching";$("topic-row").hidden=!teaching;$("development-target-row").hidden=$("mode").value!=="develop";$("command-mode-row").hidden=$("mode").value!=="develop";$("prompt").hidden=teaching;$("attachment").disabled=teaching;$("budget").disabled=teaching;}
$("mode").onchange=()=>{syncMode();notice($("mode").value==="teaching"?"DeepSeekへは選択した合成課題だけを送信。教師評価・生徒再回答・実践結果を記録します。" : $("mode").value==="develop"?"開発作業：対象リポジトリの既存Workflowへ接続":$( "mode").value==="coder"?"Coder単独：コード生成・調査・修正案。サーバー変更は行いません。":"通常会話：ローカルQwen");};
const patchPreviews=new Map(),approvalRequests=new Set();
function renderPatch(turn,container){
 const p=turn.develop_meta?.patch_continuation;
 if(!p)return;
 const key=turn.id,route="/"+current.id+"/turn/"+key+"/patch";
 container.append(el("p","修正工程: "+p.status+" / 承認: "+(p.approval_status||"NOT_REQUESTED")));
 if(p.mission_complete===true){container.append(el("strong","既存完了判定に合格"));return;}
 if(p.approval_status==="OUTCOME_UNCERTAIN")container.append(el("p","適用結果が未確定です。同じ変更を再送しません。"));
 if(!p.approval_available){patchPreviews.delete(key);return;}
 const preview=patchPreviews.get(key);
 if(preview?.candidate_id!==p.candidate_id||preview?.candidate_hash!==p.candidate_hash){
  patchPreviews.delete(key);
  container.append(button("修正候補を表示",async()=>{
   if(busy)return;
   try{const data=await api(route);if(!data.candidate)throw new Error("修正候補が利用できません");
    if(data.candidate.candidate_id!==p.candidate_id||data.candidate.candidate_hash!==p.candidate_hash)throw new Error("修正候補が更新されました");
    patchPreviews.set(key,data.candidate);render();
   }catch(e){notice(e.message);}
  }));
  return;
 }
 container.append(el("p",preview.summary||""),el("p","対象: "+(preview.files||[]).join(", ")),el("pre",preview.diff||"","answer"));
 const approve=button("この修正候補を承認して適用",async()=>{
  if(busy||approvalRequests.has(key))return;
  approvalRequests.add(key);approve.disabled=true;
  try{
   const result=await api(route,"POST",{decision:"approve",candidate_id:preview.candidate_id,candidate_hash:preview.candidate_hash});
   notice(result.mission_complete===true?"既存完了判定に合格しました。":"承認結果を実行IDで追跡します。");
  }catch(e){notice(e.message+"。既存実行状態を確認します。再送はしません。");}
  finally{patchPreviews.delete(key);approvalRequests.delete(key);try{if(current)current=await api("/"+current.id);render();}catch{}}
 });
 approve.disabled=approvalRequests.has(key);
 container.append(approve);
}
let linkedPolling=false,linkedWatchChat=null;
const linkedWatchActive=new Set();
setInterval(async()=>{
 if(!connected||busy||linkedPolling||!current||document.hidden)return;
 if(linkedWatchChat!==current.id){linkedWatchActive.clear();linkedWatchChat=current.id;}
 const watching=current.turns.filter(t=>{
  const m=t.develop_meta,p=m?.patch_continuation;
  const running=m?.run_id&&(["QUEUED","RUNNING","RETRY_WAIT","PAUSED"].includes(m.job_status)||p?.status==="CANDIDATE_GENERATING"||p?.approval_status==="RUNNING"||
   (!m.job_status&&["RUNNING","ALREADY_RUNNING","ALREADY_ACCEPTED"].includes(m.workflow_state))||
   (!p&&m.workflow_state==="RESOLVING"&&m.selected_roles?.includes("patch_engineer"))||
   (m.workflow_state==="STATUS_UNAVAILABLE"&&linkedWatchActive.has(t.id)));
  if(running)linkedWatchActive.add(t.id);else linkedWatchActive.delete(t.id);
  return running;
 }).map(t=>t.id);
 if(!watching.length)return;
 const snapshot=current,id=snapshot.id;linkedPolling=true;
 try{
  // Keep full historical messages and other metadata; refresh only linked
  // turns currently being watched. An unrelated newer UI snapshot wins.
  const updates=new Map();
  for(let i=0;i<watching.length;i+=64){
   const batch=watching.slice(i,i+64);
   const data=await api("/"+id+"?"+batch.map(t=>"watch_turn="+encodeURIComponent(t)).join("&"));
   if(busy||current!==snapshot)return;
   if(data.schema!=="debugai.chat-linked-run-status/v1"||data.id!==id||!Array.isArray(data.turns)||data.turns.length!==batch.length||
      new Set(data.turns.map(t=>t.id)).size!==batch.length||data.turns.some(t=>!batch.includes(t.id)))throw new Error("CHAT_WATCH_RESPONSE_INVALID");
   for(const t of data.turns)updates.set(t.id,t.develop_meta);
  }
  let changed=false;
  for(const t of snapshot.turns){
   if(!updates.has(t.id))continue;
   const before=t.develop_meta;let next=updates.get(t.id);
   // A previously recovered origin can temporarily have no current status.
   // Keep its accepted run identity, not its old approval/completion.
   if(!next?.run_id||next.run_id!==before?.run_id){
    next={...before,workflow_state:"STATUS_UNAVAILABLE",job_status:null};
    for(const key of ["patch_continuation","auto_assessment","read_only_research","read_only_verification","development_graph"])delete next[key];
   }
   if(JSON.stringify(next)!==JSON.stringify(before)){t.develop_meta=next;changed=true;}
  }
  if(changed)render();
 }catch{}finally{linkedPolling=false;}
},2500);
// Render the actual durable result; an accepted run or a generated draft
// is not an accepted design or a completed patch. Text only: no HTML injection.
function renderLordResult(turn,container){
 const meta=turn.develop_meta,read=meta?.read_only_research,graph=meta?.development_graph,verification=meta?.read_only_verification?.verification;
 if(!read&&!graph&&!verification)return;
 const section=el("section");
 const paragraph=(label,v)=>{if(v!==undefined&&v!==null) section.append(el("p",label+String(v),"answer"));};
 const claims=items=>{for(const c of items||[])if(c?.statement){paragraph((c.type||"判断")+": ",c.statement);if(c.evidence_refs?.length)paragraph("根拠: ",c.evidence_refs.join(", "));}};
 if(read){
  const design=read.planning_deliverable,gate=read.planning_completion;
  if(design){paragraph("成果: ",design.capability==="design"?"企画設計":"開発計画");paragraph("独立評価: ",read.mission_complete===true&&gate?.complete===true?"合格":"未合格");
   for(const [key,value] of Object.entries(design.candidate?.sections||{}))paragraph(key+": ",value);
   if(design.candidate?.unknowns?.length)paragraph("未解決: ",design.candidate.unknowns.join(" / "));
   if(gate?.failed_requirements?.length)paragraph("未達条件: ",gate.failed_requirements.join(", "));
  }
  for(const scout of read.scouts||[]){if(scout.relevant_files?.length)paragraph("調査対象: ",scout.relevant_files.join(", "));if(scout.call_path?.length)paragraph("呼出経路: ",scout.call_path.join(" → "));claims(scout.claims);if(scout.unknowns?.length)paragraph("未解決: ",scout.unknowns.join(" / "));}
  if(read.research){paragraph("外部調査: ",read.research.research_status);paragraph("",read.research.answer);if(read.research.evidence_refs?.length)paragraph("根拠: ",read.research.evidence_refs.join(", "));}
  if(read.local_review){paragraph("独立レビュー: ",read.local_review.verdict);claims(read.local_review.claims);}
  if(read.evidence_gap)paragraph("根拠不足: ",read.evidence_status||"UNKNOWN");
 }
 if(graph){paragraph("候補工程: ",graph.state);if(graph.candidate){paragraph("候補ID: ",graph.candidate.candidate_id);paragraph("候補ハッシュ: ",graph.candidate.candidate_hash);}paragraph("適用: ",graph.patch_applied===true?"適用済み":"未適用");}
 for(const task of (graph||read)?.graph_results||[]){paragraph("工程 "+task.task_id+": ",task.status+(task.code?" / "+task.code:""));}
 const originals=new Map([...(read?.source_evidence||[]),...(read?.result_evidence||[]),...(graph?.result_evidence||[])].map(r=>[r.evidence_id,r]));
 for(const r of originals.values()){
  const detail=el("details"),v=r.payload?.value||r.data||r.payload;
  detail.append(el("summary","根拠 "+r.evidence_id+(v?.path?" / "+v.path:"")));
  detail.append(el("pre",typeof v?.content==="string"?v.content:JSON.stringify(v,null,2),"answer"));
  section.append(detail);
 }
 if(verification){paragraph("実行検証: ",verification.verdict||verification.source_review_verdict||"UNKNOWN");for(const check of verification.checks||[])paragraph((check.name||check.check_type||"試験")+": ",check.executed===true?check.status:"未実行");}
 container.append(section);
}
function render(){const n=$("messages");n.replaceChildren();if(!current?.turns.length){const empty=el("div",undefined,"native-empty-state");empty.append(el("h1","今日は何を話しますか？"));n.append(empty);}
for(const t of current?.turns||[]){const row=el("article",undefined,"native-turn"),u=el("div",undefined,"native-user-turn"),bubble=el("div",undefined,"native-user-message");bubble.append(el("p",t.user));u.append(bubble);const a=el("div",undefined,"native-response");a.append(el("strong",savedTurnLabel(t)));if(t.mode==="teaching"){a.append(button("正式学習・採用状態",async()=>{try{const result=await api("/weights/qwen35");notice("AI Core現況: "+result.weight_status+" / "+Object.entries(result.stages||{}).map(([key,val])=>key+": "+val).join(" / ")+(result.weight_identity?" / "+result.weight_identity.gguf_sha256:""));}catch(e){notice("正式重み状態は未確認: "+e.message);}}));if(t.teaching?.phase&&t.state==="running")a.append(el("p","進行中: "+t.teaching.phase));for(const stage of t.teaching?.stages||[]){const detail=el("section");detail.append(el("strong",stage.phase+" / "+stage.model+" / "+stage.state));if(stage.output)for(const [key,value] of Object.entries(stage.output))detail.append(el("p",key+": "+String(value),"answer"));if(stage.error)detail.append(el("p",stage.error));if(typeof stage.cost==="number")detail.append(el("small","教師利用額 $"+stage.cost));a.append(detail);}if(t.teaching?.verdict)a.append(el("small",t.teaching.verdict+" / "+t.teaching.verification+" / KB: "+t.teaching.kb_status));}if(t.develop_meta?.run_id){a.append(el("p","実行ID: "+t.develop_meta.run_id+" / "+(t.develop_meta.job_status||t.develop_meta.workflow_state||"UNKNOWN")));if(t.develop_meta.auto_assessment){const x=t.develop_meta.auto_assessment;a.append(el("p","AUTO: "+x.decision+" / "+x.reason+(x.teacher_candidate?"（外部送信・費用承認未確定、未実行）":"")));}a.append(button("実行状態更新",async()=>{if(busy)return;try{current=await api("/"+current.id);render();}catch(e){notice(e.message);}}));}if(t.develop_meta?.planning_weight_identity?.status==="PROMOTED_VERIFIED")a.append(el("small","計画候補の採用済み重み: "+t.develop_meta.planning_weight_identity.gguf_sha256));if(t.weight_identity?.status==="PROMOTED_VERIFIED")a.append(el("small","この推論の採用済み重み: "+t.weight_identity.gguf_sha256));else if(t.mode!=="teaching"&&t.answer&&!t.develop_meta?.planning_weight_identity)a.append(el("small","この推論の重み識別: 未確認"));if(t.answer)a.append(el("p",t.answer,"answer"));renderPatch(t,a);renderLordResult(t,a);const status=savedTurnStatus(t);a.append(el("small",status));if(t.answer)a.append(button("コピー",()=>navigator.clipboard.writeText(t.answer).catch(()=>notice("コピーできませんでした"))));if(["complete","partial"].includes(t.state)){for(const [value,label] of [["up","役に立った"],["down","改善が必要"]])a.append(button((t.feedback===value?"✓ ":"")+label,async()=>{if(busy)return;try{current=await api("/"+current.id,"PATCH",{feedback:{turn_id:t.id,value:t.feedback===value?null:value}});render();}catch(e){notice(e.message);}}));}if(["interrupted","failed"].includes(t.state)&&t.continuation?.status==="CONTINUE"&&t===current.turns.at(-1)&&savedTurnMode(t)==="converse")a.append(button("回答を再開",async()=>{if(busy||!canReuseModel(t))return;busy=true;activeId=current.id;$("send").disabled=true;$("stop").disabled=false;try{current=await api("","POST",{id:current.id,turn_id:t.id,text:t.user,max_tokens:t.max_tokens,mode:"converse",chat_model:savedChatModel(t),resume:true});render();while(current.turns.find(x=>x.id===t.id)?.state==="running"){await new Promise(r=>setTimeout(r,1200));current=await api("/"+activeId);render();}}catch(e){notice(e.message);}finally{busy=false;activeId=null;$("send").disabled=false;$("stop").disabled=true;}}));a.append(button("編集して再送",()=>selectSavedTurn(t)));row.append(u,a);n.append(row);} $("timeline").scrollTop=$("timeline").scrollHeight;}
async function connect(){try{await refresh();connected=true;accessMode=!token;$("connection").textContent="接続済み";$("login").hidden=accessMode;notice(teachingAvailable?"Qwen・DeepSeek教師モード利用可能。":"ローカルQwen接続。DeepSeek教師モード未構成。");}catch(e){connected=false;$("connection").textContent="未接続";throw e;}}
$("login").onclick=async()=>{const v=prompt("専用チャットアクセスキー");if(!v)return;token=v;try{await connect();}catch(e){token="";notice(e.message);}};
void connect().catch(()=>{});
$("new").onclick=()=>{if(!busy){current=null;render();$("prompt").focus();}};
$("search").oninput=history;$("archived").onchange=history;
$("attachment").onchange=async()=>{const f=$("attachment").files[0];if(f){if(f.size>16384){notice("添付は16KiB以内のテキスト");return;}$("prompt").value+="\n\n["+f.name+"]\n"+await f.text();}$("attachment").value="";};
$("stop").onclick=async()=>{if(!activeId)return;try{await api("/cancel","POST",{id:activeId});notice("停止要求を送信しました。");}catch(e){notice(e.message);}};
$("form").onsubmit=async e=>{e.preventDefault();const mode=$("mode").value,teaching=mode==="teaching";if(!$("mode").selectedOptions[0]||$("mode").selectedOptions[0].disabled){notice("利用可能なモデルまたはモードを明示的に選択してください。");return;}if(busy||!connected||(teaching?!teachingAvailable||!$("topic").value:!$("prompt").value.trim())){if(!connected)notice("先に接続してください。");return;}const text=teaching?$("topic").selectedOptions[0].textContent:$("prompt").value,turnId=crypto.randomUUID(),id=current?.id||null;busy=true;activeId=id||turnId;$("send").disabled=true;$("stop").disabled=false;notice(teaching?"DeepSeek教師による学習を開始" : mode==="develop"?"Lord：既存の開発Workflowで処理中…":"応答待ち・既存AI Coreの待ち行列を使用");let polling=true;const poll=async()=>{if(!polling)return;try{const data=await api("/"+activeId);if(polling&&busy){current=data;render();}}catch{}if(polling)setTimeout(poll,1000);};setTimeout(poll,400);try{current=await api("","POST",{id,turn_id:turnId,text,max_tokens:Number($("budget").value),mode:mode==="coder"||$("mode").selectedOptions[0]?.dataset.physicalModel?"converse":mode,...(mode==="coder"||$("mode").selectedOptions[0]?.dataset.physicalModel?{chat_model:mode}:{}),...(teaching?{topic:$("topic").value}:mode==="develop"?{command_mode:$("command-mode").value,development_target:$("development-target").value||null}:{})});$("prompt").value="";render();if(accessMode){while(current.turns.find(t=>t.id===turnId)?.state==="running"){await new Promise(r=>setTimeout(r,1200));current=await api("/"+activeId);render();}}await refresh();notice(teaching?"学習結果を保存しました。検証・KB接続状態は結果を確認してください。":"応答結果を保存しました。");}catch(e){notice(e.message+"。履歴を確認してから再送してください。");try{await refresh();}catch{}}finally{polling=false;busy=false;activeId=null;$("send").disabled=false;$("stop").disabled=true;}};
$("prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();$("form").requestSubmit();}});render();
