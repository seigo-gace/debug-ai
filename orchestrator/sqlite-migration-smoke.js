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
function done(status,reason,code,integrity_check=null,foreign_key_violations=null,failure=null){
 if(db){try{db.close();}catch{status="NOT_CONFIGURED";reason="SQLITE_CLOSE_NOT_QUALIFIED";code=78;failure=null;}}
 console.log("DEBUGAI_SQLITE_SMOKE="+JSON.stringify({status,reason,files,executed_paths:executed,engine,integrity_check,foreign_key_violations,authority:"IN_MEMORY_MIGRATION_SMOKE_ONLY",...(failure?{failure}:{})}));process.exitCode=code;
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
   const allowed=(main.has(op)&&name==="main")||(op===c.SQLITE_ALTER_TABLE&&a==="main")||([c.SQLITE_READ,c.SQLITE_UPDATE].includes(op)&&name==="temp"&&a==="sqlite_temp_master")||[c.SQLITE_SELECT,c.SQLITE_TRANSACTION,c.SQLITE_SAVEPOINT].includes(op)||(op===c.SQLITE_FUNCTION&&functions.has(String(b).toLowerCase()))||(trusted&&op===c.SQLITE_PRAGMA&&["integrity_check","foreign_key_check"].includes(a)&&b===null);
   if(!allowed)denied=true;return allowed?c.SQLITE_OK:c.SQLITE_DENY;
 });
 try{for(const v of sql){db.exec(v);if(db.isTransaction)throw Error("OPEN_TRANSACTION");executed++;}
  trusted=true;const integrity=db.prepare("PRAGMA integrity_check").all(),fk=db.prepare("PRAGMA foreign_key_check").all();trusted=false;
  const ok=integrity.length===1&&integrity[0].integrity_check==="ok"&&fk.length===0;
  return done(ok?"COMPLETED":"FAIL",ok?null:"SQLITE_MIGRATION_INTEGRITY_FAILED",ok?0:1,integrity.length===1&&integrity[0].integrity_check==="ok"?"OK":"FAIL",fk.length);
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
 if(receipt.failure){const raw=String(r.stdout).trim();actual.failure_report=raw;actual.failure_report_sha256=crypto.createHash("sha256").update(raw).digest("hex");if(!validateSQLiteFailure(actual))return unknown("SQLITE_MIGRATION_RECEIPT_INVALID",r);}
 return actual;
}
function validateSQLiteFailure(receipt){
 if(!receipt||receipt.status!=="FAIL"||receipt.reason!=="SQLITE_MIGRATION_EXECUTION_FAILED"||receipt.process_exit_code!==1||receipt.command!==SMOKE_COMMAND||receipt.script_sha256!==SMOKE_SCRIPT_SHA256||receipt.authority!=="IN_MEMORY_MIGRATION_SMOKE_ONLY"||!Array.isArray(receipt.files)||!Number.isSafeInteger(receipt.executed_paths)||receipt.executed_paths<0||receipt.executed_paths>=receipt.files.length||receipt.integrity_check!==null||receipt.foreign_key_violations!==null||!/^\d+\.\d+\.\d+$/.test(receipt.engine||"")||receipt.failure?.path!==receipt.files[receipt.executed_paths]?.path||receipt.failure?.sqlite_error_code!==1||!["SQLITE_MISSING_TABLE","SQLITE_MISSING_COLUMN","SQLITE_SYNTAX_ERROR","SQLITE_DUPLICATE_SCHEMA"].includes(receipt.failure?.kind))return false;
 const {failure_report:raw,failure_report_sha256:digest,process_exit_code,command,script_sha256,...observed}=receipt;
 if(typeof raw!=="string"||raw.length>12000||!raw.startsWith("DEBUGAI_SQLITE_SMOKE=")||crypto.createHash("sha256").update(raw).digest("hex")!==digest)return false;
 try{return require("./durable-contracts.js").contentHash(JSON.parse(raw.slice("DEBUGAI_SQLITE_SMOKE=".length)))===require("./durable-contracts.js").contentHash(observed);}catch{return false;}
}
module.exports={ROOT,FILE,TIMEOUT_MS,SMOKE_COMMAND,SMOKE_SCRIPT_SHA256,discoverSQLiteMigrations,runSQLiteSmoke,validateSQLiteFailure};
