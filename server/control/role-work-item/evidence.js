"use strict";
const {assertEvidenceRecord,evidenceIds}=require("../evidence-registry.js");
const {mergeEvidenceIds}=require("../tool-loop.js");

function validateEvidenceRecords(records){
  const list=Array.isArray(records)?records:[];
  for(const record of list)assertEvidenceRecord(record);
  return list;
}
function mergeBaseEvidenceWithRecords(baseEvidenceIds,records){
  return mergeEvidenceIds(baseEvidenceIds,evidenceIds(validateEvidenceRecords(records)));
}
function evidencePromptView(records){
  return (Array.isArray(records)?records:[]).map(record=>{
    if(!record||typeof record!=="object")return record;
    const {integrity,...view}=record;
    return view;
  });
}
function personalReviewerModelEvidenceIds(admitted,requested){
  const selected=Array.isArray(requested)&&requested.every(id=>admitted.includes(id))?requested:admitted;
  return [...new Set(selected.filter(id=>typeof id==="string"&&/^(?:EVI|TRE)_[a-f0-9]{24}$/.test(id)))];
}
function workItemEvidenceRequests(progress,admittedTools=[]){
  if(!Object.hasOwn(progress||{},"missing_evidence_requests"))return [];
  const rows=progress.missing_evidence_requests,allowed=new Set(admittedTools),seen=new Set();
  if(!Array.isArray(rows)||rows.length<1||rows.length>3||Buffer.byteLength(JSON.stringify(rows),"utf8")>4096)throw Error("WORK_ITEM_EVIDENCE_REQUEST_INVALID");
  for(const row of rows){
    if(!row||typeof row!=="object"||Array.isArray(row)||Object.keys(row).sort().join("|")!=="arguments|reason|tool"||!allowed.has(row.tool)||!row.arguments||typeof row.arguments!=="object"||Array.isArray(row.arguments)||typeof row.reason!=="string"||!row.reason.trim()||row.reason.length>300)throw Error("WORK_ITEM_EVIDENCE_REQUEST_INVALID");
    const fp=require("../tool-loop.js").toolFingerprint(row.tool,row.arguments);
    if(seen.has(fp))throw Error("WORK_ITEM_EVIDENCE_REQUEST_INVALID");seen.add(fp);
  }
  return rows;
}
module.exports={validateEvidenceRecords,mergeBaseEvidenceWithRecords,evidencePromptView,personalReviewerModelEvidenceIds,workItemEvidenceRequests};
