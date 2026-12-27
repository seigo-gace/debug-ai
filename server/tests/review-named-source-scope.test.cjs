"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http"),{once}=require("node:events"),{randomUUID,createHash}=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{createWorkflow}=require("../workflow.js"),{createAiCoreAdapter}=require("../adapters/ai-core.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{createServer}=require("../http.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
for(const missing of [false,true])test("Actual Personal Qwen review natural-language source scope "+(missing?"cannot pass with missing SQL original":"includes Dockerfile and SQL instead of only JS"),async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"review-named-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});
 const sources={"value.js":"exports.value = 2;\n","Dockerfile":"FROM scratch\nCOPY value.js /value.js\n","db/schema.sql":"CREATE TABLE records (id INTEGER PRIMARY KEY);\n"};
 for(const [f,body] of Object.entries(sources)){fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true});fs.writeFileSync(path.join(repo,f),body);}
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
 const seen=new Set(),errors=[];let posts=0;
 const upstream=http.createServer(async(req,res)=>{try{
   if(req.url==="/v1/models"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.qwen38}]}));return;}
   let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);assert.equal(body.model,PERSONAL_MODEL_IDS.qwen38);posts++;
   const txt=body.messages.at(-1).content,packet=JSON.parse(txt.split("\n\nRUNTIME_PRIOR_REVIEW_DATA_ONLY=")[0]),records=packet.verification_evidence;
   const scope=records.find(r=>r.payload.kind==="file_change_scope"),inventory=records.find(r=>r.payload.kind==="test_inventory");
   const observed=records.filter(r=>r.payload.kind==="initial_source");
   for(const r of observed){let v=r.payload.value;assert.equal(v.content,sources[v.path]);assert.equal(v.sha256,createHash("sha256").update(sources[v.path]).digest("hex"));seen.add(v.path);}
   assert.equal(inventory.payload.value.verification_status,"NOT_REQUESTED");
   const absent=scope.payload.value.unavailable_paths?.length>0;
   const result={verdict:absent?"INSUFFICIENT_EVIDENCE":"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Recorded original scope and no executed tests.",evidence_refs:[scope.evidence_id,inventory.evidence_id]},...observed.map(r=>({type:"FACT",statement:"Actual original source: "+r.payload.value.content.trim(),evidence_refs:[r.evidence_id]}))]};
   res.writeHead(200,{"content-type":"application/json","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:body.max_tokens})});res.end(JSON.stringify({model:body.model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(result)}}],usage:{prompt_tokens:300,completion_tokens:70,total_tokens:370}}));
 }catch(error){errors.push(String(error.stack||error));res.writeHead(500);res.end();}});
 upstream.listen(0,"127.0.0.1");await once(upstream,"listening");t.after(()=>{upstream.closeAllConnections();upstream.close();});
 const aiCore=createAiCoreAdapter({baseUrl:gates.deepseek4b.origin,apiKey:"fixture-only",personalDevelopment:true,commandModelGates:gates,dispatchMode:"model_gates",runtimeContextTokens:8192,dispatcher:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates.qwen38.origin);return fetch("http://127.0.0.1:"+upstream.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,sandboxVerification:{collect:async()=>assert.fail("source-only; never execute tests")}}),api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("direct role cannot invoke planner")}),server=createServer({workflow,personalDevelopmentApi:api});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>{server.closeAllConnections();server.close();});
 const task=missing?"Review value.js, Dockerfile and db/missing.sql without running tests.":"Review value.js, Dockerfile and db/schema.sql without running tests.";
 const input={request_id:randomUUID(),repo,role:"local_reviewer",request:JSON.stringify({task,review_mode:"SOURCE_ONLY"})},post=async endpoint=>{const r=await fetch("http://127.0.0.1:"+server.address().port+"/v1/develop/"+endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(input)});return r.json();};
 await post("start");let out;for(let i=0;i<1500;i++){out=await post("lookup");if(out.execution_finished||["DONE","FAILED","BLOCKED"].includes(out.run_status?.durable?.job_status))break;await new Promise(r=>setTimeout(r,10));}
 const result=out.run_status?.read_only_verification?.verification;
 console.log("NAMED_REVIEW",{scope:result?.scope?.files?.map(x=>x.path),verdict:result?.source_review_verdict,missing:result?.review_evidence?.coverage?.missing_source_paths,seen:[...seen],posts,errors});
 assert.deepEqual(errors,[]);assert.ok(result);
 const expected=(missing?["value.js","Dockerfile"]:Object.keys(sources)).sort();
 assert.deepEqual(result.scope.files.map(x=>x.path).sort(),expected);
 assert.deepEqual([...seen].sort(),expected);assert.equal(out.complete,false);assert.equal(result.verdict,"INSUFFICIENT_EVIDENCE");
 if(missing){assert.notEqual(result.source_review_verdict,"PASS");assert.ok(result.review_evidence.coverage.missing_source_paths.includes("db/missing.sql"));}
 else {assert.equal(result.source_review_verdict,"PASS");assert.deepEqual(result.review_evidence.coverage.missing_source_paths,[]);}
 for(const [file,source] of Object.entries(sources))assert.equal(fs.readFileSync(path.join(repo,file),"utf8"),source);
 const n=posts;await api.recoverPending();assert.equal((await post("lookup")).run_id,out.run_id);assert.equal(posts,n);
});
