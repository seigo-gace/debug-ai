"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),http=require('node:http');
const {createChatHandler}=require('../chat/index.js');
// Deliberately simulated DOM (the local Chromium executable is not required).
// Execute the real UI script/event handlers; use actual authenticated HTTP,
// conversation continuation and persistent chat store, not a mock HTTP result.
function uiFixture(base,token){
 class Node{
  constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.dataset={};this.disabled=false;this._value='';this.scrollHeight=0;}
  append(...xs){for(const x of xs){this.children.push(x);x.parent=this;}if(this.tag==='select'&&!this._value)this._value=this.children.find(x=>!x.disabled)?.value??'';}
  remove(){const p=this.parent;if(p){p.children=p.children.filter(x=>x!==this);if(p._value===this.value)p._value=p.children.find(x=>!x.disabled)?.value??'';}}
  replaceChildren(...xs){this.children=[];if(this.tag==='select')this._value='';this.append(...xs);}
  get options(){return this.children;}
  get selectedOptions(){return this.children.filter(x=>x.value===this._value);}
  get value(){return this._value;}
  set value(v){this._value=this.tag==='select'&&!this.children.some(x=>x.value===String(v))?'':String(v);}
  querySelector(sel){const m=/option\[value="([^"]+)"\]/.exec(sel);return this.children.find(x=>x.value===m?.[1]);}
  addEventListener(){} focus(){}
 }
 const nodes=new Map(),head=new Node('strong');
 const $=id=>{if(!nodes.has(id))nodes.set(id,new Node('div'));return nodes.get(id);};
 for(const [id,options] of Object.entries({mode:['converse','coder','develop','teaching'],budget:['256','512','1024'],'command-mode':['QWEN_ONLY','AUTO'],'development-target':[''],topic:[]})){
  const n=new Node('select');nodes.set(id,n);for(const v of options){const o=new Node('option',v);o.value=v;n.append(o);}}
 const requests=[];let firstFetch=null;
 const sandbox={document:{hidden:false,getElementById:$,createElement:t=>new Node(t),querySelector:()=>head},fetch:async(route,opts)=>{if(opts.method==='POST')requests.push(JSON.parse(opts.body));const req=fetch(base+route,opts);if(!firstFetch)firstFetch=req;return req;},crypto:{randomUUID:crypto.randomUUID},setInterval(){},setTimeout,console};
 vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../chat/ui.js'),'utf8'),sandbox);
 const evalUi=s=>vm.runInContext(s,sandbox);
 const find=(n,text)=>n.textContent===text&&n.tag==='button'?n:n.children.map(c=>find(c,text)).find(Boolean);
 const texts=n=>[n.textContent,...n.children.flatMap(texts)];
 return {nodes,$,requests,sandbox,evalUi,findButton:text=>find($('messages'),text),texts:()=>texts($('messages')),connect:async()=>{await firstFetch;await new Promise(r=>setImmediate(r));sandbox.testToken=token;await evalUi('token=testToken;connect()');}};
}
test('saved physical chat models resume exact turn and edit as explicit new turn through actual authenticated API', {timeout:30000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-ui-model-')),token=crypto.randomBytes(24).toString('hex');
 const models=['deepseek4b','qwen38','mimo9b','dasd4b'];let configured=[...models],phase=new Map();const calls=[];
 const aiCore={active_role_profile:'PERSONAL_DEVELOPMENT',planning_model:'deepseek4b',commandModelStatus:()=>({configured_models:['deepseek4b']}),chatModelStatus:()=>({configured_models:configured}),callChatModel:async o=>{const model=o.model??'deepseek4b';calls.push(model);const stage=phase.get(model)??0;phase.set(model,stage+1);if(stage===0)return {model_id:'physical:'+model,content:'first part ',finish_reason:'length'};if(stage===1)throw Error('fixture interruption');return {model_id:'physical:'+model,content:stage===2?'second part':'edited reply',finish_reason:'stop'};}};
 const handler=createChatHandler({aiCore,runtimeRoot:root,token});const server=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,'http://localhost')))res.writeHead(404).end();});
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port,headers={authorization:'Bearer '+token,'content-type':'application/json'};
  const ui=uiFixture(base,token);await ui.connect();
  async function post(body){const r=await fetch(base+'/chat/api',{method:'POST',headers,body:JSON.stringify(body)});assert.equal(r.status,200);return r.json();}
  for(const model of models){
   const id=crypto.randomUUID(),user='Original '+model;
   const first=await post({turn_id:id,text:user,max_tokens:512,mode:'converse',chat_model:model});assert.equal(first.turns[0].state,'failed');assert.equal(first.turns[0].continuation.status,'CONTINUE');assert.equal(first.turns[0].answer,'first part ');
   ui.sandbox.testId=id;await ui.evalUi('(async()=>{current=await api("/"+testId);render();})()');
   ui.$('mode').value=models.find(m=>m!==model);const resume=ui.findButton('回答を再開');assert.ok(resume);await resume.onclick();
   const sent=ui.requests.at(-1);assert.deepEqual(sent,{id,turn_id:id,text:user,max_tokens:512,mode:'converse',chat_model:model,resume:true});
   const resumed=JSON.parse(fs.readFileSync(path.join(root,'chat',id+'.json'),'utf8'));assert.equal(resumed.turns.length,1);assert.equal(resumed.turns[0].id,id);assert.equal(resumed.turns[0].answer,'first part second part');assert.equal(resumed.turns[0].state,'complete');
   ui.findButton('編集して再送').onclick();assert.equal(ui.$('mode').value,model);assert.equal(ui.$('prompt').value,user);assert.equal(ui.$('budget').value,'512');
   ui.$('prompt').value=user+' edited';await ui.$('form').onsubmit({preventDefault(){}});
   const edited=ui.requests.at(-1);assert.equal(edited.id,id);assert.notEqual(edited.turn_id,id);assert.equal(edited.text,user+' edited');assert.equal(edited.chat_model,model);assert.equal(edited.max_tokens,512);
   const after=JSON.parse(fs.readFileSync(path.join(root,'chat',id+'.json'),'utf8'));assert.equal(after.turns.length,2);assert.equal(after.turns[0].user,user);assert.equal(after.turns[1].chat_model,model);
  }
  assert.deepEqual(calls,models.flatMap(m=>[m,m,m,m]));
  // A retired/unavailable model must not silently become another physical model.
  const id=crypto.randomUUID();phase.set('dasd4b',0);await post({turn_id:id,text:'Retired model',max_tokens:512,mode:'converse',chat_model:'dasd4b'});
  ui.sandbox.testId=id;await ui.evalUi('(async()=>{current=await api("/"+testId);render();})()');ui.$('mode').value='dasd4b';configured=configured.filter(m=>m!=='dasd4b');await ui.evalUi('refresh()');const before=ui.requests.length;assert.equal(ui.$('mode').value,'');ui.$('prompt').value='Do not reroute stale selection';await ui.$('form').onsubmit({preventDefault(){}});assert.equal(ui.requests.length,before);
  const resume=ui.findButton('回答を再開');assert.ok(resume);await resume.onclick();assert.equal(ui.requests.length,before);assert.match(ui.$('notice').textContent,/利用でき|未構成/);
  ui.findButton('編集して再送').onclick();assert.equal(ui.requests.length,before);assert.match(ui.$('notice').textContent,/利用でき|未構成/);
  // Existing development metadata is rendered as Lord; no run is not mission completion.
  ui.sandbox.fixture={id,turns:[{id,user:'Plan only',state:'complete',interaction_mode:'develop',development_target:null,command_mode:'QWEN_ONLY',answer:'Draft plan'}]};ui.evalUi('current=fixture;render()');assert.ok(ui.texts().includes('Lord'));assert.ok(!ui.texts().includes('回答完了'));assert.ok(!ui.texts().includes('開発完了'));
  // Existing development entry retains its target and explicit command mode;
  // the edit action merely prepares the form and cannot dispatch by itself.
  const option=ui.sandbox.document.createElement('option');option.value='original-repo';ui.$('development-target').append(option);
  ui.sandbox.fixture.turns[0].development_target='original-repo';ui.sandbox.fixture.turns[0].command_mode='AUTO';ui.evalUi('render()');ui.findButton('編集して再送').onclick();
  assert.equal(ui.$('mode').value,'develop');assert.equal(ui.$('development-target').value,'original-repo');assert.equal(ui.$('command-mode').value,'AUTO');assert.equal(ui.$('prompt').value,'Plan only');assert.equal(ui.requests.length,before);
  ui.sandbox.fixture.turns[0].development_target='unavailable-repo';ui.evalUi('render()');ui.findButton('編集して再送').onclick();assert.match(ui.$('notice').textContent,/利用でき/);assert.equal(ui.requests.length,before);
  // Legacy Qwen3.5 is explicit even if the saved field was omitted: do not
  // let the currently configured DeepSeek planner take the old turn.
  ui.sandbox.fixture.turns[0]={id,user:'Legacy',state:'failed',interaction_mode:'converse',max_tokens:512,continuation:{status:'CONTINUE'}};ui.evalUi('render()');await ui.findButton('回答を再開').onclick();assert.match(ui.$('notice').textContent,/Qwen3.5/);assert.equal(ui.requests.length,before);
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}fs.rmSync(root,{recursive:true,force:true});}
});
