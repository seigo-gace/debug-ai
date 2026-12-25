"use strict";
// Qualification-only local fixture. Uses the actual authenticated chat
// handler; the four model responses are deterministic, not physical models.
// No production token, target, workflow, teacher, TGserver, or external URL.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),http=require("node:http"),readline=require("node:readline");
const {createChatHandler}=require("../server/chat/index.js");
const MODELS=["deepseek4b","qwen38","mimo9b","dasd4b"];
async function main(){
 if(process.argv.length!==3)throw Error("FIXTURE_RUNTIME_PATH_REQUIRED");
 const runtime=fs.realpathSync(process.argv[2]);
 if(!fs.lstatSync(runtime).isDirectory()||fs.readdirSync(runtime).length)throw Error("FIXTURE_EMPTY_RUNTIME_REQUIRED");
 let configured=[...MODELS];const phase=new Map(),calls=[];
 const token=crypto.randomBytes(24).toString("hex");
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",
   commandModelStatus:()=>({configured_models:["deepseek4b"]}),chatModelStatus:()=>({configured_models:[...configured]}),
   callChatModel:async o=>{
    const model=o.model??"deepseek4b";if(!configured.includes(model))throw Error("FIXTURE_MODEL_UNAVAILABLE");
    calls.push(model);const state=phase.get(model)??0;phase.set(model,state+1);
    if(state===0)return {model_id:"fixture:"+model,content:"first part ",finish_reason:"length"};
    if(state===1)throw Error("FIXTURE_INTERRUPTION");
    return {model_id:"fixture:"+model,content:state===2?"second part":"edited reply",finish_reason:"stop"};
   }};
 const handler=createChatHandler({aiCore,runtimeRoot:runtime,token,teachingAuthorization:null});
 const server=http.createServer(async(req,res)=>{
   try{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.writeHead(404).end();}
   catch{if(!res.headersSent)res.writeHead(500);res.end();}
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 // Private bootstrap IPC to the owning fixture runner only; never printed by
 // qualification receipt. No existing application/session secret is read.
 process.stdout.write(JSON.stringify({port:server.address().port,token})+"\n");
 const input=readline.createInterface({input:process.stdin,terminal:false});
 let stopping=false;
 const close=()=>{if(stopping)return;stopping=true;input.close();server.closeAllConnections();server.close(()=>process.exit(0));};
 input.on("line",line=>{
  try{
   const value=JSON.parse(line);
   if(value?.action==="report"&&Object.keys(value).length===1){
    process.stdout.write(JSON.stringify({action:"report",calls:[...calls]})+"\n");return;
   }
   if(value?.action==="reset_dasd"&&Object.keys(value).length===1){phase.set("dasd4b",0);process.stdout.write('{"action":"reset_dasd","ok":true}\n');return;}
   if(value?.action==="retire_dasd"&&Object.keys(value).length===1){configured=configured.filter(v=>v!=="dasd4b");process.stdout.write('{"action":"retire_dasd","ok":true}\n');return;}
   if(value?.action==="close"&&Object.keys(value).length===1){close();return;}
   process.stdout.write('{"error":"FIXTURE_COMMAND_DENIED"}\n');
  }catch{process.stdout.write('{"error":"FIXTURE_COMMAND_INVALID"}\n');}
 });
 input.on("close",close);process.on("SIGTERM",close);process.on("SIGINT",close);
}
if(require.main===module)main().catch(()=>{process.stderr.write("FIXTURE_START_FAILED\n");process.exit(2);});
