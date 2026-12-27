'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../..'),load=p=>require(path.join(root,p));
const {createReadOnlyToolRuntime,assertToolResultIntegrity}=load('server/control/read-only-tool-runtime-base.js'),{RepoPolicy}=load('server/repo-policy.js');
const impl='// bindModel decoy\r\n'+'// padding\r\n'.repeat(300)+'const marker="😀"; export function bindModel(input:{id:string}){return input.id;}\r\n';
const caller='import {bindModel} from "./impl";\r\n'+'// padding\r\n'.repeat(300)+'const marker="😀"; export function caller(input:{id:string}){return bindModel(input);}\r\nexport function shadow(input:{id:string}){function bindModel(o:{id:string}){return o.id+"shadow";}return bindModel(input);}\r\n';
const files={'src/impl.ts':impl,'src/caller.ts':caller,'tsconfig.json':JSON.stringify({compilerOptions:{target:'ES2022',module:'ESNext',moduleResolution:'bundler'},include:['src/*.ts']})};
const digest=s=>crypto.createHash('sha256').update(s).digest('hex'),implOffset=impl.indexOf('bindModel(input:'),callerOffset=caller.indexOf('caller(input:'),siteOffset=caller.indexOf('bindModel(input)'),shadowOffset=caller.lastIndexOf('bindModel(input)');
function fixture(t,lspFactory){const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'b11-hierarchy-')),repo=path.join(workspace,'repo');fs.mkdirSync(repo);t.after(()=>fs.rmSync(workspace,{recursive:true,force:true}));for(const [p,s] of Object.entries(files)){const f=path.join(repo,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s);}const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:workspace,allowlist:'repo'}),publicGitHubFetch:null,...(lspFactory?{lspFactory:lspFactory(repo)}:{})});
 const execute=(tool,arguments_,skill='source-call-path-trace')=>runtime.execute({role:'code_scout',selectedSkillIds:[skill],tool,arguments:arguments_});return{repo,execute};}
const argsIn={path:'src/impl.ts',symbol:'bindModel',mode:'incoming_calls',offset_chars:implOffset,expected_sha256:digest(impl)};
const argsOut={path:'src/caller.ts',symbol:'caller',mode:'outgoing_calls',offset_chars:callerOffset,expected_sha256:digest(caller)};
test('real TS7 static call hierarchy binds caller/callee and actual call-site source, excludes shadow',async t=>{
 const f=fixture(t),i=await f.execute('symbol.lookup',argsIn),o=await f.execute('symbol.lookup',argsOut);assertToolResultIntegrity(i);assertToolResultIntegrity(o);
 const incoming=i.data.hierarchy,outgoing=o.data.hierarchy;
 assert.equal(incoming.status,'STATIC_CALL_SITES_BOUND');assert.equal(outgoing.status,'STATIC_CALL_SITES_BOUND');
 for(const h of [incoming,outgoing]){
  assert.equal(h.authority,'LSP_STATIC_CALL_HIERARCHY_SOURCE_BOUND_NOT_RUNTIME_CALL');assert.equal(h.coverage.runtime_call_verified,false);assert.equal(h.coverage.repository_absence_proven,false);
  assert.equal(h.edges.length,1);const e=h.edges[0];assert.equal(e.caller.path,'src/caller.ts');assert.equal(e.caller.name,'caller');assert.equal(e.caller.offset_chars,callerOffset);assert.equal(e.caller.sha256,digest(caller));assert.equal(e.callee.path,'src/impl.ts');assert.equal(e.callee.name,'bindModel');assert.equal(e.callee.offset_chars,implOffset);assert.equal(e.callee.sha256,digest(impl));
  assert.equal(e.call_sites.length,1);assert.equal(e.call_sites[0].offset_chars,siteOffset);assert.notEqual(e.call_sites[0].offset_chars,shadowOffset);assert.equal(e.call_sites[0].sha256,digest(caller));assert.equal(e.call_sites[0].path,'src/caller.ts');
  const page=await f.execute('source.read',{path:e.call_sites[0].path,offset_chars:e.call_sites[0].offset_chars-60,max_chars:500,expected_sha256:e.call_sites[0].sha256});assert.match(page.data.content,/return bindModel\(input\)/);
 }
 await assert.rejects(f.execute('symbol.lookup',{path:'src/caller.ts',symbol:'caller',mode:'outgoing_calls'}),/SYMBOL_CALL_HIERARCHY_REQUIRES_SOURCE/);
 await assert.rejects(f.execute('symbol.lookup',argsIn,'evidence-pack-builder'),/TOOL_NOT_IN_SELECTED_SKILLS/);
});
test('protected, wrong range and unsupported hierarchy never promote a returned location to an edge',async t=>{
 let dispatched=0;const f=fixture(t,repo=>()=>({positionEncoding:'utf-16',callHierarchySupported:true,start:async()=>{},open:()=>{},stop:async()=>{},prepareCallHierarchy:async()=>[{name:'bindModel',uri:pathToFileURL(path.join(repo,'.env')).href,selectionRange:{start:{line:0,character:0},end:{line:0,character:9}},range:{start:{line:0,character:0},end:{line:0,character:9}}}],incomingCalls:async()=>{dispatched++;return [];}}));
 fs.writeFileSync(path.join(f.repo,'.env'),'bindModel PRIVATE_HIERARCHY_CANARY');
 const result=await f.execute('symbol.lookup',argsIn);assertToolResultIntegrity(result);assert.equal(result.data.hierarchy.status,'ROOT_UNVERIFIED');assert.deepEqual(result.data.hierarchy.edges,[]);assert.equal(dispatched,0);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_HIERARCHY_CANARY|\.env/);
 const unsupported=fixture(t,()=>()=>({positionEncoding:'utf-16',callHierarchySupported:false,start:async()=>{},stop:async()=>{}}));await assert.rejects(unsupported.execute('symbol.lookup',argsIn),/SYMBOL_CALL_HIERARCHY_UNSUPPORTED/);
});
test('a returned same-name token outside the claimed caller body and a wrong token are not static call proof',async t=>{
 const pos=(s,i)=>{const lines=s.slice(0,i).split(/\r\n|\n|\r/);return{line:lines.length-1,character:lines.at(-1).length}};
 const range=(s,start,end)=>({start:pos(s,start),end:pos(s,end)});
 let queried=0;
 const f=fixture(t,repo=>()=>({positionEncoding:'utf-16',callHierarchySupported:true,start:async()=>{},open:()=>{},stop:async()=>{},
  prepareCallHierarchy:async()=>[{name:'bindModel',uri:pathToFileURL(path.join(repo,'src/impl.ts')).href,selectionRange:range(impl,implOffset,implOffset+'bindModel'.length),range:range(impl,impl.indexOf('export function'),impl.length-2)}],
  incomingCalls:async()=>{queried++;return[{from:{name:'caller',uri:pathToFileURL(path.join(repo,'src/caller.ts')).href,selectionRange:range(caller,callerOffset,callerOffset+'caller'.length),range:range(caller,caller.indexOf('export function caller'),caller.indexOf('\r\nexport function shadow'))},fromRanges:[range(caller,shadowOffset,shadowOffset+'bindModel'.length),range(caller,callerOffset,callerOffset+'caller'.length)]}];}
 }));
 const r=await f.execute('symbol.lookup',argsIn);assertToolResultIntegrity(r);assert.equal(queried,1);assert.equal(r.data.hierarchy.status,'NO_BOUND_STATIC_CALL_SITES_OBSERVED');assert.deepEqual(r.data.hierarchy.edges,[]);assert.equal(r.data.hierarchy.coverage.unverified_call_sites,2);assert.equal(r.data.hierarchy.coverage.unverified_edges,1);assert.equal(r.data.hierarchy.coverage.repository_absence_proven,false);
});
