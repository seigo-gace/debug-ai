"use strict";
// Fixed native JSON parser, invoked only by the existing isolated Sandbox.
// No project code/imports, shell, new dependency or semantic/schema claim.
const fs=require("node:fs"),path=require("node:path");
const ACTION="json.check";
const FILE=/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.json$/i;
// Conventional JSON-with-comments editors/devcontainers are not strict JSON.
function strictJsonPath(rel){return typeof rel==="string"&&FILE.test(rel)&&!/(^|\/)(?:\.vscode|\.devcontainer)(?:\/|$)/i.test(rel)&&!/(^|\/)(?:jsconfig|deno|tsconfig(?:\.[^/]+)?)\.json$/i.test(rel);}
function assertJsonSyntaxPath(args){
 if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).length!==1||typeof args.path!=="string"||!strictJsonPath(args.path)||args.path.split("/").some(x=>[".","..","node_modules",".git","runtime","secrets"].includes(x.toLowerCase())))throw Error("SANDBOX_JSON_SYNTAX_ARGS_INVALID");
 const rel=args.path;if(require("../server/control/read-only-tool-runtime.js").blockedReadPath(rel))throw Error("SANDBOX_JSON_SYNTAX_ARGS_INVALID");
 return rel;
}
const SCRIPT="const fs=require('node:fs'),crypto=require('node:crypto');const data=fs.readFileSync(process.argv[1]);let state='JSON_SYNTAX_OK';try{const text=new TextDecoder('utf-8',{fatal:true}).decode(data);try{JSON.parse(text)}catch{state='JSON_PARSE_INVALID'}}catch{state='JSON_UTF8_INVALID'};process.stdout.write(JSON.stringify({state,bytes:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex')})+'\\n');if(state!=='JSON_SYNTAX_OK')process.exitCode=1;";
function jsonSyntaxLabel(rel){return "node JSON.parse -- "+rel;}
function resolveJsonSyntax(repo,args){
 const rel=assertJsonSyntaxPath(args),root=fs.realpathSync(repo),full=path.join(root,rel),st=fs.lstatSync(full);
 if(!st.isFile()||st.isSymbolicLink()||fs.realpathSync(path.dirname(full))!==path.dirname(full))throw Error("SANDBOX_JSON_SYNTAX_SOURCE_NOT_QUALIFIED");
 return {command:process.execPath,args:["-e",SCRIPT,"--",rel],label:jsonSyntaxLabel(rel)};
}
function jsonSyntaxReceipt(rel,result,expected){
 assertJsonSyntaxPath({path:rel});
 const base={schema:"debugai.json-syntax-receipt/v1",path:rel,parser_only:true,schema_verified:false,behavior_verified:false};
 const fail=reason=>({...base,status:"NOT_CONFIGURED",reason});
 if(result?.timed_out===true)return fail("JSON_SYNTAX_TIMEOUT");
 let row;try{row=JSON.parse(String(result?.stdout??""));}catch{return fail("JSON_SYNTAX_RESULT_NOT_QUALIFIED");}
 if(!row||Object.keys(row).sort().join("|")!=="bytes|sha256|state"||!Number.isSafeInteger(row.bytes)||row.bytes<0||! /^[a-f0-9]{64}$/.test(row.sha256)||row.sha256!==expected?.sha256||row.bytes!==expected?.bytes||String(result?.stderr??"").trim())return fail("JSON_SYNTAX_RESULT_NOT_QUALIFIED");
 const bound={...base,bytes:row.bytes,sha256:row.sha256};
 if(row.state==="JSON_SYNTAX_OK"&&result.code===0)return {...bound,status:"COMPLETED",reason:null};
 if(["JSON_PARSE_INVALID","JSON_UTF8_INVALID"].includes(row.state)&&result.code===1)return {...bound,status:"FAIL",reason:row.state};
 return fail("JSON_SYNTAX_RESULT_NOT_QUALIFIED");
}
module.exports={ACTION,strictJsonPath,assertJsonSyntaxPath,jsonSyntaxLabel,resolveJsonSyntax,jsonSyntaxReceipt};
