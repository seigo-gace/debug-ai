"use strict";
// Reuse the saved E03 candidate and independent receipts; no patch application,
// test replay or new candidate generation. Expected trace values are not
// supplied to the model. This is a measurement, not formal role acceptance.
const fs=require("node:fs"),crypto=require("node:crypto"),assert=require("node:assert/strict"),path=require("node:path");
const digest=s=>crypto.createHash("sha256").update(s).digest("hex");
async function main(){
 const [old,runDir,sourceHead,priorPath]=process.argv.slice(2);
 assert.ok(old&&runDir&&/^[a-f0-9]{40}$/.test(sourceHead||""));
 const raw=fs.readFileSync(path.join(old,"result.json"));
 assert.equal(digest(raw),"0ac2d829ca3c74939e1623fc52e3cf35dd22a2c6a9435912d8be6e953a91d423");
 const j=JSON.parse(raw);assert.equal(j.case_id,"E03");assert.equal(j.receipt.run_id,"run_mxeht22z_1319cdcffe");assert.ok(Object.values(j.checks).every(Boolean));
 const g=j.receipt.run_status.development_graph,verify=g.graph_results.find(x=>x.task_id==="verify").result.verification;
 assert.equal(g.candidate.candidate_hash,"728b0f075ee601bc2e2aac4fad017b89b541b65e8def22c12e7ca9b0757510d9");assert.equal(g.candidate.patch_applied,false);
 const c=require("./real-debug-suite.cjs").select("L4-04"),op=j.operations[0];
 assert.equal(j.operations.length,1);assert.equal(op.path,"src/core.cjs");assert.equal(digest(c.files[op.path]),op.expected_sha256);
 const files={...c.files,[op.path]:op.content_utf8};
 const req=JSON.parse(JSON.parse(fs.readFileSync(path.join(old,"request.json"),"utf8")).request);assert.ok(req.task.includes(c.contract));
 const checks=[...verify.checks,...j.holdout.checks];assert.ok(checks.length&&checks.every(x=>x.executed===true&&x.status==="PASS"&&x.exit_code===0&&x.timed_out===false));
 const invariants={pass:j.checks.source_unchanged},gates=require("../orchestrator/verify-core.js").deterministicGateChecks(checks,invariants);
 const fixture={checks,invariants,gates,candidate:{contract:c.contract+" Independently trace the actual candidate for four inputs: A retries=2, first call throws x then returns 7; B retries=0, first call throws x; C retries=0, first call returns 9; D retries=2, each call throws a different error e1/e2/e3. In each case state the actual number of invocations and return value or thrown error. Label static deductions INFERENCE, observed test receipts FACT. Distinguish maximum allowed calls from actual calls. Do not invent test executions.",files:Object.entries(files).map(([p,source])=>({path:p,source,sha256:digest(source)}))}};
 const b=require("../server/control/local-reviewer-benchmark.js");
 let measurement;
 if(priorPath){
  const priorBytes=fs.readFileSync(priorPath);
  assert.equal(digest(priorBytes),"3cf71483d4a14780b9585800796deb6133af9b25d079e587f5d145732ad4deff");
  const prior=JSON.parse(priorBytes);
  assert.equal(prior.existing_run,j.receipt.run_id);assert.equal(prior.existing_candidate,g.candidate.candidate_id);assert.equal(prior.existing_candidate_hash,g.candidate.candidate_hash);
  const oldIds=b.verificationRecords(fixture).map(r=>r.evidence_id);
  assert.deepEqual(prior.measurement.contract.evidence_ids,oldIds);
  const oldFacts=prior.measurement.validated_output.claims.filter(c=>c.type==="FACT");
  assert.equal(oldFacts.length,5);assert.ok(oldFacts.every(c=>c.evidence_refs.every(id=>oldIds.includes(id))));
  fixture.candidate.candidate_id=g.candidate.candidate_id;fixture.candidate.candidate_hash=g.candidate.candidate_hash;
  const criteria=[
   {acceptance_id:"C",requirement:"C retries=0, first call returns 9",verification:"Trace actual calls and first return."},
   {acceptance_id:"D",requirement:"D retries=2, each call throws a different error e1/e2/e3",verification:"Trace every actual call and exact terminal throw."},
   {acceptance_id:"A",requirement:"A retries=2, first call throws x then returns 7",verification:"Trace actual calls; stop at first return and explain why later iteration is not reached."},
   {acceptance_id:"B",requirement:"B retries=0, first call throws x",verification:"Trace actual call and cite the actual terminal throw expression."}
  ];
  const results=[];
  const core=b.createPersonalReviewerBenchmarkAdapter();
  for(const criterion of criteria){
   const dir=path.join(runDir,"criterion-"+criterion.acceptance_id);fs.mkdirSync(dir,{recursive:true,mode:0o700});
   const one=await b.runLocalReviewerBenchmark({aiCore:core,fixture,runDir:dir,acceptanceCriterion:criterion});
   const item={criterion,measurement:one},saved=path.join(dir,"criterion-result.json");
   // Durable work-item recovery authenticates the exact same input and
   // returns a completed review without dispatch. Retain the original
   // measurement metadata and facts rather than regenerating or overwriting.
   if(fs.existsSync(saved)){
    const stat=fs.lstatSync(saved);assert.ok(stat.isFile()&&!stat.isSymbolicLink());
    const priorItem=JSON.parse(fs.readFileSync(saved,"utf8"));
    assert.deepEqual(priorItem.criterion,criterion);
    assert.equal(priorItem.measurement.role_work_item.run_id,one.role_work_item.run_id);
    assert.deepEqual(priorItem.measurement.contract.evidence_ids,one.contract.evidence_ids);
    assert.deepEqual(priorItem.measurement.validated_output,one.validated_output);
    assert.deepEqual(priorItem.measurement.acceptance_review,one.acceptance_review);
    results.push(priorItem);
   }else{
    fs.writeFileSync(saved,JSON.stringify(item)+"\n",{flag:"wx",mode:0o600});
    results.push(item);
   }
  }
  const claims=[...oldFacts,...results.flatMap(r=>r.measurement.validated_output.claims)];
  const ids=[...new Set([...oldIds,...results.flatMap(r=>r.measurement.contract.evidence_ids)])];
  const anchors=b.focusedAcceptanceRecords(fixture,criteria[0]).map(r=>r.evidence_id);
  const allPositive=results.every(r=>r.measurement.acceptance_review.complete===true);
  const combined={verdict:allPositive?"PASS":"INSUFFICIENT_EVIDENCE",decision:allPositive?"DONE":"INSUFFICIENT_EVIDENCE",claims};
  measurement={authority:"MEASUREMENT_ONLY",prior_measurement_sha256:digest(priorBytes),preserved_facts:oldFacts,prior_rejected_inferences:prior.measurement.validated_output.claims.filter(c=>c.type!=="FACT"),criteria:results,validated_output:combined,acceptance_review:require("../server/control/completion-gate.js").evaluateAcceptanceReview({requirements:criteria,review:combined,anchorIds:anchors,availableEvidenceIds:ids})};
 }else measurement=await b.runLocalReviewerBenchmark({aiCore:b.createPersonalReviewerBenchmarkAdapter(),fixture,runDir});
 const result={authority:"E03_EXISTING_RECEIPT_REVIEW_MEASUREMENT",source_head:sourceHead,existing_run:j.receipt.run_id,existing_candidate:g.candidate.candidate_id,existing_candidate_hash:g.candidate.candidate_hash,measurement};
 process.stdout.write(JSON.stringify(result)+"\n");
}
main().catch(error=>{
 // Safe diagnostic fields only, never raw upstream responses or prompts.
 const m=error?.meta??{};
 const diagnostic={error_code:String(error?.code||error?.message||"REVIEW_MEASUREMENT_FAILED").split(":")[0],
  completion_kind:typeof m.completion_kind==="string"?m.completion_kind:null,
  upstream_reported_code:typeof m.upstream_reported_code==="string"?m.upstream_reported_code:null,
  http_status:Number.isInteger(m.status)?m.status:null,
  dispatch_mode:m.dispatch_mode==="model_gates"?"model_gates":null,
  measured_completion_tokens:Number.isInteger(m.telemetry?.completion_tokens)?m.telemetry.completion_tokens:null,
  source_comparison_fields:Array.isArray(m.source_comparison_fields)?m.source_comparison_fields:null};
 process.stderr.write(JSON.stringify(diagnostic)+"\n");process.exitCode=1;
});
