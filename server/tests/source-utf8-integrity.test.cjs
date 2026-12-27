"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime,initialInvestigationEvidence}=require("../control/read-only-tool-runtime.js");
test("admitted original source bytes cannot become replacement-decoded source evidence",async t=>{
 const workspace=fs.mkdtempSync(path.join(os.tmpdir(),"lord-source-utf8-")),repo=path.join(workspace,"repo");fs.mkdirSync(repo);t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}));
 const files={"valid.js":Buffer.from('\uFEFFconst source = "日本語�";\n'),"invalid.js":Buffer.concat([Buffer.from('const source = "'),Buffer.from([0xff]),Buffer.from('";\n')]),"legacy.js":Buffer.concat([Buffer.from('// '),Buffer.from([0x83,0x65,0x83,0x58,0x83,0x67]),Buffer.from('\n')])};
 for(const [p,b] of Object.entries(files))fs.writeFileSync(path.join(repo,p),b);
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:workspace})});
 const execute=(tool,args)=>runtime.execute({role:"code_scout",selectedSkillIds:["failure-scope-reduction"],tool,arguments:args});
 for(const file of ["invalid.js","legacy.js"]){
  await assert.rejects(()=>execute("source.read",{path:file}),/READ_SOURCE_ENCODING_UNSUPPORTED/);
 }
 const good=await execute("source.read",{path:"valid.js"});assert.equal(good.data.sha256,createHash("sha256").update(files["valid.js"]).digest("hex"));assert.deepEqual(Buffer.from(good.data.content,"utf8"),files["valid.js"]);
 const found=await execute("source.search",{query:'source = "'});assert.deepEqual(found.data.map(x=>x.path),["valid.js"]);assert.equal(found.integrity.search_coverage.read_errors,2);assert.equal(found.integrity.search_coverage.state,"INCOMPLETE");assert.equal(found.integrity.search_coverage.repository_absence_proven,false);
 const initial=initialInvestigationEvidence(repo,{request:"Read invalid.js and legacy.js",preferNamedSource:true});assert.equal(initial.records.filter(x=>x.kind==="initial_source"&&["invalid.js","legacy.js"].includes(x.value.path)).length,0);assert.equal(initial.scope.unavailable.filter(x=>x.reason.startsWith("READ_SOURCE_ENCODING_UNSUPPORTED")).length,2);
 for(const [p,b] of Object.entries(files))assert.deepEqual(fs.readFileSync(path.join(repo,p)),b);
});
