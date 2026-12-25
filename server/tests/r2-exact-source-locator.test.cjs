"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
const {compileInvocation}=require("../control/invocation-compiler.js");
const {locateSymbolInFile,runScoutProofAcquire}=require("../control/scout-proof-acquire-port.js");
const {scoutSourceIssues,TOOL_OBSERVATION_MAX_EXCERPT_CHARS}=require("../control/tool-loop.js");
const {makeScoutContinuationInvoke,beginScoutSourceProofRepair}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
const symbol="bindModel",rel="a.js",page=TOOL_OBSERVATION_MAX_EXCERPT_CHARS;
function fixture(t,content){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"r2-exact-source-")),repo=path.join(root,"repo");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,rel),content);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const skillIds=compileInvocation("code_scout",{task:"Trace bindModel implementation"}).selected_skill_ids;
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root,allowlist:"repo"})});
 const requests=[];const execute=async({tool,arguments:args})=>{requests.push({tool,args});return runtime.execute({role:"code_scout",selectedSkillIds:skillIds,tool,arguments:args});};
 return {repo,requests,execute};
}
const candidate={relevant_files:[rel],call_path:[rel+":"+symbol],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
const observations=r=>[{round:1,results:[{request:{tool:"source.read",arguments:{path:rel}},result:r}]}];
test("bounded locator ignores an earlier longer identifier and finds the exact symbol crossing a read-page boundary",t=>{
 const prefix="// bindModelLegacy\n";const offset=page*2-4;
 const source=prefix+" ".repeat(offset-prefix.length)+"bindModel();\n";
 const {repo}=fixture(t,source);
 assert.equal(locateSymbolInFile(repo,rel,symbol).offset_chars,offset);
 assert.equal(locateSymbolInFile(repo,rel,symbol,{maxChunks:1}),null);
});
test("actual admitted read-only acquisition repairs missing R2 symbol without repeated model inference",async t=>{
 const source="const bindModelLegacy=1;\n"+" ".repeat(page*3)+"function bindModel(){return 42;}\n";
 const {repo,requests,execute}=fixture(t,source);
 const initial=await execute({tool:"source.read",arguments:{path:rel,max_chars:page,offset_chars:0}}),base=observations(initial);
 assert.ok(scoutSourceIssues(candidate,base).some(x=>x.reason==="UNSUPPORTED_SYMBOL"));
 const ids=[initial.evidence_id],prompt={system:"Continue",user:JSON.stringify({task:{original_system:"Trace bindModel",original_user:JSON.stringify({task:"Trace bindModel"}),completed_tool_observations:base,registered_tool_evidence:[]},registered_evidence:[]})};
 let modelCalls=0;
 const invoke=makeScoutContinuationInvoke(async()=>{modelCalls++;throw Error("exact source acquisition should avoid additional inference");},ids,[],({issues,observations})=>runScoutProofAcquire({execute,repoPath:repo,issues,observations}));
 const out=await invoke(prompt,{previousProgress:beginScoutSourceProofRepair(prompt,ids,[],candidate)});
 assert.equal(out.status,"COMPLETE");assert.deepEqual(out.result,candidate);assert.equal(modelCalls,0);
 assert.equal(requests.length,2);assert.equal(requests[1].tool,"source.read");
 assert.ok(requests[1].args.offset_chars>page*2);
});
test("a partial source page ending or beginning inside a longer identifier cannot support a false exact symbol",async t=>{
 const source=" ".repeat(page-symbol.length)+symbol+"Legacy();\nconst prefix"+symbol+"=1;\n";
 const {execute}=fixture(t,source);
 const tail=await execute({tool:"source.read",arguments:{path:rel,max_chars:page,offset_chars:0}});
 assert.ok(scoutSourceIssues(candidate,observations(tail)).some(x=>x.reason==="UNSUPPORTED_SYMBOL"),"unknown trailing boundary");
 const head=await execute({tool:"source.read",arguments:{path:rel,max_chars:page,offset_chars:source.lastIndexOf(symbol)}});
 assert.ok(scoutSourceIssues(candidate,observations(head)).some(x=>x.reason==="UNSUPPORTED_SYMBOL"),"unknown leading boundary");
});
test("Unicode identifier boundaries use complete code points rather than UTF-16 surrogate halves",async t=>{
 const source="const 𐐀bindModel=1;\nconst bindModel\u0301=2;\n";
 const {repo,execute}=fixture(t,source);
 assert.equal(locateSymbolInFile(repo,rel,symbol),null);
 const r=await execute({tool:"source.read",arguments:{path:rel,max_chars:page,offset_chars:0}});
 assert.ok(scoutSourceIssues(candidate,observations(r)).some(x=>x.reason==="UNSUPPORTED_SYMBOL"));
});
test("adjacent authentic source pages establish an exact symbol and its boundaries",async t=>{
 const offset=page-4,source=" ".repeat(offset)+symbol+"();\n";
 const {execute}=fixture(t,source);
 const a=await execute({tool:"source.read",arguments:{path:rel,max_chars:page,offset_chars:0}});
 assert.ok(scoutSourceIssues(candidate,observations(a)).some(x=>x.reason==="UNSUPPORTED_SYMBOL"));
 const b=await execute({tool:"source.read",arguments:{path:rel,max_chars:page,offset_chars:page}});
 assert.deepEqual(scoutSourceIssues(candidate,[...observations(a),{round:2,results:[{request:{tool:"source.read"},result:b}]}]),[]);
});

test("a source window cutting a surrogate pair beside the symbol leaves the identifier boundary unresolved",async t=>{
 const source=" ".repeat(page-symbol.length-1)+symbol+"𐐀=1;\nconst 𐐀"+symbol+"=2;\n";
 const {execute}=fixture(t,source);
 const a=await execute({tool:"source.read",arguments:{path:rel,max_chars:page,offset_chars:0}});
 assert.ok(scoutSourceIssues(candidate,observations(a)).some(x=>x.reason==="UNSUPPORTED_SYMBOL"));
 const b=await execute({tool:"source.read",arguments:{path:rel,max_chars:page,offset_chars:source.lastIndexOf(symbol)-1}});
 assert.ok(scoutSourceIssues(candidate,observations(b)).some(x=>x.reason==="UNSUPPORTED_SYMBOL"));
});
