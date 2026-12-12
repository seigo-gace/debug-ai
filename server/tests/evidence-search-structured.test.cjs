const test=require("node:test");
const assert=require("node:assert/strict");
const {
  createEvidenceSearchAdapter,
  buildStructuredEvidenceQuery,
  searchDiagnostic,
  classifyDiagnosticKind,
  qualityDiagnostic
}=require("../adapters/evidence-search.js");

const R4_REQUEST="Research the official Node.js v24.20.0 test runner and CLI documentation. Establish whether selective execution by test name is supported natively, its actual matching and nested-test behavior, whether this avoids adding a new test framework for our targeted regression use, and the relevant version and license evidence. Cite retrieved primary-source URLs … No changes or tests.";

test("buildStructuredEvidenceQuery is deterministic for the English Node.js R4 request",()=>{
  const a=buildStructuredEvidenceQuery({rawRequest:R4_REQUEST});
  const b=buildStructuredEvidenceQuery({rawRequest:R4_REQUEST});
  assert.deepEqual(a,b);
  assert.equal(a.query,"Research the official Node.js v24.20.0 test runner and CLI documentation.");
  assert.ok(a.query.length<=200);
  assert.deepEqual(a.topics,[R4_REQUEST]);
  assert.equal(a.conditions,undefined);
  assert.equal(a.identifiers,undefined);
});

test("buildStructuredEvidenceQuery keeps Japanese text verbatim",()=>{
  const jp="Node.js v24.20.0 の公式 test runner で --test-name-pattern によりテスト名指定ができるか調査してください。";
  const out=buildStructuredEvidenceQuery({rawRequest:jp});
  assert.match(out.query,/Node\.js v24\.20\.0 の公式 test runner/);
  assert.deepEqual(out.topics,[jp]);
  assert.deepEqual(out.aliases,["--test-name-pattern"]);
  assert.ok(out.identifiers.includes("--test-name-pattern"));
  assert.deepEqual(out.conditions,[
    {class:"CORE",field:"text",operator:"CONTAINS",expected_value:"--test-name-pattern"},
    {class:"REQUIRED_CONTEXT",field:"version",operator:"EQ",expected_value:"v24.20.0"}
  ]);
});

test("buildStructuredEvidenceQuery omits version-only conditions without literal CORE tokens",()=>{
  const out=buildStructuredEvidenceQuery({rawRequest:"Check Node.js v22.11.0 release notes only."});
  assert.equal(out.conditions,undefined);
  assert.equal(out.identifiers,undefined);
});

test("identifiers come only from literal CLI tokens and verified source identities",()=>{
  const raw="Use node:test with --test-name-pattern for nested tests.";
  const verified=[{
    repository:"nodejs/node",
    version:"v24.20.0",
    revision:"71b8b174857e25106d39b61a9e6f30d927da8b01",
    path:"doc/api/cli.md",
    source_ref:"https://github.com/nodejs/node/blob/71b8b174857e25106d39b61a9e6f30d927da8b01/doc/api/cli.md"
  }];
  const out=buildStructuredEvidenceQuery({rawRequest:raw,verifiedSources:verified});
  assert.ok(out.identifiers.includes("--test-name-pattern"));
  assert.ok(out.identifiers.includes("nodejs/node@v24.20.0"));
  assert.ok(out.identifiers.includes("71b8b174857e25106d39b61a9e6f30d927da8b01"));
  assert.ok(out.identifiers.includes("doc/api/cli.md"));
  assert.ok(out.identifiers.includes(verified[0].source_ref));
  assert.equal(out.identifiers.includes("invented.example.invalid"),false);
});

test("searchDiagnostic drops unknown fields and never shapes evidence",()=>{
  const diag=searchDiagnostic({
    query_plan_hash:"b".repeat(64),
    coverage:{matched_queries:3,evidence_id:"must-drop",excerpt:"secret body"},
    query_execution:{
      initial:[{
        query_id:"q1",
        role:"OFFICIAL",
        status:"NOT_FOUND",
        provider_records:[{provider_id:"official-docs",status:"NOT_FOUND",candidate_count:0,raw_page:"DROP"}]
      }]
    },
    provider_execution:[{provider_id:"general-web",status:"RETRIEVAL_FAILED",error_code:"HTTP_403"}],
    evidence:[{title:"x"}]
  });
  assert.equal(diag.query_plan_hash,"b".repeat(64));
  assert.deepEqual(diag.coverage,{matched_queries:3});
  assert.equal(diag.coverage.evidence_id,undefined);
  assert.equal(JSON.stringify(diag).includes("secret body"),false);
  assert.equal(JSON.stringify(diag).includes("evidence_id"),false);
  assert.deepEqual(diag.provider_execution[0],{provider_id:"general-web",status:"RETRIEVAL_FAILED",error_code:"HTTP_403"});
});

test("classifyDiagnosticKind covers NOT_SEARCHED, SEARCHED_NOT_FOUND, RETRIEVAL_FAILED, and QUALITY_REJECTED",()=>{
  assert.equal(classifyDiagnosticKind({search_diagnostic:null}),"NOT_SEARCHED");
  assert.equal(classifyDiagnosticKind({search_diagnostic:{provider_execution:[{provider_id:"p",status:"SKIPPED"}]}}),"NOT_SEARCHED");
  assert.equal(classifyDiagnosticKind({search_diagnostic:{query_execution:{initial:[{status:"NOT_FOUND",provider_records:[{provider_id:"p",status:"NOT_FOUND"}]}]}}}),"SEARCHED_NOT_FOUND");
  assert.equal(classifyDiagnosticKind({search_diagnostic:{provider_execution:[{provider_id:"p",status:"RETRIEVAL_FAILED"}]}}),"RETRIEVAL_FAILED");
  assert.equal(classifyDiagnosticKind({
    search_diagnostic:{query_execution:{initial:[{status:"FOUND",provider_records:[{provider_id:"p",status:"FOUND"}]}]}},
    quality_diagnostic:{status:"REJECTED_BLOCKING"}
  }),"QUALITY_REJECTED");
});

test("non-FINAL_VALID meta carries search_diagnostic and diagnostic_kind",async()=>{
  const adapter=createEvidenceSearchAdapter({
    baseUrl:"https://example.invalid",
    internalCredential:"x".repeat(32),
    fetchImpl:async()=>({ok:true,text:async()=>JSON.stringify({
      schema_version:"astera.evidence-search.result.v1",
      status:"REJECTED_BLOCKING",
      ai_used:false,
      payment_executed:false,
      result_hash:"c".repeat(64),
      query_plan_hash:"d".repeat(64),
      coverage:{candidate_count:0},
      query_execution:{initial:[{query_id:"q1",role:"OFFICIAL",status:"NOT_FOUND",provider_records:[{provider_id:"official",status:"NOT_FOUND"}]}]},
      quality:{final:{status:"REJECTED_BLOCKING",score_bp:1750,gates:{initial_minimum_bp:8000,final_minimum_bp:9500},criterion_scores:{accuracy:750,conflict_coverage:1000},blocking_reasons:["NO_EVIDENCE_CANDIDATE"]}}
    })})
  });
  await assert.rejects(()=>adapter.search({query:"node test runner"}),err=>{
    assert.equal(err.code,"EVIDENCE_SEARCH_NOT_FINAL");
    assert.equal(err.meta.diagnostic_kind,"SEARCHED_NOT_FOUND");
    assert.equal(err.meta.search_diagnostic.query_plan_hash,"d".repeat(64));
    assert.equal(err.meta.quality_diagnostic.blocking_reasons[0],"NO_EVIDENCE_CANDIDATE");
    return true;
  });
});

test("FINAL_VALID and policy gates remain unchanged",async()=>{
  const credential="0123456789abcdef0123456789abcdef";
  let body;
  const adapter=createEvidenceSearchAdapter({
    baseUrl:"http://127.0.0.1:7376",
    internalCredential:credential,
    fetchImpl:async(_,opts)=>{
      body=JSON.parse(opts.body);
      return {ok:true,text:async()=>JSON.stringify({
        schema_version:"astera.evidence-search.result.v1",
        status:"FINAL_VALID",
        ai_used:false,
        payment_executed:false,
        evidence:[{title:"Spec",canonical_locator:{url:"https://example.test/spec"},source_role:"OFFICIAL",excerpt:"x"}]
      })};
    }
  });
  const out=await adapter.search({
    query:"node fs",
    topics:["runtime"],
    identifiers:["nodejs/node@v24.20.0"],
    aliases:["--test-name-pattern"]
  });
  assert.equal(out.length,1);
  assert.deepEqual(body.identifiers,["nodejs/node@v24.20.0"]);
  assert.deepEqual(body.aliases,["--test-name-pattern"]);
  assert.deepEqual(body.paid_search,{enabled:false});
  await assert.rejects(()=>createEvidenceSearchAdapter({
    baseUrl:"http://127.0.0.1:7376",
    internalCredential:credential,
    fetchImpl:async()=>({ok:true,text:async()=>JSON.stringify({schema_version:"astera.evidence-search.result.v1",status:"FINAL_VALID",ai_used:true,payment_executed:false,evidence:[]})})
  }).search({query:"x"}),/non-AI\/free-only/);
});

test("identifiers and aliases are shape-validated before dispatch",async()=>{
  const adapter=createEvidenceSearchAdapter({
    baseUrl:"https://example.invalid",
    internalCredential:"x".repeat(32),
    fetchImpl:async()=>{throw new Error("must not dispatch");}
  });
  await assert.rejects(()=>adapter.search({query:"x",identifiers:{repository:"nodejs/node"}}),/identifiers must be an array/);
  await assert.rejects(()=>adapter.search({query:"x",aliases:[" "]}),/aliases element out of bounds/);
});
test("structured query extraction is ecosystem-neutral",()=>{
  const {buildStructuredEvidenceQuery:build}=require("../adapters/evidence-search.js");
  const py=build({rawRequest:"Python 3.12.1 の `asyncio.TaskGroup` と --strict オプションの公式資料を確認する。"});
  assert.deepEqual(py.aliases,["--strict","asyncio.TaskGroup"]);
  assert.deepEqual(py.conditions.find(c=>c.field==="version").expected_value,"3.12.1");
  const deno=build({rawRequest:"Compare Deno std:path and npm:lodash behaviour. See https://deno.land/std/path."});
  assert.deepEqual(deno.aliases,["std:path","npm:lodash"]);
  assert.equal(deno.conditions,undefined);
  const plain=build({rawRequest:"How does the router handle trailing slashes?"});
  assert.equal(plain.aliases,undefined);assert.equal(plain.identifiers,undefined);
});
