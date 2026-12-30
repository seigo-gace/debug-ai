"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {selectKnowledgeOwner,createKnowledgeOwnerPort}=require("../control/knowledge-owner-port.js");
const {createWorkflow}=require("../workflow.js");

test("personal composition does not promote legacy TGserver into the G-ACE KB owner",()=>{
  const tgserver={search:async()=>[{legacy:true}]};
  assert.equal(selectKnowledgeOwner({personalDevelopment:true,tgserver}),null);
  const port=createKnowledgeOwnerPort({tgserver,knowledgeOwner:null});
  assert.equal(port.legacy,false);
  assert.equal(port.searchAvailable,false);
  assert.equal(port.scope,"GACE_DEV_KB_RETURNED_HITS_ONLY");
});

test("personal composition accepts only an already-authorized owner injection",()=>{
  const owner={provider_id:"gace-dev-kb",route_binding:"a".repeat(64)};
  assert.equal(selectKnowledgeOwner({personalDevelopment:true,tgserver:{},knowledgeOwner:owner}),owner);
  assert.equal(selectKnowledgeOwner({personalDevelopment:false,tgserver:{},knowledgeOwner:undefined}),undefined);
});

test("workflow composition never calls legacy TGserver for personal KB search",async()=>{
  let calls=0;
  const workflow=createWorkflow({
    aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT"},
    tgserver:{search:async()=>{calls+=1;return[{legacy:true}];}}
  });
  await assert.rejects(()=>workflow.searchKnowledge("owner-bound query"),error=>error?.code==="KB_OWNER_DISPATCH_REQUIRED");
  assert.equal(calls,0);
});

test("workflow composition retains legacy TGserver only outside personal mode",async()=>{
  let calls=0;
  const workflow=createWorkflow({
    aiCore:{active_role_profile:"LEGACY"},
    tgserver:{search:async query=>{calls+=1;return[{query}];}}
  });
  assert.deepEqual(await workflow.searchKnowledge("legacy query"),[{query:"legacy query"}]);
  assert.equal(calls,1);
});
