"use strict";
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),{pathToFileURL,fileURLToPath}=require("node:url");
function exactSymbolAt(text,symbol,offset,{completeStart=true,completeEnd=true}={}){
  if(typeof symbol!=="string"||!symbol.trim()||!Number.isSafeInteger(offset)||offset<0||text.slice(offset,offset+symbol.length)!==symbol)return false;
  const id=c=>Boolean(c)&&/[\p{ID_Continue}$\u200c\u200d]/u.test(c);
  // LSP offsets remain UTF-16 code units, but identifier boundaries are
  // Unicode code points (including supplementary-plane letters).
  const at=(s,i)=>i>=0&&i<s.length?String.fromCodePoint(s.codePointAt(i)):"";
  const previous=(s,i)=>i>1&&/[\uD800-\uDBFF]/.test(s[i-2])&&/[\uDC00-\uDFFF]/.test(s[i-1])?at(s,i-2):at(s,i-1);
  const end=offset+symbol.length;
  // The visible source can end before the other half of a surrogate pair.
  // Do not accept an identifier boundary that is outside this observation.
  if(!completeStart&&(offset===0||offset===1&&/[\uDC00-\uDFFF]/.test(text[0])))return false;
  if(!completeEnd&&(end===text.length||end===text.length-1&&/[\uD800-\uDBFF]/.test(text[end])))return false;
  return !(id(at(symbol,0))&&id(previous(text,offset)))&&!(id(previous(symbol,symbol.length))&&id(at(text,end)));
}
function findPosition(file,symbol,offsetChars=null){
  const s=fs.readFileSync(file,"utf8");
  if(offsetChars!==null){
    if(!exactSymbolAt(s,symbol,offsetChars))throw new Error("SYMBOL_SOURCE_POSITION_MISMATCH");
    const lines=s.slice(0,offsetChars).split(/\r\n|\n|\r/);
    return {line:lines.length-1,character:lines.at(-1).length};
  }
  const re=new RegExp("\\b"+String(symbol).replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\b"),m=re.exec(s);if(!m)return null;
  const lines=s.slice(0,m.index).split(/\r\n|\n|\r/);return {line:lines.length-1,character:lines.at(-1).length};
}
// LSP defaults to UTF-16 when the client does not advertise a position
// encoding. Convert an exact returned line/character to a raw source offset,
// rejecting line-end overflow rather than drifting into another occurrence.
function utf16PositionOffset(text,position){
  if(typeof text!=="string"||!position||!Number.isSafeInteger(position.line)||position.line<0||!Number.isSafeInteger(position.character)||position.character<0)return null;
  const newlines=/\r\n|\r|\n/g;let start=0,line=0,m;
  while(line<position.line){m=newlines.exec(text);if(!m)return null;start=m.index+m[0].length;line++;}
  m=newlines.exec(text);const end=m?m.index:text.length;
  return start+position.character<=end?start+position.character:null;
}
function normalizeLocations(v){const a=Array.isArray(v)?v:(v?[v]:[]);return a.map(x=>{const uri=x?.uri||x?.targetUri;let p=x?.path;if(!p&&typeof uri==="string"&&uri.startsWith("file:"))p=fileURLToPath(uri);return p?{...x,path:p,range:x.range??x.targetSelectionRange??x.targetRange??null}:null}).filter(Boolean);}
class TypeScript7LspClient{
  constructor({rootDir,command=process.env.DEBUG_AI_TS_LSP_COMMAND||"tsc",args=["--lsp","--stdio"],spawn=cp.spawn,timeoutMs=15000}={}){this.rootDir=path.resolve(rootDir||process.cwd());this.command=command;this.args=args;this.spawnImpl=spawn;this.timeoutMs=timeoutMs;this.seq=0;this.pending=new Map();this.buf=Buffer.alloc(0);this.stderr="";this.proc=null;this.positionEncoding=null;this.callHierarchySupported=false;}
  async start(){if(this.proc)return true;this.proc=this.spawnImpl(this.command,this.args,{cwd:this.rootDir,stdio:["pipe","pipe","pipe"]});this.proc.stdout.on("data",c=>this._data(c));this.proc.stderr?.on("data",c=>{this.stderr+=c.toString("utf8")});this.proc.on("error",e=>this._fail(e));this.proc.on("exit",code=>{if(this.pending.size)this._fail(new Error(`TS7_LSP_EXIT_${code}:${this.stderr.slice(-1200)}`));this.proc=null});const initialized=await this.request("initialize",{processId:process.pid,rootUri:pathToFileURL(this.rootDir).href,capabilities:{workspace:{configuration:true,workspaceFolders:true,symbol:{}},textDocument:{definition:{linkSupport:true},references:{},documentSymbol:{hierarchicalDocumentSymbolSupport:true}}},workspaceFolders:[{uri:pathToFileURL(this.rootDir).href,name:path.basename(this.rootDir)}]});this.positionEncoding=initialized?.capabilities?.positionEncoding??"utf-16";this.callHierarchySupported=initialized?.capabilities?.callHierarchyProvider===true;this.notify("initialized",{});return true;}
  _fail(e){for(const p of this.pending.values()){clearTimeout(p.t);p.reject(e)}this.pending.clear()}
  _write(msg){if(!this.proc||!this.proc.stdin.writable)throw new Error("TS7_LSP_NOT_STARTED");const raw=Buffer.from(JSON.stringify(msg));this.proc.stdin.write(Buffer.concat([Buffer.from(`Content-Length: ${raw.length}\r\n\r\n`),raw]));}
  _serverRequest(msg){let result=null;if(msg.method==="workspace/configuration")result=(msg.params?.items||[]).map(()=>({}));else if(msg.method==="workspace/workspaceFolders")result=[{uri:pathToFileURL(this.rootDir).href,name:path.basename(this.rootDir)}];else if(msg.method==="workspace/applyEdit")result={applied:false};this._write({jsonrpc:"2.0",id:msg.id,result});}
  _data(c){this.buf=Buffer.concat([this.buf,Buffer.from(c)]);for(;;){const h=this.buf.indexOf("\r\n\r\n");if(h<0)return;const m=/Content-Length:\s*(\d+)/i.exec(this.buf.slice(0,h).toString());if(!m){this.buf=this.buf.slice(h+4);continue}const n=Number(m[1]);if(this.buf.length<h+4+n)return;const raw=this.buf.slice(h+4,h+4+n).toString();this.buf=this.buf.slice(h+4+n);let msg;try{msg=JSON.parse(raw)}catch{continue}if(msg.method&&msg.id!==undefined){this._serverRequest(msg);continue}if(Object.prototype.hasOwnProperty.call(msg,"id")&&this.pending.has(msg.id)){const p=this.pending.get(msg.id);this.pending.delete(msg.id);clearTimeout(p.t);msg.error?p.reject(new Error(msg.error.message||"TS7_LSP_ERROR")):p.resolve(msg.result)}}}
  request(method,params={},timeoutMs=this.timeoutMs){if(!this.proc)throw new Error("TS7_LSP_NOT_STARTED");const id=++this.seq;return new Promise((resolve,reject)=>{const t=setTimeout(()=>{this.pending.delete(id);reject(new Error(`TS7_LSP_TIMEOUT:${method}:${this.stderr.slice(-1200)}`))},timeoutMs);this.pending.set(id,{resolve,reject,t});this._write({jsonrpc:"2.0",id,method,params})});}
  notify(method,params={}){if(!this.proc)throw new Error("TS7_LSP_NOT_STARTED");this._write({jsonrpc:"2.0",method,params});}
  open(file,languageId="typescript"){const f=path.resolve(file);this.notify("textDocument/didOpen",{textDocument:{uri:pathToFileURL(f).href,languageId,version:1,text:fs.readFileSync(f,"utf8")}});}
  documentSymbols(file){return this.request("textDocument/documentSymbol",{textDocument:{uri:pathToFileURL(path.resolve(file)).href}});}
  async definition(file,symbol,offsetChars=null){const p=findPosition(file,symbol,offsetChars);if(!p)return [];return normalizeLocations(await this.request("textDocument/definition",{textDocument:{uri:pathToFileURL(path.resolve(file)).href},position:p}));}
  async references(file,symbol,offsetChars=null){const p=findPosition(file,symbol,offsetChars);if(!p)return [];return normalizeLocations(await this.request("textDocument/references",{textDocument:{uri:pathToFileURL(path.resolve(file)).href},position:p,context:{includeDeclaration:true}}));}
  async prepareCallHierarchy(file,symbol,offsetChars){const p=findPosition(file,symbol,offsetChars);if(!p)return [];return this.request("textDocument/prepareCallHierarchy",{textDocument:{uri:pathToFileURL(path.resolve(file)).href},position:p});}
  async incomingCalls(item){return this.request("callHierarchy/incomingCalls",{item});}
  async outgoingCalls(item){return this.request("callHierarchy/outgoingCalls",{item});}
  async stop(){if(!this.proc)return;const proc=this.proc;try{await this.request("shutdown",{},4000)}catch{}if(this.proc===proc){try{this.notify("exit",{})}catch{}try{proc.stdin?.end()}catch{}}if(proc.exitCode===null&&proc.signalCode==null)await new Promise(resolve=>{
    let timer,finished=false;
    const done=()=>{if(finished)return;finished=true;clearTimeout(timer);proc.removeListener("close",done);proc.removeListener("exit",done);resolve();};
    proc.once("close",done);proc.once("exit",done);
    if(proc.exitCode!==null||proc.signalCode!=null){done();return;}
    // Reuse the existing orchestrator/symbol-core.js NativeTsLspClient
    // shutdown fallback: clean up only the subprocess owned by this client.
    timer=setTimeout(()=>{try{proc.kill()}catch{}done()},1000);
  });if(this.proc===proc)this.proc=null;}
}
module.exports={TypeScript7LspClient,normalizeLocations,findPosition,exactSymbolAt,utf16PositionOffset};
