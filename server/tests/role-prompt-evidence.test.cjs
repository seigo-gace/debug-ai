"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {projectRolePrompt}=require("../control/role-prompt-evidence.js");
const views=[{evidence_id:"EVI_1",payload:{source:"a".repeat(3000),kind:"initial_source"}},{evidence_id:"EVI_2",payload:{stderr:"AssertionError "+ "b".repeat(1500),expected:1,actual:2}}];
const make=(task,structuredTask=true,criteria=null)=>projectRolePrompt({task:JSON.stringify(task),step:2,previousProgress:{remaining_work:["verify"],evidence_refs:["EVI_2"]},evidence:["EVI_1","EVI_2"],views,structuredTask,criteria});
test("horizontal scout prompt preserves every byte of evidence while removing repeated arrays and JSON string escaping",()=>{
 const task={task:"investigate",evidence:views,initial_scope:{coverage:"PARTIAL"},failure:{message:"bad"}};
 const p=make(task);assert.deepEqual(p.registered_evidence,views);assert.deepEqual(p.task.evidence.registered_evidence_refs,["EVI_1","EVI_2"]);assert.equal(p.task.failure.message,"bad");assert.equal(p.task.initial_scope.coverage,"PARTIAL");
 assert.deepEqual({...p.task,evidence:p.task.evidence.registered_evidence_refs.map(id=>p.registered_evidence.find(v=>v.evidence_id===id))},task);
 const old={task:JSON.stringify(task),registered_evidence:views,evidence:views,registered_evidence_ids:["EVI_1","EVI_2"],step:2,previous_progress:p.previous_progress};
 assert.ok(Buffer.byteLength(JSON.stringify(p))<Buffer.byteLength(JSON.stringify(old))*0.5);
});
test("different record content, arbitrary user strings, unrelated arrays, criteria and subset order are preserved",()=>{
 const task={task:"x",localEvidence:[views[1],views[0],views[1]],official:[{...views[0],payload:{source:"different"}}],unknown:["retain"],data:views};
 const p=make(task,true,[{id:"criterion1",evidence_id:"EVI_1"}]);
 assert.deepEqual(p.task.localEvidence.registered_evidence_refs,["EVI_2","EVI_1","EVI_2"]);assert.deepEqual(p.task.official,task.official);assert.deepEqual(p.task.data,task.data);assert.deepEqual(p.task.unknown,task.unknown);assert.deepEqual(p.criteria,[{id:"criterion1",evidence_id:"EVI_1"}]);
 const raw=make(task,false);assert.equal(raw.task,JSON.stringify(task));assert.deepEqual(raw.registered_evidence,views);
});

test("same evidence ID with differing provenance metadata cannot be ambiguously referenced",()=>{const other={...views[0],source_ref:"different"};const p=projectRolePrompt({task:JSON.stringify({evidence:[other]}),step:1,previousProgress:{},evidence:["EVI_1"],views:[views[0],other],structuredTask:true});assert.deepEqual(p.task.evidence,[other]);assert.deepEqual(p.registered_evidence,[views[0],other]);});

test("known output recovery wrapper deduplicates nested original evidence without losing requirements",()=>{const raw={requirement_input:{raw_request:"preserve complete source contract"},verification_evidence:views};const p=make({original_system:"review",original_user:JSON.stringify(raw),completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"continue"});assert.deepEqual(p.task.original_user.requirement_input,raw.requirement_input);assert.deepEqual(p.task.original_user.verification_evidence.registered_evidence_refs,["EVI_1","EVI_2"]);assert.deepEqual(p.registered_evidence,views);});

test("Scout proof recovery keeps diagnostic detail and losslessly deduplicates original evidence",()=>{
 const raw={task:{task:"Inspect actual implementation",contract:"preserve entire requirement"},evidence:views};
 const proof=[{reason:"MISSING_SOURCE_READ",path:"src/index.cjs"}];
 const task={original_system:"scout",original_user:JSON.stringify(raw),completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"continue",unresolved_source_proof_issues:proof};
 const p=make(task);assert.deepEqual(p.task.original_user.task,raw.task);assert.deepEqual(p.task.original_user.evidence.registered_evidence_refs,["EVI_1","EVI_2"]);assert.deepEqual(p.task.unresolved_source_proof_issues,proof);assert.deepEqual(p.registered_evidence,views);
 const arbitrary=make({...task,unexpected:"untrusted extra"});assert.equal(arbitrary.task.original_user,task.original_user);
});

test("recovery reuses only identical admitted completed tool results and keeps conflicting results",()=>{
 const a={schema:"debugai.tool-result/v1",status:"OK",tool:"source.read",evidence_id:"TRE_a",data:{path:"a.js",content:"x".repeat(2500)},integrity:{result_sha256:"a".repeat(64)}};
 const b={...a,data:{path:"b.js",content:"different"}};
 const raw={original_system:"scout",original_user:JSON.stringify({task:"keep full contract"}),completed_tool_observations:[{round:1,results:[{result:a}]}],registered_tool_evidence:[a,b],continuation_instruction:"continue"};
 const p=projectRolePrompt({task:JSON.stringify(raw),step:1,previousProgress:{},evidence:["TRE_a"],views:[],structuredTask:true});
 assert.deepEqual(p.task.completed_tool_observations,raw.completed_tool_observations);assert.deepEqual(p.task.registered_tool_evidence,[{completed_observation_evidence_ref:"TRE_a"},b]);assert.match(p.completed_observation_reference_policy,/identical complete result/);
 assert.equal(p.task.original_user,raw.original_user);
 const conflict=structuredClone(raw);conflict.completed_tool_observations[0].results.push({result:b});
 const q=projectRolePrompt({task:JSON.stringify(conflict),step:1,previousProgress:{},evidence:["TRE_a"],views:[],structuredTask:true});assert.deepEqual(q.task.registered_tool_evidence,[a,b]);
});

test("diagnostic observations preserve exact failed assertion values and job-bound source call without inferring a cause",()=>{
 const {makeEvidenceRecord}=require("../control/evidence-registry.js");
 const {attachDiagnosticObservationAnchors,diagnosticObservationAnchors}=require("../control/role-prompt-evidence.js");
 const record=p=>makeEvidenceRecord("LOCAL_RUNTIME",p),sha="a".repeat(64),job="JOB_actual";
 const check=record({kind:"deterministic_sandbox_check",name:"sandbox:test",executed:true,status:"FAIL",exit_code:1,sandbox:{job_id:job},observed_assertion:{kind:"ASSERTION_ERROR",authority:"PARSED_LOG_NOT_CAUSAL_PROOF",actual_text:"undefined",expected_text:"4",operator_text:"'strictEqual'"}});
 const src=record({kind:"initial_source",value:{path:"reproduce.cjs",sha256:sha,truncated:false,content:"// example\nassert.equal(api([2,4]),4);\n"}});
 const frame=record({kind:"initial_stack_location",value:{path:"reproduce.cjs",line:2,sha256:sha,job_id:job}});
 const unrelated=record({kind:"initial_stack_location",value:{path:"reproduce.cjs",line:1,sha256:sha,job_id:"JOB_other"}});
 const records=[check,src,frame,unrelated],ids=records.map(r=>r.evidence_id),input=JSON.stringify({task:"original requirement",localEvidence:records});
 const wire=JSON.parse(attachDiagnosticObservationAnchors(input,records,ids));
 assert.equal(wire.task,"original requirement");assert.deepEqual(wire.localEvidence,records);
 const [observed]=wire.runtime_diagnostic_observations;
 assert.equal(observed.actual_text,"undefined");assert.equal(observed.expected_text,"4");
 assert.equal(observed.check_evidence_id,check.evidence_id);
 assert.deepEqual(observed.executed_source_locations,[{stack_evidence_id:frame.evidence_id,source_evidence_id:src.evidence_id,path:"reproduce.cjs",line:2,source_sha256:sha,source_line:"assert.equal(api([2,4]),4);"}]);
 assert.equal(diagnosticObservationAnchors(records,[]).length,0);
 assert.equal(diagnosticObservationAnchors(records,[check.evidence_id])[0].executed_source_locations.length,0);
 assert.equal(attachDiagnosticObservationAnchors(input,[],ids),input);
});


test("graph correction reuses exact registered caller, failure and upstream evidence without discarding conflicting views",()=>{
 const changed={...views[1],payload:{...views[1].payload,actual:99}};
 const task={caller_evidence:[views[0]],upstream_evidence:[views[1],views[0]],failed_checks:[changed],field_directive:{instruction:"retain original scope"}};
 const p=make(task);assert.deepEqual(p.task.caller_evidence.registered_evidence_refs,["EVI_1"]);assert.deepEqual(p.task.upstream_evidence.registered_evidence_refs,["EVI_2","EVI_1"]);assert.deepEqual(p.task.failed_checks,[changed]);assert.deepEqual(p.task.field_directive,task.field_directive);assert.deepEqual(p.registered_evidence,views);
});

test("direct Tool Loop correction preserves upstream and failed check full records",()=>{
 const {deduplicateRoleEvidence}=require("../control/role-prompt-evidence.js");
 const record={schema:"debugai.evidence-record/v1",evidence_id:"EVI_1",payload:{kind:"planning_deliverable_model_output",value:"a".repeat(4000)}};
 const task={evidence:[record],upstream_evidence:[record],failed_checks:[record]};
 const out=JSON.parse(deduplicateRoleEvidence(JSON.stringify(task),["EVI_1"]).user);
 assert.deepEqual(out.upstream_evidence,[record]);assert.deepEqual(out.failed_checks,[record]);
});


test("structured evidence references only admitted IDs and never enlarge a short evidence group",()=>{
 const unadmitted={evidence_id:"EVI_not_admitted",payload:{source:"x".repeat(1000)}};
 const tiny={evidence_id:"T"};
 const task={evidence:[unadmitted],localEvidence:[tiny],caller_evidence:[views[0]]};
 const p=projectRolePrompt({task:JSON.stringify(task),step:1,previousProgress:{},evidence:["T","EVI_1"],views:[unadmitted,tiny,views[0]],structuredTask:true});
 assert.deepEqual(p.task.evidence,[unadmitted]);assert.deepEqual(p.task.localEvidence,[tiny]);assert.deepEqual(p.task.caller_evidence,{registered_evidence_refs:["EVI_1"]});assert.deepEqual(p.registered_evidence,[unadmitted,tiny,views[0]]);
});

test("duplicate graph tool evidence is referenced only when its exact admitted record is present",()=>{
 const {deduplicateRoleEvidence}=require("../control/role-prompt-evidence.js");const rec={evidence_id:"TRE_graph",tool:"source.read",data:{content:"abc".repeat(1000)}};const user=JSON.stringify({raw_request:"Preserve both sources",scout_tool_evidence:[rec],tool_evidence:[rec]});const out=deduplicateRoleEvidence(user,["TRE_graph"]);assert.equal(out.deduplicated_records,1);const v=JSON.parse(out.user);assert.deepEqual(v.scout_tool_evidence,[rec]);assert.deepEqual(v.tool_evidence,[{registered_evidence_ref:"TRE_graph"}]);assert.equal(v.raw_request,"Preserve both sources");assert.equal(deduplicateRoleEvidence(user,[]).user,user);
});

 test("rejected artifact wrapper keeps correction data separate and projects only exact admitted evidence",()=>{
 const tool={schema:"debugai.tool-result/v1",status:"OK",tool:"source.read",evidence_id:"TRE_a",data:{path:"a.js",content:"x".repeat(3000)}};
 const rejected={digest:"a".repeat(64),category:"ROLE_SEMANTIC_INVALID",violations:["ROLE_FIELD_INVALID:contradictions"],format:"PARSED_JSON",artifact_omitted:false,result:{evidence:views,claims:[{evidence_refs:["EVI_not_admitted"]}]}};
 const raw={original_system:"review",original_user:JSON.stringify({requirement_input:{raw_request:"keep exact original"},evidence:views}),completed_tool_observations:[{results:[{result:tool}]}],registered_tool_evidence:[tool],continuation_instruction:"correct",rejected_artifact_data_only:rejected};
 const project=task=>projectRolePrompt({task:JSON.stringify(task),step:2,previousProgress:{},evidence:["TRE_a","EVI_1","EVI_2"],views,structuredTask:true});
 for(const task of [raw,{...raw,unresolved_source_proof_issues:[{reason:"MISSING_SOURCE_READ",path:"b.js"}]}]){
 const p=project(task);assert.deepEqual(p.task.original_user.evidence,{registered_evidence_refs:["EVI_1","EVI_2"]});assert.deepEqual(p.task.registered_tool_evidence,[{completed_observation_evidence_ref:"TRE_a"}]);assert.deepEqual(p.task.rejected_artifact_data_only,rejected);assert.deepEqual(p.task.completed_tool_observations,raw.completed_tool_observations);assert.equal(p.task.original_user.requirement_input.raw_request,"keep exact original");assert.ok(!p.registered_evidence_ids.includes("EVI_not_admitted"));
 }
 for(const task of [{...raw,unknown_extra:true},{...raw,rejected_artifact_data_only:{digest:"invalid"}}])assert.equal(project(task).task.original_user,raw.original_user);
});
