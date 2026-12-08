"use strict";
// Reuse the saved E03 candidate and independent receipts; no patch application,
// test replay or new candidate generation. Expected trace values are not
// supplied to the model. This is a measurement, not formal role acceptance.
const fs=require("node:fs"),crypto=require("node:crypto"),assert=require("node:assert/strict"),path=require("node:path");
const digest=s=>crypto.createHash("sha256").update(s).digest("hex");
async function main(){
 const [old,runDir,sourceHead]=process.argv.slice(2);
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
 const measurement=await b.runLocalReviewerBenchmark({aiCore:b.createPersonalReviewerBenchmarkAdapter(),fixture,runDir});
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
  measured_completion_tokens:Number.isInteger(m.telemetry?.completion_tokens)?m.telemetry.completion_tokens:null};
 process.stderr.write(JSON.stringify(diagnostic)+"\n");process.exitCode=1;
});
