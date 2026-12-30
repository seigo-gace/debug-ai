"use strict";

const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const cp = require("node:child_process");

const NODE_LAUNCHERS = new Set(["execFileSync", "execFile", "spawnSync", "spawn"]);
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function nodeScriptPath(rel) {
  return /\.(?:c|m)?js$/i.test(String(rel || "")) && !/\.(?:test|spec)\.(?:c|m)?js$/i.test(String(rel || ""));
}

function splitTopLevelArguments(text) {
  const out = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const next = text[i + 1];
    if (lineComment) {
      if (c === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (c === "*" && next === "/") { blockComment = false; i += 1; }
      continue;
    }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (c === "\\") { escaped = true; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if ((c === "'" || c === '"' || c === "`") && !lineComment && !blockComment) { quote = c; continue; }
    if (c === "/" && next === "/") { lineComment = true; i += 1; continue; }
    if (c === "/" && next === "*") { blockComment = true; i += 1; continue; }
    if (c === "(" || c === "[" || c === "{") { depth += 1; continue; }
    if (c === ")" || c === "]" || c === "}") { if (depth > 0) depth -= 1; continue; }
    if (c === "," && depth === 0) { out.push(text.slice(start, i).trim()); start = i + 1; }
  }
  out.push(text.slice(start).trim());
  return out;
}

function matchingCallEnd(content, openIndex) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = openIndex; i < content.length; i += 1) {
    const c = content[i];
    const next = content[i + 1];
    if (lineComment) { if (c === "\n") lineComment = false; continue; }
    if (blockComment) { if (c === "*" && next === "/") { blockComment = false; i += 1; } continue; }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (c === "\\") { escaped = true; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") { quote = c; continue; }
    if (c === "/" && next === "/") { lineComment = true; i += 1; continue; }
    if (c === "/" && next === "*") { blockComment = true; i += 1; continue; }
    if (c === "(") depth += 1;
    else if (c === ")") { depth -= 1; if (depth === 0) return i; }
  }
  return -1;
}

function boundNodeScripts(content, testPath, candidateScripts) {
  const bindings = new Map();
  const declaration = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:(?:join|resolve)\s*\(\s*__dirname\s*,\s*(["'])([^"']+)\2\s*\)|(["'])([^"']+)\4)/g;
  for (const match of content.matchAll(declaration)) {
    const literal = match[3] ?? match[5];
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(testPath), literal));
    if (candidateScripts.has(resolved)) bindings.set(match[1], resolved);
  }
  return bindings;
}


function astGrepRewrite(content,{launcher,binding,second}={}){
  const configured=process.env.DEBUGAI_AST_GREP_BIN;
  const candidates=[configured,path.resolve(__dirname,"../../node_modules/.bin/ast-grep"),"/app/node_modules/.bin/ast-grep"]
    .filter(value=>typeof value==="string"&&value.length>0);
  const binary=candidates.find(value=>fs.existsSync(value));
  if(!binary||!fs.existsSync(binary))return null;
  const tempDir=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-ast-rewrite-"));
  const file=path.join(tempDir,"candidate.js");
  fs.writeFileSync(file,content,{encoding:"utf8",mode:0o600});
  try{
    let pattern,rewrite;
    const sequenceMeta=String.fromCharCode(36).repeat(3)+"ARGS";
    if(second===undefined){
      pattern=launcher+"("+binding+")";
      rewrite=launcher+"(process.execPath, ["+binding+"])";
    }else if(IDENTIFIER.test(second)){
      pattern=launcher+"("+binding+", "+second+")";
      rewrite=launcher+"(process.execPath, ["+binding+", ..."+second+"])";
    }else if(/^\[[\s\S]*\]$/.test(second)){
      pattern=launcher+"("+binding+", ["+sequenceMeta+"])";
      rewrite=launcher+"(process.execPath, ["+binding+", "+sequenceMeta+"])";
    }else return null;
    const match=cp.spawnSync(binary,["run","--lang","javascript","--pattern",pattern,"--json=compact",file],{encoding:"utf8",timeout:15000,maxBuffer:120000});
    if(match.status!==0)return null;
    let matches;
    try{matches=JSON.parse(String(match.stdout||""));}catch{return null;}
    if(!Array.isArray(matches)||matches.length!==1)return null;
    const applied=cp.spawnSync(binary,["run","--lang","javascript","--pattern",pattern,"--rewrite",rewrite,"--update-all",file],{encoding:"utf8",timeout:15000,maxBuffer:120000});
    if(applied.status!==0)return null;
    const next=fs.readFileSync(file,"utf8");
    if(next===content)return null;
    return{content:next,pattern,rewrite,mechanism:"ast-grep-rewrite"};
  }finally{fs.rmSync(tempDir,{recursive:true,force:true});}
}

function nodeLauncherCandidates(content, bindings) {
  const call = /\b(execFileSync|execFile|spawnSync|spawn)\s*\(\s*([A-Za-z_$][\w$]*)\s*,/g;
  const noArgumentCall = /\b(execFileSync|execFile|spawnSync|spawn)\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/g;
  const candidates=[];
  for(const match of content.matchAll(call)){
    const target=bindings.get(match[2]);if(!target)continue;
    const open=content.indexOf("(",match.index),close=matchingCallEnd(content,open);
    if(open<0||close<0)continue;
    const args=splitTopLevelArguments(content.slice(open+1,close));
    const second=args[1];
    if(args.length<1||args[0]!==match[2]||second===undefined||second==="")continue;
    if(!IDENTIFIER.test(second)&&!/^\[[\s\S]*\]$/.test(second))continue;
    candidates.push({launcher:match[1],binding:match[2],target,second});
  }
  for(const match of content.matchAll(noArgumentCall)){
    const target=bindings.get(match[2]);if(!target)continue;
    candidates.push({launcher:match[1],binding:match[2],target,second:undefined});
  }
  return candidates;
}

function rewriteNodeLauncher(content, bindings) {
  const candidates=nodeLauncherCandidates(content,bindings);
  let nextContent=content;const repairs=[];
  for(const item of candidates){
    const repaired=astGrepRewrite(nextContent,item);
    if(!repaired)continue;
    nextContent=repaired.content;
    repairs.push({...item,pattern:repaired.pattern,rewrite:repaired.rewrite,mechanism:repaired.mechanism,reason:"NODE_EXECUTION_BOUNDARY"});
  }
  return{content:nextContent,repairs};
}

function repairNewNodeTestLaunchers({ operations, selectedPaths = [] } = {}) {
  if (!Array.isArray(operations) || !Array.isArray(selectedPaths)) return { operations, repairs: [] };
  const selected = new Set(selectedPaths);
  const candidateScripts = new Set(operations
    .filter(op => op && op.type === "create" && selected.has(op.path) && nodeScriptPath(op.path))
    .map(op => String(op.path)));
  if (!candidateScripts.size) return { operations, repairs: [] };
  const repairs = [];
  const next = operations.map(operation => {
    if (!operation || operation.type !== "create" || !selected.has(operation.path) || !/\.(?:test|spec)\.(?:c|m)?js$/i.test(String(operation.path)) || typeof operation.content !== "string") return operation;
    const bindings = boundNodeScripts(operation.content, String(operation.path), candidateScripts);
    const repaired = rewriteNodeLauncher(operation.content, bindings);
    if (!repaired.repairs.length) return operation;
    repairs.push(...repaired.repairs.map(item => ({ ...item, path: operation.path })));
    return { ...operation, content: repaired.content };
  });
  return { operations: next, repairs };
}

function detectNewNodeTestLaunchers({ operations, selectedPaths = [] } = {}) {
  if (!Array.isArray(operations) || !Array.isArray(selectedPaths)) return [];
  const selected=new Set(selectedPaths);
  const candidateScripts=new Set(operations.filter(op=>op&&op.type==="create"&&selected.has(op.path)&&nodeScriptPath(op.path)).map(op=>String(op.path)));
  if(!candidateScripts.size)return [];
  // This is an execution-boundary guard, not a rewrite receipt. A bounded
  // direct candidate launcher remains unqualified even when the owner
  // ast-grep binary is unavailable or cannot prove a unique rewrite.
  return operations.flatMap(operation=>{
    if(!operation||operation.type!=="create"||!selected.has(operation.path)||!/\.(?:test|spec)\.(?:c|m)?js$/i.test(String(operation.path))||typeof operation.content!=="string")return [];
    const bindings=boundNodeScripts(operation.content,String(operation.path),candidateScripts);
    return nodeLauncherCandidates(operation.content,bindings).map(item=>({...item,path:operation.path,reason:"NODE_EXECUTION_BOUNDARY",mechanism:"BOUND_LAUNCHER_REQUIRES_QUALIFIED_REWRITE"}));
  });
}

module.exports = { repairNewNodeTestLaunchers, detectNewNodeTestLaunchers };

