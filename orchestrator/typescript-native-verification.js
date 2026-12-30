"use strict";
// Reuse the owner's existing TS7.0.2 native compiler, not npm or application packages.
// Only explicit static-file JSON projects declaring exactly this tool qualify.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const ACTION="typescript.typecheck",COMMAND="tsc 7.0.2 --project tsconfig.json --noEmit --pretty false --listFiles";
const PIN=Object.freeze({version:"7.0.2",platform:"linux",arch:"x64",package:"@typescript/typescript-linux-x64",integrity:"sha512-EYdf2cNg7rgCWJnxCdJ+F3V39O8ihb37eHAu1LK8oAFizgTQbPOK7zHHXbPt8rX24COqODXeI3sIf0fCXG7H/A==",top_integrity:"sha512-8FYau96o3NKOhbjKi/qNvG/W5jhzxkbdm5sj9AbZ/5T5sWqn3hJgLfGx27sRKZWTvyzCP8dLRBTf5tBTSRVUNA==",package_sha256:"d229521d1ab1d09e60eeb887c8be8e9454a1ea184fe801dcbfa276da3c569cf7",closure_sha256:"f4b96745b0198a304e0f4fd59890ba8ff35b0a48b7d0521afc24daa137518c9b",binary_sha256:"4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4",files:110,bytes:27886753});
const hash=b=>crypto.createHash("sha256").update(b).digest("hex");
const deny=reason=>({configured:false,reason,execution:"NOT_EXECUTED",required_paths:[]});
const object=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
function regular(root,rel,maxBytes){
 const full=path.join(root,rel);if(fs.realpathSync(path.dirname(full))!==path.dirname(full))throw Error("UNLINKED_PATH_REQUIRED");
 const st=fs.lstatSync(full);if(!st.isFile()||st.isSymbolicLink()||st.size>maxBytes)throw Error("REGULAR_FILE_REQUIRED");
 return full;
}
function discoverTypeScriptCheck(repo,pkg){
 if(pkg?.scripts?.typecheck!=="tsc --noEmit"||!object(pkg.devDependencies)||!Object.hasOwn(pkg.devDependencies,"typescript"))return null;
 try{
  if(!object(pkg)||Object.keys(pkg).some(k=>!["name","version","private","description","license","type","scripts","devDependencies","dependencies","optionalDependencies","peerDependencies"].includes(k))||pkg.type!==undefined&&pkg.type!=="commonjs"||
   !object(pkg.scripts)||Object.keys(pkg.scripts).length!==1||!object(pkg.devDependencies)||Object.keys(pkg.devDependencies).length!==1||pkg.devDependencies.typescript!==PIN.version||
   ["dependencies","optionalDependencies","peerDependencies"].some(k=>pkg[k]!==undefined&&(!object(pkg[k])||Object.keys(pkg[k]).length)))return deny("TYPESCRIPT_DEPENDENCY_SCOPE_NOT_QUALIFIED");
  const root=fs.realpathSync(repo);
  // No inferred equivalence with a project's lockfile or custom package manager.
  if(fs.readdirSync(root).some(n=>/^(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|\.npmrc|\.yarnrc(?:\.yml)?|pnpm-workspace\.yaml|\.pnp\..*)$/i.test(n)))return deny("TYPESCRIPT_LOCK_OR_PACKAGE_MANAGER_NOT_QUALIFIED");
  const conf=fs.readFileSync(regular(root,"tsconfig.json",64*1024)),metadata=fs.readFileSync(regular(root,"package.json",64*1024)),c=JSON.parse(conf),opts=c.compilerOptions;
  if(!object(c)||Object.keys(c).length!==2||!object(opts)||Object.keys(opts).length!==5||opts.strict!==true||opts.noEmit!==true||opts.target!=="ES2022"||opts.module!=="CommonJS"||!Array.isArray(opts.types)||opts.types.length!==0||
   !Array.isArray(c.files)||!c.files.length||c.files.length>32||new Set(c.files).size!==c.files.length||c.files.some(n=>typeof n!=="string"||n.length>180||!/^src\/(?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*\.ts$/.test(n)||n.split("/").some(v=>["node_modules","runtime","secrets"].includes(v.toLowerCase()))))return deny("TYPESCRIPT_CONFIG_SCOPE_NOT_QUALIFIED");
  let bytes=0;for(const rel of c.files){const full=regular(root,rel,1024*1024);bytes+=fs.statSync(full).size;if(bytes>8*1024*1024)return deny("TYPESCRIPT_SOURCE_SCOPE_LIMIT");}
  return {configured:true,execution:"NOT_EXECUTED",reason:null,action:ACTION,script:"typecheck",command:COMMAND,check_type:"TYPECHECK",timeout_ms:120000,required_paths:["package.json","tsconfig.json",...c.files],scope:{files:c.files.slice(),tsconfig_sha256:hash(conf),package_json_sha256:hash(metadata)}};
 }catch{return deny("TYPESCRIPT_CONFIG_SCOPE_NOT_QUALIFIED");}
}
function ownerCompiler(runtimeRoot){
 // Existing readonly sidecar owner provenance, exact installed version and
 // local verified npm lock/integrity, plus pin observed native runtime closure.
 const owner=require("../server/control/sandbox-artifact-provision.js").validateDependencyBinding(runtimeRoot,runtimeRoot);
 if(owner.packages.typescript!==PIN.version||process.platform!==PIN.platform||process.arch!==PIN.arch)throw Error("TYPESCRIPT_OWNER_BINDING_NOT_QUALIFIED");
 const modules=fs.realpathSync(owner.node_modules),lock=JSON.parse(fs.readFileSync(regular(modules,".package-lock.json",1024*1024)));
 const a=lock.packages?.["node_modules/typescript"],b=lock.packages?.["node_modules/"+PIN.package];
 if(a?.version!==PIN.version||a.integrity!==PIN.top_integrity||b?.version!==PIN.version||b.integrity!==PIN.integrity)throw Error("TYPESCRIPT_OWNER_LOCK_NOT_QUALIFIED");
 const root=path.join(modules,...PIN.package.split("/"));if(fs.realpathSync(root)!==root)throw Error("TYPESCRIPT_NATIVE_PACKAGE_UNLINKED_REQUIRED");
 const metadata=fs.readFileSync(regular(root,"package.json",4096));if(hash(metadata)!==PIN.package_sha256)throw Error("TYPESCRIPT_NATIVE_PACKAGE_MISMATCH");
 const lib=path.join(root,"lib");if(fs.realpathSync(lib)!==lib)throw Error("TYPESCRIPT_NATIVE_PACKAGE_UNLINKED_REQUIRED");
 const names=fs.readdirSync(lib).sort();if(names.length!==PIN.files)throw Error("TYPESCRIPT_NATIVE_CLOSURE_MISMATCH");
 let total=0;const rows=names.map(name=>{const file=regular(lib,name,25*1024*1024),st=fs.statSync(file);if((total+=st.size)>PIN.bytes)throw Error("TYPESCRIPT_NATIVE_CLOSURE_MISMATCH");return {name,bytes:st.size,sha256:hash(fs.readFileSync(file)),executable_mode:st.mode&0o111};});
 if(total!==PIN.bytes||hash(JSON.stringify(rows))!==PIN.closure_sha256||rows.find(x=>x.name==="tsc")?.sha256!==PIN.binary_sha256)throw Error("TYPESCRIPT_NATIVE_CLOSURE_MISMATCH");
 return {lib,binary:path.join(lib,"tsc"),binding:{version:PIN.version,platform:PIN.platform,arch:PIN.arch,owner_package_json_sha256:owner.package_json_sha256,integrity:PIN.integrity,closure_sha256:PIN.closure_sha256,binary_sha256:PIN.binary_sha256},libs:rows.filter(x=>x.name.endsWith(".d.ts")).map(x=>path.join(lib,x.name))};
}
function resolveTypeScriptCheck(repo,args,runtimeRoot){
 if(!object(args)||Object.keys(args).length)throw Error("SANDBOX_TYPESCRIPT_ACTION_ARGS_INVALID");
 const pkg=JSON.parse(fs.readFileSync(path.join(repo,"package.json"))),check=discoverTypeScriptCheck(repo,pkg);
 if(!check?.configured)throw Error("SANDBOX_TYPESCRIPT_SCOPE_NOT_QUALIFIED");
 try{
  const owner=ownerCompiler(runtimeRoot);
  return {command:owner.binary,args:["--project","tsconfig.json","--noEmit","--pretty","false","--listFiles"],label:COMMAND,scope:check.scope,compiler:owner};
 }catch{return {command:null,args:[],label:COMMAND,scope:check.scope,compiler:null,qualification_reason:"TYPESCRIPT_OWNER_COMPILER_NOT_QUALIFIED"};}
}
function compilerReceipt(resolved,snapshot,result,code,timedOut){
 const base={schema:"debugai.native-ts7-typecheck/v1",scope:resolved.scope,compiler_dispatch_attempted:resolved.compiler!==null,compiler_execution_verified:false,semantic_verification:"UNKNOWN"};
 if(!resolved.compiler)return {...base,status:"NOT_CONFIGURED",reason:resolved.qualification_reason};
 const binding=resolved.compiler.binding,raw=String(result?.stdout||"");
 const absolute=raw.split(/\r?\n/).filter(line=>line.startsWith("/")&&/\.ts$/.test(line));
 const expected=resolved.scope.files.map(p=>path.join(snapshot,p)),libs=new Set(resolved.compiler.libs),sources=absolute.filter(file=>!libs.has(file));
 const scopeMatch=expected.length===sources.length&&new Set(sources).size===sources.length&&expected.every(p=>sources.includes(p));
 const diagnostics=raw.split(/\r?\n/).filter(line=>/\berror TS[0-9]+:/.test(line)).length;
 if(timedOut||!scopeMatch||!(code===0&&diagnostics===0||code===1&&diagnostics>0))return {...base,binding,status:"NOT_CONFIGURED",reason:timedOut?"TYPESCRIPT_COMPILER_TIMEOUT":!scopeMatch?"TYPESCRIPT_COMPILER_FILE_SCOPE_NOT_VERIFIED":"TYPESCRIPT_COMPILER_RESULT_NOT_QUALIFIED",diagnostics};
 return {...base,binding,compiler_execution_verified:true,status:code===0?"COMPLETED":"FAIL",reason:code===0?null:"TYPESCRIPT_COMPILER_DIAGNOSTICS",diagnostics,observed_files:resolved.scope.files.slice()};
}
function validateCompilerReceipt(r,scope,code,timedOut){
 if(!r||r.schema!=="debugai.native-ts7-typecheck/v1"||JSON.stringify(r.scope)!==JSON.stringify(scope)||r.semantic_verification!=="UNKNOWN")return false;
 if(r.compiler_dispatch_attempted===false)return r.status==="NOT_CONFIGURED"&&r.reason==="TYPESCRIPT_OWNER_COMPILER_NOT_QUALIFIED"&&r.compiler_execution_verified===false&&code===78&&!timedOut;
 const b=r.binding;
 if(r.compiler_dispatch_attempted!==true||!b||b.version!==PIN.version||b.platform!==PIN.platform||b.arch!==PIN.arch||b.integrity!==PIN.integrity||b.closure_sha256!==PIN.closure_sha256||b.binary_sha256!==PIN.binary_sha256||!/^[a-f0-9]{64}$/.test(b.owner_package_json_sha256||"")||!Number.isSafeInteger(r.diagnostics)||r.diagnostics<0)return false;
 if(r.status==="NOT_CONFIGURED")return r.compiler_execution_verified===false&&["TYPESCRIPT_COMPILER_TIMEOUT","TYPESCRIPT_COMPILER_FILE_SCOPE_NOT_VERIFIED","TYPESCRIPT_COMPILER_RESULT_NOT_QUALIFIED"].includes(r.reason);
 if(timedOut||r.compiler_execution_verified!==true||JSON.stringify(r.observed_files)!==JSON.stringify(scope.files))return false;
 return r.status==="COMPLETED"&&code===0&&r.diagnostics===0&&r.reason===null||r.status==="FAIL"&&code===1&&r.diagnostics>0&&r.reason==="TYPESCRIPT_COMPILER_DIAGNOSTICS";
}
module.exports={ACTION,COMMAND,PIN,discoverTypeScriptCheck,resolveTypeScriptCheck,compilerReceipt,validateCompilerReceipt};

