'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const source=path.resolve(__dirname,'../..'),load=p=>require(path.join(source,p));
const {createReadOnlyToolRuntime,assertToolResultIntegrity}=load('server/control/read-only-tool-runtime-base.js');
const {RepoPolicy}=load('server/repo-policy.js');
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
function fixture(t,files){const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'b9-incoming-')),repo=path.join(workspace,'repo');fs.mkdirSync(repo);t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}));for(const [p,s] of Object.entries(files)){const f=path.join(repo,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s);}const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:workspace,allowlist:'repo'}),publicGitHubFetch:null});return{repo,runtime,call:(arguments_,skill='source-call-path-trace')=>runtime.execute({role:'code_scout',selectedSkillIds:[skill],tool:'dependency.map',arguments:arguments_})};}
const files={'src/impl.ts':'export const value=7;\n','src/impl.js':'exports.value=8;\n','src/caller.ts':'import {value} from "./impl.ts";\nexport const x=value;\n','src/barrel.ts':'export {value} from "./impl";\n','outside/consumer.ts':'import {value} from "../src/impl.ts";\n','src/unrelated.ts':'import "other-package";\n','src/node_modules/skip.ts':'import "../impl.ts";\n','src/secrets/hidden.ts':'import "../impl.ts";\nPRIVATE_FIXTURE','.worktrees/x/hidden.ts':'import "../../src/impl.ts";\nPRIVATE_FIXTURE'};
test('actual admitted dependency.map finds exact direct reverse import/re-export candidates, not call edges',async t=>{
 const f=fixture(t,files);fs.symlinkSync('caller.ts',path.join(f.repo,'src','alias.ts'));
 const result=await f.call({path:'src/impl.ts',direction:'incoming',path_prefix:'src',max_files:50});assertToolResultIntegrity(result);
 const data=result.data;assert.equal(data.direction,'incoming');assert.equal(data.path,'src/impl.ts');assert.equal(data.sha256,digest(files['src/impl.ts']));
 assert.deepEqual(data.incoming_candidates.map(x=>x.source_path).sort(),['src/barrel.ts','src/caller.ts']);
 const caller=data.incoming_candidates.find(x=>x.source_path==='src/caller.ts');assert.equal(caller.status,'SINGLE_LOCAL_CANDIDATE');assert.equal(caller.source_sha256,digest(files['src/caller.ts']));assert.equal(caller.target_sha256,data.sha256);assert.equal(caller.specifier,'./impl.ts');
 const barrel=data.incoming_candidates.find(x=>x.source_path==='src/barrel.ts');assert.equal(barrel.status,'AMBIGUOUS_LOCAL_CANDIDATES');assert.deepEqual(barrel.resolution_candidates.map(x=>x.path).sort(),['src/impl.js','src/impl.ts']);
 assert.equal(data.coverage.path_prefix,'src');assert.equal(data.coverage.state,'INCOMPLETE');assert.equal(data.coverage.source_semantics_verified,false);assert.equal(data.coverage.repository_absence_proven,false);assert.equal(data.coverage.call_edges_verified,false);assert.equal(Object.hasOwn(data,'local_candidates'),false);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_FIXTURE|outside\/consumer|alias\.ts|secrets|node_modules/);
 const reads=await Promise.all(data.incoming_candidates.map(c=>f.runtime.execute({role:'code_scout',selectedSkillIds:['source-call-path-trace'],tool:'source.read',arguments:{path:c.source_path}})));
 for(const r of reads)assert.equal(r.data.sha256,digest(files[r.data.path]));
 const outgoing=await f.call({path:'src/caller.ts'});assert.equal(Object.hasOwn(outgoing.data,'direction'),false);assert.equal(outgoing.data.local_candidates[0].path,'src/impl.ts');
 await assert.rejects(f.call({path:'src/impl.ts',direction:'incoming'},'evidence-pack-builder'),/TOOL_NOT_IN_SELECTED_SKILLS/);
});
test('incoming bounded scan discloses omitted, ambiguous and blocked scope without outputting protected links',async t=>{
 const f=fixture(t,{...files,'src/linked.ts':files['src/caller.ts'],'src/late.ts':'//'.repeat(50001)+'\nimport "./impl.ts";','src/target.py':'print("import ./impl.ts")'});
 fs.symlinkSync('secrets/hidden.ts',path.join(f.repo,'src','impl.tsx'));
 const r=await f.call({path:'src/impl.ts',direction:'incoming',path_prefix:'src',limit:1});assertToolResultIntegrity(r);assert.equal(r.data.incoming_candidates.length,1);assert.equal(r.data.coverage.candidate_limit_reached,true);assert.equal(r.data.coverage.repository_absence_proven,false);
 const all=await f.call({path:'src/impl.ts',direction:'incoming',path_prefix:'src'});assert.equal(all.data.coverage.truncated_files,1);assert.ok(all.data.coverage.unverified_target_specifiers>=1);assert.equal(all.data.incoming_candidates.some(x=>x.source_path==='src/barrel.ts'),false);
 for(const arg of [{path:'src/impl.ts',direction:'bad'},{path:'src/impl.ts',direction:'incoming',path_prefix:'src/secrets'},{path:'src/impl.tsx',direction:'incoming'},{path:'../escape.ts',direction:'incoming'}])await assert.rejects(f.call(arg),/DEPENDENCY_MAP_|SOURCE_SEARCH_PREFIX_|READ_PATH_INVALID/);
});

test('bounded legacy projection retains incoming candidates and scope before a long inspected-path inventory',async t=>{
 const many={...files};for(let i=0;i<90;i++)many['src/noise-'+String(i).padStart(3,'0')+'-long-filename.ts']='const noise=1;';
 const f=fixture(t,many),args={path:'src/impl.ts',direction:'incoming',path_prefix:'src',max_files:100},r=await f.call(args),view=load('server/control/tool-loop.js').observationPromptView([{round:1,results:[{request:{tool:'dependency.map',arguments:args},result:r}]}]);
 const p=view.evidence_window.items.find(x=>x.parent_evidence_id===r.evidence_id);assert.ok(p);assert.match(p.excerpt,/src\/caller.ts/);assert.match(p.excerpt,/"path_prefix":"src"/);assert.equal(p.projection_completeness,'PARTIAL');assert.equal(r.data.coverage.inspected_paths.length>80,true);
});
