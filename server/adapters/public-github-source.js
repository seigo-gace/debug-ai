"use strict";
const {createHash}=require("node:crypto");
const {scrub}=require("../runtime-evidence.js");
// GitHub Contents supports files up to 1 MiB as Base64. Bound the original
// bytes and encoded transport separately; the model still sees one short page.
const MAX_BYTES=512*1024, MAX_RESPONSE_BYTES=800*1024, MAX_CHARS=2400;
const shaPattern=/^[a-f0-9]{40}$/;
function fail(code){throw new Error("PUBLIC_GITHUB_"+code);}
function digest(algorithm,value){return createHash(algorithm).update(value).digest("hex");}
function safePart(value,max){
  return typeof value==="string"&&value.length>0&&value.length<=max&&/^[A-Za-z0-9_.-]+$/.test(value)&&value!=="."&&value!==".."&&!/\.{2}/.test(value);
}
function validate(args){
  if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).some(k=>!["repository","ref","path","offset_chars","max_chars","anchor"].includes(k)))fail("ARGUMENTS_INVALID");
  const {repository,ref,path,offset_chars=0,max_chars=MAX_CHARS,anchor=null}=args;
  if(typeof repository!=="string"||repository.split("/").length!==2||!repository.split("/").every(v=>safePart(v,100)))fail("REPOSITORY_INVALID");
  if(!safePart(ref,128)||(!shaPattern.test(ref)&&!/^v?\d[\w.-]*$/.test(ref)))fail("REF_INVALID");
  if(typeof path!=="string"||path.length>512||!path.split("/").every(v=>safePart(v,128))||/(^|\/)(?:\.git|\.env(?:\.[^/]+)?|secrets?|credentials?)(\/|$)|\.(?:pem|key|p12|pfx)$/i.test(path))fail("PATH_INVALID");
  if(JSON.stringify(scrub({repository,ref,path}))!==JSON.stringify({repository,ref,path}))fail("LOCATOR_REDACTED");
  if(!Number.isSafeInteger(offset_chars)||offset_chars<0||!Number.isSafeInteger(max_chars)||max_chars<1||max_chars>MAX_CHARS)fail("RANGE_INVALID");
  if(anchor!==null&&(typeof anchor!=="string"||!anchor.trim()||anchor.length>180||/[\r\n\u0000]/.test(anchor)||offset_chars!==0||scrub(anchor)!==anchor))fail("ANCHOR_INVALID");
  return{repository,ref,path,offset_chars,max_chars,anchor};
}
async function boundedJson(response){
  if(!response||response.status!==200)fail("HTTP_"+(Number.isInteger(response?.status)?response.status:"UNKNOWN"));
  if(!response.body||typeof response.body.getReader!=="function")fail("BODY_UNAVAILABLE");
  const reader=response.body.getReader(),parts=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_RESPONSE_BYTES)fail("RESPONSE_TOO_LARGE");parts.push(Buffer.from(value));}
    try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(parts)));}catch{fail("RESPONSE_INVALID");}
  }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
}
async function readPublicGitHubSource(input,{fetchImpl=globalThis.fetch}={}){
  const args=validate(input);if(typeof fetchImpl!=="function")fail("FETCH_UNAVAILABLE");
  const root="https://api.github.com/repos/"+args.repository.split("/").map(encodeURIComponent).join("/");
  const signal=AbortSignal.timeout(15000);
  async function get(url){return boundedJson(await fetchImpl(url,{method:"GET",redirect:"error",credentials:"omit",headers:{"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},signal}));}
  // The public endpoint must positively identify the repository as public.
  const meta=await get(root);if(meta?.private!==false||meta?.visibility!=="public"||String(meta.full_name).toLowerCase()!==args.repository.toLowerCase())fail("REPOSITORY_NOT_PUBLIC");
  const commit=await get(root+"/commits/"+encodeURIComponent(args.ref));
  const revision=commit?.sha;if(!shaPattern.test(revision||"")||(shaPattern.test(args.ref)&&revision!==args.ref))fail("REVISION_INVALID");
  const encodedPath=args.path.split("/").map(encodeURIComponent).join("/");
  const file=await get(root+"/contents/"+encodedPath+"?ref="+revision);
  if(file?.type!=="file"||file.path!==args.path||file.encoding!=="base64"||typeof file.content!=="string"||!Number.isSafeInteger(file.size)||file.size<0||file.size>MAX_BYTES||!shaPattern.test(file.sha||""))fail("FILE_INVALID");
  const encoded=file.content.replace(/\s/g,""),bytes=Buffer.from(encoded,"base64");
  if(bytes.length!==file.size||bytes.toString("base64")!==encoded||bytes.includes(0))fail("CONTENT_INVALID");
  const gitBlob=digest("sha1",Buffer.concat([Buffer.from("blob "+bytes.length+"\0"),bytes]));
  if(gitBlob!==file.sha)fail("BLOB_HASH_MISMATCH");
  let source;try{source=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{fail("CONTENT_INVALID");}
  let start=args.offset_chars;
  if(args.anchor!==null){
    // Exact whole line, never regex, never sent to the remote endpoint.
    // Ambiguous or missing anchors cannot manufacture a source result.
    const matches=[];let offset=0;
    for(const line of source.split("\n")){
      if(line.replace(/\r$/,"")===args.anchor)matches.push(offset);
      offset+=line.length+1;
    }
    if(matches.length!==1)fail(matches.length?"ANCHOR_AMBIGUOUS":"ANCHOR_NOT_FOUND");
    start=matches[0];
  }
  if(start>source.length)fail("RANGE_INVALID");
  const end=Math.min(source.length,start+args.max_chars),excerpt=source.slice(start,end);
  // Do not promote redacted text to verifiable original evidence.
  if(scrub(excerpt)!==excerpt)fail("CONTENT_REDACTED");
  return{source_ref:"https://github.com/"+args.repository+"/blob/"+revision+"/"+encodedPath,source_kind:"PUBLIC_REPOSITORY_SOURCE",retrieval_status:"VERIFIED_BLOB",version:args.ref,versions:[args.ref,revision],revision,blob_sha:gitBlob,content_sha256:digest("sha256",bytes),path:args.path,excerpt,offset_chars:start,...(args.anchor!==null?{matched_anchor:args.anchor}:{}),next_offset_chars:end<source.length?end:null,source_length_chars:source.length,retrieved_at:new Date().toISOString()};
}
module.exports={readPublicGitHubSource};
