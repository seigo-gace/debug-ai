"use strict";

// Stage 1 A-group policy. This selects an initial reasoning budget from the
// already supplied task shape; it does not execute a second loop or infer that
// the backend applied the request. The Gate remains the execution authority.
const MIMO_MODEL="mimo9b";
const LEVELS=Object.freeze({low:128,medium:320,high:512});

function countMatches(text,pattern){return (text.match(pattern)||[]).length;}

function selectMimoReasoningBudget({model,role,user="",requested=null,thinking=true}={}){
  if(model!==MIMO_MODEL||thinking===false)return null;
  if(requested!==null&&requested!==undefined){
    if(!Number.isSafeInteger(requested)||requested<1)throw new Error("REASONING_BUDGET_REQUEST_INVALID");
    return requested;
  }
  if(typeof user!=="string")throw new Error("REASONING_BUDGET_INPUT_INVALID");
  const task=user.trim();
  const paths=countMatches(task,/\b[\w./-]+\.(?:cjs|js|mjs|ts|tsx|json|md|yaml|yml)\b/gi);
  const sections=countMatches(task,/^\s*(?:[-*]|\d+[.)]|#{1,6}\s)/gm);
  const structured=countMatches(task,/[{}\[\]]/g);
  const clauses=countMatches(task,/[;:]/g)+countMatches(task,/\b(?:and|or|if|unless|while|after|before|because|preserve|verify|test|failure|unknown)\b/gi);
  const score=(task.length>=1600?2:task.length>=700?1:0)+
    (paths>=3?2:paths>=1?1:0)+(sections>=6?1:0)+(structured>=8?1:0)+(clauses>=8?1:0)+
    (role==="patch_engineer"&&paths>=2?1:0);
  return score>=5?LEVELS.high:score>=2?LEVELS.medium:LEVELS.low;
}

module.exports={MIMO_MODEL,LEVELS,selectMimoReasoningBudget};
