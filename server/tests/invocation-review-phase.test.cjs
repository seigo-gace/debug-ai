const test=require("node:test"),assert=require("node:assert/strict");
const {compileInvocation}=require("../control/invocation-compiler.js");
test("isolated candidate reviewer does not receive pre-candidate-only contract",()=>{
 const p=compileInvocation("local_reviewer",{extraSystem:"REVIEW_PHASE=ISOLATED_CANDIDATE\nReview the verified candidate."}).system;
 assert.match(p,/REVIEW_SCOPE=ISOLATED_CANDIDATE/);assert.doesNotMatch(p,/REVIEW_SCOPE=HYPOTHESIS_ONLY/);
 assert.match(p,/not application or completed repair/);assert.match(p,/actual executed checks/);
});
test("fixed output protocol precedes dynamic skills and task policy",()=>{
 const a=compileInvocation("diagnoser",{task:"source error",extraSystem:"task A"}).system;
 const b=compileInvocation("diagnoser",{task:"evidence gap",extraSystem:"task B"}).system;
 const prefix=s=>s.split("SKILL_SELECTION=")[0];
 assert.equal(prefix(a),prefix(b));assert.match(prefix(a),/OUTPUT_FIELDS=/);
});
 test("candidate review skills do not demand post-application completion evidence",()=>{
 const selectedSkillIds=["fresh-context-review","claim-evidence-review","overclaim-false-completion-review","regression-review"];
 for(const outputEnvelope of [null,"ROLE_WORK_ITEM_V1"]){
 const p=compileInvocation("local_reviewer",{extraSystem:"REVIEW_PHASE=ISOLATED_CANDIDATE\nReview the candidate.",selectedSkillIds,outputEnvelope}).system;
 assert.match(p,/PASS concerns candidate qualification only/);
 assert.match(p,/later application and final regression gates remain separate/i);
 assert.doesNotMatch(p,/Reject completion when an executed regression|Return completion support only when required executed checks/);
 }
});
