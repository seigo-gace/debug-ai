"use strict";
const {createHash}=require("node:crypto");
const {scrub}=require("../runtime-evidence.js");
// GitHub Contents supports files up to 1 MiB as Base64. Bound the original
// bytes and encoded transport separately; the model still sees one short page.
const MAX_BYTES=512*1024, MAX_RESPONSE_BYTES=800*1024, MAX_CHARS=2400;
const shaPattern=/^[a-f0-9]{40}$/;
function fail(code){throw new Error("PUBLIC_GITHUB_"+code);}
function splitsCodePoint(text,offset){
  if(offset<=0||offset>=text.length)return false;
  const before=text.charCodeAt(offset-1),after=text.charCodeAt(offset);
  return before>=0xd800&&before<=0xdbff&&after>=0xdc00&&after<=0xdfff;
}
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
function publicSourceRef(args,revision){
  return "https://github.com/"+args.repository+"/blob/"+revision+"/"+args.path.split("/").map(encodeURIComponent).join("/");
}
// Exact same observed edition and immutable locator. This is a comparison,
// not a source admission: callers must resolve the prior from their registry.
function matchesPublicGitHubSource(args,source){
  return Boolean(source?.retrieval_status==="VERIFIED_BLOB"&&typeof args?.repository==="string"&&
    typeof args?.path==="string"&&typeof args?.ref==="string"&&shaPattern.test(source.revision||"")&&
    source.path===args.path&&source.version===args.ref&&source.source_ref===publicSourceRef(args,source.revision));
}
async function readPublicGitHubSource(input,{fetchImpl=globalThis.fetch,versionBinding=null}={}){
  const args=validate(input);if(typeof fetchImpl!=="function")fail("FETCH_UNAVAILABLE");
  const prior=versionBinding?.source;
  if(versionBinding!==null&&(!matchesPublicGitHubSource(args,prior)||
      !shaPattern.test(prior.blob_sha||"")||!/^[a-f0-9]{64}$/.test(prior.content_sha256||"")||
      !Number.isSafeInteger(prior.source_length_chars)||prior.source_length_chars<0||
      !/^TRE_[a-f0-9]{24}$/.test(versionBinding.evidenceId||"")||
      !/^[a-f0-9]{64}$/.test(versionBinding.resultSha256||"")))fail("CONTINUATION_BINDING_INVALID");
  const root="https://api.github.com/repos/"+args.repository.split("/").map(encodeURIComponent).join("/");
  const signal=AbortSignal.timeout(15000);
  async function get(url){return boundedJson(await fetchImpl(url,{method:"GET",redirect:"error",credentials:"omit",headers:{"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},signal}));}
  // The public endpoint must positively identify the repository as public.
  const meta=await get(root);if(meta?.private!==false||meta?.visibility!=="public"||String(meta.full_name).toLowerCase()!==args.repository.toLowerCase())fail("REPOSITORY_NOT_PUBLIC");
  // A continuation re-reads the previous verified immutable revision, not
  // the release tag which may have moved. Its edition is the originally
  // observed association, never a claim that the tag still points there.
  const lookupRef=prior?prior.revision:args.ref;
  const commit=await get(root+"/commits/"+encodeURIComponent(lookupRef));
  const revision=commit?.sha;if(!shaPattern.test(revision||"")||(shaPattern.test(lookupRef)&&revision!==lookupRef))fail(prior?"CONTINUATION_REVISION_MISMATCH":"REVISION_INVALID");
  const encodedPath=args.path.split("/").map(encodeURIComponent).join("/");
  const file=await get(root+"/contents/"+encodedPath+"?ref="+revision);
  if(file?.type!=="file"||file.path!==args.path||file.encoding!=="base64"||typeof file.content!=="string"||!Number.isSafeInteger(file.size)||file.size<0||file.size>MAX_BYTES||!shaPattern.test(file.sha||""))fail("FILE_INVALID");
  const encoded=file.content.replace(/\s/g,""),bytes=Buffer.from(encoded,"base64");
  if(bytes.length!==file.size||bytes.toString("base64")!==encoded||bytes.includes(0))fail("CONTENT_INVALID");
  const gitBlob=digest("sha1",Buffer.concat([Buffer.from("blob "+bytes.length+"\0"),bytes]));
  if(gitBlob!==file.sha)fail("BLOB_HASH_MISMATCH");
  // Preserve a source BOM as an original code point, just like local source.read.
  let source;try{source=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes);}catch{fail("CONTENT_INVALID");}
  const contentSha256=digest("sha256",bytes);
  if(prior&&(gitBlob!==prior.blob_sha||contentSha256!==prior.content_sha256||source.length!==prior.source_length_chars))fail("CONTINUATION_CONTENT_MISMATCH");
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
  if(start>source.length||splitsCodePoint(source,start))fail("RANGE_INVALID");
  // Offsets remain UTF16 code units; a page may shrink by one unit,
  // never expand its caller's bound or emit an unpaired surrogate.
  let end=Math.min(source.length,start+args.max_chars);
  if(splitsCodePoint(source,end))end--;
  if(end===start&&start<source.length)fail("PAGE_TOO_SMALL");
  const excerpt=source.slice(start,end);
  // Do not promote redacted text to verifiable original evidence.
  if(scrub(excerpt)!==excerpt)fail("CONTENT_REDACTED");
  return{source_ref:publicSourceRef(args,revision),source_kind:"PUBLIC_REPOSITORY_SOURCE",retrieval_status:"VERIFIED_BLOB",version:args.ref,versions:[args.ref,revision],revision,blob_sha:gitBlob,content_sha256:contentSha256,path:args.path,excerpt,offset_chars:start,...(args.anchor!==null?{matched_anchor:args.anchor}:{}),next_offset_chars:end<source.length?end:null,source_length_chars:source.length,retrieved_at:new Date().toISOString(),...(prior?{prior_evidence_id:versionBinding.evidenceId,prior_result_sha256:versionBinding.resultSha256,version_binding:"PRIOR_REGISTERED_ORIGINAL"}:{})};
}
module.exports={readPublicGitHubSource,matchesPublicGitHubSource};
