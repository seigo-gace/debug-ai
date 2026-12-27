'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),load=p=>require(path.join(root,p));
const {createReadOnlyToolRuntime,assertToolResultIntegrity,planningSourceLocators,searchSource}=load('server/control/read-only-tool-runtime-base.js');
const {RepoPolicy}=load('server/repo-policy.js');
const files={
 'Dockerfile':'# SHARED_FACTORY_INVARIANT\nFROM node:24-bookworm-slim\n',
 'Containerfile.dev':'# SHARED_FACTORY_INVARIANT\nFROM node:24-bookworm-slim\n',
 'Makefile':'# SHARED_FACTORY_INVARIANT\ncheck:\n\t@echo ready\n',
 'Jenkinsfile':'// SHARED_FACTORY_INVARIANT\n',
 'src/cli.sh':'# SHARED_FACTORY_INVARIANT\nprintf ready\n',
 'tests/check.bats':'# SHARED_FACTORY_INVARIANT\n',
 'db/schema.sql':'-- SHARED_FACTORY_INVARIANT\nCREATE TABLE fixture (id INTEGER);\n',
 'scripts/check.ps1':'# SHARED_FACTORY_INVARIANT\n',
 'requirements-dev.txt':'# SHARED_FACTORY_INVARIANT\n',
 '.github/workflows/ci.yml':'# SHARED_FACTORY_INVARIANT\nname: fixture\n'
};
const bad={'.env':'SHARED_FACTORY_INVARIANT PRIVATE_DO_NOT_EXPOSE','secrets/hidden.sh':'SHARED_FACTORY_INVARIANT PRIVATE_DO_NOT_EXPOSE','.worktrees/x/Dockerfile':'SHARED_FACTORY_INVARIANT PRIVATE_DO_NOT_EXPOSE','.verification/db/schema.sql':'SHARED_FACTORY_INVARIANT PRIVATE_DO_NOT_EXPOSE','excluded.txt':'SHARED_FACTORY_INVARIANT PRIVATE_DO_NOT_EXPOSE','runtime/db.sql':'SHARED_FACTORY_INVARIANT PRIVATE_DO_NOT_EXPOSE','nested/.env.sh':'SHARED_FACTORY_INVARIANT PRIVATE_DO_NOT_EXPOSE'};
function fixture(t,entries){const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'domain-scout-')),repo=path.join(workspace,'repo');fs.mkdirSync(repo);t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}));for(const [p,s] of Object.entries(entries)){const f=path.join(repo,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s);}return {repo,workspace};}
test('admitted source.search discovers SQL, shell, PowerShell, CI, container and Python metadata under existing read-only scope', async t=>{
 const {repo,workspace}=fixture(t,{...files,...bad});fs.symlinkSync('secrets/hidden.sh',path.join(repo,'alias.sh'));
 const policy=new RepoPolicy({workspaceRoot:workspace,allowlist:'repo'}),runtime=createReadOnlyToolRuntime({repo,repoPolicy:policy,publicGitHubFetch:null}),args={role:'code_scout',selectedSkillIds:['failure-scope-reduction'],tool:'source.search',arguments:{query:'SHARED_FACTORY_INVARIANT',limit:20}};
 const result=await runtime.execute(args);assertToolResultIntegrity(result);
 assert.deepEqual(result.data.map(x=>x.path).sort(),Object.keys(files).sort());assert.doesNotMatch(JSON.stringify(result),/PRIVATE_DO_NOT_EXPOSE/);
 const c=result.integrity.search_coverage;assert.equal(c.state,'COMPLETE_WITHIN_SEARCH_SCOPE');assert.equal(c.repository_absence_proven,false);assert.ok(c.search_file_names.includes('Dockerfile'));assert.equal(c.inspected_files,Object.keys(files).length);
 for(const row of result.data){const read=await runtime.execute({...args,tool:'source.read',arguments:{path:row.path}});assertToolResultIntegrity(read);assert.equal(row.sha256,crypto.createHash('sha256').update(files[row.path]).digest('hex'));assert.equal(read.data.sha256,row.sha256);}
 await assert.rejects(runtime.execute({...args,selectedSkillIds:['source-call-path-trace']}),/TOOL_NOT_IN_SELECTED_SKILLS/);
 for(const p of ['.env','secrets/hidden.sh','.worktrees/x/Dockerfile','alias.sh'])await assert.rejects(runtime.execute({...args,tool:'source.read',arguments:{path:p}}),/READ_PROTECTED_PATH/);
 const tamper={...result,integrity:{...result.integrity,search_coverage:{...c,search_file_names:'*'}}};assert.throws(()=>assertToolResultIntegrity(tamper),/TOOL_RESULT_HASH_MISMATCH/);
 assert.ok(planningSourceLocators(repo,'Dockerfile Makefile schema cli requirements').candidates.some(c=>c.path==='Dockerfile'));
 for(const [p,s] of Object.entries({...files,...bad}))assert.equal(fs.readFileSync(path.join(repo,p),'utf8'),s);
});
test('bounded search with omitted binary/read failures and limits preserves incomplete scope',t=>{
 const {repo}=fixture(t,{'a.sh':files['src/cli.sh'],'b.sql':files['db/schema.sql']});fs.writeFileSync(path.join(repo,'c.bats'),Buffer.from([0,1,2]));const coverage={};
 assert.equal(searchSource(repo,'SHARED_FACTORY_INVARIANT',{coverage}).length,2);assert.equal(coverage.state,'INCOMPLETE');assert.equal(coverage.read_errors,1);assert.equal(coverage.repository_absence_proven,false);
 const limit={};assert.equal(searchSource(repo,'SHARED_FACTORY_INVARIANT',{coverage:limit,maxFiles:1}).length,1);assert.equal(limit.file_limit_reached,true);assert.equal(limit.state,'INCOMPLETE');
});
