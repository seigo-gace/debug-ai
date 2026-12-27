"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{randomUUID,createHash}=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock"),{DurableFileIO}=require("../../orchestrator/durable-file-io"),{RunAuthority}=require("../run-authority"),{RepoPolicy}=require("../repo-policy"),{RuntimeEvidenceStore}=require("../runtime-evidence"),{createWorkflow}=require("../workflow"),{createPydanticCandidatePort}=require("../control/pydantic-candidate-port"),{PERSONAL_MODEL_IDS}=require("../roles");
test("native Scout exact repeat aliases only the earlier identical source page before measured pressure rises", {skip:process.env.B36_FIXTURE!=="1"},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"b36-native-source-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});
 // Three distinct complete source pages; no repository test or edit.
 const files={"caller.ts":"import { dispatch } from './entry';\nexport function caller(x: {id:string}) { return dispatch(x); }\n","entry.ts":"import { bindModel } from './impl';\nexport function dispatch(input: {id:string}) { return bindModel(input); }\n","impl.ts":"export function bindModel(value: {id:string}) { return value.id; }\n"};
 for(const p of Object.keys(files)){files[p]+="// "+p+" fixture source padding "+("abcdef0123456789".repeat(130))+"\n";fs.writeFileSync(path.join(repo,p),files[p]);}
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 const actual=createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:1024},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:""},requestLimit:10,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}});
 let scouts=0;const pages=[],port={...actual,dispatchScout:async options=>{scouts++;const run=options.executeScoutTool;return actual.dispatchScout({...options,executeScoutTool:async (...args)=>{const r=await run(...args);pages.push({request:r.request,effect_id:r.effect_id,hash:r.result?.integrity?.result_sha256,reused:r.reused});return r;}});}};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async()=>assert.fail("planner not authorized"),callRoleModel:async()=>assert.fail("other-model substitution not authorized")};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail("Scout is read-only")}});
 const api=require("../personal-development-api").createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("direct Scout must not invoke planner")}),server=require("../http").createServer({workflow,personalDevelopmentApi:api});
 server.listen(0,"127.0.0.1");await require("node:events").once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const req={request_id:randomUUID(),repo,role:"code_scout",request:"Trace caller.ts, entry.ts and impl.ts with exact source quotes, static argument propagation and explicit dynamic execution unknowns. Read only."};
 const post=async op=>{const r=await fetch("http://127.0.0.1:"+server.address().port+"/v1/develop/"+op,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(req)});assert.ok(r.ok);return r.json();};
 await post("start");let out;for(let i=0;i<1000;i++){out=await post("lookup");if(out.execution_finished||["BLOCKED","FAILED"].includes(out.run_status?.durable?.job_status))break;await new Promise(r=>setTimeout(r,10));}
 console.log("B36_NATIVE_RESULT",JSON.stringify({run_id:out.run_id,state:out.state,durable:out.run_status?.durable?.job_status,scouts,pages,complete:out.complete}));
 assert.equal(out.state,"READ_ONLY_RESULT_UNVERIFIED");assert.equal(out.complete,false);assert.equal(scouts,1);
 const result=out.run_status.read_only_research;assert.deepEqual(result.scouts[0].relevant_files.sort(),Object.keys(files).sort());
 assert.equal(pages.length,4);assert.equal(pages[1].effect_id,pages[0].effect_id);assert.equal(pages[1].hash,pages[0].hash);assert.equal(pages[1].reused,true);
 const originals=result.source_evidence.filter(r=>r.tool==="source.read");assert.equal(new Set(originals.map(r=>r.data.path)).size,3);
 for(const p of Object.keys(files)){const receipt=originals.find(r=>r.data.path===p);assert.equal(receipt.data.content,files[p]);assert.equal(receipt.data.sha256,createHash("sha256").update(files[p]).digest("hex"));assert.equal(fs.readFileSync(path.join(repo,p),"utf8"),files[p]);}
 const m=authority.loadDurable(out.run_id).manifest,k=Object.keys(m.workflow_input_refs).find(k=>k.startsWith("native_scout_result_"));assert.ok(k);
 const durable=JSON.parse(Buffer.from(authority.readDurableRecord(m.workflow_input_refs[k]).payload.receipt_b64,"base64").toString("utf8"));assert.equal(durable.observations.length,4);assert.equal(durable.observations[0].results[0].result_digest,durable.observations[1].results[0].result_digest);
 const views=durable.history_projection_observations;assert.equal(views.length,3);
 assert.deepEqual(views.map(v=>[v.model_request,v.pressure_trigger_request,v.prior_input_tokens,v.pages.length]),[[3,null,5400,1],[4,null,5550,1],[5,null,6050,1]]);
 assert.ok(views.flatMap(v=>v.pages).every(p=>originals.some(r=>r.evidence_id===p.evidence_id&&r.integrity.result_sha256===p.result_sha256&&r.data.sha256===p.source_rehydrate.expected_sha256)));
 assert.equal((await post("start")).run_id,out.run_id);await api.recoverPending();assert.equal((await post("lookup")).run_id,out.run_id);assert.equal(scouts,1);assert.equal(pages.length,4);
});

test("low pressure exact duplicate only aliases earlier durable same-effect result; distinct pages or unproven reuse stay full",()=>{
 const {makeToolResult}=require("../control/read-only-tool-runtime-base"),{projectScoutSourceHistory}=require("../control/pydantic-candidate-port");
 const args={path:"a.js",max_chars:1600,offset_chars:0},receipt=makeToolResult("source.read",{path:"a.js",sha256:"a".repeat(64),size:4000,content:"Q".repeat(1600),offset_chars:0,next_offset_chars:1600,source_length_chars:4000,truncated:true});
 const first={request:{tool:"source.read",arguments:args},result:receipt,effect_id:"fx1",request_fingerprint:"fp1",reused:false},second={...first,reused:true};
 const third={...second},support={input_tokens:5400,context_tokens:8192,requested_max_tokens:1024};
 const observations=[{round:1,results:[first]},{round:2,results:[second]},{round:3,results:[third]}],original=JSON.stringify(observations),rows=[receipt,receipt,receipt];
 const view=projectScoutSourceHistory(rows,observations,support,3,3);
 assert.equal(view[0].retained_full_copy_in_request,true);assert.equal(view[1].retained_full_copy_in_request,true);assert.equal(view[2],null);
 assert.equal(view[0].digest,receipt.integrity.result_sha256);assert.deepEqual(view[0].source_rehydrate.arguments,args);assert.equal(JSON.stringify(observations),original);
 // A byte-identical source result by itself is insufficient without the
 // same exact admitted request, effect identity, and observed reuse.
 for(const bad of [{...second,reused:false},{...second,effect_id:"fx2"},{...second,request_fingerprint:"fp2"},{...second,request:{...second.request,arguments:{...args,expected_sha256:"a".repeat(64)}}}]){
   assert.deepEqual(projectScoutSourceHistory([receipt,receipt],[{round:1,results:[first]},{round:2,results:[bad]}],support,2,2),[null,null]);
 }
 const distinct={...second,result:makeToolResult("source.read",{...receipt.data,content:"R".repeat(1600)})};
 assert.deepEqual(projectScoutSourceHistory([receipt,distinct.result],[{round:1,results:[first]},{round:2,results:[distinct]}],support,2,2),[null,null]);
 assert.deepEqual(projectScoutSourceHistory(rows,observations,null,3,3),[null,null,null]);
});
