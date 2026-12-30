"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../adapters/osv.js"),"utf8");
const target="/private-fixture/package-lock.json",command="/opt/debugai-tools/osv-scanner",dbPath="/opt/osv-db";
function fixture(response,{exists=true,real=target}={}){
  let calls=[];
  const module={exports:{}};
  const mockFs={existsSync:()=>exists,realpathSync:()=>real,lstatSync:()=>({isFile:()=>true})};
  const spawnSync=(...args)=>{calls.push(args);return response;};
  vm.runInNewContext(source,{module,require:name=>name==="node:fs"?mockFs:name==="node:child_process"?{spawnSync}:require(name),process:{env:{}},Buffer});
  return {adapter:module.exports.createOsvAdapter({command,dbPath,spawnSync}),calls};
}
const row={source:{type:"lockfile",path:target},packages:[{package:{ecosystem:"npm",name:"fixture",version:"1.0.0"},vulnerabilities:[{id:"OSV-TEST"}]}]};
const wire=(status,results)=>({status,signal:null,stdout:Buffer.from(JSON.stringify({results})),stderr:Buffer.from("secret_fixture_stderr")});
test("OSV scanner fixed CLI and env, clean exact lockfile",()=>{
  const f=fixture(wire(0,[]));const r=f.adapter.scanLockfile(target,{timeoutMs:1234});
  assert.equal(r.exit_code,0);assert.equal(r.vulnerable,false);assert.equal(r.raw_result_sha256,require("node:crypto").createHash("sha256").update(wire(0,[]).stdout).digest("hex"));assert.equal(f.calls.length,1);
  const [bin,args,opts]=f.calls[0];
  assert.equal(bin,command);assert.deepEqual(Array.from(args),["scan","source","--offline","--format","json","-L",target]);
  assert.equal(opts.cwd,path.dirname(target));assert.equal(opts.env.OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY,dbPath);assert.equal(opts.env.HOME,path.dirname(target));
  assert.equal(opts.env.HTTP_PROXY,undefined);assert.equal(opts.shell,false);assert.equal(opts.encoding,"buffer");assert.equal(opts.timeout,1234);assert.equal(opts.maxBuffer,16*1024*1024);
});
test("OSV findings explicit nonzero status, never clean or whole repository",()=>{
  const f=fixture(wire(1,[row]));const r=f.adapter.scanLockfile(target);assert.equal(r.exit_code,1);assert.equal(r.vulnerable,true);assert.equal(r.result.results[0].packages[0].vulnerabilities[0].id,"OSV-TEST");
});
test("OSV concrete npm version with omitted vulnerabilities is empty, mixed findings preserved",()=>{
  const pkg={package:{ecosystem:"npm",name:"clean",version:"1.0.0"}};
  const clean=fixture(wire(0,[{...row,packages:[pkg]}])).adapter.scanLockfile(target);
  assert.equal(clean.result.results[0].packages[0].vulnerabilities.length,0);
  const mixed=fixture(wire(1,[{...row,packages:[pkg,...row.packages]}])).adapter.scanLockfile(target);
  assert.equal(mixed.exit_code,1);assert.equal(mixed.result.results[0].packages[0].vulnerabilities.length,0);
});
test("OSV unknown errors fail closed without raw output",()=>{
  for(const [response,want] of [
    [{error:{code:"ENOENT",message:"secret"}},/OSV_SCANNER_UNAVAILABLE/],
    [{error:{code:"ETIMEDOUT",message:"secret"}},/OSV_SCAN_TIMEOUT/],
    [{error:{code:"ENOBUFS",message:"secret"}},/OSV_EXEC_FAILED/],
    [{status:null,signal:"SIGKILL"},/OSV_EXEC_FAILED/],
    [{status:127,stderr:"secret"},/OSV_SCAN_FAILED/],
    [{status:0,stdout:Buffer.from("not json"),stderr:"secret"},/OSV_INVALID_JSON/],
    [{status:0,stdout:Buffer.from("{}")},/OSV_INVALID_RESULT/],
    [{status:0,stdout:Buffer.concat([Buffer.from("{\"results\":[],\"extra\":\""),Buffer.from([0xff]),Buffer.from("\"}")])},/OSV_INVALID_JSON/],
    [{status:0,stdout:"{\"results\":[]}"},/OSV_INVALID_JSON/],
    [wire(1,[]),/OSV_RESULT_EXIT_MISMATCH/],
    [wire(0,[row]),/OSV_RESULT_EXIT_MISMATCH/],
    [wire(0,[{...row,packages:[{package:{ecosystem:"npm",name:"x",version:"1"},vulnerabilities:null}]}]),/OSV_INVALID_RESULT/],
    [wire(0,[{...row,packages:[{package:{ecosystem:"npm",name:"x",version:"",commit:"abcdef"}}]}]),/OSV_INVALID_RESULT/],
    [wire(1,[{...row,source:{type:"lockfile",path:"/other/package-lock.json"}}]),/OSV_INVALID_RESULT/],
    [wire(1,[{...row,packages:[{package:{ecosystem:"PyPI",name:"x",version:"1"},vulnerabilities:[{id:"X"}]}]}]),/OSV_INVALID_RESULT/],
  ]){
    const f=fixture(response);assert.throws(()=>f.adapter.scanLockfile(target),e=>want.test(e.message)&&!e.message.includes("secret"));
  }
});
test("OSV invalid lockfile path/time before child process",()=>{
  for(const [f,p,timeout] of [[fixture(wire(0,[]),{exists:false}),target,120],[fixture(wire(0,[]),{real:"/symlink"}),target,120],[fixture(wire(0,[])),"/private-fixture/.env",120],[fixture(wire(0,[])),target,120001]]){
    assert.throws(()=>f.adapter.scanLockfile(p,{timeoutMs:timeout}));assert.equal(f.calls.length,0);
  }
});
