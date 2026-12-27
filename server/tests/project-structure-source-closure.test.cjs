"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {verifyProjectStructureSource}=require("../control/project-structure-equipment.js");
const {auditPreServerQualification}=require("../../scripts/pre-server-qualification-audit.cjs");
const root=path.resolve(__dirname,"../.."),vendor="vendor/agent-scripts-project-structure";
test("current source deployment requires exact complete pinned vendor files without installed parser",()=>{
 assert.deepEqual(verifyProjectStructureSource(root),{status:"SOURCE_CLOSURE_VERIFIED",files:7,runtime_verified:false});
 assert.equal(auditPreServerQualification({root}).checks.fixed_project_structure_source,true);
});
test("missing/tampered Docker supply assets fail closed even when runtime capability could be present",t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"lord-vendor-closure-"));t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 fs.mkdirSync(path.join(tmp,"vendor"));fs.cpSync(path.join(root,vendor),path.join(tmp,vendor),{recursive:true});
 fs.copyFileSync(path.join(root,"Dockerfile"),path.join(tmp,"Dockerfile"));
 assert.equal(verifyProjectStructureSource(tmp).files,7);
 for(const file of ["docs-list.ts","map.ts","SKILL.md","LICENSE","DEBUGAI_PROVENANCE.json","package.json","package-lock.json"]){
  const target=path.join(tmp,vendor,file),raw=fs.readFileSync(target);
  fs.unlinkSync(target);assert.throws(()=>verifyProjectStructureSource(tmp),/PROJECT_STRUCTURE_SOURCE_CLOSURE_INVALID/);
  fs.writeFileSync(target,Buffer.concat([raw,Buffer.from(" ")]));assert.throws(()=>verifyProjectStructureSource(tmp),/PROJECT_STRUCTURE_SOURCE_CLOSURE_INVALID/);
  fs.writeFileSync(target,raw);
 }
 const f=path.join(tmp,"Dockerfile");fs.writeFileSync(f,fs.readFileSync(f,"utf8").replace(vendor+"/LICENSE ",""));
 assert.throws(()=>verifyProjectStructureSource(tmp),/PROJECT_STRUCTURE_SOURCE_CLOSURE_INVALID/);
});
