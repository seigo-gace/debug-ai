'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),load=p=>require(path.join(root,p));
const {createReadOnlyToolRuntime,assertToolResultIntegrity,evidenceProjection}=load('server/control/read-only-tool-runtime-base.js');
const {observationPromptView,toolFingerprint,runRoleWithReadOnlyTools}=load('server/control/tool-loop.js');
const {RepoPolicy}=load('server/repo-policy.js');
const content='export function targetBoundary(){return 7;}\n';
function fixture(t,{large=false}={}){const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'b8-scope-')),repo=path.join(workspace,'repo');fs.mkdirSync(repo);t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}));
 const files={'target/source.js':content,'target-other/sibling.js':'function targetBoundary(){return 99;}\n','target/secrets/hidden.js':'targetBoundary PRIVATE_FIXTURE','target/.env.js':'targetBoundary PRIVATE_FIXTURE','target/node_modules/dep.js':'targetBoundary PRIVATE_FIXTURE','.worktrees/x/hidden.js':'targetBoundary PRIVATE_FIXTURE','runtime/hidden.js':'targetBoundary PRIVATE_FIXTURE'};
 if(large)for(let i=0;i<75;i++)files['zz_noise/file'+String(i).padStart(3,'0')+'.js']='const unrelated = '+i+';\n';
 for(const [p,s] of Object.entries(files)){const f=path.join(repo,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s);}
 fs.symlinkSync('target',path.join(repo,'alias'));fs.symlinkSync('secrets/hidden.js',path.join(repo,'target','link.js'));
 const policy=new RepoPolicy({workspaceRoot:workspace,allowlist:'repo'}),runtime=createReadOnlyToolRuntime({repo,repoPolicy:policy,publicGitHubFetch:null});
 const args={role:'code_scout',selectedSkillIds:['failure-scope-reduction'],tool:'source.search',arguments:{query:'targetBoundary',limit:20,max_files:50,all_matches:true}};
 return {repo,runtime,args};
}
test('existing Scout can narrow an exhausted file budget to an exact admitted subtree',async t=>{
 const {runtime,args}=fixture(t,{large:true}),full=await runtime.execute(args);assertToolResultIntegrity(full);
 assert.deepEqual(full.data,[]);assert.equal(full.integrity.search_coverage.state,'INCOMPLETE');assert.equal(full.integrity.search_coverage.file_limit_reached,true);
 const request={...args,arguments:{...args.arguments,path_prefix:'target'}},scoped=await runtime.execute(request);assertToolResultIntegrity(scoped);
 assert.deepEqual(scoped.data.map(x=>x.path),['target/source.js']);const c=scoped.integrity.search_coverage;
 assert.equal(c.path_prefix,'target');assert.equal(c.state,'COMPLETE_WITHIN_SEARCH_SCOPE');assert.equal(c.repository_absence_proven,false);assert.deepEqual(c.inspected_paths,['target/source.js']);assert.doesNotMatch(JSON.stringify(scoped),/PRIVATE_FIXTURE|sibling.js/);
 assert.equal((await runtime.execute({...args,tool:'source.read',arguments:{path:scoped.data[0].path}})).data.content,content);
 const view=evidenceProjection(scoped,{maxChars:500});assert.match(view.excerpt,/"path_prefix":"target"/);
 const window=observationPromptView([{round:1,results:[{request:{tool:'source.search',arguments:request.arguments},result:scoped}]}]);const p=window.evidence_window.items.find(x=>x.parent_evidence_id===scoped.evidence_id);assert.ok(p);assert.match(p.excerpt,/"path_prefix":"target"/);
 const tampered={...scoped,integrity:{...scoped.integrity,search_coverage:{...c,path_prefix:'target-other'}}};assert.throws(()=>assertToolResultIntegrity(tampered),/TOOL_RESULT_HASH_MISMATCH/);
 assert.equal(Object.hasOwn(full.integrity.search_coverage,'path_prefix'),false);
});
test('invalid, excluded, alias and missing prefixes do not silently widen the existing scope',async t=>{
 const {runtime,args}=fixture(t);for(const prefix of ['','.', '../target','target/../target-other','/target','target//x','target/','target\\x','target/.env.js','target/secrets','target/node_modules','.worktrees/x','runtime','alias','missing','target/source.js',null,[]]){
  await assert.rejects(runtime.execute({...args,arguments:{...args.arguments,path_prefix:prefix}}),/SOURCE_SEARCH_PREFIX_(?:INVALID|NOT_ADMITTED|UNAVAILABLE)/,String(prefix));
 }
 await assert.rejects(runtime.execute({...args,selectedSkillIds:['source-call-path-trace'],arguments:{...args.arguments,path_prefix:'target'}}),/TOOL_NOT_IN_SELECTED_SKILLS/);
});
test('a prior exact scoped receipt does not suppress a later full-scope named-symbol search in the existing tool loop',async t=>{
 const {runtime,args}=fixture(t),scopedArgs={...args.arguments,path_prefix:'target'},scoped=await runtime.execute({...args,arguments:scopedArgs});
 assert.equal(scoped.integrity.search_coverage.path_prefix,'target');
 const observed=[],original=runtime.execute;
 const wrapped={...runtime,execute:async input=>{observed.push(input);return original(input);}};
 const state={rounds_completed:1,total_calls:1,observations:[{round:1,results:[{request:{tool:'source.search',arguments:scopedArgs},request_fingerprint:toolFingerprint('source.search',scopedArgs),result:scoped}]}],seen_tool_fingerprints:[toolFingerprint('source.search',scopedArgs)],progress:null,completed_work_ids:[],completed_effect_ids:[]};
 const result={relevant_files:['target/source.js','target-other/sibling.js'],call_path:[],excluded_files:[],unknowns:['dynamic execution not measured'],contract_mismatch:null,claims:[]};
 const aiCore={active_role_profile:'PERSONAL_DEVELOPMENT',call:async()=>({content:JSON.stringify(result)})};
 // Acquisition itself is the assertion; existing owner may need another window.
 try{await runRoleWithReadOnlyTools({aiCore,role:'code_scout',user:JSON.stringify({task:'Search for targetBoundary and trace all relevant source.'}),toolRuntime:wrapped,requireSourceRead:true,allowWindowContinuation:true,continuationState:state,durableHooks:{onRoundCommitted:async()=>{}}});}
 catch(e){if(e.code!=='ROLE_TOOL_WINDOW_CONTINUE')throw e;}
 assert.ok(observed.some(x=>x.tool==='source.search'&&!Object.hasOwn(x.arguments,'path_prefix')&&x.arguments.query==='targetBoundary'));
});
