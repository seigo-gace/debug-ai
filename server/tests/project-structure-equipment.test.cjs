"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {RepoPolicy}=require("../repo-policy.js"),{createReadOnlyToolRuntime,assertToolResultIntegrity}=require("../control/read-only-tool-runtime.js"),{available,ASSET_BINDING}=require("../control/project-structure-equipment.js");
const {getRoleContract}=require("../control/role-contracts.js"),{skillToolAdmitted}=require("../control/tool-risk.js"),{getSkill}=require("../control/skill-registry.js");
test("fixed mapper is scoped to existing Scout source-call skill; no new write authority",()=>{
 assert.equal(skillToolAdmitted(getRoleContract("code_scout"),getSkill("source-call-path-trace"),"source.structure"),true);
 assert.equal(skillToolAdmitted(getRoleContract("code_scout"),getSkill("failure-scope-reduction"),"source.structure"),false);
 assert.equal(skillToolAdmitted(getRoleContract("patch_engineer"),getSkill("minimal-diff-planner"),"source.structure"),false);
 assert.equal(ASSET_BINDING.revision,"f96095604b87c0541e02d8652237a6d79481a9a6");
});
if(process.env.DEBUG_AI_REQUIRE_PROJECT_STRUCTURE==="1")assert.equal(available(),true,"fixed mapper/parser must be provisioned for equipment qualification");
if(available())test("actual complete upstream mapper reads only exact admitted TS and Swift, rejects escapes and target parser",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"structure-test-")),repo=path.join(root,"repo");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(repo);
 const src={"entry.ts":"export function dispatch(value: string): string { return value; }\n","Widget.swift":"public struct Widget {\n public func render() -> String { return \"value\" }\n}\n","not-admitted.ts":"export function UNSCOPED_MARKER(): number { return 1; }\n"};
 for(const [file,text] of Object.entries(src))fs.writeFileSync(path.join(repo,file),text);
 fs.mkdirSync(path.join(repo,"node_modules/typescript"),{recursive:true});fs.writeFileSync(path.join(repo,"node_modules/typescript/index.js"),"throw Error('target compiler must not execute');");fs.writeFileSync(path.join(repo,"node_modules/typescript/package.json"),'{"main":"index.js"}');
 fs.mkdirSync(path.join(repo,"secrets"));fs.writeFileSync(path.join(repo,"secrets/a.ts"),"export const secret=1;");fs.symlinkSync(path.join(repo,"entry.ts"),path.join(repo,"link.ts"));
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root})});
 const request={role:"code_scout",selectedSkillIds:["source-call-path-trace"],tool:"source.structure",arguments:{paths:["entry.ts","Widget.swift"],mode:"sigs",members:true}};
 assert.ok(runtime.availableTools.includes("source.structure"));const result=await runtime.execute(request);assertToolResultIntegrity(result);
 assert.equal(result.data.requested_files,2);assert.equal(result.data.scanned_files_reported,2);assert.match(result.data.content,/dispatch/);assert.match(result.data.content,/Widget/);assert.match(result.data.content,/render/);assert.doesNotMatch(result.data.content,/UNSCOPED_MARKER/);
 assert.equal(result.data.authority,"SYMBOL_LOCATOR_ONLY_NOT_CALL_EDGE");assert.equal(result.data.repository_absence_proven,false);assert.equal(result.data.source_semantics_verified,false);
 assert.equal(result.data.asset.parser_version,"6.0.3");assert.equal(result.data.asset.execution,"VERIFIED_PRIVATE_PARSER_CLOSURE_V1");assert.equal(result.data.asset.parser_runtime_files["lib/typescript.js"].sha256,"569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39");assert.equal(result.data.files.length,2);
 for(const args of [{paths:["link.ts"]},{paths:["../x.ts"]},{paths:["secrets/a.ts"]},{paths:["entry.ts"],mode:"--out"},{paths:["entry.ts"],shell:"true"},{paths:["node_modules/typescript/index.js"]}])await assert.rejects(()=>runtime.execute({...request,arguments:args}));
 await assert.rejects(()=>runtime.execute({...request,selectedSkillIds:["failure-scope-reduction"]}),/TOOL_NOT_IN_SELECTED_SKILLS/);
 await assert.rejects(()=>runtime.execute({...request,role:"patch_engineer",selectedSkillIds:["minimal-diff-planner"]}));
 assert.deepEqual(Object.fromEntries(Object.keys(src).map(f=>[f,fs.readFileSync(path.join(repo,f),"utf8")])),src);
});

// Independent mutable source installation, never modify the real shared
// pinned package or /opt image. Exercise availability cache and actual use
// with same-version metadata and same-length, same-mtime runtime mutation.
if(available()&&!fs.existsSync("/opt/debugai-project-structure"))test("same-version parser substitution fails closed after cached preview; only fixed closure runs",t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"structure-parser-tamper-"));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const product=path.join(temp,"product"),control=path.join(product,"server/control"),vendor=path.join(product,"vendor/agent-scripts-project-structure"),parser=path.join(vendor,"node_modules/typescript");
 fs.mkdirSync(control,{recursive:true});fs.mkdirSync(path.join(parser,"lib"),{recursive:true});
 const originalVendor=path.resolve(__dirname,"../../vendor/agent-scripts-project-structure");
 fs.copyFileSync(require.resolve("../control/project-structure-equipment.js"),path.join(control,"project-structure-equipment.js"));
 for(const file of ["map.ts","package-lock.json"])fs.copyFileSync(path.join(originalVendor,file),path.join(vendor,file));
 for(const file of ["package.json","lib/typescript.js"])fs.copyFileSync(path.join(originalVendor,"node_modules/typescript",file),path.join(parser,file));
 const loaded=require(path.join(control,"project-structure-equipment.js")),repo=path.join(temp,"repo");
 fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"entry.ts"),"export function exactPinned(x: string): string { return x; }\n");
 const marker=path.join(temp,"untrusted-executed"),evil=path.join(vendor,"node_modules/source-map-support");
 fs.mkdirSync(evil,{recursive:true});fs.writeFileSync(path.join(evil,"index.js"),"require('fs').writeFileSync("+JSON.stringify(marker)+",'ran');exports.install=()=>{};");
 const {resolveSafeFile}=require("../control/read-only-tool-runtime-base.js"),run=()=>loaded.projectStructure(repo,{paths:["entry.ts"],mode:"sigs"},resolveSafeFile);
 assert.equal(loaded.available(),true);assert.equal(loaded.available(),true);assert.match(run().content,/exactPinned/);assert.equal(fs.existsSync(marker),false);
 const entry=path.join(parser,"lib/typescript.js"),original=fs.readFileSync(entry),old=fs.statSync(entry),modified=Buffer.from(original);modified[10]^=1;
 fs.writeFileSync(entry,modified);fs.utimesSync(entry,old.atime,old.mtime);assert.equal(fs.statSync(entry).size,old.size);
 assert.throws(run,/PROJECT_STRUCTURE_ASSET_MISMATCH/);assert.equal(loaded.available(),false);assert.equal(fs.existsSync(marker),false);
 fs.writeFileSync(entry,original);assert.equal(loaded.available(),true);
 const manifest=path.join(parser,"package.json"),originalPackage=fs.readFileSync(manifest),replaced=JSON.parse(originalPackage.toString("utf8"));
 replaced.main="./evil.js";fs.writeFileSync(manifest,JSON.stringify(replaced));fs.writeFileSync(path.join(parser,"evil.js"),"require('fs').writeFileSync("+JSON.stringify(marker)+",'ran');exports.createSourceFile=()=>{};");
 assert.equal(JSON.parse(fs.readFileSync(manifest)).version,"6.0.3");assert.throws(run,/PROJECT_STRUCTURE_ASSET_MISMATCH/);assert.equal(loaded.available(),false);assert.equal(fs.existsSync(marker),false);
 fs.writeFileSync(manifest,originalPackage);fs.unlinkSync(entry);fs.symlinkSync(path.join(originalVendor,"node_modules/typescript/lib/typescript.js"),entry);
 assert.throws(run,/PROJECT_STRUCTURE_ASSET_MISMATCH/);assert.equal(loaded.available(),false);
 fs.unlinkSync(entry);fs.writeFileSync(entry,original);assert.equal(loaded.available(),true);assert.match(run().content,/exactPinned/);assert.equal(fs.existsSync(marker),false);
});
