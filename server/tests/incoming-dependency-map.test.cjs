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

test('dot-suffixed relative module stems retain bounded actual forward and reverse candidates, not runtime resolution',async t=>{
 const originals={
  'src/main.ts':'import "./user.service";\nexport {x} from "./pair.part";\nimport "./nested.impl";\nimport "./explicit.ts";\nimport "./config.json";\nimport "./notes.txt";\nimport "./opaque.png";\nimport "./blocked.service";\nimport "../../outside.service";\nimport "pkg.user.service";\n',
  'src/user.service.ts':'export const user=1;\n',
  'src/pair.part':'literal file',
  'src/pair.part.ts':'export const x=1;\n',
  'src/nested.impl/index.ts':'export const nested=1;\n',
  'src/explicit.ts':'export const explicit=1;\n',
  'src/explicit.ts.ts':'export const decoy=1;\n',
  'src/config.json':'{"version":1}',
  'src/config.json.ts':'export const decoy=1;\n',
  'src/notes.txt.ts':'export const decoy=1;\n',
  'src/opaque.png.ts':'export const decoy=1;\n',
  'src/blocked.service.js':'export const decoy=1;\n',
  'src/secrets/private.ts':'PRIVATE_DOTTED_FIXTURE',
  'outside/consumer.ts':'import "../src/user.service";\n'
 };
 const f=fixture(t,originals);fs.symlinkSync('secrets/private.ts',path.join(f.repo,'src','blocked.service.ts'));
 const out=await f.call({path:'src/main.ts'});assertToolResultIntegrity(out);
 const find=s=>out.data.local_candidates.find(r=>r.specifier===s);
 await t.test('forward dotted stem',()=>{assert.deepEqual(find('./user.service'),{specifier:'./user.service',status:'SINGLE_LOCAL_CANDIDATE',path:'src/user.service.ts',sha256:digest(originals['src/user.service.ts'])});assert.equal(find('./nested.impl').path,'src/nested.impl/index.ts');});
 await t.test('exact competing file is ambiguity, not an asserted resolution',()=>{const r=find('./pair.part');assert.equal(r.status,'AMBIGUOUS_LOCAL_CANDIDATES');assert.deepEqual(r.candidates.map(c=>c.path),['src/pair.part','src/pair.part.ts']);assert.ok(r.candidates.every(c=>c.sha256===digest(originals[c.path])));});
 await t.test('known explicit extensions, protected, escaped and unrelated literal controls',()=>{
  for(const [specifier,p] of [['./explicit.ts','src/explicit.ts'],['./config.json','src/config.json']])assert.deepEqual(find(specifier),{specifier,status:'SINGLE_LOCAL_CANDIDATE',path:p,sha256:digest(originals[p])});
  for(const specifier of ['./notes.txt','./opaque.png'])assert.equal(find(specifier).status,'UNRESOLVED_WITHIN_BOUNDED_SCOPE');
  assert.equal(find('./blocked.service').status,'BLOCKED_OR_UNVERIFIED');assert.equal(find('../../outside.service').status,'BLOCKED_OUTSIDE_REPO');assert.equal(find('pkg.user.service').status,'NOT_LOCAL');assert.doesNotMatch(JSON.stringify(out),/PRIVATE_DOTTED_FIXTURE/);
  assert.equal(out.data.coverage.repository_absence_proven,false);assert.equal(out.data.coverage.source_semantics_verified,false);
 });
 await t.test('reverse actual same candidate and hash; no unscoped or semantic claims',async()=>{
  for(const p of ['src/user.service.ts','src/pair.part.ts','src/pair.part','src/nested.impl/index.ts']){
   const r=await f.call({path:p,direction:'incoming',path_prefix:'src',limit:1});assertToolResultIntegrity(r);assert.equal(r.data.incoming_candidates.length,1);
   const row=r.data.incoming_candidates[0];assert.equal(row.source_path,'src/main.ts');assert.equal(row.source_sha256,digest(originals['src/main.ts']));assert.equal(row.target_path,p);assert.equal(row.target_sha256,digest(originals[p]));assert.equal(row.authority,'LEXICAL_INCOMING_CANDIDATE_NOT_CALL_EDGE');assert.equal(r.data.coverage.candidate_limit_reached,true);assert.equal(r.data.coverage.call_edges_verified,false);assert.equal(r.data.coverage.repository_absence_proven,false);
  }
  for(const p of ['src/explicit.ts.ts','src/config.json.ts','src/notes.txt.ts','src/opaque.png.ts','src/blocked.service.js'])assert.deepEqual((await f.call({path:p,direction:'incoming',path_prefix:'src'})).data.incoming_candidates,[]);
  await assert.rejects(f.call({path:'src/blocked.service.ts',direction:'incoming'}),/DEPENDENCY_MAP_TARGET_NOT_ADMITTED/);
 });
 const original=await f.runtime.execute({role:'code_scout',selectedSkillIds:['source-call-path-trace'],tool:'source.read',arguments:{path:'src/user.service.ts'}});assert.equal(original.data.sha256,digest(originals['src/user.service.ts']));assert.equal(original.data.content,originals['src/user.service.ts']);
 for(const [p,s] of Object.entries(originals))assert.equal(fs.readFileSync(path.join(f.repo,p),'utf8'),s);
});
