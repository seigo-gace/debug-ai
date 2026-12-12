import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { EXPOSED_TOOLS } from '../server.mjs';

function inheritedEnv(extra = {}) {
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([, value]) => typeof value === 'string')),
    ...extra,
  };
}

async function createHealthServer() {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, source: 'mcp-stdio-test' }));
      return;
    }
    if(req.method==='POST'&&req.url==='/v1/runs/resume'){
      let raw='';for await(const chunk of req)raw+=chunk;
      const body=JSON.parse(raw);requests.push({path:req.url,body});
      const valid=body.runId==='run_original'&&body.recovery?.expected_generation===20&&body.recovery?.expected_step==='CODE_SCOUT'&&body.recovery?.failure_code==='PERSONAL_GRAPH_REVIEW_CONTEXT_RECOVERY';
      res.writeHead(valid?202:409,{'content-type':'application/json'});
      res.end(JSON.stringify(valid?{run_id:body.runId,state:'RUNNING'}:{error:'GRAPH_REVIEW_RECOVERY_STATE_MISMATCH'}));return;
    }
    if (req.method === 'POST' && /^\/v1\/develop\/(start|lookup)$/.test(req.url)) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      requests.push({ path: req.url, body });
      if (body.role) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ state: 'PLANNING', request_id: body.request_id, role: body.role }));
        return;
      }
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'NOT_FOUND' }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  return { server, requests, url: `http://127.0.0.1:${address.port}` };
}

test('real stdio MCP handshake lists guarded tools and calls health', { timeout: 20000 }, async () => {
  const mock = await createHealthServer();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lord-mcp-stdio-'));
  const client = new Client({ name: 'debugai-mcp-regression', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['bin/debugai-mcp.mjs'],
    cwd: process.cwd(),
    env: inheritedEnv({ DEBUGAI_URL: mock.url, DEBUGAI_STATE_FILE: path.join(temp, 'session.json') }),
  });

  try {
    await client.connect(transport);
    const listed = await client.listTools();
    const names = listed.tools.map((tool) => tool.name).sort();
    assert.deepEqual(names, [...EXPOSED_TOOLS].sort());
    assert.equal(names.some((name) => /approve|apply/i.test(name)), false);

    const serverRead = listed.tools.find(tool => tool.name === 'debugai_server_read');
    assert.deepEqual(Object.keys(serverRead.inputSchema.properties).sort(), ['arguments', 'command_id', 'repo']);
    assert.equal(serverRead.inputSchema.additionalProperties, false);
    const shell = await client.callTool({ name: 'debugai_server_read', arguments: { command_id: 'project.pwd', shell: 'echo unsafe' } });
    assert.equal(shell.isError, true);
    for (const [name, args] of [
      ['debugai_server_read', { command_id: 'project.pwd' }],
      ['debugai_server_status', { id: 'cmd_x' }],
      ['debugai_gitops_request', { action: 'publish', human_approved: false }],
      ['debugai_gitops_status', { repo: '/workspace/debug-ai', id: 'gitops_x' }],
    ]) {
      const failure = await client.callTool({ name, arguments: args });
      assert.equal(failure.isError, true);
      assert.equal(JSON.parse(failure.content[0].text).error, 'NOT_FOUND');
    }

    const dev = await client.callTool({ name: 'debugai_develop', arguments: {operation:'lookup',request_id:'11111111-1111-4111-8111-111111111111',repo:'/workspace/debug-ai',request:'inspect'} });
    assert.equal(dev.isError,true);
    assert.equal(JSON.parse(dev.content[0].text).error,'NOT_FOUND');
    const before = mock.requests.length;
    for (const [role, request_id] of [['local_reviewer','22222222-2222-4222-8222-222222222222'],['code_scout','33333333-3333-4333-8333-333333333333']]) {
      const body = { request_id, repo: '/workspace/debug-ai', request: 'inspect', role };
      for (const operation of ['start','lookup']) {
        const direct = await client.callTool({ name:'debugai_develop', arguments:{ ...body, operation } });
        assert.notEqual(direct.isError, true);
        assert.equal(JSON.parse(direct.content[0].text).result.role, role);
        assert.deepEqual(mock.requests.at(-1), { path: '/v1/develop/'+operation, body });
      }
    }
    assert.equal(mock.requests.length, before+4);
    const invalid = await client.callTool({ name:'debugai_develop', arguments:{operation:'start',request_id:'44444444-4444-4444-8444-444444444444',repo:'/workspace/debug-ai',request:'inspect',role:'not_a_role'} });
    assert.equal(invalid.isError, true);
    assert.equal(mock.requests.length, before+4);
    const resume=listed.tools.find(tool=>tool.name==='debugai_resume');
    assert.match(resume.description,/fixed-path candidate generation/);
    assert.match(resume.description,/Independent review.*cannot be overridden/);
    assert.deepEqual(Object.keys(resume.inputSchema.properties).sort(),['field_directive','recovery','run_id']);
    assert.deepEqual(Object.keys(resume.inputSchema.properties.field_directive.properties).sort(),['directive_id','expected_generation','instruction','task_id']);
    assert.equal(resume.inputSchema.additionalProperties,false);
    const recovery={expected_generation:20,expected_step:'CODE_SCOUT',failure_code:'PERSONAL_GRAPH_REVIEW_CONTEXT_RECOVERY'};
    const oldCount=mock.requests.length;
    const resumed=await client.callTool({name:'debugai_resume',arguments:{run_id:'run_original',recovery}});
    assert.notEqual(resumed.isError,true);assert.equal(JSON.parse(resumed.content[0].text).result.run_id,'run_original');
    assert.deepEqual(mock.requests.at(-1),{path:'/v1/runs/resume',body:{runId:'run_original',recovery}});
    const stale=await client.callTool({name:'debugai_resume',arguments:{run_id:'run_original',recovery:{...recovery,expected_generation:19}}});
    assert.equal(stale.isError,true);assert.equal(JSON.parse(stale.content[0].text).error,'GRAPH_REVIEW_RECOVERY_STATE_MISMATCH');
    const malformed=await client.callTool({name:'debugai_resume',arguments:{run_id:'run_original',recovery:{...recovery,apply:true}}});
    assert.equal(malformed.isError,true);assert.equal(mock.requests.length,oldCount+2);
    const health = await client.callTool({ name: 'debugai_health', arguments: {} });
    assert.notEqual(health.isError, true);
    const text = health.content.find((block) => block.type === 'text')?.text;
    assert.ok(text);
    const payload = JSON.parse(text);
    assert.equal(payload.schema, 'debugai.mcp-result/v1');
    assert.equal(payload.tool, 'debugai_health');
    assert.equal(payload.result.ok, true);
    assert.equal(payload.result.source, 'mcp-stdio-test');
  } finally {
    await client.close().catch(() => {});
    await new Promise((resolve) => mock.server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
