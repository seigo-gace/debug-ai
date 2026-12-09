const test=require('node:test');
const assert=require('node:assert/strict');
const {createWorkflow}=require('../workflow.js');

function fakeAi(calls=[]){
  return {
    call:async(role,payload)=>{
      calls.push({role,payload});
      return {
        content:JSON.stringify(
          role==='diagnoser'
            ? {diagnoses:[{id:'D001',hypothesis:'Dockerfile omits scripts directory',testable:true,status:'supported'}],evidence_gap:true}
            : role==='researcher'
              ? {evidence_ids:['L001'],conclusion:'local source evidence supports the mismatch'}
              : {authority:'HINT_ONLY'}
        )
      };
    }
  };
}

test('analysis continues with explicit evidence gap when Astera evidence is non-final',async()=>{
  const err=Object.assign(new Error('Evidence Search status REJECTED_INITIAL_QUALITY'),{
    code:'EVIDENCE_SEARCH_NOT_FINAL',
    meta:{status:'REJECTED_INITIAL_QUALITY'}
  });
  const evidenceSearch={search:async()=>{throw err;}};
  const w=createWorkflow({aiCore:fakeAi(),evidenceSearch});
  const out=await w.runAnalysis({failure:{message:'ENOENT missing config'}});
  assert.equal(out.evidence_gap,true);
  assert.equal(out.evidence_status,'REJECTED_INITIAL_QUALITY');
  assert.deepEqual(out.official_evidence,[]);
  assert.equal(out.scouts.length,2);
  assert.ok(out.research);
  assert.ok(out.diagnosis);
});

test('local evidence is runtime-registered for Diagnoser while external hypothesis review preserves sanitized public shape',async()=>{
  const err=Object.assign(new Error('Evidence Search status REJECTED_INITIAL_QUALITY'),{
    code:'EVIDENCE_SEARCH_NOT_FINAL',
    meta:{status:'REJECTED_INITIAL_QUALITY'}
  });
  const calls=[];
  let externalPayload;
  const evidenceSearch={search:async()=>{throw err;}};
  const externalReview={hypothesis:async payload=>{externalPayload=payload;return {provider:'test',json:{verdict:'PASS'}};}};
  const localEvidence=[{id:'L001',kind:'source',observation:'Dockerfile copies src but does not copy scripts.'}];
  const w=createWorkflow({aiCore:fakeAi(calls),evidenceSearch,externalReview});
  const out=await w.runAnalysis({failure:{message:'topics:provision unavailable'},localEvidence});
  const diagnoserCall=calls.find(x=>x.role==='diagnoser');
  const diagnoserInput=JSON.parse(diagnoserCall.payload.user);
  assert.equal(diagnoserInput.localEvidence.length,1);
  assert.match(diagnoserInput.localEvidence[0].evidence_id,/^EVI_[a-f0-9]{24}$/);
  assert.equal(diagnoserInput.localEvidence[0].source_type,'LOCAL_RUNTIME');
  assert.equal(diagnoserInput.localEvidence[0].source_ref,'L001');
  assert.deepEqual(diagnoserInput.localEvidence[0].payload,localEvidence[0]);
  assert.equal(diagnoserInput.evidence_gap_scope,'official_evidence_search');
  assert.equal(externalPayload.hypothesis.statement,'Dockerfile omits scripts directory');
  assert.equal(externalPayload.hypothesis.local_evidence_count,1);
  assert.deepEqual(externalPayload.hypothesis.local_evidence,[{id:'L001',kind:'source',observation:'Dockerfile copies src but does not copy scripts.'}]);
  assert.equal(externalPayload.hypothesis.evidence_gap,true);
  assert.equal(externalPayload.hypothesis.evidence_gap_scope,'official_evidence_search');
  assert.equal(out.state,'HYPOTHESIS_APPROVED');
});

test('analysis still hard-fails on Evidence Search auth/schema/runtime errors',async()=>{
  const err=Object.assign(new Error('Evidence Search HTTP 401'),{code:'EVIDENCE_SEARCH_HTTP'});
  const evidenceSearch={search:async()=>{throw err;}};
  const w=createWorkflow({aiCore:fakeAi(),evidenceSearch});
  await assert.rejects(
    ()=>w.runAnalysis({failure:{message:'ENOENT missing config'}}),
    /Evidence Search HTTP 401/
  );
});

 test('structured authority acquisition preserves paid and quality gates and reports non-final quality without admitting rejected candidates',async()=>{
 const {createEvidenceSearchAdapter}=require('../adapters/evidence-search.js');
 const conditions=[{class:'CORE',field:'text',operator:'CONTAINS',expected_value:'--test-name-pattern'}];
 const preplanned_queries=[{query_id:'q1',claim_id:'c1',role:'OFFICIAL',text:'official test runner option'},{query_id:'q2',claim_id:'c1',role:'COUNTER',text:'test runner option limitations'}];
 let request;
 const adapter=createEvidenceSearchAdapter({baseUrl:'https://example.invalid',internalCredential:'x'.repeat(32),fetchImpl:async(url,opts)=>{request=JSON.parse(opts.body);return {ok:true,text:async()=>JSON.stringify({schema_version:'astera.evidence-search.result.v1',status:'REJECTED',ai_used:false,payment_executed:false,evidence:[{title:'rejected',url:'https://example.invalid'}],quality:{final:{status:'REJECTED_INITIAL_QUALITY',score_bp:6475,blocking_reasons:['NO_EVIDENCE_CANDIDATE'],gates:{initial_minimum_bp:8000,final_minimum_bp:9500},criterion_scores:{accuracy:750,unknown:'untrusted'}}},result_hash:'a'.repeat(64)})}}});
 await assert.rejects(()=>adapter.search({query:'test runner',topics:['original requirement'],conditions,preplanned_queries}),error=>{assert.equal(error.code,'EVIDENCE_SEARCH_NOT_FINAL');assert.equal(error.meta.quality_diagnostic.score_bp,6475);assert.deepEqual(error.meta.quality_diagnostic.blocking_reasons,['NO_EVIDENCE_CANDIDATE']);assert.equal(error.meta.quality_diagnostic.initial_minimum_bp,8000);assert.deepEqual(error.meta.quality_diagnostic.criterion_scores,{accuracy:750});return true});
 assert.deepEqual(request.conditions,conditions);assert.deepEqual(request.preplanned_queries,preplanned_queries);assert.deepEqual(request.paid_search,{enabled:false});assert.equal(request.context,'original requirement');
 });

test("Evidence Search locally rejects a missing counter query without dispatch or silent plan change",async()=>{
 const {createEvidenceSearchAdapter,acquisitionErrorDiagnostic}=require("../adapters/evidence-search.js");
 let dispatched=0;const adapter=createEvidenceSearchAdapter({baseUrl:"https://example.invalid",internalCredential:"x".repeat(32),fetchImpl:async()=>{dispatched++;throw Error("unexpected dispatch");}});
 await assert.rejects(()=>adapter.search({query:"official version",preplanned_queries:[{claim_id:"c1",role:"OFFICIAL",text:"official version"}]}),e=>{assert.deepEqual(acquisitionErrorDiagnostic(e),{upstream_code:"COUNTER_ROLE_REQUIRED_BY_DESIGN"});return true;});
 await assert.rejects(()=>adapter.search({query:"official version",conditions:[{class:"OPTIONAL",field:"text",operator:"CONTAINS",expected_value:"version"}]}),/CORE condition required/);
 assert.equal(dispatched,0);
});
test("Evidence Search HTTP failure retains status, safe upstream code and request identity without raw body",async()=>{
 const {createEvidenceSearchAdapter,acquisitionErrorDiagnostic}=require("../adapters/evidence-search.js");
 let request;const adapter=createEvidenceSearchAdapter({baseUrl:"https://example.invalid",internalCredential:"x".repeat(32),fetchImpl:async(_,opts)=>{request=JSON.parse(opts.body);return {ok:false,status:400,text:async()=>JSON.stringify({code:"COUNTER_ROLE_REQUIRED_BY_DESIGN",message:"PRIVATE_RAW_RESPONSE"})};}});
 await assert.rejects(()=>adapter.search({query:"official version"}),e=>{const diagnostic=acquisitionErrorDiagnostic(e);assert.deepEqual(diagnostic,{http_status:400,upstream_code:"COUNTER_ROLE_REQUIRED_BY_DESIGN",request_id:request.request_id});assert.doesNotMatch(JSON.stringify(diagnostic),/PRIVATE_RAW_RESPONSE/);return true;});
});
