"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{randomUUID}=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js");
const {createWorkflow}=require("../workflow.js"),{createPydanticCandidatePort}=require("../control/pydantic-candidate-port.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
test("explicit and assigned named source scope covers existing searchable text domains without treating locators as reads",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"scope-coverage-")),repo=path.join(root,"repo");fs.mkdirSync(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const [name,text] of Object.entries({"app.js":"exports.value=1;\n","docs/api.md":"Original API clause.\n","Widget.swift":"public struct Widget {}\n","migrations/001.sql":"CREATE TABLE example (id INT);\n","Dockerfile":"FROM scratch\n","infra/Makefile":"all:\n\t@true\n","requirements.txt":"# declared dependency scope\n","secrets/hidden.md":"private\n"})){fs.mkdirSync(path.dirname(path.join(repo,name)),{recursive:true});fs.writeFileSync(path.join(repo,name),text);}
 const {namedSourcePaths,initialInvestigationEvidence,createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js"),{scoutSourceIssues,toolFingerprint}=require("../control/tool-loop.js");
 const files=["app.js","docs/api.md","Widget.swift","migrations/001.sql","Dockerfile","infra/Makefile","requirements.txt"],task="Restrict this request to "+files.join(", ")+".";
 assert.deepEqual(namedSourcePaths(task),files);assert.deepEqual(initialInvestigationEvidence(repo,{request:task}).scope.source_paths,files.slice(0,4));
 assert.deepEqual(initialInvestigationEvidence(repo,{request:"Restrict this request to Dockerfile, infra/Makefile, requirements.txt."}).scope.source_paths,files.slice(4));
 assert.deepEqual(namedSourcePaths("Read app.js.old or docs/api.md; Widget.swift. app.js"),["docs/api.md","Widget.swift","app.js"]);
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root})});
 const makeObservation=async(file,index)=>{const args={path:file},tool="source.read",request={tool,arguments:args},result=await runtime.execute({role:"code_scout",selectedSkillIds:["failure-scope-reduction"],...request});return {round:index+1,results:[{request,result,request_fingerprint:toolFingerprint(tool,args)}]};};
 const observed=[];for(const [i,file] of files.entries())observed.push(await makeObservation(file,i));
 const old={relevant_files:["app.js"],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 for(const request of [task,{task:files.join(", "),assigned_graph_research:true}]){
  const user=JSON.stringify({task:request,initial_scope:{source_paths:["app.js"]}});
  assert.deepEqual(scoutSourceIssues(old,observed.slice(0,1),null,user).filter(x=>x.reason==="MISSING_SOURCE_READ").map(x=>x.path),files.slice(1));
  assert.deepEqual(scoutSourceIssues(old,observed,null,user).filter(x=>x.reason==="REQUESTED_SCOPE_UNACCOUNTED").map(x=>x.path),files.slice(1));
  assert.deepEqual(scoutSourceIssues({...old,relevant_files:files},observed,null,user),[]);
 }
 await assert.rejects(()=>runtime.execute({role:"code_scout",selectedSkillIds:["failure-scope-reduction"],tool:"source.read",arguments:{path:"secrets/hidden.md"}}),/READ_PROTECTED_PATH/);
 const protectedScope=initialInvestigationEvidence(repo,{request:"Read secrets/hidden.md."});assert.equal(protectedScope.records.some(x=>x.kind==="initial_source"),false);assert.deepEqual(protectedScope.scope.unavailable,[{path:"secrets/hidden.md",reason:"READ_PROTECTED_PATH"}]);
});
if(process.env.B21_NATIVE_FIXTURE==="1")test("native Scout requires explicit scoped docs and Swift original source, not only successful upstream locators",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-explicit-scope-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});
 const files={"app.js":"exports.value = 2;\n","docs/api.md":"---\nsummary: API metadata marker\nread_when:\n  - Reviewing the API\n---\nThe original contract body is retained.\n","Widget.swift":"public struct Widget {\n public func render() -> String { return \"value\" }\n}\n","docs/unselected.md":"PRIVATE_FIXTURE_NEVER_VISIBLE\n"};
 for(const [name,text] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(repo,name)),{recursive:true});fs.writeFileSync(path.join(repo,name),text);}
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 const actual=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:1024},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:process.env.B21_SDK_PYTHONPATH},requestLimit:16,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}});
 let scouts=0,receipt,tools=[];const port={...actual,dispatchScout:async options=>{scouts++;tools=options.tools;receipt=await actual.dispatchScout(options);return receipt;}};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async()=>assert.fail("no planner authorized"),callRoleModel:async()=>assert.fail("no model substitute authorized")};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail("read-only scope")}});
 const request="Restrict this request to app.js docs/api.md Widget.swift. Read each selected original, list document metadata and Swift members. Report exact observed source quotes; leave dynamic execution unknown.";
 const api=require("../personal-development-api.js").createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("direct Scout must not invoke planner")});
 const req={request_id:randomUUID(),repo,request,role:"code_scout"};await api.start(req);
 let out;for(let i=0;i<3000;i++){out=await api.lookup(req);if(out.execution_finished===true||["BLOCKED","FAILED"].includes(out.run_status?.durable?.job_status)||out.run_status?.durable?.last_execution_error==="CODE_SCOUT_SOURCE_PROOF_REQUIRED")break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(scouts,1);assert.ok(tools.includes("source.structure"));assert.equal(receipt.observations.length,process.env.B21_BAD_CASE==="1"?3:5);
 assert.ok(receipt.skill_observation.active_on_model_request.some(x=>x.includes("source-call-path-trace")));
 const bad=process.env.B21_BAD_CASE==="1",durable=authority.loadDurable(out.run_id).manifest;
 console.log("B21_DIRECT_SCAN",JSON.stringify({bad,state:out.state,job_status:out.run_status?.durable?.job_status,last_error:out.run_status?.durable?.last_execution_error,scouts,tool_dispatches:durable.job.tool_dispatches,source_results:out.run_status?.read_only_research?.source_evidence?.map(r=>({tool:r.tool,path:r.data?.path,authority:r.data?.authority})),complete:out.complete}));
 if(bad){assert.ok(["BLOCKED","FAILED","RETRY_WAIT"].includes(out.run_status?.durable?.job_status),JSON.stringify(out));assert.equal(out.run_status?.durable?.last_execution_error,"CODE_SCOUT_SOURCE_PROOF_REQUIRED");assert.notEqual(out.state,"READ_ONLY_RESULT_UNVERIFIED");assert.equal(out.run_status.read_only_research,undefined);assert.equal(out.complete,false);}
 else {
  assert.equal(out.state,"READ_ONLY_RESULT_UNVERIFIED",JSON.stringify(out));assert.equal(out.complete,false);
  const evidence=out.run_status.read_only_research.source_evidence,reads=evidence.filter(r=>r.tool==="source.read");assert.deepEqual(reads.map(r=>r.data.path).sort(),["Widget.swift","app.js","docs/api.md"]);
  for(const r of reads)assert.equal(r.data.sha256,require("node:crypto").createHash("sha256").update(files[r.data.path]).digest("hex"));
  assert.equal(evidence.filter(r=>r.tool==="source.structure").length,2);assert.ok(evidence.filter(r=>r.tool==="source.structure").every(r=>r.data.source_semantics_verified===false));
 }
 await api.recoverPending();assert.equal((await api.lookup(req)).run_id,out.run_id);assert.equal(scouts,1);
 for(const [name,text] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,name),"utf8"),text);
});
