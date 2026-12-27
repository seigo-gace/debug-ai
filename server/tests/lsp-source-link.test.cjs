'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),load=p=>require(path.join(root,p));
const {createReadOnlyToolRuntime,assertToolResultIntegrity}=load('server/control/read-only-tool-runtime-base.js');
const {RepoPolicy}=load('server/repo-policy.js');
const impl='// bindModel decoy comment\r\n'+'// padding\r\n'.repeat(400)+'const note="😀"; export function bindModel(input:{id:string}){return input.id;}\r\n';
const caller='import {bindModel} from "./impl";\r\n'+'// padding\r\n'.repeat(400)+'const note="😀"; export function caller(input:{id:string}){return bindModel(input);}\r\nexport function shadow(input:{id:string}){function bindModel(o:{id:string}){return o.id+"shadow";}return bindModel(input);}\r\n';
const files={'src/impl.ts':impl,'src/caller.ts':caller,'tsconfig.json':JSON.stringify({compilerOptions:{target:'ES2022',module:'ESNext',moduleResolution:'bundler'},include:['src/*.ts']})};
const sourceOffset=caller.indexOf('bindModel(input)'),targetOffset=impl.indexOf('bindModel(input:'),shadowOffset=caller.lastIndexOf('bindModel(input)');
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
function fixture(t,lspFactory){const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'b10-lsp-')),repo=path.join(workspace,'repo');fs.mkdirSync(repo);t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}));for(const [p,s] of Object.entries(files)){const f=path.join(repo,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s);}const policy=new RepoPolicy({workspaceRoot:workspace,allowlist:'repo'}),runtime=createReadOnlyToolRuntime({repo,repoPolicy:policy,publicGitHubFetch:null,...(lspFactory?{lspFactory:lspFactory(repo)}:{})});const execute=(tool,arguments_,skill='source-call-path-trace')=>runtime.execute({role:'code_scout',selectedSkillIds:[skill],tool,arguments:arguments_});return{repo,execute};}
test('real existing TypeScript LSP definition/references bind late exact source ranges rather than comment or shadowed token',async t=>{
 const f=fixture(t),origin=await f.execute('source.read',{path:'src/caller.ts',offset_chars:sourceOffset-120,max_chars:500});
 const def=await f.execute('symbol.lookup',{path:'src/caller.ts',symbol:'bindModel',mode:'definition',offset_chars:sourceOffset,expected_sha256:origin.data.sha256,bind_locations:true});assertToolResultIntegrity(def);
 const target=def.data.locations.find(x=>x.path==='src/impl.ts');assert.ok(target);assert.equal(target.target_binding.status,'EXACT_TARGET_IDENTIFIER_RANGE');assert.equal(target.target_binding.sha256,digest(impl));assert.equal(target.target_binding.offset_chars,targetOffset);assert.ok(target.target_binding.offset_chars>2400);
 const page=await f.execute('source.read',{path:target.path,offset_chars:target.target_binding.offset_chars-40,max_chars:500,expected_sha256:target.target_binding.sha256});assertToolResultIntegrity(page);assert.equal(page.data.sha256,target.target_binding.sha256);assert.match(page.data.content,/export function bindModel/);assert.doesNotMatch(page.data.content,/decoy comment/);
 const ref=await f.execute('symbol.lookup',{path:target.path,symbol:'bindModel',mode:'references',offset_chars:target.target_binding.offset_chars,expected_sha256:page.data.sha256,bind_locations:true});assertToolResultIntegrity(ref);
 const bound=ref.data.locations.filter(x=>x.path==='src/caller.ts'&&x.target_binding?.status==='EXACT_TARGET_IDENTIFIER_RANGE');
 assert.ok(bound.some(x=>x.target_binding.offset_chars===sourceOffset));assert.ok(bound.some(x=>x.target_binding.offset_chars===caller.indexOf('bindModel')));assert.ok(!bound.some(x=>x.target_binding.offset_chars===shadowOffset));assert.equal(ref.data.target_binding_summary.call_edges_verified,false);assert.equal(ref.data.target_binding_summary.repository_absence_proven,false);
 const replay=await f.execute('source.read',{path:'src/caller.ts',offset_chars:sourceOffset-40,max_chars:500,expected_sha256:bound.find(x=>x.target_binding.offset_chars===sourceOffset).target_binding.sha256});assert.match(replay.data.content,/return bindModel\(input\)/);
 await assert.rejects(f.execute('source.read',{path:'src/impl.ts',expected_sha256:'0'.repeat(64)}),/READ_SOURCE_HASH_MISMATCH/);
 await assert.rejects(f.execute('source.read',{path:'src/impl.ts',expected_sha256:'bad'}),/READ_SOURCE_HASH_INVALID/);
});
test('unverified or protected target locations and invalid opt-in never become verified source links',async t=>{
 const f=fixture(t,repo=>()=>({positionEncoding:'utf-16',start:async()=>{},open:()=>{},stop:async()=>{},definition:async()=>[{path:path.join(repo,'src/impl.ts'),range:{start:{line:0,character:0},end:{line:0,character:2}}},{path:path.join(repo,'.env'),range:{start:{line:0,character:0},end:{line:0,character:9}}}]}));
 fs.writeFileSync(path.join(f.repo,'.env'),'PRIVATE_B10_CANARY');
 const a={path:'src/caller.ts',symbol:'bindModel',mode:'definition',offset_chars:sourceOffset,expected_sha256:digest(caller),bind_locations:true};
 const r=await f.execute('symbol.lookup',a);assertToolResultIntegrity(r);assert.equal(r.data.locations.length,1);assert.equal(r.data.locations[0].target_binding.status,'UNVERIFIED_TARGET_RANGE');assert.equal(Object.hasOwn(r.data.locations[0].target_binding,'offset_chars'),false);assert.equal(r.data.outside_repo_omitted,1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_B10_CANARY/);
 await assert.rejects(f.execute('symbol.lookup',{path:'src/caller.ts',symbol:'bindModel',bind_locations:true}),/SYMBOL_TARGET_BINDING_REQUIRES_SOURCE/);
 await assert.rejects(f.execute('symbol.lookup',a,'evidence-pack-builder'),/SKILL_|TOOL_NOT_IN_SELECTED_SKILLS/);
 const old=await f.execute('symbol.lookup',{path:'src/caller.ts',symbol:'bindModel',mode:'definition',offset_chars:sourceOffset,expected_sha256:digest(caller)});
 assert.equal(Object.hasOwn(old.data,'target_binding_summary'),false);assert.deepEqual(Object.keys(old.data.locations[0]).sort(),['path','range']);
});

test('explicit non-UTF16 LSP position encoding fails closed without disabling legacy navigation',async t=>{
 const f=fixture(t,repo=>()=>({positionEncoding:'utf-8',start:async()=>{},open:()=>{},stop:async()=>{},definition:async()=>[{path:path.join(repo,'src/impl.ts'),range:null}]}));
 const a={path:'src/caller.ts',symbol:'bindModel',mode:'definition',offset_chars:sourceOffset,expected_sha256:digest(caller)};
 await assert.rejects(f.execute('symbol.lookup',{...a,bind_locations:true}),/SYMBOL_TARGET_POSITION_ENCODING_UNSUPPORTED/);
 const old=await f.execute('symbol.lookup',a);assert.equal(old.data.locations[0].path,'src/impl.ts');assert.equal(Object.hasOwn(old.data,'target_binding_summary'),false);
});
