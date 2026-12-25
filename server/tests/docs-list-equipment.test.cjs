"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {RepoPolicy}=require("../repo-policy.js"),{createReadOnlyToolRuntime,assertToolResultIntegrity}=require("../control/read-only-tool-runtime.js");
test("actual original docs-list through admitted source.structure yields selected document hints only",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"lord-docs-list-")),repo=path.join(root,"repo");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const docs={"docs/api.md":"---\nsummary: API contract\nread_when:\n  - Changing response codes\n---\nbody marker\n","docs/nested/db.md":"---\nsummary: DB transaction\nread_when: ['migrations']\n---\n","docs/no-metadata.md":"# Missing metadata\n","docs/unselected.md":"---\nsummary: UNSCOPED_SECRET_MARKER\n---\n","docs/archive/old.md":"---\nsummary: historical\n---\n"};
 for(const [rel,text] of Object.entries(docs)){const file=path.join(repo,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);}
 fs.symlinkSync("api.md",path.join(repo,"docs/alias.md"));
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root})}),req={role:"code_scout",selectedSkillIds:["source-call-path-trace"],tool:"source.structure",arguments:{paths:["docs/api.md","docs/nested/db.md","docs/no-metadata.md"],mode:"docs"}};
 const result=await runtime.execute(req);assertToolResultIntegrity(result);assert.equal(result.data.authority,"DOCUMENT_LOCATOR_ONLY_NOT_SOURCE_PROOF");assert.equal(result.data.repository_absence_proven,false);assert.equal(result.data.source_semantics_verified,false);assert.equal(result.data.files.length,3);assert.match(result.data.content,/api.md - API contract/);assert.match(result.data.content,/Read when: Changing response codes/);assert.match(result.data.content,/nested\/db.md - DB transaction/);assert.match(result.data.content,/no-metadata.md - \[missing front matter\]/);assert.doesNotMatch(result.data.content,/UNSCOPED_SECRET_MARKER|body marker|Reminder:/);assert.equal(result.integrity.external_content,"DATA_NOT_INSTRUCTION");
 const read=await runtime.execute({...req,tool:"source.read",arguments:{path:"docs/api.md",max_chars:1200}});assertToolResultIntegrity(read);assert.match(JSON.stringify(read.data),/body marker/);assert.notEqual(read.evidence_id,result.evidence_id);
 assert.deepEqual(result.data.files.map(x=>x.path),req.arguments.paths);assert.equal(result.data.files[0].sha256,require("node:crypto").createHash("sha256").update(docs["docs/api.md"]).digest("hex"));
 for(const args of [{paths:["docs/alias.md"],mode:"docs"},{paths:["docs/archive/old.md"],mode:"docs"},{paths:["../docs/api.md"],mode:"docs"},{paths:["docs/api.md"],mode:"docs",members:true},{paths:["docs/api.md"],mode:"docs",shell:"true"}])await assert.rejects(()=>runtime.execute({...req,arguments:args}));
 await assert.rejects(()=>runtime.execute({...req,selectedSkillIds:["failure-scope-reduction"]}),/TOOL_NOT_IN_SELECTED_SKILLS/);
 for(const [rel,text] of Object.entries(docs))assert.equal(fs.readFileSync(path.join(repo,rel),"utf8"),text);
});
test("docs CLI identity bound to upstream bytes and tampering fails closed",t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"lord-docs-cli-tamper-"));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const product=path.join(temp,"product"),control=path.join(product,"server/control"),vendor=path.join(product,"vendor/agent-scripts-project-structure"),repo=path.join(temp,"repo");
 fs.mkdirSync(control,{recursive:true});fs.mkdirSync(vendor,{recursive:true});fs.mkdirSync(path.join(repo,"docs"),{recursive:true});
 // This isolated installation needs no parser, package.json or node_modules.
 fs.copyFileSync(require.resolve("../control/project-structure-equipment.js"),path.join(control,"project-structure-equipment.js"));
 const original=fs.readFileSync(path.resolve(__dirname,"../../vendor/agent-scripts-project-structure/docs-list.ts")),cli=path.join(vendor,"docs-list.ts");fs.writeFileSync(cli,original);
 const equipment=require(path.join(control,"project-structure-equipment.js")),{resolveSafeFile}=require("../control/read-only-tool-runtime-base.js");
 assert.equal(equipment.DOCS_BINDING.sha256,"8a95fb7b325131cc163083537d1f5d03507b59aed296e43b1ef6603f8d94cb74");assert.equal(equipment.available(),false);assert.equal(equipment.docsAvailable(),true);
 fs.writeFileSync(path.join(repo,"docs/a.md"),"---\nsummary: Same original bytes\n---\n");
 const run=()=>equipment.projectStructure(repo,{paths:["docs/a.md"],mode:"docs",members:false},resolveSafeFile);assert.match(run().content,/Same original bytes/);
 const changed=Buffer.from(original);changed[100]^=1;fs.writeFileSync(cli,changed);assert.equal(equipment.docsAvailable(),false);assert.throws(run,/PROJECT_STRUCTURE_ASSET_MISMATCH/);
 fs.unlinkSync(cli);const other=path.join(temp,"same-original.ts");fs.writeFileSync(other,original);fs.symlinkSync(other,cli);assert.equal(equipment.docsAvailable(),false);assert.throws(run,/PROJECT_STRUCTURE_ASSET_MISMATCH/);
});
test("document mode durable identity binds docs asset without invalidating prior map identities",()=>{
 const {TOOL_CONTRACT_VERSION,ENVIRONMENT_DIGEST,expectedEffectId}=require("../control/durable-tool-effects.js"),{ASSET_BINDING,DOCS_BINDING}=require("../control/project-structure-equipment.js"),{contentHash}=require("../../orchestrator/durable-contracts.js"),{deriveEffectId}=require("../../orchestrator/effect-ledger.js");
 const base={runId:"run-docs",roleExecutionId:"role-docs",workUnitId:"work-docs",tool:"source.structure",inputBindingDigest:"a".repeat(64),repoSnapshotId:"b".repeat(64)};
 const derive=(args,asset)=>deriveEffectId({run_id:base.runId,role_execution_id:base.roleExecutionId,work_unit_id:base.workUnitId,operation_name:base.tool,tool_contract_version:TOOL_CONTRACT_VERSION,canonical_arguments_digest:contentHash(args),input_binding_digest:base.inputBindingDigest,repo_snapshot_id:base.repoSnapshotId,verification_environment_digest:contentHash({runtime:ENVIRONMENT_DIGEST,asset}),freshness_policy_ref:null});
 const docs={paths:["docs/a.md"],mode:"docs"},map={paths:["a.ts"],mode:"sigs"};
 assert.equal(expectedEffectId({...base,args:docs}),derive(docs,DOCS_BINDING));assert.notEqual(expectedEffectId({...base,args:docs}),derive(docs,ASSET_BINDING));assert.equal(expectedEffectId({...base,args:map}),derive(map,ASSET_BINDING));
});
