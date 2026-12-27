"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { GitOpsRequestService } = require("../control/gitops-request.js");

function fixture() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "debugai-gitops-"));
  const repoPolicy = { assertRepo(value) { assert.equal(value, repo); return repo; } };
  return { repo, service: new GitOpsRequestService({ repoPolicy }) };
}

function base(repo) {
  const candidateHash = "a".repeat(64);
  return {
    repo,
    branch: "feat/tgserver-async-log-sink-20261003",
    expected_head: "b".repeat(40),
    human_approved: true,
    candidate_id: `patch_${candidateHash.slice(0, 24)}`,
    candidate_hash: candidateHash,
  };
}

test("publish queues only bounded candidate-scoped files", () => {
  const { repo, service } = fixture();
  const queued = service.request({ ...base(repo), action: "publish", files: ["server/http.js", "server/main.js"], commit_message: "fix: dogfood repair" });
  assert.equal(queued.state, "QUEUED");
  const file = path.join(repo, ".debugai-input", "gitops", "requests", `${queued.id}.json`);
  const request = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(request.files, ["server/http.js", "server/main.js"]);
  assert.equal(request.candidate_id, base(repo).candidate_id);
  assert.equal(service.status({ repo, id: queued.id }).state, "QUEUED");
});

test("publish rejects missing approval, protected paths, and mismatched candidate identity", () => {
  const { repo, service } = fixture();
  assert.throws(() => service.request({ ...base(repo), human_approved: false, action: "publish", files: ["server/http.js"], commit_message: "fix: x" }), /GITOPS_HUMAN_APPROVAL_REQUIRED/);
  assert.throws(() => service.request({ ...base(repo), action: "publish", files: [".env"], commit_message: "fix: x" }), /GITOPS_FILE_FORBIDDEN/);
  assert.throws(() => service.request({ ...base(repo), candidate_id: `patch_${"c".repeat(24)}`, action: "publish", files: ["server/http.js"], commit_message: "fix: x" }), /GITOPS_CANDIDATE_IDENTITY_INVALID/);
});

test("deploy requires exact approved target sha", () => {
  const { repo, service } = fixture();
  const input = { repo, branch: "feat/tgserver-async-log-sink-20261003", expected_head: "d".repeat(40), human_approved: true, action: "deploy" };
  assert.throws(() => service.request({ ...input, sha: "e".repeat(40) }), /GITOPS_DEPLOY_SHA_HEAD_MISMATCH/);
  const queued = service.request({ ...input, sha: input.expected_head });
  assert.equal(queued.action, "deploy");
  assert.equal(queued.expected_head, input.expected_head);
});

test("GitOps status remains readable while Host runner owns the processing request", t => {
  const { repo, service } = fixture();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const input = { ...base(repo), action: "deploy", sha: base(repo).expected_head };
  const queued = service.request(input), root = service.queueRoot(repo);
  fs.mkdirSync(path.join(root, "processing"));
  fs.renameSync(path.join(root, "requests", `${queued.id}.json`), path.join(root, "processing", `${queued.id}.json`));
  assert.deepEqual(service.status({ repo, id: queued.id }), { schema: "debugai.gitops-status/v1", id: queued.id, state: "RUNNING" });
  fs.mkdirSync(path.join(root, "status"));
  const terminal = { schema: "debugai.gitops-status/v1", id: queued.id, state: "FAIL", error: "DEPLOY_HOST_APPROVAL_REQUIRED" };
  fs.writeFileSync(path.join(root, "status", `${queued.id}.json`), JSON.stringify(terminal));
  assert.deepEqual(service.status({ repo, id: queued.id }), terminal);
});


test("delegation input preserves human gate and binds identity to generated operation", t => {
  const { repo, service } = fixture();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const input = { ...base(repo), action: "deploy", sha: base(repo).expected_head, delegation: { id: "dlg_test", scope: "debugai.compose.reflect" } };
  assert.throws(() => service.request({ ...input, human_approved: false }), /GITOPS_HUMAN_APPROVAL_REQUIRED/);
  assert.throws(() => service.request({ ...input, delegation: { ...input.delegation, request_identity: "caller" } }), /GITOPS_DELEGATION_INPUT_INVALID/);
  assert.throws(() => service.request({ ...input, delegation: { ...input.delegation, scope: "shell" } }), /GITOPS_DELEGATION_INPUT_INVALID/);
  const q = service.request(input);
  const r = JSON.parse(fs.readFileSync(path.join(service.queueRoot(repo), "requests", q.id + ".json")));
  assert.equal(r.delegation.operation_id, q.id);
  assert.equal(r.delegation.request_identity, "debugai.authenticated-control");
});

test('Master Internal normalization routes through the same queue and refuses caller credentials', t => {
  const {repo,service}=fixture();t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
  const delegation={id:'dlg_master_debugai_v1',scope:'debugai.compose.reflect',mode:'MASTER_INTERNAL_PERSISTENT',repository:'seigo-gace/debug-ai',runtime_target:'debugai.compose'};
  const input={...base(repo),action:'deploy',sha:base(repo).expected_head,delegation};
  for(const extra of [{request_identity:'caller'},{operation_id:'caller'},{server_project_path:'/tmp/other'},{effects:{secrets:true}}]) assert.throws(()=>service.request({...input,delegation:{...delegation,...extra}}),/GITOPS_DELEGATION_INPUT_INVALID/);
  const q=service.request(input),r=JSON.parse(fs.readFileSync(path.join(service.queueRoot(repo),'requests',q.id+'.json')));
  assert.equal(r.delegation.operation_id,q.id);assert.equal(r.delegation.mode,delegation.mode);assert.equal(r.delegation.repository,delegation.repository);
});


test("source-only reflection enqueues only a persistent registered-target delegation", t => {
  const { repo, service } = fixture();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const input = { ...base(repo), action: "reflect", sha: base(repo).expected_head };
  assert.throws(() => service.request(input), /GITOPS_SOURCE_REFLECT_DELEGATION_REQUIRED/);
  assert.throws(() => service.request({ ...input, delegation: { id: "dlg_source", scope: "gace.source.reflect" } }), /GITOPS_DELEGATION_INPUT_INVALID/);
  assert.throws(() => service.request({ ...input, sha: "f".repeat(40), delegation: { id: "dlg_source", scope: "gace.source.reflect", mode: "MASTER_INTERNAL_PERSISTENT", repository: "seigo-gace/TGserver", runtime_target: "tgserver.source" } }), /GITOPS_DEPLOY_SHA_HEAD_MISMATCH/);
  const delegation = { id: "dlg_source", scope: "gace.source.reflect", mode: "MASTER_INTERNAL_PERSISTENT", repository: "seigo-gace/TGserver", runtime_target: "tgserver.source" };
  assert.throws(() => service.request({ ...input, delegation: { ...delegation, request_identity: "caller" } }), /GITOPS_DELEGATION_INPUT_INVALID/);
  const q = service.request({ ...input, delegation });
  const requested = JSON.parse(fs.readFileSync(path.join(repo, ".debugai-input", "gitops", "requests", q.id + ".json"), "utf8"));
  assert.equal(q.action, "reflect");
  assert.equal(requested.sha, input.expected_head);
  assert.equal(requested.delegation.repository, "seigo-gace/TGserver");
  assert.equal(requested.delegation.mode, "MASTER_INTERNAL_PERSISTENT");
  assert.equal(requested.delegation.request_identity, "debugai.authenticated-control");
  assert.equal(requested.delegation.operation_id, q.id);
  assert.equal(service.status({ repo, id: q.id }).state, "QUEUED");
});

test("actual GitOps status HTTP only exposes the requested terminal receipt identity", async t => {
  const { repo, service } = fixture(), { createServer } = require('../http.js'), { once } = require('node:events');
  const server = createServer({ workflow: {}, gitOps: service });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); fs.rmSync(repo, { recursive: true, force: true }); });
  const request = { ...base(repo), action: 'deploy', sha: base(repo).expected_head };
  const queued = service.request(request), foreign = service.request(request), root = service.queueRoot(repo);
  const target = path.join(root,'status',`${queued.id}.json`), processing = path.join(root,'processing',`${queued.id}.json`);
  const actual = { schema:'debugai.gitops-status/v1', id:queued.id, action:'deploy', started_at:1, finished_at:2, state:'PASS', result:{ exact:'fixture-only' }, authorization:{} };
  const observe = async () => { const r = await fetch(`http://127.0.0.1:${server.address().port}/v1/gitops/status`, {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({repo,id:queued.id})}); return {status:r.status,body:await r.json()}; };
  assert.equal((await observe()).body.state,'QUEUED');
  fs.mkdirSync(path.dirname(processing));fs.renameSync(path.join(root,'requests',`${queued.id}.json`),processing);
  assert.deepEqual(await observe(),{status:200,body:{schema:'debugai.gitops-status/v1',id:queued.id,state:'RUNNING'}});
  fs.mkdirSync(path.dirname(target));const original=fs.readFileSync(processing);
  for(const [label,raw] of [
    ['foreign id',JSON.stringify({...actual,id:foreign.id,result:{secret:'FOREIGN_RESULT_DO_NOT_EXPOSE'}})],
    ['foreign schema',JSON.stringify({...actual,schema:'debugai.server-command-status/v1'})],
    ['missing id',JSON.stringify({...actual,id:undefined})],
    ['null','null'],['array','[]'],['malformed','{"PRIVATE_STATUS_DO_NOT_EXPOSE": invalid}']
  ])await t.test(label,async()=>{
    fs.writeFileSync(target,raw);
    assert.deepEqual(await observe(),{status:400,body:{error:'GITOPS_STATUS_SCHEMA_INVALID',code:'GITOPS_STATUS_SCHEMA_INVALID'}});
    assert.throws(()=>service.status({repo,id:queued.id}),{code:'GITOPS_STATUS_SCHEMA_INVALID'});
    assert.equal(fs.readFileSync(target,'utf8'),raw);assert.deepEqual(fs.readFileSync(processing),original);
  });
  // Do not require any newly invented terminal fields on existing receipts.
  for(const terminal of [actual,{schema:'debugai.gitops-status/v1',id:queued.id,state:'FAIL',error:'DEPLOY_HOST_APPROVAL_REQUIRED'}]){
    fs.writeFileSync(target,JSON.stringify(terminal));
    assert.deepEqual(service.status({repo,id:queued.id}),terminal);
    assert.deepEqual(await observe(),{status:200,body:terminal});
  }
});
