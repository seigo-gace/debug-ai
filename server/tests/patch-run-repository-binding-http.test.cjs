"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {once}=require("node:events"),{RunAuthority}=require("../run-authority"),{RepoPolicy}=require("../repo-policy"),{PatchService}=require("../patch-service"),{RuntimeEvidenceStore}=require("../runtime-evidence"),{DurableWriterLock}=require("../../orchestrator/durable-writer-lock"),{DurableFileIO}=require("../../orchestrator/durable-file-io"),{createWorkflow}=require("../workflow"),{createServer}=require("../http");
for(const mode of ["legacy-authority","durable-no-input","durable-non-chat-input"])test("actual patch HTTP binds existing Run repository; "+mode,{timeout:15000},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"lord-patch-owner-repo-")),a=path.join(root,"a"),b=path.join(root,"b"),runtimeRoot=path.join(root,"runtime");
 for(const repo of [a,b]){fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"value.js"),"module.exports=1;\n");}
 fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")}),policy=new RepoPolicy({workspaceRoot:root,allowlist:"a,b"}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:mode==="legacy-authority"?null:new DurableFileIO({writerLock:lock})}),service=new PatchService({runtimeRoot,repoPolicy:policy}),runtimeEvidence=new RuntimeEvidenceStore(runtimeRoot);
 t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 let calls=0;
 const workflow=createWorkflow({authority,repoPolicy:policy,patchService:service,runtimeEvidence,aiCore:{call:async(role,prompt)=>{
  assert.equal(role,"patch_engineer");calls++;
  return {content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:"module.exports=1;",new:"module.exports=2;"}],summary:"fixture candidate"})};
 }}});
 const run=authority.start({rawRequest:"Correct the original repository",repo:a});
 if(authority.durableEnabled()){
  await authority.initializeDurable(run);
  if(mode==="durable-non-chat-input"){
   const made=require("../control/durable-workflow-input").makeDurableAnalysisInput({runId:run.run_id,rawRequest:"Correct the original repository",failure:{message:"fixture"}});
   await authority.commitDurable({runId:run.run_id,manifestPatch:{workflow_input_refs:{analysis_input:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
  }
 }
 for(const state of ["PARSED","CONTEXT_READY","VERIFYING","FAILED","RESOLVING"])authority.transition(run,state);
 const load=()=>authority.durableEnabled()?authority.loadDurable(run.run_id):authority.load(run.run_id),before=load(),beforeEvidence=runtimeEvidence.list(run.run_id),beforeCandidates=fs.readdirSync(service.candidates),server=createServer({workflow});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const base="http://127.0.0.1:"+server.address().port;
 const post=async repo=>{const r=await fetch(base+"/v1/patch-candidate",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({runId:run.run_id,repo,selectedPaths:["value.js"],task:"Correct the original repository",analysis:{diagnosis:{},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}}})});return {status:r.status,body:await r.json()};};
 const wrong=await post(b);
 console.log("PATCH_OWNER_REPOSITORY",JSON.stringify({mode,http:wrong.status,model_calls:calls,candidate_repo:wrong.body.candidate?.repo??null,error:wrong.body.code??null}));
 assert.equal(wrong.status,400);assert.equal(wrong.body.code,"PATCH_RUN_REPOSITORY_BINDING_MISMATCH");
 assert.equal(calls,0);assert.deepEqual(load(),before);assert.deepEqual(runtimeEvidence.list(run.run_id),beforeEvidence);assert.deepEqual(fs.readdirSync(service.candidates),beforeCandidates);
 const valid=await post(a);assert.equal(valid.status,200,JSON.stringify(valid.body));assert.equal(valid.body.run_id,run.run_id);assert.equal(valid.body.candidate.repo,a);assert.equal(calls,1);
 const candidate=service.load(valid.body.candidate.id);assert.equal(candidate.repo,a);assert.equal(candidate.candidate_hash,valid.body.candidate.candidate_hash);
 for(const repo of [a,b])assert.equal(fs.readFileSync(path.join(repo,"value.js"),"utf8"),"module.exports=1;\n");
});
