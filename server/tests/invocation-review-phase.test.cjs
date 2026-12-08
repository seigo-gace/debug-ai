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
 test("hypothesis review explicitly checks the original contract and genuinely disconfirming observation",()=>{
 const p=compileInvocation("local_reviewer",{extraSystem:"REVIEW_PHASE=HYPOTHESIS\nReview the observed diagnosis."}).system;
 assert.match(p,/original behavior and preserved contracts before PASS/);
 assert.match(p,/a successful proposed fix alone is not a falsifier/);
 assert.match(p,/use INSUFFICIENT_EVIDENCE and give concrete feedback/);
 const f=compileInvocation("local_reviewer",{extraSystem:"REVIEW_PHASE=ISOLATED_CANDIDATE\nReview candidate."}).system;
 assert.doesNotMatch(f,/a successful proposed fix alone is not a falsifier/);
});

test("candidate review requires a concrete control-flow trace for positive and negative behavioral claims",()=>{
 const p=compileInvocation("local_reviewer",{extraSystem:"REVIEW_PHASE=ISOLATED_CANDIDATE\nReview the verified candidate."}).system;
 assert.match(p,/including a positive verdict/);assert.match(p,/first return or throw/);assert.match(p,/maximum permitted iterations or calls from those actually reached/);assert.match(p,/unproved paths UNKNOWN/);
});
