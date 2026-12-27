"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {RepoPolicy}=require("../repo-policy.js"),{createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js"),{graphNativeCandidateTask,graphScoutQuoteEvidence}=require("../workflow.js");
test("native candidate binds only exact own visible source quote and preserves historical intent digest",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"scout-quote-handoff-")),repo=path.join(root,"repo");fs.mkdirSync(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n"+" ".repeat(2500)+"hiddenEnd");
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root})});
 const result=await runtime.execute({role:"code_scout",selectedSkillIds:["source-call-path-trace"],tool:"source.read",arguments:{path:"a.js",max_chars:4000}}),id=result.evidence_id;
 const graph=[{task_id:"s",kind:"research",role:"code_scout"}],q={type:"FACT",statement:"source quote",evidence_refs:[id],comparison:{source_ref:id,source_quote:"module.exports=42;"}},observation={result:{claims:[q]},evidence_refs:[id],tool_evidence:[result]},ancestors=new Map([["s",observation]]);
 const input={patch_packet:{},caller_evidence:[]},system="Candidate only",args={system,input,graph,ancestors},digest=s=>crypto.createHash("sha256").update(s,"utf8").digest("hex");
 const task=graphNativeCandidateTask(args),rows=JSON.parse(task.slice(system.length+1)).scout_source_quotes_data_only;assert.equal(rows.length,1);assert.equal(rows[0].evidence_id,id);assert.equal(rows[0].source_read_sha256,result.integrity.result_sha256);
 const legacy=graphNativeCandidateTask({...args,ancestors:new Map()});
 const stored=task=>({payload:{binding:{native_task_sha256:digest(task)}}});
 assert.equal(graphNativeCandidateTask({...args,priorNativeIntent:stored(task)}),task);
 assert.equal(graphNativeCandidateTask({...args,priorNativeIntent:stored(legacy)}),legacy);
 // A legacy bound task does not need the new source projection. A new
 // exact task verifies its original receipt ancestors, never silently accepts
 // a foreign digest; an already visible quote adds no duplicate input.
 assert.equal(graphNativeCandidateTask({...args,ancestors:()=>{throw Error("UNAVAILABLE_ANCESTORS");},priorNativeIntent:stored(legacy)}),legacy);
 assert.throws(()=>graphNativeCandidateTask({...args,ancestors:()=>{throw Error("UNAVAILABLE_ANCESTORS");},priorNativeIntent:stored(task)}),/UNAVAILABLE_ANCESTORS/);
 assert.equal(graphNativeCandidateTask({...args,selectQuote:()=>false}),legacy);
 assert.throws(()=>graphNativeCandidateTask({...args,priorNativeIntent:stored("foreign")}),/NATIVE_MIMO_INTENT_BINDING_MISMATCH/);
 for(const patch of [{comparison:{...q.comparison,source_quote:"invented"}},{comparison:{...q.comparison,source_quote:"hiddenEnd"}},{comparison:{...q.comparison,source_ref:"TRE_"+"a".repeat(24)}},{evidence_refs:[]}])assert.throws(()=>graphScoutQuoteEvidence(graph,new Map([["s",{...observation,result:{claims:[{...q,...patch}]}}]])),/GRAPH_SCOUT_QUOTE_EVIDENCE_MISMATCH/);
 assert.throws(()=>graphScoutQuoteEvidence(graph,new Map([["s",{...observation,tool_evidence:[]}]])),/GRAPH_SCOUT_QUOTE_EVIDENCE_MISMATCH/);
 assert.deepEqual(graphScoutQuoteEvidence(graph,new Map([["unrelated",observation]])),[]);
});
