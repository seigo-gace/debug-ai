"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const {RepoPolicy}=require("../repo-policy.js");
const {createPersonalDevelopmentApi}=require("../personal-development-api.js");
const {createServer}=require("../http.js");

const UUID="33333333-3333-4333-8333-333333333333";

function minimalApi(repoPolicy,overrides={}){
  const authority={
    bindPersonalDevelopmentRequest:()=>null,
    personalDevelopmentRequests:()=>[],
    personalDevelopmentOutcome:()=>null,
    assertPersonalDevelopmentRevision:()=>"git_fixture",
    personalDevelopmentAdmissionIntent:()=>assert.fail("denied intake must not claim"),
    ...overrides.authority,
  };
  return createPersonalDevelopmentApi({
    authority,
    aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT"},
    workflow:{findChatAnalysis:async()=>null,...overrides.workflow},
    repoPolicy,
    develop:overrides.develop??(async()=>assert.fail("planner must not run on admission failure")),
  });
}

test("personal develop API rejects repos outside workspace allowlist before planning",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"e14-personal-repo-"));
  const allowed=path.join(root,"allowed");
  fs.mkdirSync(allowed,{recursive:true});
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const repoPolicy=new RepoPolicy({workspaceRoot:root,allowlist:"allowed"});
  const api=minimalApi(repoPolicy);
  const outside=path.join(root,"outside");
  fs.mkdirSync(outside,{recursive:true});
  const input={request_id:UUID,repo:outside,request:"Inspect sources."};
  await assert.rejects(()=>api.start(input),e=>/REPO_NOT_ALLOWLISTED/.test(String(e?.message||e)));
  await assert.rejects(()=>api.lookup(input),/REPO_NOT_ALLOWLISTED/);
});

test("HTTP develop start fails closed for unknown repo without 202 acceptance",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"e14-personal-http-"));
  const allowed=path.join(root,"allowed");
  fs.mkdirSync(allowed,{recursive:true});
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const repoPolicy=new RepoPolicy({workspaceRoot:root,allowlist:"allowed"});
  const api=minimalApi(repoPolicy);
  const server=createServer({workflow:{status:async()=>({}),inspect:async()=>({}),findChatAnalysis:async()=>null},personalDevelopmentApi:api});
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(async()=>{await new Promise(r=>server.close(r));});
  const url="http://127.0.0.1:"+server.address().port;
  const denied=path.join(root,"denied");
  fs.mkdirSync(denied,{recursive:true});
  const res=await fetch(url+"/v1/develop/start",{
    method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({request_id:UUID,repo:denied,request:"Inspect."}),
  });
  assert.notEqual(res.status,202);
  const body=await res.json();
  assert.match(String(body.error||""),/REPO_NOT_ALLOWLISTED|REPO_OUTSIDE_WORKSPACE|REPO_NOT_FOUND/);
  assert.equal(body.code,body.error);
  assert.equal(body.run_id,undefined);
  assert.equal(body.complete,undefined);
});


test("invalid request_id is rejected without binding or planner dispatch",async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"e14-personal-uuid-"));
  const repo=path.join(root,"allowed");
  fs.mkdirSync(repo,{recursive:true});
  const api=minimalApi(new RepoPolicy({workspaceRoot:root,allowlist:"allowed"}));
  await assert.rejects(
    ()=>api.start({request_id:"not-a-uuid",repo,request:"Inspect."}),
    {code:"PERSONAL_DEVELOPMENT_REQUEST_INVALID"},
  );
});