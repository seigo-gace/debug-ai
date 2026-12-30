"use strict";

// Candidate model transport helper. The owning AI Core adapter supplies its
// existing credential, transport and shared dispatch queue; no direct provider
// request, new queue, model lifecycle or external key is owned here.
const {performance}=require("node:perf_hooks");
const {createHash}=require("node:crypto");
const {parseStrictStructuredJson}=require("../control/strict-structured-json.js");
const {readInferenceWeightIdentity,bindExpectedWeight,readLocalTokenBudget,readGateErrorDiagnostics,readStream}=require("./chat-model-gate.js");
const {WORK_ITEM_ENVELOPE,SCOUT_ACQUIRE_ENVELOPE,workItemResponseFormat}=require("../control/invocation-compiler.js");
const {workItemStepMaxTokens}=require("../control/role-runtime-budgets.js");
// Character/item limits for work-item JSON. Evidence: r4-97a1ca7 successful
// researcher completions 116–243 tokens; discarded runaway 4096 tokens.
// Durable work-item answers max 860 chars (n=41); remaining_work max 40 chars.
// maxItems is already used in local grammar (researcher acquisition); maxLength
// is included in emitted schema and enforced again after decode because grammar
// support for maxLength is not qualified in-repo.
const WORK_ITEM_RESPONSE_BOUNDS=Object.freeze({
  blocked_reason:512,
  remaining_work:512,
  researcher_answer:2400,
  researcher_contradictions:8,
  researcher_contradiction_item:512,
  researcher_bound_version:128,
  reviewer_statement:2000,
  reviewer_falsification:512,
  reviewer_comparison_field:1024,
  reviewer_claims_per_step:4,
  reviewer_claims_complete:32,
  scout_path_item:512,
  scout_path_entries:64,
  scout_claims_per_step:8,
  progress_evidence_refs:32,
  requirement_coverage_reason:400,
  requirement_coverage_quote:600,
  requirement_coverage_evidence_refs:16,
});
const REQUIREMENT_COVERAGE_DISPOSITIONS=Object.freeze(["supported","page_local_absence","contradiction","rejected","unresolved","directive"]);
function normalizeRequirementItemIds(ids){
  if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=="string"||!/^req-\d+$/.test(id))||new Set(ids).size!==ids.length)reject("COMMAND_GATE_RESEARCH_REQUIREMENT_ITEM_IDS_INVALID");
  return [...ids];
}
function requirementItemCoverageSchema(requirementItemIds,maxRows=null){
  const ids=normalizeRequirementItemIds(requirementItemIds);
  return {type:"array",minItems:1,maxItems:maxRows??ids.length*2,items:{type:"object",additionalProperties:false,
    required:["item_id","disposition","evidence_refs","reason"],
    properties:{
      item_id:{type:"string",enum:ids},
      disposition:{type:"string",enum:[...REQUIREMENT_COVERAGE_DISPOSITIONS]},
      evidence_refs:boundedStringList(WORK_ITEM_RESPONSE_BOUNDS.requirement_coverage_evidence_refs,64),
      reason:boundedString(WORK_ITEM_RESPONSE_BOUNDS.requirement_coverage_reason),
      quote:boundedString(WORK_ITEM_RESPONSE_BOUNDS.requirement_coverage_quote),
    }}};
}
function attachRequirementCoverageToResearcherResult(resultSchema,requirementItemIds,maxRows=null){
  if(!requirementItemIds?.length)return resultSchema;
  const coverage=requirementItemCoverageSchema(requirementItemIds,maxRows);
  return {...resultSchema,properties:{...resultSchema.properties,requirement_item_coverage:coverage},required:[...resultSchema.required,"requirement_item_coverage"]};
}
function validateRequirementItemCoverageRows(coverage,{maxRows=null}={}){
  if(!Array.isArray(coverage)||!coverage.length)reject("COMMAND_GATE_WORK_ITEM_REQUIREMENT_COVERAGE_INVALID",{field:"requirement_item_coverage"});
  if(Number.isInteger(maxRows)&&maxRows>0)assertWithinMaxItems(coverage,maxRows,"requirement_item_coverage");
  for(const row of coverage){
    if(!row||typeof row!=="object"||Array.isArray(row))reject("COMMAND_GATE_WORK_ITEM_REQUIREMENT_COVERAGE_INVALID",{field:"requirement_item_coverage.row"});
    assertWithinMaxLength(row.reason,WORK_ITEM_RESPONSE_BOUNDS.requirement_coverage_reason,"requirement_item_coverage.reason");
    if(row.quote!==undefined)assertWithinMaxLength(row.quote,WORK_ITEM_RESPONSE_BOUNDS.requirement_coverage_quote,"requirement_item_coverage.quote");
    const refs=Array.isArray(row.evidence_refs)?row.evidence_refs:[];
    assertWithinMaxItems(refs,WORK_ITEM_RESPONSE_BOUNDS.requirement_coverage_evidence_refs,"requirement_item_coverage.evidence_refs");
    for(const ref of refs)assertWithinMaxLength(ref,64,"requirement_item_coverage.evidence_refs[]");
    if(!REQUIREMENT_COVERAGE_DISPOSITIONS.includes(row.disposition))reject("COMMAND_GATE_WORK_ITEM_REQUIREMENT_COVERAGE_INVALID",{field:"requirement_item_coverage.disposition"});
    if(row.disposition==="directive"){
      if(typeof row.reason!=="string"||!row.reason.trim()||refs.length)reject("COMMAND_GATE_WORK_ITEM_REQUIREMENT_COVERAGE_INVALID",{field:"requirement_item_coverage.directive"});
    }else if(row.disposition==="supported"||row.disposition==="contradiction"){
      if(!refs.length)reject("COMMAND_GATE_WORK_ITEM_REQUIREMENT_COVERAGE_INVALID",{field:"requirement_item_coverage.evidence_refs_required"});
    }
  }
}
function boundedString(maxLength){return {type:"string",maxLength};}
function boundedStringList(maxItems,maxItemLength){return {type:"array",items:boundedString(maxItemLength),maxItems};}
function resolveWorkItemStepRole(options={}){
  if(typeof options.workItemRole==="string"&&options.workItemRole.trim())return options.workItemRole.trim();
  if(options.researchSourceTarget!==undefined)return "researcher";
  if(options.scoutWorkItem===true)return "code_scout";
  if(options.reviewEvidenceIds!==undefined)return "local_reviewer";
  return "diagnoser";
}
function resolveWorkItemStepKind(options={}){
  return options.workItemStepKind==="synthesis"||options.reviewSynthesis===true?"synthesis":"step";
}
function assertWithinMaxLength(value,maxLength,label){
  if(typeof value==="string"&&value.length>maxLength)reject("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",{field:label,maxLength,actual:value.length});
}
function assertWithinMaxItems(value,maxItems,label){
  if(Array.isArray(value)&&value.length>maxItems)reject("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",{field:label,maxItems,actual:value.length});
}
function validateResearcherResultShape(result,{strictQuotes=false,requireRequirementCoverage=false,requirementItemIds=null,maxRows=null}={}){
  if(!result||typeof result!=="object"||Array.isArray(result))reject("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",{field:"researcher.result"});
  assertWithinMaxLength(result.answer,WORK_ITEM_RESPONSE_BOUNDS.researcher_answer,"researcher.answer");
  if(result.bound_version!==null&&result.bound_version!==undefined)assertWithinMaxLength(result.bound_version,WORK_ITEM_RESPONSE_BOUNDS.researcher_bound_version,"researcher.bound_version");
  if(result.contradictions!==undefined){
    assertWithinMaxItems(result.contradictions,WORK_ITEM_RESPONSE_BOUNDS.researcher_contradictions,"researcher.contradictions");
    for(const item of result.contradictions)assertWithinMaxLength(item,WORK_ITEM_RESPONSE_BOUNDS.researcher_contradiction_item,"researcher.contradictions[]");
  }
  if(strictQuotes&&result.source_quote_lines)assertWithinMaxItems(result.source_quote_lines,WORK_ITEM_RESPONSE_BOUNDS.researcher_contradictions,"researcher.source_quote_lines");
  if(requireRequirementCoverage)validateRequirementItemCoverageRows(result.requirement_item_coverage,{maxRows:maxRows??(requirementItemIds?.length?requirementItemIds.length*2:null)});
}
// A scoped consistency comparison is already constrained by the runtime to
// one active requirement. Its wire contract must not invite a second row.
// Keep the ordinary multi-finding Researcher capacity unchanged.
function scopedComparisonRowLimit(options={}){
  if(options.workItemRole!=="researcher"||options.workItemStepKind!=="synthesis"||
    options.researchSourceTarget!==undefined||options.researchRequirementItemIds?.length!==1)return null;
  try{
    const data=JSON.parse(options.user),id=options.researchRequirementItemIds[0];
    if(data.consistency_scope?.item_id===id&&Array.isArray(data.requirement_items)&&
       data.requirement_items.length===1&&data.requirement_items[0]?.id===id)return 1;
  }catch{}
  return null;
}
function workItemEnvelopeRequiresRequirementCoverage(options={}){
  return Array.isArray(options.researchRequirementItemIds)&&options.researchRequirementItemIds.length>0;
}
function validateReviewerClaim(claim){
  if(!claim||typeof claim!=="object")reject("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",{field:"reviewer.claim"});
  assertWithinMaxLength(claim.statement,WORK_ITEM_RESPONSE_BOUNDS.reviewer_statement,"reviewer.claim.statement");
  assertWithinMaxLength(claim.falsification_condition,WORK_ITEM_RESPONSE_BOUNDS.reviewer_falsification,"reviewer.claim.falsification_condition");
  const cmp=claim.comparison;
  if(cmp&&typeof cmp==="object"){
    for(const key of ["condition","expected","observed","requirement_quote","source_quote","source_ref"])
      assertWithinMaxLength(cmp[key],WORK_ITEM_RESPONSE_BOUNDS.reviewer_comparison_field,`reviewer.claim.comparison.${key}`);
  }
}
function validateReviewerVerdictShape(result,{maxClaims}={}){
  if(!result||typeof result!=="object"||Array.isArray(result))reject("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",{field:"reviewer.result"});
  assertWithinMaxItems(result.claims,maxClaims,"reviewer.claims");
  for(const claim of result.claims||[])validateReviewerClaim(claim);
}
function validateScoutResultShape(result,{maxClaims}={}){
  if(!result||typeof result!=="object"||Array.isArray(result))reject("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",{field:"scout.result"});
  for(const key of ["relevant_files","call_path","excluded_files","unknowns"]){
    assertWithinMaxItems(result[key],WORK_ITEM_RESPONSE_BOUNDS.scout_path_entries,`scout.${key}`);
    for(const item of result[key]||[])assertWithinMaxLength(item,WORK_ITEM_RESPONSE_BOUNDS.scout_path_item,`scout.${key}[]`);
  }
  const mismatch=result.contract_mismatch;
  if(mismatch&&typeof mismatch==="object"){
    for(const key of ["file","expected","observed"])assertWithinMaxLength(mismatch[key],WORK_ITEM_RESPONSE_BOUNDS.scout_path_item,`scout.contract_mismatch.${key}`);
  }
  assertWithinMaxItems(result.claims,maxClaims,"scout.claims");
}
// An observed completed model response is not an admitted Work Item when
// its nested JSON content is ambiguous. Keep the old malformed/oversize
// behavior, but do not turn duplicate members or nonfinite values into a
// canonical result or an automatic size-repair request.
function parseWorkItemContent(content,telemetry,localBudget=null){
  try{return parseStrictStructuredJson(content);}catch(error){
    if(["STRUCTURED_JSON_DUPLICATE_KEY","STRUCTURED_JSON_NONFINITE"].includes(error?.code))
      reject("COMMAND_GATE_WORK_ITEM_RESPONSE_AMBIGUOUS",{telemetry,dispatch_started:true,retryable:false,...(localBudget?{local_context_budget:localBudget}:{})});
    throw error;
  }
}
function validateWorkItemEnvelopeBounds(value,options={}){
  if(!value||typeof value!=="object"||Array.isArray(value))reject("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",{field:"envelope"});
  const status=value.status;
  if(status==="BLOCKED"){assertWithinMaxLength(value.reason,WORK_ITEM_RESPONSE_BOUNDS.blocked_reason,"blocked.reason");return;}
  if(status==="CONTINUE"){
    const progress=value.progress;
    if(!progress||typeof progress!=="object"||Array.isArray(progress))reject("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",{field:"progress"});
    assertWithinMaxLength(progress.remaining_work,WORK_ITEM_RESPONSE_BOUNDS.remaining_work,"progress.remaining_work");
    if(Array.isArray(progress.evidence_refs))assertWithinMaxItems(progress.evidence_refs,WORK_ITEM_RESPONSE_BOUNDS.progress_evidence_refs,"progress.evidence_refs");
    if(progress.completed_result&&(options.researchSourceTarget!==undefined||workItemEnvelopeRequiresRequirementCoverage(options))){
      const requireCoverage=workItemEnvelopeRequiresRequirementCoverage(options);
      validateResearcherResultShape(progress.completed_result,{strictQuotes:options.researchQuoteLineIndices!==undefined,requireRequirementCoverage:requireCoverage,requirementItemIds:options.researchRequirementItemIds,maxRows:scopedComparisonRowLimit(options)});
    }
    if(progress.completed_claims){
      assertWithinMaxItems(progress.completed_claims,WORK_ITEM_RESPONSE_BOUNDS.reviewer_claims_per_step,"reviewer.completed_claims");
      for(const claim of progress.completed_claims)validateReviewerClaim(claim);
    }
    if(progress.completed_result&&options.scoutWorkItem===true)validateScoutResultShape(progress.completed_result,{maxClaims:WORK_ITEM_RESPONSE_BOUNDS.scout_claims_per_step});
    return;
  }
  if(status==="COMPLETE"){
    const result=value.result;
    if(options.reviewEvidenceIds!==undefined)validateReviewerVerdictShape(result,{maxClaims:WORK_ITEM_RESPONSE_BOUNDS.reviewer_claims_complete});
    else if(options.scoutWorkItem===true)validateScoutResultShape(result,{maxClaims:WORK_ITEM_RESPONSE_BOUNDS.scout_claims_per_step});
    else if(options.researchSourceTarget!==undefined||result?.research_status||workItemEnvelopeRequiresRequirementCoverage(options))validateResearcherResultShape(result,{strictQuotes:options.researchQuoteLineIndices!==undefined,requireRequirementCoverage:workItemEnvelopeRequiresRequirementCoverage(options),requirementItemIds:options.researchRequirementItemIds,maxRows:scopedComparisonRowLimit(options)});
    return;
  }
}
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS,PERSONAL_PLANNER,isPersonalModel}=require("../roles.js");
const {PERSONAL_PLAN_ENVELOPE,PERSONAL_DEVELOPMENT_SELECTION_ENVELOPE,developmentSelectionResponseFormat,PERSONAL_ADVISORY_ENVELOPE,PERSONAL_PLANNING_SELECTION_ENVELOPE,PERSONAL_DESIGN_DELIVERABLE_ENVELOPE,PERSONAL_PLAN_DELIVERABLE_ENVELOPE,planningDeliverableResponseFormat,personalPlanResponseFormat,personalAdvisoryResponseFormat,planningSelectionResponseFormat}=require("../command-module/index.js");
const PERSONAL_FINAL_CODE_SCOUT="PERSONAL_FINAL_CODE_SCOUT_V1",PERSONAL_CODE_SCOUT="PERSONAL_CODE_SCOUT_V1";
const PERSONAL_REVIEWER="PERSONAL_REVIEWER_V1",PERSONAL_FINAL_REVIEWER="PERSONAL_FINAL_REVIEWER_V1";
const PERSONAL_PATCH_ENGINEER="PERSONAL_PATCH_ENGINEER_V1",PERSONAL_FINAL_PATCH_ENGINEER="PERSONAL_FINAL_PATCH_ENGINEER_V1";
function personalToolRequestSchema(){const str={type:"string"};return {type:"object",properties:{tool_requests:{type:"array",items:{type:"object",properties:{tool:str,arguments:{type:"object",additionalProperties:true},reason:str},required:["tool","arguments","reason"],additionalProperties:false},minItems:1}},required:["tool_requests"],additionalProperties:false};}
// Existing Researcher tools have known argument contracts. During acquisition
// generate only those requests, rather than an unconstrained nested object.
// Role/skill admission and provider validation remain the authority.
function researcherAcquisitionResponseFormat({knowledgeExact=false}={}){
  const str={type:"string"},integer={type:"integer"},strings={type:"array",items:str};
  const object=(properties,required)=>({type:"object",properties,required,additionalProperties:false});
  const conditions={type:"array",minItems:1,maxItems:16,items:object({condition_id:str,class:{type:"string",enum:["CORE","REQUIRED_CONTEXT","OPTIONAL"]},field:str,operator:{type:"string",enum:["EQ","CONTAINS","IN","GTE","LTE","BETWEEN","EXISTS"]},expected_value:{},required:{type:"boolean"}},["class","field","operator"])};
  const queries={type:"array",minItems:1,maxItems:128,items:{type:"object",properties:{query_id:str,claim_id:str,role:{type:"string",enum:["OFFICIAL","PRIMARY","INDEPENDENT","VERSION","COUNTER","NUMERIC_LOWER","NUMERIC_UPPER","NUMERIC_ALTERNATE"]},text:str,normalized_query_text:str,domain_id:{anyOf:[str,{type:"null"}]},query_template_version:str},required:["claim_id","role"],anyOf:[{required:["text"]},{required:["normalized_query_text"]}],additionalProperties:true}};
  const variants=[
    ["authority.search",object({query:str,topics:strings,limit:integer,conditions,preplanned_queries:queries},["query"])],
    ["authority.github.read",object({repository:str,ref:str,path:str,offset_chars:integer,max_chars:integer,anchor:str,prior_evidence_id:str},["repository","ref","path"])],
    ["knowledge.search",object({query:str},["query"])],
    ...(knowledgeExact?[["knowledge.search",object({action:{type:"string",enum:["exact"]},prior_evidence_id:str,knowledge_id:str,offset_chars:{type:"integer",minimum:0},max_chars:{type:"integer",minimum:1,maximum:2400}},["action","prior_evidence_id","knowledge_id","offset_chars"])]]:[]),
    ["source.read",object({path:str,max_chars:integer,offset_chars:integer},["path"])],
    ["evidence.read",object({evidence_id:str,max_chars:integer,offset_chars:integer},["evidence_id"])]
  ].map(([tool,args])=>object({tool:{type:"string",enum:[tool]},arguments:args,reason:str},["tool","arguments","reason"]));
  return {type:"json_object",schema:object({tool_requests:{type:"array",minItems:1,items:{anyOf:variants}}},["tool_requests"])};
}
// A focused source repair must explicitly classify the retrieved target, not
// turn a verification receipt into semantic support. The model may reject it,
// report insufficiency, continue with findings, or block; runtime still checks.
function researcherRecoveryWorkItemResponseFormat(requirementItemIds,maxRows=null){
 const answer=boundedString(WORK_ITEM_RESPONSE_BOUNDS.researcher_answer);
 const contradictions=boundedStringList(WORK_ITEM_RESPONSE_BOUNDS.researcher_contradictions,WORK_ITEM_RESPONSE_BOUNDS.researcher_contradiction_item);
 const boundVersion={anyOf:[boundedString(WORK_ITEM_RESPONSE_BOUNDS.researcher_bound_version),{type:"null"}]};
 const refs=(min,max)=>({type:"array",items:boundedString(64),minItems:min,maxItems:max});
 const result=(statuses,evidence,rejected)=>{const properties={research_status:{type:"string",enum:statuses},answer,evidence_refs:evidence,rejected_source_refs:rejected,contradictions,bound_version:boundVersion};return {type:"object",properties,required:Object.keys(properties),additionalProperties:false};};
 const decided=["SUPPORTED","CONTRADICTORY_EVIDENCE"],insufficient=["INSUFFICIENT_EVIDENCE"];
 let variants=[result(decided,refs(0,16),refs(0,16)),result(insufficient,refs(0,16),refs(0,16))];
 if(requirementItemIds?.length)variants=variants.map(v=>attachRequirementCoverageToResearcherResult(v,requirementItemIds,maxRows));
 const partial={anyOf:variants};
 return workItemResponseFormat({result:{anyOf:variants},progress:{type:"object",properties:{completed_result:partial,evidence_refs:refs(0,16),remaining_work:boundedString(WORK_ITEM_RESPONSE_BOUNDS.remaining_work)},required:["completed_result","evidence_refs","remaining_work"],additionalProperties:false}});
}
function researcherSourceWorkItemResponseFormat(target,quoteLineIndices,requirementItemIds){
 const answer=boundedString(WORK_ITEM_RESPONSE_BOUNDS.researcher_answer);
 const contradictions=boundedStringList(WORK_ITEM_RESPONSE_BOUNDS.researcher_contradictions,WORK_ITEM_RESPONSE_BOUNDS.researcher_contradiction_item);
 const boundVersion={anyOf:[boundedString(WORK_ITEM_RESPONSE_BOUNDS.researcher_bound_version),{type:"null"}]};
 const refs=(min,max)=>({type:"array",items:{type:"string",enum:[target]},minItems:min,maxItems:max});
 const result=(statuses,evidence,rejected,positive=false)=>{const properties={research_status:{type:"string",enum:statuses},answer,evidence_refs:evidence,rejected_source_refs:rejected,contradictions,bound_version:boundVersion};if(quoteLineIndices!==undefined)properties.source_quote_lines={type:"array",items:positive?{type:"string",enum:quoteLineIndices.map(n=>"L"+n)}:boundedString(WORK_ITEM_RESPONSE_BOUNDS.researcher_contradiction_item),minItems:positive?1:0,maxItems:positive?Math.min(quoteLineIndices.length,WORK_ITEM_RESPONSE_BOUNDS.researcher_contradictions):0};return {type:"object",properties,required:Object.keys(properties),additionalProperties:false};};
 const decided=["SUPPORTED","CONTRADICTORY_EVIDENCE"],insufficient=["INSUFFICIENT_EVIDENCE"];
 let variants=[...(quoteLineIndices===undefined||quoteLineIndices.length?[result(decided,refs(1,1),refs(0,0),true)]:[]),result(decided,refs(0,0),refs(1,1)),result(insufficient,refs(0,1),refs(0,0)),result(insufficient,refs(0,0),refs(1,1))];
 let partial={anyOf:[...variants,result(decided,refs(0,0),refs(0,0))]};
 if(requirementItemIds?.length){
  variants=variants.map(v=>attachRequirementCoverageToResearcherResult(v,requirementItemIds));
  partial={anyOf:partial.anyOf.map(v=>attachRequirementCoverageToResearcherResult(v,requirementItemIds))};
 }
 return workItemResponseFormat({result:{anyOf:variants},progress:{type:"object",properties:{completed_result:partial,evidence_refs:refs(0,1),remaining_work:boundedString(WORK_ITEM_RESPONSE_BOUNDS.remaining_work)},required:["completed_result","evidence_refs","remaining_work"],additionalProperties:false}});
}
function parentEvidenceRequestSchema(tools){return {type:"array",minItems:1,maxItems:3,items:{type:"object",properties:{tool:{type:"string",enum:tools},arguments:{type:"object",additionalProperties:true},reason:{type:"string",minLength:1,maxLength:300}},required:["tool","arguments","reason"],additionalProperties:false}};}
function selectWorkItemResponseFormat(options){
 if(options.researchSourceTarget!==undefined)return researcherSourceWorkItemResponseFormat(options.researchSourceTarget,options.researchQuoteLineIndices,options.researchRequirementItemIds);
 if(options.scoutWorkItem===true)return scoutWorkItemResponseFormat(options.scoutPageFinal===true,options.scoutRepairScope);
 if(options.reviewEvidenceIds!==undefined){const format=reviewerWorkItemResponseFormat(options.reviewEvidenceIds,options.reviewPositiveAllowed!==false,options.reviewNegativeAllowed!==false,options.reviewSourceScope===true,options.reviewSynthesis===true);if(options.workItemEvidenceTools!==undefined)format.schema.oneOf[0].properties.progress.properties.missing_evidence_requests=parentEvidenceRequestSchema(options.workItemEvidenceTools);return format;}
 if(workItemEnvelopeRequiresRequirementCoverage(options))return researcherRecoveryWorkItemResponseFormat(options.researchRequirementItemIds,scopedComparisonRowLimit(options));
 if(options.workItemEvidenceTools!==undefined)return workItemResponseFormat({progress:{type:"object",properties:{missing_evidence_requests:parentEvidenceRequestSchema(options.workItemEvidenceTools)},additionalProperties:true}});
 return workItemResponseFormat();
}
function reviewerResultVariants(positiveAllowed=true,evidenceIds=null,additionalProperties=false,negativeAllowed=true,sourceScope=false){
 const str={type:"string"},strings=evidenceIds===null?{type:"array",items:str}:evidenceIds.length?{type:"array",items:{type:"string",enum:[...new Set(evidenceIds)]}}:{type:"array",items:str,maxItems:0};
 const result={type:"object",properties:{verdict:{type:"string",enum:negativeAllowed?["FAIL","UNKNOWN","INSUFFICIENT_EVIDENCE","BLOCKED","REJECTED"]:["INSUFFICIENT_EVIDENCE","UNKNOWN","BLOCKED"]},decision:{type:"string",enum:["CONTINUE","HANDOFF","INSUFFICIENT_EVIDENCE","BLOCKED","DONE"]},claims:{type:"array",items:{type:"object",properties:{type:{type:"string",enum:sourceScope?["INFERENCE","HYPOTHESIS","UNKNOWN","REJECTED"]:["FACT","INFERENCE","HYPOTHESIS","UNKNOWN","REJECTED"]},statement:str,evidence_refs:strings,counter_evidence_refs:strings,falsification_condition:str,comparison:{type:"object",properties:{condition:str,expected:str,observed:str,requirement_quote:str,source_quote:str,source_ref:str},required:["condition","expected","observed","requirement_quote","source_quote","source_ref"],additionalProperties:false}},required:["type","statement"],additionalProperties:true}}},required:["verdict","decision","claims"],additionalProperties};
 // Use the existing structured-output grammar to prevent exactly the
 // verdict/decision conflict already rejected by validateRequiredRoleShape.
 const positive={...result,properties:{...result.properties,verdict:{type:"string",enum:["PASS","APPROVED","ACCEPTED"]},decision:{type:"string",enum:["DONE","HANDOFF"]}}};
 return positiveAllowed?[result,positive]:[result];
}
// A targeted citation supplement constrains the evidence pair, not the verdict.
 // The legacy tuple form ("items" array) is used by the existing local grammar
 // converter; other verdicts retain the full independent review schema.
function personalReviewerResponseFormat(finalOnly=false,positiveAllowed=true,evidenceIds=null,negativeAllowed=true,citationTarget=null){
 let results=reviewerResultVariants(positiveAllowed,evidenceIds,false,negativeAllowed);
 if(citationTarget!==null){
  if(!finalOnly||!Array.isArray(evidenceIds)||!evidenceIds.includes(citationTarget.evidence_id)||new Set(evidenceIds).size<2)reject("COMMAND_GATE_REVIEW_CITATION_TARGET_INVALID");
  const otherIds=[...new Set(evidenceIds)].filter(id=>id!==citationTarget.evidence_id);
  let matched=false;
  results=results.flatMap(result=>{
   const verdicts=result.properties.verdict.enum;
   if(!verdicts.includes(citationTarget.verdict))return [result];
   matched=true;
   const remaining=verdicts.filter(v=>v!==citationTarget.verdict),claims=result.properties.claims,item=claims.items;
   const focused={...result,properties:{...result.properties,verdict:{type:"string",enum:[citationTarget.verdict]},claims:{...claims,minItems:1,items:{...item,properties:{...item.properties,evidence_refs:{type:"array",items:[{type:"string",enum:[citationTarget.evidence_id]},{type:"string",enum:otherIds}],minItems:2,maxItems:2}},required:[...item.required,"evidence_refs"]}}}};
   return [...(remaining.length?[{...result,properties:{...result.properties,verdict:{type:"string",enum:remaining}}}]:[]),focused];
  });
  if(!matched)reject("COMMAND_GATE_REVIEW_CITATION_TARGET_INVALID");
 }
 const variants=finalOnly?results:[...results,personalToolRequestSchema()];
 return {type:"json_object",schema:variants.length===1?variants[0]:{anyOf:variants}};
}
// Match the existing claim contract at generation time for the continued
// Reviewer. Inference is not execution evidence, and an unknown remains legal.
// Never invent an evidence ID, auto-fill a citation, or qualify a verdict here.
function reviewerWorkItemClaimItem(evidenceIds,sourceScope=false,synthesis=false){
 const refs=evidenceIds===null?{type:"array",items:boundedString(64)}:evidenceIds.length?{type:"array",items:{type:"string",enum:[...new Set(evidenceIds)]}}:{type:"array",items:boundedString(64),maxItems:0};
 const cmpField=boundedString(WORK_ITEM_RESPONSE_BOUNDS.reviewer_comparison_field);
 const comparison={type:"object",properties:{condition:cmpField,expected:cmpField,observed:cmpField,requirement_quote:cmpField,source_quote:cmpField,source_ref:sourceScope&&evidenceIds?.length?{type:"string",enum:[...new Set(evidenceIds)]}:cmpField},required:["condition","expected","observed","requirement_quote","source_quote","source_ref"],additionalProperties:false};
 const base={type:"object",properties:{type:{type:"string",enum:sourceScope?["INFERENCE","HYPOTHESIS","UNKNOWN","REJECTED"]:["FACT","INFERENCE","HYPOTHESIS","UNKNOWN","REJECTED"]},statement:boundedString(WORK_ITEM_RESPONSE_BOUNDS.reviewer_statement),evidence_refs:refs,counter_evidence_refs:refs,falsification_condition:boundedString(WORK_ITEM_RESPONSE_BOUNDS.reviewer_falsification),comparison},required:["type","statement"],additionalProperties:true};
 const refMin=(field)=>evidenceIds?.length?{...refs,minItems:1}:refs;
 return {anyOf:[
   ...(evidenceIds==null||evidenceIds.length?[{...base,properties:{...base.properties,type:{type:"string",enum:sourceScope||synthesis?["INFERENCE"]:["FACT","INFERENCE"]},evidence_refs:refMin("evidence_refs")},required:[...base.required,"evidence_refs",...(sourceScope?["comparison"]:[])]},{...base,properties:{...base.properties,type:{type:"string",enum:["REJECTED"]},counter_evidence_refs:refMin("counter_evidence_refs")},required:[...base.required,"counter_evidence_refs"]}]:[]),
   {...base,properties:{...base.properties,type:{type:"string",enum:["HYPOTHESIS"]},falsification_condition:{type:"string",minLength:1,maxLength:WORK_ITEM_RESPONSE_BOUNDS.reviewer_falsification}},required:[...base.required,"falsification_condition"]},
   {...base,properties:{...base.properties,type:{type:"string",enum:["UNKNOWN"]}}}
 ]};
}
function reviewerWorkItemResponseFormat(evidenceIds,positiveAllowed=true,negativeAllowed=true,sourceScope=false,synthesis=false){
 const variants=reviewerResultVariants(positiveAllowed,evidenceIds,true,negativeAllowed,sourceScope||synthesis);
 const refs=variants[0].properties.claims.items.properties.evidence_refs;
 const stepClaims={type:"array",maxItems:WORK_ITEM_RESPONSE_BOUNDS.reviewer_claims_per_step,items:reviewerWorkItemClaimItem(evidenceIds,sourceScope,synthesis)};
 const finalClaims={type:"array",maxItems:WORK_ITEM_RESPONSE_BOUNDS.reviewer_claims_complete,items:reviewerWorkItemClaimItem(evidenceIds,sourceScope,synthesis)};
 const results=variants.map(v=>({...v,properties:{...v.properties,claims:finalClaims}}));
 return workItemResponseFormat({result:{anyOf:results},progress:{type:"object",properties:{completed_claims:stepClaims,evidence_refs:refs,remaining_work:boundedString(WORK_ITEM_RESPONSE_BOUNDS.remaining_work)},required:["completed_claims","evidence_refs","remaining_work"],additionalProperties:true}});
}
function personalFinalCodeScoutResponseFormat({workItemBounds=false}={}){
 const pathStrings=workItemBounds?boundedStringList(WORK_ITEM_RESPONSE_BOUNDS.scout_path_entries,WORK_ITEM_RESPONSE_BOUNDS.scout_path_item):{type:"array",items:{type:"string"}};
 const pathField=workItemBounds?boundedString(WORK_ITEM_RESPONSE_BOUNDS.scout_path_item):{type:"string"};
 const unknowns=workItemBounds?pathStrings:{type:"array",items:{type:"string",minLength:1,maxLength:WORK_ITEM_RESPONSE_BOUNDS.scout_path_item}};
 const claims=workItemBounds?{type:"array",maxItems:WORK_ITEM_RESPONSE_BOUNDS.scout_claims_per_step,items:{type:"object",additionalProperties:true}}:{type:"array",items:{type:"object",additionalProperties:true}};
 const properties={relevant_files:pathStrings,call_path:pathStrings,excluded_files:pathStrings,unknowns,contract_mismatch:{anyOf:[{type:"null"},{type:"object",properties:{file:pathField,expected:pathField,observed:pathField},required:["file","expected","observed"],additionalProperties:false}]},claims};
 return {type:"json_object",schema:{type:"object",properties,required:["relevant_files","call_path","excluded_files","unknowns","contract_mismatch"],additionalProperties:false}};
}
function scoutWorkItemResponseFormat(pageFinal=false,repairScope=undefined){
 const result=personalFinalCodeScoutResponseFormat({workItemBounds:true}).schema;
 if(repairScope!==undefined){
  if(!pageFinal||!["call_path","quote"].includes(repairScope))reject("COMMAND_GATE_SCOUT_REPAIR_SCOPE_INVALID");
  // The model owns only the open proof field. Saved findings are composed by the adapter.
  for(const key of ["relevant_files","excluded_files","unknowns"])result.properties[key]={...result.properties[key],maxItems:0};
  result.properties.contract_mismatch={type:"null"};
  result.properties.call_path={...result.properties.call_path,...(repairScope==="call_path"?{minItems:1}:{maxItems:0})};
  result.properties.claims={...result.properties.claims,...(repairScope==="quote"?{minItems:1}:{maxItems:0})};
  result.required=[...result.required,"claims"];
 }
 const format=workItemResponseFormat({result,progress:{type:"object",properties:{completed_result:result,evidence_refs:{type:"array",maxItems:WORK_ITEM_RESPONSE_BOUNDS.progress_evidence_refs,items:boundedString(64)},remaining_work:boundedString(WORK_ITEM_RESPONSE_BOUNDS.remaining_work)},required:["completed_result","evidence_refs","remaining_work"],additionalProperties:false}});
 if(pageFinal)format.schema.oneOf=format.schema.oneOf.filter(v=>v.properties.status.enum[0]!=="CONTINUE");
 return format;
}
function personalCodeScoutResponseFormat(){return {type:"json_object",schema:{anyOf:[personalFinalCodeScoutResponseFormat().schema,personalToolRequestSchema()]}};}
// The existing candidate contract expressed as generation grammar. This is
// not permission to edit, delete, apply, or bypass candidate/Sandbox checks.
function personalPatchEngineerResponseFormat(finalOnly=false){
 const str={type:"string"};
 const operation=(type,extra={})=>({type:"object",properties:{type:{type:"string",enum:[type]},path:str,...extra},required:["type","path",...Object.keys(extra)],additionalProperties:false});
 const candidate={type:"object",properties:{operations:{type:"array",minItems:1,items:{anyOf:[operation("create",{content:str}),operation("replace",{old:str,new:str}),operation("delete")]}},summary:str,claims:reviewerResultVariants(false)[0].properties.claims},required:["operations"],additionalProperties:false};
 // An inability to construct a grounded candidate must be representable.
 // It is rejected as a candidate, not promoted to a successful empty edit.
 const insufficient={type:"object",properties:{patch_status:{type:"string",enum:["INSUFFICIENT_EVIDENCE","BLOCKED"]},reason:str},required:["patch_status","reason"],additionalProperties:false};
 return {type:"json_object",schema:{anyOf:[candidate,insufficient,...(finalOnly?[]:[personalToolRequestSchema()])]}};
}
const NAMES=new Set(["qwen35","qwen35_teaching","deepseek",...Object.keys(PERSONAL_MODEL_IDS)]);
const localModel=model=>model==="qwen35"||isPersonalModel(model);
const QWEN_MODEL="/models/Qwen3.5-4B-Q4_K_M.gguf";
const QWEN_TEACHING_MODEL="Qwen/Qwen3.5-4B-teaching-interactive";
class CommandGateError extends Error{
  constructor(code,meta={}){super(code);this.code=code;this.meta=meta;if(meta?.upstream_generation_recovery||meta?.outcome_unknown===true)this.outcome_unknown=true;}
}
function reject(code,meta){throw new CommandGateError(code,meta);}
function normalizeCommandModelGates(value,existingOrigins){
  if(value==null)return Object.freeze({});
  if(!value||typeof value!=="object"||Array.isArray(value))reject("COMMAND_GATE_CONFIG_INVALID");
  const origins=new Set(Object.values(existingOrigins||{})),out={};
  for(const [name,spec] of Object.entries(value)){
    if(!NAMES.has(name)||!spec||typeof spec!=="object"||Array.isArray(spec)||
       Object.keys(spec).sort().join(",")!=="max_output_tokens,model_id,origin,runtime_context_tokens")reject("COMMAND_GATE_CONFIG_INVALID");
    let url;try{url=new URL(spec.origin);}catch{reject("COMMAND_GATE_CONFIG_INVALID");}
    if(url.protocol!=="http:"||url.hostname!=="127.0.0.1"||url.username||url.password||url.pathname!=="/"||url.search||url.hash||!url.port||origins.has(url.origin))reject("COMMAND_GATE_ORIGIN_INVALID");
    if(typeof spec.model_id!=="string"||!spec.model_id.trim()||
      (isPersonalModel(name)&&(spec.model_id!==PERSONAL_MODEL_IDS[name]||url.port!==String(PERSONAL_MODEL_PORTS[name])))||
      (name==="qwen35"&&spec.model_id!==QWEN_MODEL)||
      (name==="qwen35_teaching"&&spec.model_id!==QWEN_TEACHING_MODEL)||
      (name==="deepseek"&&!/^deepseek\/[a-zA-Z0-9._:-]+$/.test(spec.model_id)))reject("COMMAND_GATE_MODEL_ID_INVALID");
    if(!Number.isSafeInteger(spec.runtime_context_tokens)||spec.runtime_context_tokens<2||
       !Number.isSafeInteger(spec.max_output_tokens)||spec.max_output_tokens<1||spec.max_output_tokens>=spec.runtime_context_tokens)reject("COMMAND_GATE_BUDGET_INVALID");
    origins.add(url.origin);out[name]=Object.freeze({...spec,origin:url.origin});
  }
  return Object.freeze(out);
}
async function boundedJson(response,limit){
  const declared=Number(response.headers?.get?.("content-length"));
  if(Number.isFinite(declared)&&declared>limit){await response.body?.cancel?.();reject("COMMAND_GATE_RESPONSE_TOO_LARGE");}
  let raw;
  if(response.body&&typeof response.body[Symbol.asyncIterator]==="function"){
    const chunks=[];let bytes=0;
    for await(const chunk of response.body){
      const b=Buffer.from(chunk);bytes+=b.length;
      if(bytes>limit)reject("COMMAND_GATE_RESPONSE_TOO_LARGE");
      chunks.push(b);
    }
    raw=Buffer.concat(chunks).toString("utf8");
  }else{
    raw=await response.text();
    if(typeof raw!=="string"||Buffer.byteLength(raw,"utf8")>limit)reject("COMMAND_GATE_RESPONSE_TOO_LARGE");
  }
  try{return JSON.parse(raw);}catch{reject("COMMAND_GATE_RESPONSE_JSON_INVALID");}
}
function scopedPlanningDeliverableFormat(capability,options){
  const scope=options.planningRevisionSections;
  if(scope===undefined)return planningDeliverableResponseFormat(capability);
  let packet;try{packet=JSON.parse(options.user);}catch{reject("PERSONAL_PLANNING_REVISION_SCOPE_INVALID");}
  const feedback=packet?.planning_revision_data_only,prior=feedback?.prior_deliverable?.candidate,bindings=feedback?.review_claim_bindings??[];
  // Legacy callers without a scoped packet retain the old format, while
  // the actual product revision path supplies an exact bound input.
  if(!feedback)return planningDeliverableResponseFormat(capability,scope);
  if(!prior||!Array.isArray(prior.unknowns)||!Array.isArray(bindings)||!Array.isArray(packet.task?.evidence)||
     !prior.sections||Object.keys(prior.sections).length!==scope.length||scope.some(k=>!Object.hasOwn(prior.sections,k)))
    reject("PERSONAL_PLANNING_REVISION_SCOPE_INVALID");
  return planningDeliverableResponseFormat(capability,scope,{unknowns:prior.unknowns,claims:bindings.map(x=>x?.claim_digest),evidence:packet.task.evidence.map(e=>e?.evidence_id)});
}
// Native advisory content is an inner JSON string; keep the existing
// shape/error boundary, sharing its duplicate-free text parser with the
// planner so both contracts reject ambiguous structured result content.
function parseNativeAdvisoryObject(text){
  const parsed=parseStrictStructuredJson(text);
  if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw Error();
  return parsed;
}
function validateRequest(model,spec,{system,user,maxTokens,deadlineAt,signal,dataClass,thinkingOverride,reasoningBudgetTokens,outputEnvelope,reviewPositiveAllowed,reviewNegativeAllowed,reviewEvidenceIds,reviewCitationTarget,scoutWorkItem,scoutPageFinal,scoutRepairScope,reviewSourceScope,reviewSynthesis,researchAcquisition,researchKnowledgeExact,researchSourceTarget,researchQuoteLineIndices,researchRequirementItemIds,workItemRole,workItemStepKind,workItemEvidenceTools,promptCache,planningRevisionSections,mimoRoleStreaming,dasdNativeAdvisory,aiCoreInference}={},externalQualification){
  if(!spec)reject("COMMAND_MODEL_NOT_CONFIGURED");
  if(aiCoreInference!==undefined){if(dataClass!=="LOCAL_ONLY"||externalQualification!==false||model==="dasd4b"&&dasdNativeAdvisory!==true)reject("AI_CORE_INFERENCE_SUPPORT_REQUEST_INVALID");require("./core-inference-support.js").validateSupportRequest(aiCoreInference,model,maxTokens);}
  if(mimoRoleStreaming!==undefined&&(mimoRoleStreaming!==true||model!=="mimo9b"||dataClass!=="LOCAL_ONLY"||externalQualification!==false))reject("COMMAND_MIMO_ROLE_STREAM_INVALID");
  if(promptCache!==undefined&&(!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||typeof promptCache!=="boolean"))reject("COMMAND_PROMPT_CACHE_INVALID");
  let advisoryCase=false;
  if(outputEnvelope===PERSONAL_ADVISORY_ENVELOPE){try{advisoryCase=/^consult_[a-f0-9]{24}_(?:arbitrate|work_arbitrate)$/.test(JSON.parse(user)?.task?.case_id??"");}catch{}}
  if(dasdNativeAdvisory!==undefined&&(dasdNativeAdvisory!==true||model!=="dasd4b"||dataClass!=="LOCAL_ONLY"||externalQualification!==false||outputEnvelope!==PERSONAL_ADVISORY_ENVELOPE||!advisoryCase||thinkingOverride!==undefined||reasoningBudgetTokens!==undefined||maxTokens<=768))reject("COMMAND_DASD_NATIVE_ADVISORY_INVALID");
  if(outputEnvelope!=null&&!(([PERSONAL_PLANNER,"dasd4b"].includes(model)&&dataClass==="LOCAL_ONLY"&&advisoryCase&&outputEnvelope===PERSONAL_ADVISORY_ENVELOPE)||(localModel(model)&&outputEnvelope===WORK_ITEM_ENVELOPE)||(model===PERSONAL_PLANNER&&dataClass==="LOCAL_ONLY"&&[PERSONAL_PLAN_ENVELOPE,PERSONAL_DEVELOPMENT_SELECTION_ENVELOPE,PERSONAL_PLANNING_SELECTION_ENVELOPE,PERSONAL_DESIGN_DELIVERABLE_ENVELOPE,PERSONAL_PLAN_DELIVERABLE_ENVELOPE].includes(outputEnvelope))||(isPersonalModel(model)&&dataClass==="LOCAL_ONLY"&&[SCOUT_ACQUIRE_ENVELOPE,PERSONAL_CODE_SCOUT,PERSONAL_FINAL_CODE_SCOUT,PERSONAL_REVIEWER,PERSONAL_FINAL_REVIEWER,PERSONAL_PATCH_ENGINEER,PERSONAL_FINAL_PATCH_ENGINEER].includes(outputEnvelope))))reject("COMMAND_GATE_OUTPUT_ENVELOPE_INVALID");
  if(model==="dasd4b"&&(!advisoryCase||outputEnvelope!==PERSONAL_ADVISORY_ENVELOPE||dataClass!=="LOCAL_ONLY"||externalQualification!==false))reject("COMMAND_DASD_NATIVE_ADVISORY_INVALID");
  if(planningRevisionSections!==undefined){
    if(model!==PERSONAL_PLANNER||dataClass!=="LOCAL_ONLY"||![PERSONAL_DESIGN_DELIVERABLE_ENVELOPE,PERSONAL_PLAN_DELIVERABLE_ENVELOPE].includes(outputEnvelope))reject("PERSONAL_PLANNING_REVISION_SCOPE_INVALID");
    scopedPlanningDeliverableFormat(outputEnvelope===PERSONAL_DESIGN_DELIVERABLE_ENVELOPE?"design":"planning",{planningRevisionSections,user});
  }
  if(researchSourceTarget!==undefined&&(!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||outputEnvelope!==WORK_ITEM_ENVELOPE||typeof researchSourceTarget!=="string"||!/^(?:TRE|EVI)_[a-f0-9]{24}$/.test(researchSourceTarget)||scoutWorkItem!==undefined||reviewEvidenceIds!==undefined))reject("COMMAND_GATE_RESEARCH_SOURCE_TARGET_INVALID");
  if(researchQuoteLineIndices!==undefined&&(researchSourceTarget===undefined||!Array.isArray(researchQuoteLineIndices)||researchQuoteLineIndices.some(n=>!Number.isSafeInteger(n)||n<1)||new Set(researchQuoteLineIndices).size!==researchQuoteLineIndices.length))reject("COMMAND_GATE_RESEARCH_QUOTE_LINES_INVALID");
  if(researchRequirementItemIds!==undefined&&(!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||outputEnvelope!==WORK_ITEM_ENVELOPE||scoutWorkItem!==undefined||reviewEvidenceIds!==undefined||workItemRole!=="researcher"))reject("COMMAND_GATE_RESEARCH_REQUIREMENT_ITEM_IDS_INVALID");
  if(researchRequirementItemIds!==undefined)normalizeRequirementItemIds(researchRequirementItemIds);
  if(workItemEvidenceTools!==undefined&&(!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||outputEnvelope!==WORK_ITEM_ENVELOPE||!["causal_scout","diagnoser","patch_engineer","local_reviewer"].includes(workItemRole)||scoutWorkItem!==undefined||(workItemRole==="local_reviewer"?reviewEvidenceIds===undefined||reviewSourceScope===true:reviewEvidenceIds!==undefined)||researchSourceTarget!==undefined||researchRequirementItemIds!==undefined||workItemStepKind!==undefined||!Array.isArray(workItemEvidenceTools)||!workItemEvidenceTools.length||new Set(workItemEvidenceTools).size!==workItemEvidenceTools.length||workItemEvidenceTools.some(t=>typeof t!=="string"||!require("../control/role-contracts.js").getRoleContract(workItemRole).allowed_tools.includes(t))))reject("COMMAND_GATE_WORK_ITEM_EVIDENCE_TOOLS_INVALID");
  if(workItemStepKind!==undefined&&(workItemStepKind!=="synthesis"||outputEnvelope!==WORK_ITEM_ENVELOPE))reject("COMMAND_GATE_WORK_ITEM_STEP_KIND_INVALID");
  if(researchAcquisition!==undefined&&(researchAcquisition!==true||!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||outputEnvelope!==SCOUT_ACQUIRE_ENVELOPE))reject("COMMAND_GATE_RESEARCH_ACQUISITION_INVALID");
  if(researchKnowledgeExact!==undefined&&(researchKnowledgeExact!==true||researchAcquisition!==true))reject("COMMAND_GATE_RESEARCH_KB_EXACT_INVALID");
  if(scoutWorkItem!==undefined&&(scoutWorkItem!==true||!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||outputEnvelope!==WORK_ITEM_ENVELOPE||reviewEvidenceIds!==undefined))reject("COMMAND_GATE_SCOUT_WORK_ITEM_INVALID");
  if(scoutPageFinal!==undefined&&(scoutPageFinal!==true||scoutWorkItem!==true))reject("COMMAND_GATE_SCOUT_PAGE_PROTOCOL_INVALID");
  if(scoutRepairScope!==undefined&&(scoutPageFinal!==true||scoutWorkItem!==true||!["call_path","quote"].includes(scoutRepairScope)))reject("COMMAND_GATE_SCOUT_REPAIR_SCOPE_INVALID");
  if(reviewSynthesis!==undefined&&(reviewSynthesis!==true||reviewSourceScope!==undefined||!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||outputEnvelope!==WORK_ITEM_ENVELOPE||!Array.isArray(reviewEvidenceIds)||reviewEvidenceIds.length===0))reject("COMMAND_GATE_REVIEW_EVIDENCE_POLICY_INVALID");
  if(reviewSourceScope!==undefined&&(reviewSourceScope!==true||!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||outputEnvelope!==WORK_ITEM_ENVELOPE||!Array.isArray(reviewEvidenceIds)||reviewEvidenceIds.length!==1))reject("COMMAND_GATE_REVIEW_EVIDENCE_POLICY_INVALID");
  if(reviewNegativeAllowed!==undefined&&(typeof reviewNegativeAllowed!=="boolean"||!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||(![PERSONAL_REVIEWER,PERSONAL_FINAL_REVIEWER].includes(outputEnvelope)&&!(outputEnvelope===WORK_ITEM_ENVELOPE&&reviewEvidenceIds!==undefined))))reject("COMMAND_GATE_REVIEW_VERDICT_POLICY_INVALID");
  if(reviewPositiveAllowed!==undefined&&(typeof reviewPositiveAllowed!=="boolean"||!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||(![PERSONAL_REVIEWER,PERSONAL_FINAL_REVIEWER].includes(outputEnvelope)&&!(outputEnvelope===WORK_ITEM_ENVELOPE&&reviewEvidenceIds!==undefined))))reject("COMMAND_GATE_REVIEW_VERDICT_POLICY_INVALID");
  if(reviewEvidenceIds!==undefined&&(!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||![WORK_ITEM_ENVELOPE,PERSONAL_REVIEWER,PERSONAL_FINAL_REVIEWER].includes(outputEnvelope)||!Array.isArray(reviewEvidenceIds)||reviewEvidenceIds.some(id=>typeof id!=="string"||! /^(?:EVI|TRE)_[a-f0-9]{24}$/.test(id))))reject("COMMAND_GATE_REVIEW_EVIDENCE_POLICY_INVALID");
  if(reviewCitationTarget!==undefined&&(!isPersonalModel(model)||dataClass!=="LOCAL_ONLY"||outputEnvelope!==PERSONAL_FINAL_REVIEWER||!reviewCitationTarget||typeof reviewCitationTarget!=="object"||Array.isArray(reviewCitationTarget)||Object.keys(reviewCitationTarget).sort().join(",")!=="evidence_id,verdict"||!Array.isArray(reviewEvidenceIds)||!reviewEvidenceIds.includes(reviewCitationTarget.evidence_id)||new Set(reviewEvidenceIds).size<2||!["PASS","APPROVED","ACCEPTED","FAIL","REJECTED"].includes(reviewCitationTarget.verdict)))reject("COMMAND_GATE_REVIEW_CITATION_TARGET_INVALID");
  if(model==="deepseek"&&(!externalQualification||dataClass!=="SYNTHETIC_QUALIFICATION"))reject("COMMAND_EXTERNAL_DATA_NOT_ADMITTED");
  if(thinkingOverride!==undefined&&(typeof thinkingOverride!=="boolean"||model==="deepseek"))reject("COMMAND_THINKING_OPTION_INVALID");
  if(reasoningBudgetTokens!==undefined){
    if(!localModel(model)||dataClass!=="LOCAL_ONLY"||!Number.isSafeInteger(reasoningBudgetTokens)||reasoningBudgetTokens>spec.runtime_context_tokens)reject("COMMAND_REASONING_BUDGET_INVALID");
    if(isPersonalModel(model)){
      // The native personal Gate requires a Core-owned explicit reserve.
      // Zero is a valid intent, but no caller can override the automatic
      // owner plan or request more reasoning than remains after reserve.
      if(!aiCoreInference||aiCoreInference.budget_mode!=="explicit"||reasoningBudgetTokens<0||
         !Number.isSafeInteger(maxTokens)||reasoningBudgetTokens>=maxTokens||
         reasoningBudgetTokens>maxTokens-aiCoreInference.answer_reserve_tokens)reject("COMMAND_REASONING_BUDGET_INVALID");
    }else if(reasoningBudgetTokens<1)reject("COMMAND_REASONING_BUDGET_INVALID");
    if(reasoningBudgetTokens>0&&thinkingOverride!==true)reject("COMMAND_REASONING_BUDGET_REQUIRES_THINKING");
  }
  if(!["LOCAL_ONLY","SYNTHETIC_QUALIFICATION"].includes(dataClass))reject("COMMAND_DATA_CLASS_INVALID");
  if(typeof system!=="string"||!system.trim()||typeof user!=="string"||!user.trim())reject("COMMAND_GATE_INPUT_INVALID");
  if(!Number.isSafeInteger(maxTokens)||maxTokens<1||maxTokens>spec.max_output_tokens)reject("COMMAND_GATE_BUDGET_INVALID");
  if(!Number.isSafeInteger(deadlineAt)||deadlineAt<=Date.now())reject("COMMAND_DEADLINE_EXPIRED");
  if(signal?.aborted)reject("COMMAND_CANCELLED");
}
function validateTeacherReceipt(value,effectId,{generation=null,requireSettled=false}={}){
  const ident=v=>typeof v==="string"&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(v);
  const hash=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
  const units=v=>Number.isSafeInteger(v)&&v>=0;
  if(!value||typeof value!=="object"||Array.isArray(value)||!((Object.keys(value).sort().join(",")==="charge_units,effect_id,execution_id,generation,maximum_units,origin,receipt_digest,schema,state")||(effectId?.startsWith("case-teacher-direct-")&&value.state==="SETTLED"&&Object.keys(value).sort().join(",")==="answer_digest,charge_units,effect_id,execution_id,generation,maximum_units,origin,receipt_digest,request_digest,schema,state"&&hash(value.answer_digest)&&hash(value.request_digest)))||
    value.schema!=="gace.ai-core.teacher-receipt/v1"||value.effect_id!==effectId||!ident(effectId)||!ident(value.execution_id)||
    !["chat","coordinator","teacher"].includes(value.origin)||!["RESERVED","DISPATCHED","UNKNOWN","SETTLED"].includes(value.state)||
    !units(value.maximum_units)||value.maximum_units===0||
    !(value.generation===null||ident(value.generation))||!(value.receipt_digest===null||hash(value.receipt_digest))||
    !(value.charge_units===null||units(value.charge_units)))reject("COMMAND_TEACHER_RECEIPT_INVALID");
  if(value.state==="SETTLED"&&(!ident(value.generation)||!hash(value.receipt_digest)||!units(value.charge_units)))reject("COMMAND_TEACHER_RECEIPT_INVALID");
  if(requireSettled&&(value.state!=="SETTLED"||value.generation!==generation||value.charge_units>value.maximum_units))reject("COMMAND_TEACHER_RECEIPT_INVALID");
  return Object.freeze({...value});
}
async function readTeacherCoverage({spec,needDigest,fetchImpl,apiKey,transport,signal,timeoutMs=15000}={}){
  if(!spec||typeof needDigest!=="string"||!/^[a-f0-9]{64}$/.test(needDigest)||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)reject("COMMAND_TEACHER_COVERAGE_REQUEST_INVALID");
  const deadline=AbortSignal.timeout(timeoutMs),abort=signal?AbortSignal.any([signal,deadline]):deadline;
  const response=await fetchImpl(spec.origin+"/internal/teacher/coverage",{method:"GET",headers:{authorization:"Bearer "+apiKey,"X-AI-Core-Need-Digest":needDigest},dispatcher:transport,signal:abort,redirect:"error"});
  if(!response?.ok||response.status!==200){await response?.body?.cancel?.();reject("COMMAND_TEACHER_COVERAGE_UNAVAILABLE",{status:response?.status??null});}
  return boundedJson(response,32768);
}
async function readTeacherReceipt({spec,effectId,fetchImpl,apiKey,transport,signal,timeoutMs=15000}={}){
  if(!spec||typeof effectId!=="string"||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(effectId)||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)reject("COMMAND_TEACHER_RECEIPT_REQUEST_INVALID");
  const deadline=AbortSignal.timeout(timeoutMs),abort=signal?AbortSignal.any([signal,deadline]):deadline;
  const response=await fetchImpl(spec.origin+"/internal/teacher/receipt",{method:"GET",headers:{authorization:"Bearer "+apiKey,"X-AI-Core-Effect-Id":effectId},dispatcher:transport,signal:abort,redirect:"error"});
  if(!response?.ok||response.status!==200){await response?.body?.cancel?.();reject("COMMAND_TEACHER_RECEIPT_UNAVAILABLE",{status:response?.status??null});}
  return validateTeacherReceipt(await boundedJson(response,16384),effectId);
}
function number(value){return typeof value==="number"&&Number.isFinite(value)&&value>=0?value:null;}
async function executeCommandModel({model,spec,options,fetchImpl,apiKey,transport,timeoutMs,externalQualification,queueWaitMs=0,gateAdmissionBudgetMs=0}){
  validateRequest(model,spec,options,externalQualification);
  const {system,user,maxTokens,signal}=options,started=performance.now();
  const nativeDasd=options.dasdNativeAdvisory===true;
  // Upstream trained with the helpful-assistant system prefix. Keep all existing
  // local authority and advisory constraints in the same system message.
  const wireSystem=nativeDasd&&options.aiCoreInference===undefined?"You are a helpful assistant.\n"+system:system;
  let dispatchMaxTokens=maxTokens;
  // The admitted Core owns native request context/Thinking capacity. Its
  // exact requested ceiling must survive the wire; the old static step
  // clamp is only a legacy compatibility policy. Structural work-item
  // output bounds, explicit lower ceilings, wall and admission remain.
  if(options.aiCoreInference===undefined&&options.outputEnvelope===WORK_ITEM_ENVELOPE&&maxTokens===spec.max_output_tokens){
    const stepRole=resolveWorkItemStepRole(options);
    const stepKind=resolveWorkItemStepKind(options);
    try{dispatchMaxTokens=Math.min(maxTokens,workItemStepMaxTokens(stepRole,stepKind));}
    catch{dispatchMaxTokens=Math.min(maxTokens,workItemStepMaxTokens("diagnoser",stepKind));}
  }
  let {deadlineAt}=options;
  if(!Number.isSafeInteger(gateAdmissionBudgetMs)||gateAdmissionBudgetMs<0||(gateAdmissionBudgetMs>0&&(!isPersonalModel(model)||options.dataClass!=="LOCAL_ONLY")))reject("COMMAND_GATE_ADMISSION_BUDGET_INVALID");
  let extraAdmission=gateAdmissionBudgetMs,attemptTimeoutSignal=null,confirmedGateWaitMs=0;
  const remaining=Math.min(timeoutMs,deadlineAt-Date.now());
  if(remaining<=0)reject("COMMAND_DEADLINE_EXPIRED");
  const hardDeadline=Date.now()+remaining+extraAdmission;
  const deadlineSignal=AbortSignal.timeout(Math.max(1,Math.floor(remaining+extraAdmission)));
  const abort=signal?AbortSignal.any([signal,deadlineSignal]):deadlineSignal;
  const headers={authorization:"Bearer "+apiKey,"content-type":"application/json",accept:"application/json"};
  let dispatched=false,postOutcomePending=false;
  try{
    const identityResponse=await fetchImpl(spec.origin+"/v1/models",{method:"GET",headers,dispatcher:transport,signal:abort,redirect:"error"});
    if(!identityResponse?.ok||identityResponse.status!==200){await identityResponse?.body?.cancel?.();reject("COMMAND_GATE_IDENTITY_HTTP",{status:identityResponse?.status??null});}
    const identity=await boundedJson(identityResponse,16384);
    if(identity?.object!=="list"||!Array.isArray(identity.data)||identity.data.length!==1||identity.data[0]?.object!=="model"||identity.data[0]?.id!==spec.model_id)reject("COMMAND_GATE_IDENTITY_MISMATCH");
    if(abort.aborted||Date.now()>=deadlineAt)reject(signal?.aborted?"COMMAND_CANCELLED":"COMMAND_DEADLINE_EXPIRED");
    const body={model:spec.model_id,messages:[{role:"system",content:wireSystem},{role:"user",content:user}],max_tokens:dispatchMaxTokens,...(options.aiCoreInference===undefined?{temperature:0}:{}),stream:false,response_format:options.outputEnvelope===WORK_ITEM_ENVELOPE?selectWorkItemResponseFormat(options):options.outputEnvelope===PERSONAL_ADVISORY_ENVELOPE?personalAdvisoryResponseFormat():options.outputEnvelope===PERSONAL_PLAN_ENVELOPE?personalPlanResponseFormat():options.outputEnvelope===PERSONAL_DEVELOPMENT_SELECTION_ENVELOPE?developmentSelectionResponseFormat(JSON.parse(user).task.instruction):options.outputEnvelope===PERSONAL_PLANNING_SELECTION_ENVELOPE?planningSelectionResponseFormat():options.outputEnvelope===PERSONAL_DESIGN_DELIVERABLE_ENVELOPE?scopedPlanningDeliverableFormat("design",options):options.outputEnvelope===PERSONAL_PLAN_DELIVERABLE_ENVELOPE?scopedPlanningDeliverableFormat("planning",options):options.outputEnvelope===SCOUT_ACQUIRE_ENVELOPE?(options.researchAcquisition===true?researcherAcquisitionResponseFormat({knowledgeExact:options.researchKnowledgeExact===true}):{type:"json_object",schema:personalToolRequestSchema()}):options.outputEnvelope===PERSONAL_FINAL_CODE_SCOUT?personalFinalCodeScoutResponseFormat():options.outputEnvelope===PERSONAL_CODE_SCOUT?personalCodeScoutResponseFormat():options.outputEnvelope===PERSONAL_REVIEWER?personalReviewerResponseFormat(false,options.reviewPositiveAllowed!==false,options.reviewEvidenceIds??null,options.reviewNegativeAllowed!==false):options.outputEnvelope===PERSONAL_FINAL_REVIEWER?personalReviewerResponseFormat(true,options.reviewPositiveAllowed!==false,options.reviewEvidenceIds??null,options.reviewNegativeAllowed!==false,options.reviewCitationTarget??null):options.outputEnvelope===PERSONAL_PATCH_ENGINEER?personalPatchEngineerResponseFormat():options.outputEnvelope===PERSONAL_FINAL_PATCH_ENGINEER?personalPatchEngineerResponseFormat(true):{type:"json_object"},...(options.reasoningBudgetTokens===undefined?{}:{reasoning_budget_tokens:options.reasoningBudgetTokens})};
    // Qwen candidate template is known from the current GGUF qualification
    // design. Do not assume the external provider accepts llama.cpp settings.
    if((localModel(model)||model==="qwen35_teaching")&&(options.aiCoreInference===undefined||options.thinkingOverride!==undefined))body.chat_template_kwargs={enable_thinking:options.thinkingOverride===true};
    if(options.promptCache!==undefined)body.cache_prompt=options.promptCache;
    if(options.mimoRoleStreaming===true||nativeDasd){body.stream=true;body.stream_options={include_usage:true};}
    if(nativeDasd){if(options.aiCoreInference===undefined){body.temperature=1;body.top_p=1;body.chat_template_kwargs={enable_thinking:true};}if(options.aiCoreInference?.budget_mode!=="native_ceiling")body.reasoning_budget_tokens=dispatchMaxTokens-768;}
    if(options.aiCoreInference!==undefined)body.ai_core_inference=require("./core-inference-support.js").validateSupportRequest(options.aiCoreInference,model,dispatchMaxTokens);
    const requestHeaders={...headers,"X-AI-Core-Client":"debug-ai",...(options.mimoRoleStreaming===true||nativeDasd?{accept:"text/event-stream"}:{}),...(nativeDasd&&options.aiCoreInference?.budget_mode!=="native_ceiling"?{"X-AI-Core-Answer-Reserve-Tokens":"768"}:{})};
    // Local inference joins the existing bounded admission queue before dispatch.
    // Keep the original absolute deadline; never replay an ambiguous POST.
    const admissionDeadline=()=>Math.min(hardDeadline,deadlineAt+extraAdmission);
    const updateAdmissionWindow=()=>{
      const waitMs=Math.min(30000,Math.max(0,Math.floor(admissionDeadline()-Date.now())-1000));
      if(waitMs>0)requestHeaders["X-AI-Core-Wait-Ms"]=String(waitMs);
      else delete requestHeaders["X-AI-Core-Wait-Ms"];
      return waitMs;
    };
    if(localModel(model))updateAdmissionWindow();
    if(model==="dasd4b"&&!nativeDasd){
      const {executeBoundedReasoningForCommand}=require("./bounded-reasoning.js");
      for(;;){
        const waitMs=localModel(model)?updateAdmissionWindow():0;
        const attemptStarted=Date.now();
        const attemptDeadline=Math.min(hardDeadline,deadlineAt+Math.min(waitMs,extraAdmission));
        if(attemptDeadline<=attemptStarted)reject("COMMAND_DEADLINE_EXPIRED");
        attemptTimeoutSignal=AbortSignal.timeout(Math.max(1,attemptDeadline-attemptStarted));
        const attemptSignal=AbortSignal.any([abort,attemptTimeoutSignal]);
        try{
          const bounded=await executeBoundedReasoningForCommand({model,spec,options,fetchImpl,apiKey,transport,signal:attemptSignal,headersBase:requestHeaders,responseFormat:body.response_format,budgetOverrides:options.boundedReasoning});
          const elapsed=Math.max(0,Math.floor(performance.now()-started));
          const knownPhaseTotal=key=>{const phases=bounded.bounded_reasoning?.phases||[];return phases.length&&phases.every(p=>Number.isFinite(p[key])&&p[key]>=0)?phases.reduce((n,p)=>n+p[key],0):null;};
          const telemetry={queue_wait_ms:queueWaitMs+confirmedGateWaitMs,upstream_request_wall_ms:Math.max(0,elapsed-confirmedGateWaitMs),role_wall_ms:queueWaitMs+elapsed,prompt_tokens:knownPhaseTotal("prompt_tokens"),completion_tokens:knownPhaseTotal("completion_tokens"),total_tokens:knownPhaseTotal("total_tokens"),...((bounded.bounded_reasoning?.phases||[]).length?{dispatch_phase_receipts:bounded.bounded_reasoning.phases.map(p=>({phase:p.phase,request_body_sha256:p.request_body_sha256,system_prompt_sha256:p.system_prompt_sha256,user_prompt_sha256:p.user_prompt_sha256,prompt_tokens:p.prompt_tokens,completion_tokens:p.completion_tokens,total_tokens:p.total_tokens}))}:{}),prefix_hash:createHash("sha256").update(system).digest("hex"),prompt_cache_requested:options.promptCache??null};
          if(bounded.finish_reason!=="stop"||typeof bounded.content!=="string"||!bounded.content.trim()){
            reject("COMMAND_GATE_INCOMPLETE_RESPONSE",{telemetry,completion_kind:"REASONING_ONLY"});
          }
          if(options.outputEnvelope===WORK_ITEM_ENVELOPE){
            try{validateWorkItemEnvelopeBounds(parseWorkItemContent(bounded.content,telemetry,bounded.local_context_budget),options);}catch(error){
              if(error instanceof CommandGateError)throw error;
              reject("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",{telemetry});
            }
          }
          return {content:bounded.content,model_id:spec.model_id,telemetry,...(bounded.local_context_budget?{local_context_budget:bounded.local_context_budget}:{})};
        }catch(error){
          if(error?.code==="CHAT_GATE_HTTP"||error?.code==="CHAT_STREAM_HTTP"){
            const status=error.meta?.status??429;
            const code=error.meta?.upstream_reported_code;
            const eligible=localModel(model)&&status===429&&error.meta?.phase===1&&error.meta.confirmed_admission===true&&code==="ADMISSION_DEADLINE_EXPIRED"&&waitMs>0&&!abort.aborted&&admissionDeadline()-Date.now()>1000;
            if(!eligible){const recovery=require("./chat-model-gate.js").validateReportedGenerationRecovery(error?.meta?.upstream_generation_recovery,code);const ambiguousAdmission=isPersonalModel(model)&&status===429&&code==="ADMISSION_DEADLINE_EXPIRED"&&error.meta?.confirmed_admission!==true;reject("COMMAND_GATE_INFERENCE_HTTP",{status,code,...(recovery?{dispatch_mode:"model_gates",upstream_reported_code:code,upstream_generation_recovery:recovery,...(require("./chat-model-gate.js").validateReportedTransportFailurePhase(error.meta.upstream_transport_failure_phase,recovery,code)?{upstream_transport_failure_phase:error.meta.upstream_transport_failure_phase}:{}),dispatch_started:true,retryable:false}:ambiguousAdmission?{dispatch_mode:"model_gates",upstream_reported_code:code,dispatch_started:true,retryable:false,outcome_unknown:true}:{})});}
            const transfer=()=>{const spent=Math.min(extraAdmission,Math.max(0,Date.now()-attemptStarted-transferred));transferred+=spent;extraAdmission-=spent;deadlineAt+=spent;confirmedGateWaitMs+=spent;};
            let transferred=0;transfer();
            try{await require("node:timers/promises").setTimeout(Math.min(250,Math.max(1,admissionDeadline()-Date.now()-1000)),undefined,{signal:abort});}
            catch(transferErr){throw transferErr;}
            transfer();
            if(abort.aborted||admissionDeadline()-Date.now()<=1000)reject("COMMAND_DEADLINE_EXPIRED");
            continue;
          }
          if(error?.code==="DASD_REASONING_BUDGET_EXHAUSTED_NO_ANSWER")reject("COMMAND_GATE_INCOMPLETE_RESPONSE",{completion_kind:"REASONING_ONLY",bounded_reasoning:error.meta?.bounded_reasoning??null});
          throw error;
        }
      }
    }
    if(model==="deepseek"){
      requestHeaders["X-AI-Core-Data-Class"]=options.dataClass;
      if(options.effectId!=null){
        if(typeof options.effectId!=="string"||! /^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(options.effectId))reject("COMMAND_EFFECT_ID_INVALID",{dispatch_started:false});
        requestHeaders["X-AI-Core-Effect-Id"]=options.effectId;
      }
    }
    let expectedBinding=null;
    if(model==="qwen35"){try{expectedBinding=bindExpectedWeight(requestHeaders,options.expectedWeightBinding);}catch(error){reject(error.code||"INFERENCE_WEIGHT_BINDING_INVALID");}}
    else if(options.expectedWeightBinding!=null)reject("INFERENCE_WEIGHT_BINDING_INVALID");
    dispatched=true;
    let envelope,weightIdentity=null,localBudget=null,recovered=false,streamInfo=null;
    let inferenceSupportReceipt=null,inferenceAuditReceipt=null;
    const serialized=JSON.stringify(body);
    try{
      let response;
      for(;;){
        // Only this exact private Gate error proves that acquire_wait ended
        // before backend dispatch. All other failures retain the existing
        // unknown-outcome/no-replay behavior (including paid requests).
        const waitMs=localModel(model)?updateAdmissionWindow():0;
        const attemptStarted=Date.now();
        const attemptDeadline=Math.min(hardDeadline,deadlineAt+Math.min(waitMs,extraAdmission));
        if(attemptDeadline<=attemptStarted)reject("COMMAND_DEADLINE_EXPIRED");
        attemptTimeoutSignal=AbortSignal.timeout(Math.max(1,attemptDeadline-attemptStarted));
        const attemptSignal=AbortSignal.any([abort,attemptTimeoutSignal]);
        await options.dispatchBudget?.({kind:"MODEL_REQUEST"});
        postOutcomePending=true;
        response=await fetchImpl(spec.origin+"/v1/chat/completions",{method:"POST",headers:{...requestHeaders},body:serialized,dispatcher:transport,signal:attemptSignal,redirect:"error"});
        if(response?.ok&&response.status===200){deadlineAt=attemptDeadline;break;}
        if(model==="deepseek"){await response?.body?.cancel?.();reject("COMMAND_GATE_INFERENCE_HTTP",{status:response?.status??null});}
        const diagnostic=await readGateErrorDiagnostics(response),code=diagnostic.code;
        const measured=localModel(model)&&response?.status===422&&diagnostic.token_budget?.requested_max_tokens===dispatchMaxTokens?diagnostic.token_budget:null;
        const contextRefusal=localModel(model)&&measured?require("./core-inference-support.js").readContextRefusal(response,model,body,measured,code):null;
        const eligible=localModel(model)&&response?.status===429&&diagnostic.confirmed_admission===true&&waitMs>0&&!abort.aborted&&admissionDeadline()-Date.now()>1000;
        if(!eligible){const ambiguousCompletion=isPersonalModel(model)&&response?.status===502&&(!body.stream&&code==="UPSTREAM_COMPLETION_CONTRACT_INVALID"||body.stream&&code==="UPSTREAM_STREAM_CONTRACT_INVALID");const ambiguousAdmission=isPersonalModel(model)&&response?.status===429&&code==="ADMISSION_DEADLINE_EXPIRED"&&!diagnostic.confirmed_admission;reject("COMMAND_GATE_INFERENCE_HTTP",{status:response?.status??null,upstream_reported_code:code,...(localModel(model)?{dispatch_mode:"model_gates",upstream_token_budget:measured,...(contextRefusal?{upstream_context_refusal:contextRefusal}:{}),...(diagnostic.recovery?{upstream_generation_recovery:diagnostic.recovery,...(diagnostic.transport_failure_phase?{upstream_transport_failure_phase:diagnostic.transport_failure_phase}:{}),dispatch_started:true,retryable:false}:ambiguousCompletion||ambiguousAdmission?{dispatch_started:true,retryable:false,outcome_unknown:true}:{})}:{})});}
        // Only an exact pre-dispatch refusal may debit the existing queue
        // allowance. A successful, cancelled or ambiguous POST is never replayed.
        // The original aggregate wall boundary remains fixed.
        postOutcomePending=false;
        const transfer=()=>{const spent=Math.min(extraAdmission,Math.max(0,Date.now()-attemptStarted-transferred));transferred+=spent;extraAdmission-=spent;deadlineAt+=spent;confirmedGateWaitMs+=spent;};
        let transferred=0;transfer();
        try{await require("node:timers/promises").setTimeout(Math.min(250,Math.max(1,admissionDeadline()-Date.now()-1000)),undefined,{signal:abort});}
        catch(error){throw error;}
        transfer();
        if(abort.aborted||admissionDeadline()-Date.now()<=1000)reject("COMMAND_DEADLINE_EXPIRED");
      }
      if(localModel(model)){try{weightIdentity=readInferenceWeightIdentity(response,model,spec.model_id,expectedBinding);localBudget=readLocalTokenBudget(response,dispatchMaxTokens);if(options.aiCoreInference!==undefined){inferenceSupportReceipt=require("./core-inference-support.js").readSupportReceipt(response,model,body,localBudget);inferenceAuditReceipt=require("./core-inference-support.js").readAuditReceipt(response,body,model);}}catch(error){await response.body?.cancel?.();reject(error.code||"INFERENCE_WEIGHT_IDENTITY_INVALID",body.stream&&isPersonalModel(model)&&options.aiCoreInference!==undefined?{dispatch_mode:"model_gates",dispatch_started:true,retryable:false,outcome_unknown:true}:{});}}
      if(options.mimoRoleStreaming===true||nativeDasd){
        try{streamInfo=await readStream(response,spec.model_id,()=>{},{includeMetrics:true,commandEnvelope:true,trustTerminalFailure:Boolean(inferenceSupportReceipt&&isPersonalModel(model))});}
        catch(error){
          if(signal?.aborted||abort.aborted||attemptTimeoutSignal?.aborted)throw error;
          const recovery=localModel(model)?require("./chat-model-gate.js").validateReportedGenerationRecovery(error?.meta?.upstream_generation_recovery,error?.meta?.upstream_reported_code):null;
          const terminal=inferenceSupportReceipt&&isPersonalModel(model)?require("./chat-model-gate.js").validateReportedTerminalFailure(error?.meta?.upstream_terminal_failure,error?.meta?.upstream_reported_code):null;
          reject("COMMAND_GATE_STREAM_INVALID",{stream_error_code:typeof error?.code==="string"&&/^CHAT_STREAM_[A-Z_]+$/.test(error.code)?error.code:null,...(recovery?{dispatch_mode:"model_gates",upstream_reported_code:error.meta.upstream_reported_code,upstream_generation_recovery:recovery,...(require("./chat-model-gate.js").validateReportedTransportFailurePhase(error.meta.upstream_transport_failure_phase,recovery,error.meta.upstream_reported_code)?{upstream_transport_failure_phase:error.meta.upstream_transport_failure_phase}:{})}:terminal?{dispatch_mode:"model_gates",upstream_reported_code:error.meta.upstream_reported_code,upstream_terminal_failure:terminal}:{}),dispatch_started:true,retryable:false,...(localModel(model)&&!terminal?{outcome_unknown:true}:{})});
        }
        envelope={model:spec.model_id,choices:[{finish_reason:streamInfo.finish_reason,message:{content:streamInfo.content}}],usage:streamInfo.usage,timings:streamInfo.timings};
      }else envelope=await boundedJson(response,2*1024*1024);
    }catch(original){
      // Recover a lost settled response through the same private Gate. This
      // endpoint is read-only and requires the identical body/effect. Never
      // retry /v1/chat/completions or move a paid dispatch to another provider.
      const remainingRecovery=Math.min(15000,deadlineAt-Date.now());
      if(model!=="deepseek"||!options.effectId||signal?.aborted||remainingRecovery<=0)throw original;
      const limit=AbortSignal.timeout(Math.max(1,Math.floor(remainingRecovery)));
      const recoverySignal=signal?AbortSignal.any([signal,limit]):limit;
      try{
        const readback=await fetchImpl(spec.origin+"/internal/teacher/result",{method:"POST",headers:requestHeaders,body:serialized,dispatcher:transport,signal:recoverySignal,redirect:"error"});
        if(!readback?.ok||readback.status!==200){await readback?.body?.cancel?.();throw original;}
        envelope=await boundedJson(readback,2*1024*1024);
        validateTeacherReceipt(envelope.teacher_receipt,options.effectId,{generation:envelope.id,requireSettled:true});
        recovered=true;
      }catch{throw original;}
    }
    if(signal?.aborted||(!recovered&&abort.aborted)||Date.now()>=deadlineAt)reject(signal?.aborted?"COMMAND_CANCELLED":"COMMAND_DEADLINE_EXPIRED");
    // Never settle usage or return choices from a contradictory personal JSON
    // envelope. An ordinary HTTP200 is not a verified terminal failure receipt.
    if(!body.stream&&isPersonalModel(model)&&envelope&&Object.hasOwn(envelope,"error")&&envelope.error!==null)reject("COMMAND_GATE_RESPONSE_INVALID",{dispatch_mode:"model_gates",dispatch_started:true,retryable:false,outcome_unknown:true});
    if(envelope.model!==spec.model_id)reject("COMMAND_GATE_RESPONSE_MODEL_MISMATCH");
    if(!Array.isArray(envelope.choices)||envelope.choices.length!==1)reject("COMMAND_GATE_RESPONSE_INVALID");
    const teacherReceipt=model==="deepseek"&&options.effectId?validateTeacherReceipt(envelope.teacher_receipt,options.effectId,{generation:envelope.id,requireSettled:true}):null;
    const choice=envelope.choices[0],content=choice?.message?.content,usage=envelope.usage;
    const elapsed=Math.max(0,Math.floor(performance.now()-started));
    const normalizedUsage=isPersonalModel(model)?require("./provider-telemetry.js").normalizeProviderUsage(usage):usage;
    const telemetry={queue_wait_ms:queueWaitMs+confirmedGateWaitMs,upstream_request_wall_ms:Math.max(0,elapsed-confirmedGateWaitMs),role_wall_ms:queueWaitMs+elapsed,prompt_tokens:number(normalizedUsage?.prompt_tokens),completion_tokens:number(normalizedUsage?.completion_tokens),total_tokens:number(normalizedUsage?.total_tokens),...(localModel(model)?{request_body_sha256:createHash("sha256").update(serialized).digest("hex"),system_prompt_sha256:createHash("sha256").update(wireSystem).digest("hex"),user_prompt_sha256:createHash("sha256").update(user).digest("hex"),prefix_hash:createHash("sha256").update(wireSystem).digest("hex"),prompt_cache_requested:options.promptCache??null,...require("./provider-telemetry.js").providerTimingTelemetry(envelope),thinking_tokens:number(normalizedUsage?.thinking_tokens),claimed_applied:typeof usage?.claimed_applied==="boolean"?usage.claimed_applied:null}:{}),cost:teacherReceipt?teacherReceipt.charge_units/1e12:number(usage?.cost)};
    if(inferenceSupportReceipt){telemetry.ai_core_inference_support=inferenceSupportReceipt;telemetry.ai_core_usage_alignment=require("./core-inference-support.js").usageAlignment(inferenceSupportReceipt,usage);}
    if(inferenceAuditReceipt)telemetry.ai_core_inference_audit=inferenceAuditReceipt;
    await options.dispatchBudget?.({kind:"MODEL_USAGE",total_tokens:Number.isSafeInteger(telemetry.total_tokens)?telemetry.total_tokens:null});
    if(nativeDasd){
      // Request, reported count and native application are separate claims.
      // Require Core's actual context receipt; a native request sent through
      // an older Gate is not an admitted native advisory result.
      telemetry.dasd_native_advisory={requested_generation_tokens:dispatchMaxTokens,requested_reasoning_budget_tokens:inferenceSupportReceipt?.reasoning_budget_tokens??body.reasoning_budget_tokens,answer_reserve_tokens:inferenceSupportReceipt?.answer_reserve_tokens??768,effective_generation_tokens:localBudget?.effective_max_tokens??null,context_tokens:localBudget?.context_tokens??null,thinking_tokens:telemetry.thinking_tokens??null,provider_claimed_applied:telemetry.claimed_applied??null,application_status:"UNCONFIRMED"};
      if(!localBudget||localBudget.effective_max_tokens<dispatchMaxTokens)reject("COMMAND_DASD_NATIVE_CONTEXT_UNCONFIRMED",{telemetry,dispatch_started:true,retryable:false});
      if(typeof content==="string"&&/<\/?think(?:\s|>)/i.test(content))reject("COMMAND_DASD_NATIVE_REASONING_NOT_SEPARATED",{telemetry,dispatch_started:true,retryable:false});
      // Do not expose plain-text, malformed or raw-thought output to the
      // planner or durable command record. Semantic validation is still owned
      // by the existing PERSONAL_COMMAND_ADVISORY_V1 validator.
      if(choice?.finish_reason==="stop"&&typeof content==="string"&&content.trim()){
        try{parseNativeAdvisoryObject(content);}
        catch{reject("COMMAND_DASD_NATIVE_ADVISORY_RESPONSE_INVALID",{telemetry,dispatch_started:true,retryable:false});}
      }
    }
    if(choice?.finish_reason!=="stop"||typeof content!=="string"||!content.trim()||choice?.message?.tool_calls?.length||streamInfo?.unexpected_tool_call){
      const completion_kind=choice?.finish_reason==="length"?"OUTPUT_LIMIT":(choice?.message?.tool_calls?.length||streamInfo?.unexpected_tool_call)?"UNEXPECTED_TOOL_CALL":typeof content!=="string"||!content.trim()?(streamInfo?.reasoning_present||typeof choice?.message?.reasoning_content==="string"&&choice.message.reasoning_content.trim()?"REASONING_ONLY":"EMPTY_FINAL"):"OTHER_FINISH";
      const details=usage?.completion_tokens_details;
      const reasoningAliases=[...(usage&&Object.hasOwn(usage,"thinking_tokens")?[usage.thinking_tokens]:[]),...(details&&Object.hasOwn(details,"reasoning_tokens")?[details.reasoning_tokens]:[])];
      const reportedThinking=reasoningAliases.length&&Number.isSafeInteger(telemetry.completion_tokens)&&reasoningAliases.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=telemetry.completion_tokens&&n===reasoningAliases[0])?reasoningAliases[0]:null;
      const plannerOutputLimit=model==="deepseek4b"&&completion_kind==="OUTPUT_LIMIT"&&[PERSONAL_PLAN_ENVELOPE,PERSONAL_DEVELOPMENT_SELECTION_ENVELOPE,PERSONAL_PLANNING_SELECTION_ENVELOPE].includes(options.outputEnvelope)?
        {output_family:options.outputEnvelope,finish_reason:"length",requested_max_tokens:maxTokens,wire_max_tokens:body.max_tokens,effective_max_tokens:localBudget?.effective_max_tokens??null,context_tokens:localBudget?.context_tokens??null,reasoning_budget_tokens:inferenceSupportReceipt?.reasoning_budget_tokens??body.reasoning_budget_tokens??null,answer_reserve_tokens:inferenceSupportReceipt?.answer_reserve_tokens??null,reasoning_budget_status:inferenceSupportReceipt?.reasoning_budget_status??"UNCONFIRMED",thinking_tokens:reportedThinking,total_tokens:telemetry.total_tokens??null}:null;
      reject("COMMAND_GATE_INCOMPLETE_RESPONSE",{telemetry,completion_kind,work_item_step_max_tokens:options.outputEnvelope===WORK_ITEM_ENVELOPE?dispatchMaxTokens:null,...(localBudget?{local_context_budget:localBudget}:{}),...(plannerOutputLimit?{planner_output_limit:plannerOutputLimit}:{})});
    }
    if(options.outputEnvelope===WORK_ITEM_ENVELOPE){
      try{validateWorkItemEnvelopeBounds(parseWorkItemContent(content,telemetry,localBudget),options);}catch(error){
        if(error instanceof CommandGateError)throw error;
        reject("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",{telemetry,...(localBudget?{local_context_budget:localBudget}:{})});
      }
    }
    return {content,finish_reason:choice?.finish_reason??null,model_id:spec.model_id,telemetry,...(localBudget?{local_context_budget:localBudget}:{}),...(model==="deepseek"&&options.effectId?{effect_id:options.effectId,provider_generation:typeof envelope.id==="string"?envelope.id:null,teacher_receipt:teacherReceipt}:{}),...(weightIdentity?{weight_identity:weightIdentity}:{})};
  }catch(error){
    // No automatic retry after a paid/ambiguous request, and no upstream
    // response body, credentials or raw reasoning exposed to the caller.
    if(error instanceof CommandGateError||error?.outcome_unknown===true||/^(?:RUN_BUDGET_|PERSONAL_CONTROL_POLICY_|EPOCH_FENCED)/.test(error?.code||""))throw error;
    reject(signal?.aborted?"COMMAND_CANCELLED":(deadlineSignal.aborted||attemptTimeoutSignal?.aborted)?"COMMAND_DEADLINE_EXPIRED":"COMMAND_GATE_TRANSPORT_FAILED",{dispatch_started:dispatched,...(localModel(model)&&postOutcomePending?{outcome_unknown:true,retryable:false,dispatch_mode:"model_gates"}:{})});
  }
}
module.exports={WORK_ITEM_RESPONSE_BOUNDS,scopedComparisonRowLimit,researcherRecoveryWorkItemResponseFormat,researcherSourceWorkItemResponseFormat,researcherAcquisitionResponseFormat,personalPatchEngineerResponseFormat,PERSONAL_PATCH_ENGINEER,PERSONAL_FINAL_PATCH_ENGINEER,scoutWorkItemResponseFormat,reviewerWorkItemResponseFormat,PERSONAL_REVIEWER,PERSONAL_FINAL_REVIEWER,personalReviewerResponseFormat,PERSONAL_CODE_SCOUT,personalCodeScoutResponseFormat,PERSONAL_FINAL_CODE_SCOUT,personalFinalCodeScoutResponseFormat,QWEN_MODEL,normalizeCommandModelGates,validateRequest,executeCommandModel,validateWorkItemEnvelopeBounds,resolveWorkItemStepRole,validateTeacherReceipt,readTeacherReceipt,readTeacherCoverage};
