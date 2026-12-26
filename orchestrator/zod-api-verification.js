"use strict";
// One existing owner package, not a package manager or new sandbox action.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const PIN=Object.freeze({name:"zod",version:"4.6.5",node:"v24.20.0",platform:"linux",arch:"x64",integrity:"sha512-v5l/aFXZQeai4awLbOpSoHecE9UiMrnfx75tEXLjNonXVARxQ5mOeipTjROUchszUNCqnE+hqAMujRsRHsut2Q==",resolved:"https://registry.npmjs.org/zod/-/zod-4.6.5.tgz",package_sha256:"a046ed85fa09571dba539fee9ef236152d12dabd1f229b014ec3bd2ebaad9000",esm_sha256:"32e7efd49a94a765f6d10a1a0a3c02c50c246def17c80c6f0225f85525d98505",commonjs_sha256:"d93a8730d52c0fedab13619c8bc971cc99934c13d8dce7c97ee4d03a98d4096e",closure_sha256:"ac05a8bac63ea52d4640a755c2ea5a6ba72902cb034533f91b8cdc6c6c19c8fd",files:840,bytes:6140311});
const hash=b=>crypto.createHash("sha256").update(b).digest("hex"),object=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const TIMEOUT_MS=10000,COMMAND_ID="node24.owner-zod-import/v1",LABEL="node --import [owner-zod@4.6.5] --test --test-reporter=tap ";
const equal=(a,b)=>require("./durable-contracts.js").contentHash(a)===require("./durable-contracts.js").contentHash(b);
function bytes(root,rel,max){
 const f=path.join(root,rel);if(fs.realpathSync(path.dirname(f))!==path.dirname(f))throw Error("ZOD_PATH_UNQUALIFIED");
 const fd=fs.openSync(f,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);try{const st=fs.fstatSync(fd);if(!st.isFile()||st.size<0||st.size>max)throw Error("ZOD_FILE_UNQUALIFIED");const buf=Buffer.alloc(st.size+1);let n=0;while(n<buf.length){const k=fs.readSync(fd,buf,n,buf.length-n,n);if(!k)break;n+=k;}const after=fs.fstatSync(fd);if(n!==st.size||after.size!==st.size||after.mtimeMs!==st.mtimeMs||after.ctimeMs!==st.ctimeMs)throw Error("ZOD_FILE_CHANGED");return {raw:buf.subarray(0,n),mode:st.mode&0o111};}finally{fs.closeSync(fd);}
}
const exactDeps=d=>object(d)&&Object.keys(d).length===1&&d.zod===PIN.version;
function discoverZodScope(repo,pkg){
 const root=fs.realpathSync(repo);try{
  if(!object(pkg)||!exactDeps(pkg.dependencies)||Object.keys(pkg).some(k=>!["name","version","description","private","license","type","scripts","dependencies","devDependencies","optionalDependencies","peerDependencies"].includes(k))||pkg.type!==undefined&&!["module","commonjs"].includes(pkg.type)||["devDependencies","optionalDependencies","peerDependencies"].some(k=>pkg[k]!==undefined&&(!object(pkg[k])||Object.keys(pkg[k]).length))||!object(pkg.scripts)||Object.keys(pkg.scripts).length!==1||typeof pkg.scripts["test:api"]!=="string")return null;
  const metadata=bytes(root,"package.json",65536).raw;if(!equal(JSON.parse(metadata),pkg))return null;
  // No lifecycle/package-manager/loader configuration. Accept only an exact
  // two-entry npm v3 project lock, if present; never run npm to resolve it.
  let dir;const names=[];try{dir=fs.opendirSync(root);let e;while((e=dir.readSync())!==null){if(names.length>=4096)return null;names.push(e.name);}}finally{dir?.closeSync();}if(names.some(n=>/^(?:npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|\.npmrc|\.yarnrc(?:\.yml)?|pnpm-workspace\.yaml|\.pnp\..*|tsconfig(?:\..*)?\.json|jsconfig\.json|\.swcrc|babel\.config\..*|\.babelrc(?:\..*)?)$/i.test(n)))return null;
  let lockHash=null;if(names.includes("package-lock.json")){
   const raw=bytes(root,"package-lock.json",65536).raw,l=JSON.parse(raw),a=l?.packages?.[""],b=l?.packages?.["node_modules/zod"];
   if(!object(l)||Object.keys(l).some(k=>!["name","version","lockfileVersion","requires","packages"].includes(k))||l.lockfileVersion!==3||l.requires!==true||l.name!==pkg.name||l.version!==pkg.version||!object(l.packages)||Object.keys(l.packages).length!==2||!object(a)||Object.keys(a).some(k=>!["name","version","license","dependencies"].includes(k))||a.name!==pkg.name||a.version!==pkg.version||a.license!==undefined&&a.license!==pkg.license||!exactDeps(a.dependencies)||!object(b)||Object.keys(b).some(k=>!["version","resolved","integrity","license","funding"].includes(k))||b.version!==PIN.version||b.resolved!==PIN.resolved||b.integrity!==PIN.integrity||b.license!==undefined&&b.license!=="MIT"||b.funding!==undefined&&(!object(b.funding)||Object.keys(b.funding).length!==1||b.funding.url!=="https://github.com/sponsors/colinhacks"))return null;
   lockHash=hash(raw);
  }
  return {package_json_sha256:hash(metadata),package_lock_sha256:lockHash,dependency:PIN.name,version:PIN.version,required_config_paths:["package.json",...(lockHash?["package-lock.json"]:[])]};
 }catch{return null;}
}
function ownerZod(runtimeRoot){
 const owner=require("../server/control/sandbox-artifact-provision.js").validateDependencyBinding(runtimeRoot,runtimeRoot);
 if(owner.packages.zod!==PIN.version||process.version!==PIN.node||process.platform!==PIN.platform||process.arch!==PIN.arch)throw Error("ZOD_OWNER_NOT_QUALIFIED");
 const modules=fs.realpathSync(owner.node_modules),lock=JSON.parse(bytes(modules,".package-lock.json",1048576).raw),entry=lock.packages?.["node_modules/zod"];
 if(entry?.version!==PIN.version||entry.integrity!==PIN.integrity||entry.resolved!==PIN.resolved||entry.hasInstallScript||entry.link)throw Error("ZOD_OWNER_LOCK_NOT_QUALIFIED");
 const root=path.join(modules,"zod");if(fs.realpathSync(root)!==root)throw Error("ZOD_OWNER_PATH_NOT_QUALIFIED");
 const metadata=bytes(root,"package.json",65536).raw,pkg=JSON.parse(metadata);if(hash(metadata)!==PIN.package_sha256||pkg.name!==PIN.name||pkg.version!==PIN.version||pkg.license!=="MIT"||["dependencies","optionalDependencies","peerDependencies"].some(k=>pkg[k]!==undefined&&Object.keys(pkg[k]).length))throw Error("ZOD_OWNER_PACKAGE_NOT_QUALIFIED");
 let total=0,seen=0;const rows=[];function walk(dir,rel=""){if(fs.realpathSync(dir)!==dir)throw Error("ZOD_OWNER_PATH_NOT_QUALIFIED");let h;try{h=fs.opendirSync(dir);let e;while((e=h.readSync())!==null){if(++seen>2048)throw Error("ZOD_CLOSURE_NOT_QUALIFIED");const p=rel?rel+"/"+e.name:e.name;if(e.isDirectory())walk(path.join(dir,e.name),p);else{if(!e.isFile()||e.isSymbolicLink()||rows.length>=PIN.files)throw Error("ZOD_CLOSURE_NOT_QUALIFIED");const b=bytes(root,p,PIN.bytes);total+=b.raw.length;if(total>PIN.bytes)throw Error("ZOD_CLOSURE_NOT_QUALIFIED");rows.push({path:p,bytes:b.raw.length,sha256:hash(b.raw),executable_mode:b.mode});}}}finally{h?.closeSync();}}
 walk(root);rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 if(rows.length!==PIN.files||total!==PIN.bytes||hash(JSON.stringify(rows))!==PIN.closure_sha256||rows.find(x=>x.path==="index.js")?.sha256!==PIN.esm_sha256||rows.find(x=>x.path==="index.cjs")?.sha256!==PIN.commonjs_sha256)throw Error("ZOD_CLOSURE_NOT_QUALIFIED");
 return {root,binding:{...PIN,owner_package_json_sha256:owner.package_json_sha256}};
}
const HOOK_TEMPLATE="import {registerHooks,isBuiltin} from 'node:module';import {pathToFileURL} from 'node:url';const root=__OWNER_ROOT__,prefix=pathToFileURL(root+'/').href,project=pathToFileURL(process.cwd()+'/').href,self=import.meta.url;registerHooks({resolve(s,c,n){if(s===self)return n(s,c);if(s==='zod'){const req=c.conditions.includes('require');return {url:pathToFileURL(root+(req?'/index.cjs':'/index.js')).href,format:req?'commonjs':'module',shortCircuit:true};}if(s.startsWith('zod/'))throw Error('OWNER_ZOD_SUBPATH_NOT_QUALIFIED');if(!isBuiltin(s)&&!s.startsWith('.')&&!s.startsWith('/')&&!s.startsWith('file:'))throw Error('OWNER_ZOD_OTHER_DEPENDENCY_NOT_QUALIFIED');const result=n(s,c);if(result.url.startsWith(prefix)){if(!c.parentURL?.startsWith(prefix))throw Error('OWNER_ZOD_DIRECT_PATH_NOT_QUALIFIED');}else if(!result.url.startsWith('node:')&&!result.url.startsWith(project))throw Error('OWNER_ZOD_OTHER_DEPENDENCY_NOT_QUALIFIED');return result;}});";
const HOOK_TEMPLATE_SHA256=hash(HOOK_TEMPLATE);
function fixedHook(root){return "data:text/javascript,"+encodeURIComponent(HOOK_TEMPLATE.replace("__OWNER_ROOT__",JSON.stringify(root)));}
const IMPORT_PROOF=Object.freeze({name:PIN.name,version:PIN.version,commonjs_sha256:PIN.commonjs_sha256,esm_sha256:PIN.esm_sha256,import_verified:true});
const PREFLIGHT=`import {createRequire} from "node:module";import {pathToFileURL} from "node:url";import fs from "node:fs";import crypto from "node:crypto";const root=process.argv[1],require=createRequire(import.meta.url),c=require("zod"),e=await import("zod"),hash=p=>crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"),proof=JSON.parse(process.argv[2]);if(require.resolve("zod")!==root+"/index.cjs"||import.meta.resolve("zod")!==pathToFileURL(root+"/index.js").href||hash(root+"/index.cjs")!==proof.commonjs_sha256||hash(root+"/index.js")!==proof.esm_sha256||!c.z.string().safeParse("ok").success||c.z.string().safeParse(1).success||!e.z.object({id:e.z.string()}).safeParse({id:"ok"}).success||e.z.object({id:e.z.string()}).safeParse({id:1}).success)process.exit(1);console.log("DEBUGAI_ZOD_OWNER_IMPORT="+JSON.stringify(proof));`;
const PREFLIGHT_SHA256=hash(PREFLIGHT);
function resolveZodOwnerAction(resolved,runtimeRoot){try{const owner=ownerZod(runtimeRoot),hook=fixedHook(owner.root);return {...resolved,owner_zod:owner,args:["--import",hook,...resolved.args],zod_preflight_args:["--import",hook,"--input-type=module","-e",PREFLIGHT,owner.root,JSON.stringify(IMPORT_PROOF)]};}catch{return {...resolved,owner_zod:null,args:[],command:null};}}
function runZodImport(resolved,run,budgetMs){
 const base={schema:"debugai.owner-zod-import/v1",scope:resolved.zod_scope,command:COMMAND_ID,preflight_sha256:PREFLIGHT_SHA256,hook_template_sha256:HOOK_TEMPLATE_SHA256,import_verified:false,process_exit_code:null};
 if(!resolved.owner_zod)return {...base,status:"NOT_CONFIGURED",reason:"ZOD_OWNER_ASSET_NOT_QUALIFIED"};
 if(!Number.isInteger(budgetMs)||budgetMs<1000||budgetMs>TIMEOUT_MS)return {...base,status:"NOT_CONFIGURED",reason:"ZOD_IMPORT_BUDGET_NOT_QUALIFIED"};
 const r=run(resolved.zod_preflight_args,budgetMs),receipt={...base,binding:resolved.owner_zod.binding,hook_sha256:hash(fixedHook(resolved.owner_zod.root)),process_exit_code:Number.isInteger(r?.status)?r.status:null};
 if(r?.status!==0)return {...receipt,status:"NOT_CONFIGURED",reason:"ZOD_OWNER_IMPORT_NOT_QUALIFIED"};
 const raw=String(r.stdout??"").trim();if(raw!=="DEBUGAI_ZOD_OWNER_IMPORT="+JSON.stringify(IMPORT_PROOF))return {...receipt,status:"NOT_VERIFIED",reason:"ZOD_OWNER_IMPORT_RECEIPT_INVALID"};
 return {...receipt,status:"COMPLETED",reason:null,import_verified:true,proof:IMPORT_PROOF,proof_sha256:hash(raw)};
}
function validImport(r,scope){return !!(r&&r.schema==="debugai.owner-zod-import/v1"&&equal(r.scope,scope)&&r.command===COMMAND_ID&&r.preflight_sha256===PREFLIGHT_SHA256&&r.hook_template_sha256===HOOK_TEMPLATE_SHA256&&/^[a-f0-9]{64}$/.test(r.hook_sha256||"")&&r.status==="COMPLETED"&&r.process_exit_code===0&&r.import_verified===true&&r.reason===null&&r.binding&&Object.keys(PIN).every(k=>r.binding[k]===PIN[k])&&/^[a-f0-9]{64}$/.test(r.binding.owner_package_json_sha256||"")&&equal(r.proof,IMPORT_PROOF)&&r.proof_sha256===hash("DEBUGAI_ZOD_OWNER_IMPORT="+JSON.stringify(IMPORT_PROOF)));}
function unsupportedImportReport(stdout,paths,receipt){
 if(receipt?.reason!=="DOMAIN_TEST_FILE_ONLY_EXIT"||receipt.fail<1||receipt.cancelled!==0||receipt.skipped!==0||receipt.todo!==0)return false;
 const lines=String(stdout??"").split(/\r?\n/);const failed=lines.flatMap(line=>{const m=/^\s*# Subtest: (.+)$/.exec(line);return m?paths.filter(p=>m[1]===p||m[1].endsWith("/"+p)):[];});
 return failed.length===receipt.fail&&new Set(failed).size===failed.length&&lines.filter(l=>/^# Error: OWNER_ZOD_(?:SUBPATH|DIRECT_PATH|OTHER_DEPENDENCY)_NOT_QUALIFIED$/.test(l)).length===failed.length;
}
module.exports={PIN,TIMEOUT_MS,LABEL,unsupportedImportReport,discoverZodScope,ownerZod,resolveZodOwnerAction,runZodImport,validImport};
