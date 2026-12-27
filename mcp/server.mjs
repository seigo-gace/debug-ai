import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

const require = createRequire(import.meta.url);
const { execute: defaultExecute } = require('../bin/debugai.js');
const { PERSONAL_DIRECT_ROLES } = require('../server/roles.js');
const { validateRepositoryRevisionBlock } = require('../server/control/repository-revision-gate.js');

export const MCP_SERVER_INFO = Object.freeze({
  name: 'debugai',
  version: '0.3.0-server',
});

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
      const {operation='start',compact,...body}=input;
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
      return ['patch','--input-json',JSON.stringify(input)];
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

// Cursor can request only the retained evidence it needs. Every page is a
// fresh authorized inspect read, never a new Run or a new artifact store.
// Offsets count UTF-16 code units, with no split surrogate pair.
const inspectionPageSchema = z.strictObject({
  artifact: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/).optional(),
  offset_chars: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  max_chars: z.number().int().min(256).max(8192).optional(),
  expected_sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(p => !(p.offset_chars > 0) || p.expected_sha256 !== undefined, {
  message: 'Continuation requires expected_sha256 from the previous page.',
});

function inspectionPage(result, runId, input) {
  const page=inspectionPageSchema.parse(input);
  if(result?.schema!=='debugai.run-inspection/v1'||result.run?.run_id!==runId||
     !result.artifacts||typeof result.artifacts!=='object'||Array.isArray(result.artifacts)) {
    throw Error('MCP_INSPECTION_RESULT_IDENTITY_INVALID');
  }
  const available=Object.keys(result.artifacts).sort();
  // This key is selected only from the already-authorized inspect response;
  // never interpreted as a filesystem path or used for another service call.
  if(page.artifact!==undefined&&!Object.hasOwn(result.artifacts,page.artifact)) {
    throw Error('MCP_INSPECTION_ARTIFACT_NOT_OBSERVED');
  }
  const target=page.artifact===undefined?result:result.artifacts[page.artifact];
  const raw=JSON.stringify(target);
  const digest=createHash('sha256').update(raw,'utf8').digest('hex');
  if(page.expected_sha256!==undefined&&page.expected_sha256!==digest) {
    throw Error('MCP_INSPECTION_SNAPSHOT_CHANGED');
  }
  const offset=page.offset_chars??0, limit=page.max_chars??4096;
  const cutBetweenSurrogates=i=>i>0&&i<raw.length&&
    raw.charCodeAt(i-1)>=0xD800&&raw.charCodeAt(i-1)<=0xDBFF&&
    raw.charCodeAt(i)>=0xDC00&&raw.charCodeAt(i)<=0xDFFF;
  if(offset>raw.length||cutBetweenSurrogates(offset))throw Error('MCP_INSPECTION_OFFSET_INVALID');
  let end=Math.min(raw.length,offset+limit);
  if(cutBetweenSurrogates(end))end--;
  return {
    schema:'debugai.mcp-inspection-page/v1',run_id:runId,artifact:page.artifact??null,
    available_artifacts:available,
    inspection_authority:'AUTHORIZED_RETAINED_INSPECT_ONLY',
    run_state:result.run.state??null,job_status:result.durable?.job_status??null,
    active_in_process:result.durable?.active_in_process??null,
    encoding:'JSON_UTF16_CHAR_OFFSETS_UTF8_SHA256',
    snapshot_sha256:digest,total_chars:raw.length,offset_chars:offset,
    next_offset_chars:end===raw.length?null:end,page_complete:end===raw.length,
    json_fragment:raw.slice(offset,end),
  };
}

// Only existing bulky retained fields are omitted; authoritative states,
// completion/follow-up flags, current durable errors, and candidate delivery
// stay verbatim. The compact view is optional and never a new API argument.
const safeRunStates=new Set(['RECEIVED','PARSED','CONTEXT_READY','VERIFYING','RESOLVING','PATCH_READY','WAITING_APPROVAL','APPLYING','RETESTING','COMPLETE']);
const safeDevelopStates=new Set([...safeRunStates,'ACCEPTED','READ_ONLY_RESULT_REVIEWED','PLANNING_DELIVERABLE_COMPLETE','DIAGNOSIS_REVIEWED','READ_ONLY_SOURCE_REVIEW_PASSED','READ_ONLY_VERIFICATION_PASSED','CANDIDATE_TESTS_AND_REVIEW_OBSERVED']);
const knownJobStates=new Set(['QUEUED','RUNNING','DONE']);
const riskState=/(?:^|_)(?:FAIL(?:ED)?|BLOCKED|UNKNOWN|UNVERIFIED|UNCERTAIN|INSUFFICIENT|INCOMPLETE|RECONCILIATION|ESCALATION|CANCELLED|TIMEOUT|NOT_CONFIGURED|ERROR|DENIED)(?:_|$)/;
function hasUnresolvedStatus(value){
  // Fail closed to the existing full result when a structured warning or
  // uncertainty is present. Do not interpret prose/source as status.
  const stack=[value];let visited=0;
  while(stack.length){
    const v=stack.pop();if(!v||typeof v!=='object')continue;
    if(++visited>50000)return true;
    for(const [key,x] of Object.entries(v)){
      const nonEmpty=x!==null&&x!==undefined&&x!==false&&x!==''&&(!Array.isArray(x)||x.length>0);
      if(nonEmpty&&['error','error_code','failure','failure_code','last_execution_error','last_execution_failure','blocked_recovery_evidence','unknown','unknowns','evidence_gap','pending_reconciliation','followup_required'].includes(key))return true;
      // Canonical claim-evidence UNKNOWN is unresolved even without a status field.
      if(key==='type'&&x==='UNKNOWN')return true;
      // The explicit phase follow-up is an unresolved evidence boundary,
      // even if an older projected receipt still says evidence_gap=false.
      if(key==='graph_reasoning_followup_required'&&(!Array.isArray(x)||x.length>0))return true;
      if(typeof x==='string'&&/(?:^|_)(?:state|status|verdict|decision)$/.test(key)&&riskState.test(x))return true;
      if(x&&typeof x==='object')stack.push(x);
    }
  }
  return false;
}
function compactStatus(value,runId){
  if(value?.schema!=='debugai.run-status/v1'||value.run_id!==runId||
     !safeRunStates.has(value.state)||!knownJobStates.has(value.durable?.job_status)||
     typeof value.durable.active_in_process!=='boolean'||
     !Number.isSafeInteger(value.durable.generation)||
     // A retained RUNNING state without the current owner may be an actual
     // interrupted dispatch/retest frontier. Keep the original status visible.
     value.durable.job_status==='RUNNING'&&!value.durable.active_in_process||
     value.durable.job_status==='DONE'&&value.durable.active_in_process||
     hasUnresolvedStatus(value)||Object.hasOwn(value,'compact_view'))return null;
  const projected={...value},omitted=[],graphTaskStatuses={};
  function omit(section,fields,schema){
    const original=value[section];
    if(original===null||original===undefined)return true;
    if(typeof original!=='object'||Array.isArray(original)||schema&&original.schema!==schema)return false;
    const copy={...original};
    for(const key of fields){
      if(!Object.hasOwn(copy,key)||copy[key]===null)continue;
      if(typeof copy[key]!=='object')return false;
      if(key==='graph_results'){
        const rows=copy[key];
        // Existing final graph records are RESULT rows. If a task is still
        // pending, blocked, has a code or is unknown, keep the full result.
        if(!Array.isArray(rows)||rows.some(r=>typeof r?.task_id!=='string'||r.status!=='RESULT'||r.code!=null)||
           new Set(rows.map(r=>r.task_id)).size!==rows.length)return false;
        graphTaskStatuses[section]=rows.map(r=>({task_id:r.task_id,status:r.status}));
      }
      delete copy[key];omitted.push(section+'.'+key);
    }
    projected[section]=copy;return true;
  }
  // Do not omit scope identities, delivery intent, top-level evidence refs,
  // current review/diagnosis, patch continuation, or durable recovery details.
  if(!omit('chat_execution',['admitted_work_graph','admitted_acceptance_catalog'])||
     !omit('development_graph',['graph_results','result_evidence'],'debugai.development-graph/v1')||
     !omit('read_only_research',['scouts','graph_results','result_evidence'],'debugai.read-only-research/v1'))return null;
  if(!omitted.length)return null;
  return {projected,omitted,graphTaskStatuses};
}
function compactPoll(toolName,input,value){
  if(input.compact!==true)return value;
  const develop=toolName==='debugai_develop';
  if(!develop&&!['debugai_status','debugai_wait'].includes(toolName))return value;
  // A plan-only/pre-admission receipt may be the ONLY original deliverable;
  // preserve it, errors, unknown states and any outcome requiring follow-up.
  if(develop&&(value?.schema!=='debugai.personal-development/v1'||
      value.request_id!==input.request_id||typeof value.run_id!=='string'||!value.run_id||
      !safeDevelopStates.has(value.state)||Object.hasOwn(value,'plan')||
      Object.hasOwn(value,'development')||typeof value.complete!=='boolean'||
      hasUnresolvedStatus(value)||Object.hasOwn(value,'compact_view')||
      value.execution_finished===true&&(value.requested_result_complete!==true||value.followup_required!==false)))return value;
  const runId=develop?value.run_id:input.run_id;
  const result=compactStatus(develop?value.run_status:value,runId);
  if(!result)return value;
  const view={schema:'debugai.mcp-compact-poll/v1',authority:'STATUS_VIEW_ONLY_NOT_ACCEPTANCE',
    omitted_paths:result.omitted.map(key=>develop?'run_status.'+key:key),
    ...(Object.keys(result.graphTaskStatuses).length?{graph_task_statuses:result.graphTaskStatuses}:{}),
    detail_read:{tool:'debugai_inspect',arguments:{run_id:runId,page:{max_chars:4096}},scope:'CURRENT_RETAINED_INSPECTION_NOT_PRIOR_RESPONSE_SNAPSHOT'}};
  return develop?{...value,run_status:result.projected,compact_view:view}:{...result.projected,compact_view:view};
}
export async function invokeDebugAITool(toolName, input, { execute = defaultExecute, env = process.env, cwd = process.cwd() } = {}) {
  try {
    const cliArgs = buildCliArgs(toolName, input);
    const output = await execute(cliArgs, { env, cwd });
    const result = toToolResult({
      schema: 'debugai.mcp-result/v1',
      tool: toolName,
      exit_code: output.exitCode,
      result: output.exitCode===0 ? (toolName==='debugai_inspect'&&input.page!==undefined ? inspectionPage(output.result,input.run_id,input.page) : compactPoll(toolName,input,output.result)) : output.result,
    });
    if (['server-command', 'gitops'].includes(cliArgs[0]) && output.exitCode !== 0) result.isError = true;
    return result;
  } catch (error) {
    const revisionBlock=toolName==='debugai_resume'&&error?.run_id===input.run_id?validateRepositoryRevisionBlock(error.repository_revision_gate,error.message):null;
    return {
      isError: true,
      content: [{
        type: 'text',
        text: JSON.stringify({
          schema: 'debugai.mcp-error/v1',
          tool: toolName,
          error: String(error?.message || error),
          status: error?.status ?? null,
          ...(revisionBlock?{run_id:input.run_id,repository_revision_gate:revisionBlock}:{}),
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
    description: 'Wait/poll the exact run until a terminal or blocked state. A client wait timeout ends only the read; use debugai_status or debugai_inspect with the same run_id to continue. It does not cancel or start a run. Optional compact returns a reduced-detail status view where safe; otherwise full.',
    inputSchema: z.object({
      run_id: runIdSchema,
      interval_ms: z.number().int().min(10).max(60000).optional(),
      timeout_ms: z.number().int().min(1000).max(3600000).optional(),
      compact: z.boolean().optional(),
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
    description: 'Read status for an exact run_id; optional compact omits bulky retained evidence only for known non-error status, with inspect reference. Full is default.',
    inputSchema: z.object({ run_id: runIdSchema, compact: z.boolean().optional() }),
  }, invoke('debugai_status'));

  server.registerTool('debugai_inspect', {
    description: 'Read retained/redacted inspection data for an exact run_id. Optional page limits JSON context; select an observed artifact and continue with next_offset_chars and snapshot_sha256. Omit page for full existing result. A changed snapshot fails closed; restart the read, never the Run.',
    inputSchema: z.object({ run_id: runIdSchema, page: inspectionPageSchema.optional() }),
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
    description: 'Delegate development to the Lord local command planner or explicitly select an existing specialist with role. Direct entry does not imply formal role qualification. Use a fresh UUID per task; start returns promptly, then lookup with identical request/repo/role/UUID until an accepted run or explicit plan-only/failure state. Once accepted, use debugai_status/wait/inspect and existing guarded candidate/verify tools on the exact run_id. PLAN_ONLY or PLANNING is not completion. A settled READ_ONLY_* outcome describes the actual stage result; followup_required means the original mission is not accepted. Do not poll a finished read-only stage as active or automatically start a replacement run. Never resubmit as a new task on timeout. Optional compact omits bulky retained evidence only for known non-error accepted runs; plan-only and errors stay full.',
    inputSchema: z.strictObject({operation:z.enum(['start','lookup']).optional(),request_id:z.string().uuid(),request:z.string().min(1),repo:z.string().min(1).describe("Exact absolute server workspace repository path, or a path under the explicitly configured host workspace mount. No basename or current-directory fallback."),role:z.enum(PERSONAL_DIRECT_ROLES).optional(),compact:z.boolean().optional()}),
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
