import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

const require = createRequire(import.meta.url);
const { execute: defaultExecute } = require('../bin/debugai.js');
const { PERSONAL_DIRECT_ROLES } = require('../server/roles.js');

export const MCP_SERVER_INFO = Object.freeze({
  name: 'debugai',
  version: '0.3.0-server',
});

function listToFlag(values) {
  return Array.isArray(values) && values.length ? values.join(',') : null;
}

export function buildCliArgs(toolName, input = {}) {
  switch (toolName) {
    case 'debugai_server_read':
      return ['server-command', 'request', '--input-json', JSON.stringify(input)];
    case 'debugai_server_status':
      return ['server-command', 'status', '--input-json', JSON.stringify(input)];
    case 'debugai_gitops_request':
      return ['gitops', 'request', '--input-json', JSON.stringify(input)];
    case 'debugai_gitops_status':
      return ['gitops', 'status', '--input-json', JSON.stringify(input)];
    case 'debugai_develop': {
      const {operation='start',...body}=input;
      return ['develop',operation,'--input-json',JSON.stringify(body)];
    }
    case 'debugai_health':
      return ['health'];
    case 'debugai_analyze': {
      const args = ['analyze', input.request, '--repo', input.repo];
      if (input.run_id) args.push('--run-id', input.run_id);
      return args;
    }
    case 'debugai_start':
      return ['start', input.request, '--repo', input.repo];
    case 'debugai_resume': {
      const args=['resume','--run-id',input.run_id];
      if(input.recovery!==undefined)args.push('--recovery-json',JSON.stringify(input.recovery));
      if(input.field_directive!==undefined)args.push('--field-directive-json',JSON.stringify(input.field_directive));
      return args;
    }
    case 'debugai_wait': {
      const args = ['wait', input.run_id];
      if (input.interval_ms !== undefined) args.push('--interval-ms', String(input.interval_ms));
      if (input.timeout_ms !== undefined) args.push('--timeout-ms', String(input.timeout_ms));
      return args;
    }
    case 'debugai_patch_candidate': {
      const args = ['patch', input.purpose, '--run-id', input.run_id];
      const paths = listToFlag(input.paths);
      if (paths) args.push('--paths', paths);
      return args;
    }
    case 'debugai_verify':
      return ['verify', '--input-json', JSON.stringify(input)];
    case 'debugai_status':
      return ['status', input.run_id];
    case 'debugai_inspect':
      return ['inspect', input.run_id];
    default:
      throw new Error(`MCP_TOOL_UNKNOWN:${toolName}`);
  }
}

function toToolResult(value) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  };
}

export async function invokeDebugAITool(toolName, input, { execute = defaultExecute, env = process.env, cwd = process.cwd() } = {}) {
  try {
    const cliArgs = buildCliArgs(toolName, input);
    const output = await execute(cliArgs, { env, cwd });
    const result = toToolResult({
      schema: 'debugai.mcp-result/v1',
      tool: toolName,
      exit_code: output.exitCode,
      result: output.result,
    });
    if (['server-command', 'gitops'].includes(cliArgs[0]) && output.exitCode !== 0) result.isError = true;
    return result;
  } catch (error) {
    return {
      isError: true,
      content: [{
        type: 'text',
        text: JSON.stringify({
          schema: 'debugai.mcp-error/v1',
          tool: toolName,
          error: String(error?.message || error),
          status: error?.status ?? null,
        }, null, 2),
      }],
    };
  }
}

const repoSchema = z.string().min(1).describe('Repository path visible to the parent host; DebugAI maps it to its server workspace.');
const runIdSchema = z.string().min(1).describe('Exact DebugAI run_id. MCP never relies on implicit session state for run-scoped tools.');
const pathsSchema = z.array(z.string().min(1)).max(200).optional();

export function createDebugAIMcpServer({ execute = defaultExecute, env = process.env, cwd = process.cwd() } = {}) {
  const server = new McpServer(MCP_SERVER_INFO);
  const invoke = (name) => async (input) => invokeDebugAITool(name, input, { execute, env, cwd });

  server.registerTool('debugai_health', {
    description: 'Read DebugAI runtime health. No repository mutation.',
    inputSchema: z.object({}),
  }, invoke('debugai_health'));

  server.registerTool('debugai_analyze', {
    description: 'Run the guarded DebugAI analysis workflow for a repository failure/request. Does not approve or apply a patch.',
    inputSchema: z.object({
      request: z.string().min(1),
      repo: repoSchema,
      run_id: z.string().min(1).optional(),
    }),
  }, invoke('debugai_analyze'));

  server.registerTool('debugai_start', {
    description: 'Start a durable asynchronous DebugAI analysis run. Does not approve or apply a patch.',
    inputSchema: z.object({
      request: z.string().min(1),
      repo: repoSchema,
    }),
  }, invoke('debugai_start'));

  server.registerTool('debugai_resume', {
    description: 'Resume an existing durable DebugAI analysis run by exact run_id. For an explicitly recoverable blocked run, supply the exact observed generation, step and server recovery code. Optional field_directive adds one clarification to an unstarted research/design/planning or fixed-path candidate generation task in a personal run at the observed generation; cannot be combined with recovery. Independent review and permission to execute, apply or publish cannot be overridden. The existing server validates admission; no new run, automatic retry, approval or apply is authorized.',
    inputSchema: z.strictObject({ run_id: runIdSchema, recovery: z.strictObject({ expected_generation:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), expected_step:z.string().min(1), failure_code:z.string().min(1) }).optional(), field_directive:z.strictObject({directive_id:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),expected_generation:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),task_id:z.string().min(1),instruction:z.string().min(1).max(65536)}).optional() }),
  }, invoke('debugai_resume'));

  server.registerTool('debugai_wait', {
    description: 'Wait/poll the exact run until a terminal or blocked state. A client wait timeout ends only the read; use debugai_status or debugai_inspect with the same run_id to continue. It does not cancel or start a run.',
    inputSchema: z.object({
      run_id: runIdSchema,
      interval_ms: z.number().int().min(10).max(60000).optional(),
      timeout_ms: z.number().int().min(1000).max(3600000).optional(),
    }),
  }, invoke('debugai_wait'));

  server.registerTool('debugai_patch_candidate', {
    description: 'Create a patch candidate for an analyzed run. Candidate generation only; this MCP server exposes no approve/apply shortcut.',
    inputSchema: z.object({
      purpose: z.string().min(1),
      run_id: runIdSchema,
      paths: pathsSchema,
    }),
  }, invoke('debugai_patch_candidate'));

  server.registerTool('debugai_verify', {
    description: 'Execute DebugAI read-only deterministic verification for an exact repository path. Optionally verify a specific isolated candidate from patch_candidate by exact id and candidate_hash; no apply or approval. A non-PASS verdict is retained as evidence, not completion.',
    inputSchema: z.strictObject({
      repo: repoSchema,
      paths: pathsSchema,
      change_scope: pathsSchema,
      task: z.string().optional(),
      candidate_ref: z.strictObject({id:z.string().regex(/^patch_[a-f0-9]{24}$/),candidate_hash:z.string().regex(/^[a-f0-9]{64}$/)}).optional(),
    }),
  }, invoke('debugai_verify'));

  server.registerTool('debugai_status', {
    description: 'Read current status for an exact DebugAI run_id.',
    inputSchema: z.object({ run_id: runIdSchema }),
  }, invoke('debugai_status'));

  server.registerTool('debugai_inspect', {
    description: 'Read retained/redacted inspection data for an exact DebugAI run_id.',
    inputSchema: z.object({ run_id: runIdSchema }),
  }, invoke('debugai_inspect'));

  server.registerTool('debugai_server_read', {
    description: 'Queue a bounded Server Command read using the existing service contract. command_id is service-validated; no shell string is accepted.',
    inputSchema: z.strictObject({
      command_id: z.string().min(1),
      repo: z.string().min(1).optional(),
      arguments: z.array(z.string()).optional(),
    }),
  }, invoke('debugai_server_read'));

  server.registerTool('debugai_server_status', {
    description: 'Read existing Server Command queue status by exact request id.',
    inputSchema: z.strictObject({ id: z.string().min(1) }),
  }, invoke('debugai_server_status'));

  server.registerTool('debugai_gitops_request', {
    description: 'Delegate the existing GitOps request object unchanged. Existing service and host approval, exact SHA, candidate, scope and remote readback gates remain authoritative.',
    inputSchema: z.record(z.string(), z.unknown()),
  }, invoke('debugai_gitops_request'));

  server.registerTool('debugai_gitops_status', {
    description: 'Read existing GitOps request status using its repo/id contract.',
    inputSchema: z.strictObject({ repo: z.string().min(1), id: z.string().min(1) }),
  }, invoke('debugai_gitops_status'));

  server.registerTool('debugai_develop', {
    description: 'Delegate development to the Lord local command planner or explicitly select an existing specialist with role. Direct entry does not imply formal role qualification. Use a fresh UUID per task; start returns promptly, then lookup with identical request/repo/role/UUID until an accepted run or explicit plan-only/failure state. Once accepted, use debugai_status/wait/inspect and existing guarded candidate/verify tools on the exact run_id. PLAN_ONLY or PLANNING is not completion. A settled READ_ONLY_* outcome describes the actual stage result; followup_required means the original mission is not accepted. Do not poll a finished read-only stage as active or automatically start a replacement run. Never resubmit as a new task on timeout.',
    inputSchema: z.strictObject({operation:z.enum(['start','lookup']).optional(),request_id:z.string().uuid(),request:z.string().min(1),repo:z.string().min(1).describe("Exact absolute server workspace repository path, or a path under the explicitly configured host workspace mount. No basename or current-directory fallback."),role:z.enum(PERSONAL_DIRECT_ROLES).optional()}),
  }, invoke('debugai_develop'));
  return server;
}

export const EXPOSED_TOOLS = Object.freeze([
  'debugai_health',
  'debugai_analyze',
  'debugai_start',
  'debugai_resume',
  'debugai_wait',
  'debugai_patch_candidate',
  'debugai_verify',
  'debugai_status',
  'debugai_inspect',
  'debugai_server_read',
  'debugai_server_status',
  'debugai_gitops_request',
  'debugai_gitops_status',
  'debugai_develop',
]);
