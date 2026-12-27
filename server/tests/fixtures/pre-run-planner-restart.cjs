"use strict";
const path=require("node:path"),{fetch,Agent}=require("undici");
const {createCommandModule}=require("../../command-module/index.js"),{executeCommandModel}=require("../../adapters/command-model-gate.js"),{PERSONAL_MODEL_IDS}=require("../../roles.js"),{RepoPolicy}=require("../../repo-policy.js"),{RunAuthority}=require("../../run-authority.js"),{DurableWriterLock}=require("../../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../../orchestrator/durable-file-io.js"),{createPersonalDevelopmentApi}=require("../../personal-development-api.js"),{createServer}=require("../../http.js");
(async()=>{
 const [root,origin,mode]=process.argv.slice(2),runtimeRoot=path.join(root,"runtime"),policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),writerLock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock})}),transport=new Agent();
 const id=PERSONAL_MODEL_IDS.deepseek4b,aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_thinking_max_tokens:4096,commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:(model,options)=>executeCommandModel({model,spec:{origin,model_id:id,runtime_context_tokens:8192,max_output_tokens:4096},options,fetchImpl:fetch,apiKey:"fixture-local-only",transport,timeoutMs:10000,externalQualification:false}),callChatModel:()=>{throw Error("fallback forbidden");}};
 const command=createCommandModule({aiCore}),workflow={evaluateCommandModule:options=>command.evaluate(options),collectPlanningEvidence:()=>[],findChatAnalysis:()=>null,startAnalysis:()=>{throw Error("incomplete plan cannot admit Run");}};
 const api=createPersonalDevelopmentApi({aiCore,workflow,repoPolicy:policy,authority}),server=createServer({workflow,personalDevelopmentApi:api});
 if(mode==="recover")await api.recoverPending();
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 console.log(JSON.stringify({port:server.address().port}));
 process.on("SIGTERM",async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await transport.close();writerLock.close();process.exit(0);});
})().catch(error=>{console.error(error);process.exit(1);});
