"use strict";
// Existing package.test.db owner-internal preflight only. No new sandbox action.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const ROOT="migrations/sqlite",FILE=/^migrations\/sqlite\/(\d{3})_[A-Za-z0-9][A-Za-z0-9_.-]{0,80}\.sql$/,MAX_FILES=32,MAX_FILE=65536,MAX_BYTES=524288,TIMEOUT_MS=10000;
const absent=()=>({detected:false,configured:false,paths:[]}),pending=()=>({detected:true,configured:false,paths:[],reason:"SQLITE_MIGRATION_SCOPE_NOT_QUALIFIED"});
function discoverSQLiteMigrations(repo){
 const root=fs.realpathSync(repo),parent=path.join(root,"migrations"),dir=path.join(root,ROOT);
 let handle;
 try{
  let parentStat;try{parentStat=fs.lstatSync(parent);}catch(e){return e.code==="ENOENT"?absent():pending();}
  if(parentStat.isSymbolicLink()||!parentStat.isDirectory())return pending();
  let st;try{st=fs.lstatSync(dir);}catch(e){return e.code==="ENOENT"?absent():pending();}
  if(st.isSymbolicLink()||!st.isDirectory()||fs.realpathSync(dir)!==dir)return pending();
  handle=fs.opendirSync(dir);const paths=[];let e,bytes=0;
  while((e=handle.readSync())!==null){const p=ROOT+"/"+e.name;if(paths.length>=MAX_FILES||!FILE.test(p)||!e.isFile()||e.isSymbolicLink())return pending();
   const current=fs.lstatSync(path.join(root,p));if(!current.isFile()||current.size<1||current.size>MAX_FILE||(bytes+=current.size)>MAX_BYTES)return pending();paths.push(p);}
  paths.sort();if(!paths.length||paths.some((p,i)=>Number(FILE.exec(p)[1])!==i+1))return pending();
  return {detected:true,configured:true,paths,reason:null};
 }catch{return pending();}finally{handle?.closeSync();}
}
// Fixed executable source, not selected project text or user-supplied CLI flags.
// All migration SQL runs only on a new in-memory DB, default-deny authorizer.
const SCRIPT=`(()=>{"use strict";
const fs=require("node:fs"),crypto=require("node:crypto");
const files=JSON.parse(process.argv[1]);let executed=0,db=null,denied=false,engine=null;
function done(status,reason,code,integrity_check=null,foreign_key_violations=null,failure=null,schema_observation=null){
 if(db){try{db.close();}catch{status="NOT_CONFIGURED";reason="SQLITE_CLOSE_NOT_QUALIFIED";code=78;failure=null;schema_observation=null;}}
 console.log("DEBUGAI_SQLITE_SMOKE="+JSON.stringify({status,reason,files,executed_paths:executed,engine,integrity_check,foreign_key_violations,authority:"IN_MEMORY_MIGRATION_SMOKE_ONLY",...(failure?{failure}:{}),...(schema_observation?{schema_observation,schema_observation_sha256:crypto.createHash("sha256").update(JSON.stringify({files,engine,schema_observation})).digest("hex")}:{})}));process.exitCode=code;
}
try{
 const {DatabaseSync,constants:c}=require("node:sqlite");
 if(process.version!=="v24.20.0")return done("NOT_CONFIGURED","SQLITE_ENGINE_NOT_QUALIFIED",78);
 db=new DatabaseSync(":memory:",{allowExtension:false,enableForeignKeyConstraints:true,limits:{length:1048576,sqlLength:65536,attach:0,vdbeOp:1000000,exprDepth:100,triggerDepth:32}});
 if(typeof db.setAuthorizer!=="function"||typeof db.enableDefensive!=="function")return done("NOT_CONFIGURED","SQLITE_ENGINE_NOT_QUALIFIED",78);
 db.enableDefensive(true);db.exec("PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF");engine=db.prepare("SELECT sqlite_version() AS version").get().version;
 const sql=files.map(f=>{const fd=fs.openSync(f.path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);try{const st=fs.fstatSync(fd);if(!st.isFile()||st.size!==f.bytes||st.size>65536||(st.mode&0o111)!==f.executable_mode)throw Error("BINDING");const b=Buffer.alloc(f.bytes+1);let n=0;while(n<b.length){const got=fs.readSync(fd,b,n,b.length-n,n);if(!got)break;n+=got;}const exact=b.subarray(0,n);if(n!==f.bytes||crypto.createHash("sha256").update(exact).digest("hex")!==f.sha256)throw Error("BINDING");const v=new TextDecoder("utf-8",{fatal:true}).decode(exact);if(!v.trim())throw Error("BINDING");return v;}finally{fs.closeSync(fd);}});
 const main=new Set([c.SQLITE_CREATE_INDEX,c.SQLITE_CREATE_TABLE,c.SQLITE_CREATE_TRIGGER,c.SQLITE_CREATE_VIEW,c.SQLITE_DELETE,c.SQLITE_DROP_INDEX,c.SQLITE_DROP_TABLE,c.SQLITE_DROP_TRIGGER,c.SQLITE_DROP_VIEW,c.SQLITE_INSERT,c.SQLITE_READ,c.SQLITE_UPDATE,c.SQLITE_REINDEX]);
 const functions=new Set(["abs","coalesce","ifnull","nullif","length","lower","upper","trim","ltrim","rtrim","substr","substring","replace","round","typeof","hex","quote","printf","like","count","min","max","sum","total","avg","sqlite_rename_table","sqlite_rename_test","sqlite_rename_quotefix","sqlite_rename_column"]);
 let trusted=false;
 db.setAuthorizer((op,a,b,name)=>{
   const allowed=(main.has(op)&&name==="main")||(op===c.SQLITE_ALTER_TABLE&&a==="main")||([c.SQLITE_READ,c.SQLITE_UPDATE].includes(op)&&name==="temp"&&a==="sqlite_temp_master")||[c.SQLITE_SELECT,c.SQLITE_TRANSACTION,c.SQLITE_SAVEPOINT].includes(op)||(op===c.SQLITE_FUNCTION&&functions.has(String(b).toLowerCase()))||(trusted&&op===c.SQLITE_PRAGMA&&(["integrity_check","foreign_key_check"].includes(a)&&b===null||a==="table_xinfo"&&name==="main"&&typeof b==="string"&&/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(b)));
   if(!allowed)denied=true;return allowed?c.SQLITE_OK:c.SQLITE_DENY;
 });
 try{for(const v of sql){db.exec(v);if(db.isTransaction)throw Error("OPEN_TRANSACTION");executed++;}
  trusted=true;const integrity=db.prepare("PRAGMA integrity_check").all(),fk=db.prepare("PRAGMA foreign_key_check").all();trusted=false;
  const ok=integrity.length===1&&integrity[0].integrity_check==="ok"&&fk.length===0;
  let schema_observation=null;
  if(ok){
   const authority="IN_MEMORY_SCHEMA_METADATA_ONLY_NOT_BUSINESS_ORACLE",unknown=reason=>({status:"NOT_OBSERVED",reason,authority,tables:[]});
   try{
    const tableNames=db.prepare("SELECT name FROM main.sqlite_schema WHERE type='table' AND substr(name,1,7)<>'sqlite_' ORDER BY name LIMIT 17").all();
    if(tableNames.length>16)schema_observation=unknown("SCHEMA_METADATA_SCOPE_LIMIT");
    else{
     const tables=[];let count=0;
     for(const {name} of tableNames){
      if(typeof name!=="string"||!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)){schema_observation=unknown("SCHEMA_METADATA_UNSUPPORTED_IDENTIFIER");break;}
      trusted=true;let raw;try{raw=db.prepare('PRAGMA main.table_xinfo("'+name+'")').all();}finally{trusted=false;}
      if((count+=raw.length)>64){schema_observation=unknown("SCHEMA_METADATA_SCOPE_LIMIT");break;}
      if(raw.some(c=>typeof c.name!=="string"||!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(c.name)||typeof c.type!=="string"||!/^[A-Za-z0-9_ (),]{0,64}$/.test(c.type)||!Number.isSafeInteger(c.cid)||c.cid<0||![0,1].includes(c.notnull)||!Number.isSafeInteger(c.pk)||c.pk<0||![0,2,3].includes(c.hidden))){schema_observation=unknown("SCHEMA_METADATA_UNSUPPORTED_IDENTIFIER");break;}
      tables.push({table:name,columns:raw.map(c=>({name:c.name,declared_type:c.type,ordinal:c.cid,not_null:c.notnull===1,pk_position:c.pk,hidden:c.hidden}))});
     }
     if(!schema_observation)schema_observation={status:"OBSERVED",reason:null,authority,tables};
    }
   }catch{schema_observation=unknown("SCHEMA_METADATA_QUERY_FAILED");}
  }
  return done(ok?"COMPLETED":"FAIL",ok?null:"SQLITE_MIGRATION_INTEGRITY_FAILED",ok?0:1,integrity.length===1&&integrity[0].integrity_check==="ok"?"OK":"FAIL",fk.length,null,schema_observation);
 }catch(error){
  // Only known SQLite syntax/schema error classes at a specifically failed
  // input file; no denied authorization, unknown functions, open transaction,
  // engine/resource error or whole-chain integrity failure grants refix.
  let failure=null;
  if(!denied&&executed<files.length&&error?.code==="ERR_SQLITE_ERROR"&&error.errcode===1&&error.errstr==="SQL logic error"){
   const message=String(error.message||"");
   const kind=/^no such table: [^\\r\\n]{1,128}$/.test(message)?"SQLITE_MISSING_TABLE":/^no such column: [^\\r\\n]{1,128}$/.test(message)?"SQLITE_MISSING_COLUMN":message==="incomplete input"||/^near "[^\\r\\n]{1,128}": syntax error$/.test(message)?"SQLITE_SYNTAX_ERROR":/^duplicate column name: [^\\r\\n]{1,128}$/.test(message)||/^table [^\\r\\n]{1,128} already exists$/.test(message)?"SQLITE_DUPLICATE_SCHEMA":null;
   if(kind)failure={path:files[executed].path,kind,sqlite_error_code:1};
  }
  return done(denied?"NOT_CONFIGURED":"FAIL",denied?"SQLITE_MIGRATION_OPERATION_NOT_QUALIFIED":"SQLITE_MIGRATION_EXECUTION_FAILED",denied?78:1,null,null,failure);
 }
}catch{return done("NOT_CONFIGURED","SQLITE_ENGINE_OR_SOURCE_NOT_QUALIFIED",78);}
})();`;
const SMOKE_COMMAND="node24.sqlite.in-memory-smoke/v1",SMOKE_SCRIPT_SHA256=crypto.createHash("sha256").update(SCRIPT).digest("hex");
// Previously sealed v1 smoke receipts remain valid as migration evidence,
// but the old script never observed schema metadata and cannot claim it.
const LEGACY_SMOKE_SCRIPT_SHA256="b8b9630674d0ae64a02cd0c7d74bd459232caff24dec16f534996f0f0caf4e25";
const knownSmokeScript=sha=>sha===SMOKE_SCRIPT_SHA256||sha===LEGACY_SMOKE_SCRIPT_SHA256;
function validSQLiteSchemaObservation(receipt){
 const o=receipt?.schema_observation,d=receipt?.schema_observation_sha256;
 if(receipt?.script_sha256===LEGACY_SMOKE_SCRIPT_SHA256)return o===undefined&&d===undefined;
 if(receipt?.script_sha256!==SMOKE_SCRIPT_SHA256)return false;
 if(receipt.status!=="COMPLETED")return o===undefined&&d===undefined;
 const keys=(x,expected)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===expected.split(",").sort().join(",");
 if(!keys(o,"status,reason,authority,tables")||o.authority!=="IN_MEMORY_SCHEMA_METADATA_ONLY_NOT_BUSINESS_ORACLE"||!Array.isArray(o.tables)||o.tables.length>16||typeof d!=="string"||!/^[a-f0-9]{64}$/.test(d))return false;
 if(o.status==="NOT_OBSERVED"){if(o.tables.length||!["SCHEMA_METADATA_SCOPE_LIMIT","SCHEMA_METADATA_UNSUPPORTED_IDENTIFIER","SCHEMA_METADATA_QUERY_FAILED"].includes(o.reason))return false;}
 else if(o.status!=="OBSERVED"||o.reason!==null)return false;
 let last=null,count=0;
 for(const t of o.tables){
  if(!keys(t,"table,columns")||typeof t.table!=="string"||!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(t.table)||last!==null&&last>=t.table||!Array.isArray(t.columns)||!t.columns.length||(count+=t.columns.length)>64)return false;last=t.table;
  const names=new Set();
  for(let i=0;i<t.columns.length;i++){const c=t.columns[i];if(!keys(c,"name,declared_type,ordinal,not_null,pk_position,hidden")||typeof c.name!=="string"||!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(c.name)||names.has(c.name)||typeof c.declared_type!=="string"||!/^[A-Za-z0-9_ (),]{0,64}$/.test(c.declared_type)||c.ordinal!==i||typeof c.not_null!=="boolean"||!Number.isSafeInteger(c.pk_position)||c.pk_position<0||c.pk_position>t.columns.length||![0,2,3].includes(c.hidden))return false;names.add(c.name);}
 }
 // The fixed B14 script hashed its explicitly constructed field order.
 // Durable stage/role serialization sorts object keys. Reconstruct exactly
 // that historical producer shape after strict field validation, not the
 // transport's arbitrary key order. Arrays remain ordered and bound.
 if(!Array.isArray(receipt.files)||receipt.files.length<1||receipt.files.length>MAX_FILES||receipt.executed_paths!==receipt.files.length||typeof receipt.engine!=="string"||!/^\d+\.\d+\.\d+$/.test(receipt.engine))return false;
 const files=[];
 for(let i=0;i<receipt.files.length;i++){
  const f=receipt.files[i];
  if(!keys(f,"path,bytes,sha256,executable_mode")||typeof f.path!=="string"||!FILE.test(f.path)||Number(FILE.exec(f.path)[1])!==i+1||!Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>MAX_FILE||typeof f.sha256!=="string"||!/^[a-f0-9]{64}$/.test(f.sha256)||!Number.isInteger(f.executable_mode)||f.executable_mode<0||Boolean(f.executable_mode&~0o111))return false;
  files.push({path:f.path,bytes:f.bytes,sha256:f.sha256,executable_mode:f.executable_mode});
 }
 const schema_observation={status:o.status,reason:o.reason,authority:o.authority,tables:o.tables.map(t=>({table:t.table,columns:t.columns.map(c=>({name:c.name,declared_type:c.declared_type,ordinal:c.ordinal,not_null:c.not_null,pk_position:c.pk_position,hidden:c.hidden}))}))};
 return d===crypto.createHash("sha256").update(JSON.stringify({files,engine:receipt.engine,schema_observation})).digest("hex");
}
function runSQLiteSmoke(scope,manifest,run,budgetMs=TIMEOUT_MS){
 if(!scope.configured)return {status:"NOT_CONFIGURED",reason:scope.reason,process_exit_code:null,command:null,script_sha256:null,files:[],executed_paths:0,authority:"IN_MEMORY_MIGRATION_SMOKE_ONLY"};
 const entries=new Map(manifest.entries.map(e=>[e.path,e])),files=scope.paths.map(p=>{const e=entries.get(p);return e&&e.type==="file"?{path:p,bytes:e.bytes,sha256:e.sha256,executable_mode:e.executable_mode}:null;});
 const unknown=(reason,r)=>({status:"NOT_VERIFIED",reason,process_exit_code:Number.isInteger(r?.status)?r.status:null,command:SMOKE_COMMAND,script_sha256:SMOKE_SCRIPT_SHA256,files,executed_paths:0,authority:"IN_MEMORY_MIGRATION_SMOKE_ONLY"});
 if(files.some(f=>!f||!Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>MAX_FILE||!/^[a-f0-9]{64}$/.test(f.sha256)||!Number.isInteger(f.executable_mode)||f.executable_mode<0||Boolean(f.executable_mode&~0o111)))return unknown("SQLITE_MIGRATION_BINDING_INVALID");
 if(!Number.isInteger(budgetMs)||budgetMs<1000||budgetMs>TIMEOUT_MS)return {...unknown("SQLITE_MIGRATION_BUDGET_NOT_QUALIFIED"),status:"NOT_CONFIGURED"};
 const r=run(["-e",SCRIPT,JSON.stringify(files)],budgetMs);
 let receipt;try{const rows=String(r?.stdout??"").trim().split(/\r?\n/);if(rows.length!==1||!rows[0].startsWith("DEBUGAI_SQLITE_SMOKE="))return unknown("SQLITE_MIGRATION_RECEIPT_MISSING",r);receipt=JSON.parse(rows[0].slice("DEBUGAI_SQLITE_SMOKE=".length));}catch{return unknown("SQLITE_MIGRATION_RECEIPT_INVALID",r);}
 const expectedCode={COMPLETED:0,FAIL:1,NOT_CONFIGURED:78}[receipt?.status];
 if(expectedCode===undefined||r.status!==expectedCode||JSON.stringify(receipt.files)!==JSON.stringify(files)||receipt.authority!=="IN_MEMORY_MIGRATION_SMOKE_ONLY"||!Number.isSafeInteger(receipt.executed_paths)||receipt.executed_paths<0||receipt.executed_paths>files.length||receipt.status==="COMPLETED"&&(receipt.executed_paths!==files.length||receipt.integrity_check!=="OK"||receipt.foreign_key_violations!==0||receipt.reason!==null||typeof receipt.engine!=="string"||!/^\d+\.\d+\.\d+$/.test(receipt.engine)))return unknown("SQLITE_MIGRATION_RECEIPT_INVALID",r);
 const actual={...receipt,process_exit_code:r.status,command:SMOKE_COMMAND,script_sha256:SMOKE_SCRIPT_SHA256};
 if(!validSQLiteSchemaObservation(actual))return unknown("SQLITE_SCHEMA_OBSERVATION_INVALID",r);
 if(receipt.failure){const raw=String(r.stdout).trim();actual.failure_report=raw;actual.failure_report_sha256=crypto.createHash("sha256").update(raw).digest("hex");if(!validateSQLiteFailure(actual))return unknown("SQLITE_MIGRATION_RECEIPT_INVALID",r);}
 return actual;
}
function validateSQLiteFailure(receipt){
 if(!receipt||receipt.status!=="FAIL"||receipt.reason!=="SQLITE_MIGRATION_EXECUTION_FAILED"||receipt.process_exit_code!==1||receipt.command!==SMOKE_COMMAND||!knownSmokeScript(receipt.script_sha256)||!validSQLiteSchemaObservation(receipt)||receipt.authority!=="IN_MEMORY_MIGRATION_SMOKE_ONLY"||!Array.isArray(receipt.files)||!Number.isSafeInteger(receipt.executed_paths)||receipt.executed_paths<0||receipt.executed_paths>=receipt.files.length||receipt.integrity_check!==null||receipt.foreign_key_violations!==null||!/^\d+\.\d+\.\d+$/.test(receipt.engine||"")||receipt.failure?.path!==receipt.files[receipt.executed_paths]?.path||receipt.failure?.sqlite_error_code!==1||!["SQLITE_MISSING_TABLE","SQLITE_MISSING_COLUMN","SQLITE_SYNTAX_ERROR","SQLITE_DUPLICATE_SCHEMA"].includes(receipt.failure?.kind))return false;
 const {failure_report:raw,failure_report_sha256:digest,process_exit_code,command,script_sha256,...observed}=receipt;
 if(typeof raw!=="string"||raw.length>12000||!raw.startsWith("DEBUGAI_SQLITE_SMOKE=")||crypto.createHash("sha256").update(raw).digest("hex")!==digest)return false;
 try{return require("./durable-contracts.js").contentHash(JSON.parse(raw.slice("DEBUGAI_SQLITE_SMOKE=".length)))===require("./durable-contracts.js").contentHash(observed);}catch{return false;}
}
module.exports={ROOT,FILE,TIMEOUT_MS,SMOKE_COMMAND,SMOKE_SCRIPT_SHA256,LEGACY_SMOKE_SCRIPT_SHA256,knownSmokeScript,validSQLiteSchemaObservation,discoverSQLiteMigrations,runSQLiteSmoke,validateSQLiteFailure};
