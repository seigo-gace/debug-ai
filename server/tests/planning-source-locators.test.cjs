"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {planningSourceLocators}=require("../control/read-only-tool-runtime-base.js");
test("planning locators use actual bounded source inventory and prioritize relevant implementation names",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"lord-planning-locators-"));
 try{
  for(const rel of ["server/adapters/typescript-language-server.js","server/control/dependency-map.js","server/control/source-tools.js","server/tests/dependency-map.test.cjs","server/control/unrelated.js","node_modules/dependency-map.js",".git/source-tools.js"]){
   const dst=path.join(root,rel);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,"do not interpret this source as a planning observation");
  }
  const loc=planningSourceLocators(root,"Design a TypeScript language server dependency inventory using source tools");
  assert.equal(loc.authority,"LOCATOR_ONLY_SOURCE_READ_REQUIRED");assert.equal(loc.repository_absence_proven,false);assert.equal(loc.coverage,"PARTIAL");
  const names=loc.candidates.map(r=>r.path);
  for(const f of ["server/adapters/typescript-language-server.js","server/control/dependency-map.js","server/control/source-tools.js"])assert.ok(names.includes(f));
  assert.ok(names.indexOf("server/control/dependency-map.js")<names.indexOf("server/tests/dependency-map.test.cjs"));
  assert.ok(!names.some(x=>x.startsWith("node_modules/")||x.startsWith(".git/")));
  assert.ok(!names.includes("server/control/unrelated.js"));
  assert.ok(!JSON.stringify(loc).includes("do not interpret this source"));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("planning locators never present missing name matches as source absence",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"lord-planning-locators-empty-"));
 try{fs.writeFileSync(path.join(root,"existing.js"),"module.exports=1;");const r=planningSourceLocators(root,"unmatched");
 assert.deepEqual(r.candidates,[]);assert.equal(r.discovered_files,1);assert.equal(r.repository_absence_proven,false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
