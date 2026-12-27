"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),cp=require("node:child_process");
const {createReadOnlyToolRuntime,assertToolResultIntegrity}=require("../control/read-only-tool-runtime-base.js"),{RepoPolicy}=require("../repo-policy.js");
const sha=text=>crypto.createHash("sha256").update(text).digest("hex"),authority="TYPESCRIPT_SOURCE_SUBSTITUTION_CANDIDATE_NOT_RUNTIME_RESOLUTION";
test("NodeNext .js/.mjs/.cjs explicit literal observations preserve separate bounded source substitution candidates",async t=>{
 const workspace=fs.mkdtempSync(path.join(os.tmpdir(),"lord-ts-substitution-")),repo=path.join(workspace,"repo");fs.mkdirSync(repo);t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}));
 const files={"package.json":'{"type":"module"}',"tsconfig.json":'{"compilerOptions":{"target":"ES2022","module":"NodeNext","moduleResolution":"NodeNext","noEmit":true},"include":["src/**/*"]}',"src/caller.ts":'import {value} from "./service.js";\nimport "./side.js";\nimport {m} from "./module.mjs";\nimport {c} from "./common.cjs";\nimport {both} from "./both.js";\nexport const answer=value()+m()+c()+both();\n',"src/service.ts":"export function value(){return 31;}\n","src/side.ts":"export {};\n","src/module.mts":"export function m(){return 1;}\n","src/common.cts":"export function c(){return 1;}\n","src/both.ts":"export function both(){return 9;}\n","src/both.js":"export function both(){return -1;}\n","src/negative.ts":'import "./config.json";\nimport "./blocked.js";\nimport "./literalblocked.js";\nimport "../../outside.js";\nimport "pkg.js";\n',"src/config.json.ts":"export {};\n","src/literalblocked.ts":"export {};\n","src/nested/relative.ts":'import "../service.js";\n',"src/secrets/private.ts":"PRIVATE_TS_SUBSTITUTION_FIXTURE","outside/non-typescript.js":'import "../src/service.js";\n',"src/not-imported.ts":"export {};\n"};
 for(const [p,s] of Object.entries(files)){const f=path.join(repo,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s);}
 fs.symlinkSync("secrets/private.ts",path.join(repo,"src/blocked.ts"));fs.symlinkSync("secrets/private.ts",path.join(repo,"src/literalblocked.js"));
 // The deployed image already pins TypeScript as a runtime dependency;
 // its executable need not be on a shell PATH. Bind both real compiler
 // and real LSP controls to that exact admitted package, not a global tsc.
 const compilerManifest=require.resolve("typescript/package.json"),compilerPackage=JSON.parse(fs.readFileSync(compilerManifest,"utf8"));
 assert.equal(compilerPackage.version,"7.0.2");assert.equal(compilerPackage.bin?.tsc,"./bin/tsc");
 const compiler=path.resolve(path.dirname(compilerManifest),compilerPackage.bin.tsc);assert.ok(fs.statSync(compiler).isFile());
 const {TypeScript7LspClient}=require("../adapters/typescript-lsp.js");
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:workspace,allowlist:"repo"}),publicGitHubFetch:null,lspFactory:options=>new TypeScript7LspClient({...options,command:process.execPath,args:[compiler,"--lsp","--stdio"]})});
 const call=async(tool,args,skill="source-call-path-trace")=>{const r=await runtime.execute({role:"code_scout",selectedSkillIds:[skill],tool,arguments:args});assertToolResultIntegrity(r);return r.data;};
 const out=await call("dependency.map",{path:"src/caller.ts"}),choices=[["./service.js","src/service.ts"],["./side.js","src/side.ts"],["./module.mjs","src/module.mts"],["./common.cjs","src/common.cts"],["./both.js","src/both.ts"]];
 await t.test("exact literals remain distinct from actual separate candidates",()=>{
  for(const [specifier,target] of choices){
   const exact=out.local_candidates.find(x=>x.specifier===specifier),candidate=out.typescript_source_candidates.find(x=>x.specifier===specifier);
   assert.equal(exact.status,specifier==="./both.js"?"SINGLE_LOCAL_CANDIDATE":"UNRESOLVED_WITHIN_BOUNDED_SCOPE");if(specifier==="./both.js"){assert.equal(exact.path,"src/both.js");assert.equal(exact.sha256,sha(files["src/both.js"]));}
   assert.equal(candidate.authority,authority);assert.equal(candidate.path,target);assert.equal(candidate.sha256,sha(files[target]));assert.equal(candidate.literal_status,exact.status);assert.equal(candidate.source_semantics_verified,false);
  }
  assert.equal(out.coverage.source_semantics_verified,false);assert.equal(out.coverage.repository_absence_proven,false);
 });
 await t.test("file-level reverse locators include side-effect import and one real competing .js/.ts candidate without runtime claims",async()=>{
  for(const [specifier,target] of choices){
   const data=await call("dependency.map",{path:target,direction:"incoming",path_prefix:"src",limit:1});assert.equal(data.incoming_candidates.length,1);
   const r=data.incoming_candidates[0];assert.equal(r.source_path,"src/caller.ts");assert.equal(r.source_sha256,sha(files["src/caller.ts"]));assert.equal(r.target_path,target);assert.equal(r.target_sha256,sha(files[target]));assert.equal(r.specifier,specifier);assert.equal(r.authority,authority);assert.equal(data.coverage.candidate_limit_reached,true);assert.equal(data.coverage.call_edges_verified,false);
  }
  const exact=await call("dependency.map",{path:"src/both.js",direction:"incoming",path_prefix:"src"});assert.equal(exact.incoming_candidates[0].authority,"LEXICAL_INCOMING_CANDIDATE_NOT_CALL_EDGE");
 });
 await t.test("non-TS source, data, package aliases, escape and protected/symlink remain non-candidates",async()=>{
  const negative=await call("dependency.map",{path:"src/negative.ts"});
  assert.deepEqual(negative.typescript_source_candidates.map(x=>[x.specifier,x.status]),[["./blocked.js","BLOCKED_OR_UNVERIFIED"]]);assert.doesNotMatch(JSON.stringify(negative),/PRIVATE_TS_SUBSTITUTION_FIXTURE/);assert.equal(negative.local_candidates.find(x=>x.specifier==="./literalblocked.js").status,"BLOCKED_OR_UNVERIFIED");
  const other=await call("dependency.map",{path:"outside/non-typescript.js"});assert.equal(other.typescript_source_candidates,undefined);
  const all=await call("dependency.map",{path:"src/service.ts",direction:"incoming"});assert.deepEqual(all.incoming_candidates.map(x=>x.source_path).sort(),["src/caller.ts","src/nested/relative.ts"]);
  const relative=await call("dependency.map",{path:"src/nested/relative.ts"});assert.equal(relative.typescript_source_candidates[0].path,"src/service.ts");
  const blockedLiteral=await call("dependency.map",{path:"src/literalblocked.ts",direction:"incoming",path_prefix:"src"});assert.deepEqual(blockedLiteral.incoming_candidates,[]);assert.equal(blockedLiteral.coverage.unverified_target_specifiers,1);
  await assert.rejects(call("dependency.map",{path:"src/blocked.ts",direction:"incoming"}),/DEPENDENCY_MAP_TARGET_NOT_ADMITTED/);
  const original=await call("source.read",{path:"src/service.ts",expected_sha256:sha(files["src/service.ts"])});assert.equal(original.content,files["src/service.ts"]);
 });
 // Separate real compiler/LSP control: only this deliberately fixed fixture is
 // qualified under NodeNext. The candidate map itself is not a compiler.
 await t.test("pinned TS7 actually resolves named source and side-effect modules in an isolated NodeNext configuration",async()=>{
  // Exclude negative fixture imports from TypeScript compilation altogether.
  fs.writeFileSync(path.join(repo,"tsconfig.json"),JSON.stringify({compilerOptions:{target:"ES2022",module:"NodeNext",moduleResolution:"NodeNext",noEmit:true},files:["src/caller.ts"]}));
  const version=cp.execFileSync(process.execPath,[compiler,"--version"],{encoding:"utf8"}).trim();assert.equal(version,"Version 7.0.2");
  const compiled=cp.spawnSync(process.execPath,[compiler,"--noEmit","--traceResolution","-p",path.join(repo,"tsconfig.json")],{cwd:repo,encoding:"utf8",timeout:15000});assert.equal(compiled.status,0,compiled.stdout+compiled.stderr);
  for(const [specifier,target] of choices)assert.ok(compiled.stdout.includes("Module name '"+specifier+"' was successfully resolved to '"+path.join(repo,target)+"'"));
  const src=await call("source.read",{path:"src/caller.ts"}),d=await call("symbol.lookup",{path:"src/caller.ts",symbol:"value",mode:"definition",offset_chars:src.content.indexOf("value()"),expected_sha256:src.sha256,bind_locations:true});assert.equal(d.locations[0].target_binding.sha256,sha(files["src/service.ts"]));assert.equal(d.locations[0].target_binding.status,"EXACT_TARGET_IDENTIFIER_RANGE");
  const side=await call("symbol.lookup",{path:"src/caller.ts",symbol:"./side.js",mode:"definition",offset_chars:src.content.indexOf("./side.js"),expected_sha256:src.sha256,bind_locations:true});assert.equal(side.locations[0].path,"src/side.ts");assert.equal(side.locations[0].target_binding.status,"UNVERIFIED_TARGET_RANGE");
 });
});
