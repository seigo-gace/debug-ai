"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto");
const {runStaticAnalysis}=require("../control/static-analysis-runtime.js");
const hash=b=>crypto.createHash("sha256").update(b).digest("hex");
test("OSV existing static.analysis exact lockfile owner contract, child-process fixture only",()=>{
  const top=fs.mkdtempSync(path.join(os.tmpdir(),"lord-osv-integration-"));
  const repo=path.join(top,"repo"),dbPath=path.join(top,"db"),scanner=path.join(top,"fake-scanner"),db=path.join(dbPath,"osv-scanner/npm/all.zip"),manifest=path.join(dbPath,"osv-offline-assets.json"),lock=path.join(repo,"package-lock.json");
  const oldScanner=process.env.DEBUG_AI_OSV_SCANNER,oldDb=process.env.DEBUG_AI_OSV_DB,oldSecret=process.env.SECRET_FIXTURE;
  try{
    fs.mkdirSync(repo);fs.mkdirSync(path.dirname(db),{recursive:true});
    fs.writeFileSync(db,"fixture DB only");
    const script=`#!${process.execPath}
const fs=require("node:fs"),path=require("node:path");
const args=process.argv.slice(2);
if(args.length!==7||JSON.stringify(args.slice(0,6))!==JSON.stringify(["scan","source","--offline","--format","json","-L"]))process.exit(91);
const file=args[6];if(path.basename(file)!=="package-lock.json"||path.dirname(file)!==process.cwd()||!process.env.OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY||process.env.SECRET_FIXTURE!==undefined)process.exit(92);
const v=JSON.parse(fs.readFileSync(file,"utf8")).fixture;
if(v==="invalid"){console.log("not-json");process.exit(0)}
if(v==="unavailable"){console.error("SECRET: fixture");process.exit(127)}
if(v==="findings"){console.log(JSON.stringify({results:[{source:{path:file,type:"lockfile"},packages:[{package:{ecosystem:"npm",name:"fixture",version:"1.0.0"},vulnerabilities:[{id:"OSV-TEST-FINDING"}]}]}]}));process.exit(1)}
console.log(JSON.stringify({results:[]}));`;
    fs.writeFileSync(scanner,script,{mode:0o500});
    const bind=file=>{const b=fs.readFileSync(file);return {bytes:b.length,sha256:hash(b)};};
    fs.writeFileSync(manifest,JSON.stringify({schema:"debugai.osv-offline-assets/v1",scanner:{version:"2.4.0",...bind(scanner)},database:{ecosystem:"npm",relative_path:"osv-scanner/npm/all.zip",generation:"1",...bind(db)}}));
    process.env.DEBUG_AI_OSV_SCANNER=scanner;process.env.DEBUG_AI_OSV_DB=dbPath;process.env.SECRET_FIXTURE="not-for-scanner";
    const scan=v=>{fs.writeFileSync(lock,JSON.stringify({fixture:v}));return runStaticAnalysis({repo,analyzer:"osv",paths:["package-lock.json"],language:"npm",timeoutMs:3000});};
    const clean=scan("clean"),found=scan("findings");
    assert.equal(clean.status,"PASS");assert.equal(found.status,"FINDINGS");assert.equal(found.exit_code,1);assert.equal(clean.read_only,true);assert.equal(clean.mutation_detected,false);
    const report=JSON.parse(found.stdout);assert.equal(report.finding_count,1);assert.match(report.raw_result_sha256,/^[a-f0-9]{64}$/);assert.equal(report.whole_repository_clean_claim,false);assert.equal(report.findings[0].id,"OSV-TEST-FINDING");
    assert.equal(found.source_refs[0].sha256,found.source_post_refs[0].sha256);
    assert.throws(()=>scan("invalid"),/OSV_INVALID_JSON/);
    assert.throws(()=>scan("unavailable"),e=>/OSV_SCAN_FAILED/.test(e.message)&&!e.message.includes("SECRET"));
    fs.writeFileSync(db,"changed DB");assert.throws(()=>scan("clean"),/OSV_ASSET_BINDING_INVALID|OSV_ASSET_HASH_MISMATCH/);
    fs.rmSync(manifest);assert.throws(()=>scan("clean"));
  }finally{
    if(oldScanner===undefined)delete process.env.DEBUG_AI_OSV_SCANNER;else process.env.DEBUG_AI_OSV_SCANNER=oldScanner;
    if(oldDb===undefined)delete process.env.DEBUG_AI_OSV_DB;else process.env.DEBUG_AI_OSV_DB=oldDb;
    if(oldSecret===undefined)delete process.env.SECRET_FIXTURE;else process.env.SECRET_FIXTURE=oldSecret;
    fs.rmSync(top,{recursive:true,force:true});
  }
});
