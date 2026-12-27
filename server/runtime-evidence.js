"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const SECRET = /(Bearer\s+\S+|(?:api[_-]?key|secret|password|token)\s*[:=]\s*[^\s,;}]+)/gi;
const SECRET_FIELD = /(authorization|cookie|secret|password|token|key)/i;
const PRIVATE_REASONING_FIELD = /^(?:chain_of_thought|raw_chain_of_thought|reasoning_content|raw_reasoning)$/i;
const RESERVED_DIRECTORIES = new Set(["authority","authority-v2","durable","ephemeral","patch-candidates","patch-backups","snapshots","locks","storage","build","node_modules",".git"]);
const RECORD_FILENAME = /^([0-9]{1,16})-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}-[A-Za-z0-9_-]{1,80}\.json$/;
const TEMP_FILENAME = /^\.runtime-evidence-[a-f0-9]{32}\.tmp$/;
const DEFAULT_MAX_RECORD_BYTES = 2 * 1024 * 1024;
const FORBIDDEN_PERMISSION_MASK = 0o077;
const TELEMETRY_COUNT_FIELDS = new Set([
  "prompt_tokens", "completion_tokens", "total_tokens", "cache_hit_tokens", "cache_miss_tokens", "thinking_tokens",
].flatMap(name => [`${name}_known_sum`, `${name}_measured_calls`]));
const TELEMETRY_COMPLETE_FIELDS = new Set([
  "prompt_tokens_complete", "completion_tokens_complete", "total_tokens_complete", "thinking_tokens_complete",
]);

function isPublicTelemetryMetric(record, key, value) {
  if (record.schema !== "debugai.role-runtime-telemetry/v2") return false;
  if (TELEMETRY_COUNT_FIELDS.has(key)) return value === null || (Number.isSafeInteger(value) && value >= 0);
  return TELEMETRY_COMPLETE_FIELDS.has(key) && typeof value === "boolean";
}

// The fixed migration smoke receipt contains a public aggregate constraint
// count, not a credential. This is only a redaction exception; the original
// owner validates receipt, staged source binding, and completion separately.
function isPublicSQLiteViolationCount(record,key,value){
  if(key!=="foreign_key_violations"||!(value===null||Number.isSafeInteger(value)&&value>=0)||record.authority!=="IN_MEMORY_MIGRATION_SMOKE_ONLY")return false;
  const sqlite=require("../orchestrator/sqlite-migration-smoke.js");
  return record.command===sqlite.SMOKE_COMMAND&&sqlite.knownSmokeScript(record.script_sha256)&&
    ["COMPLETED","FAIL","NOT_CONFIGURED","NOT_VERIFIED"].includes(record.status)&&Array.isArray(record.files)&&record.files.length>0&&record.files.length<=32&&
    Number.isSafeInteger(record.executed_paths)&&record.executed_paths>=0&&record.executed_paths<=record.files.length&&
    record.files.every(f=>f&&typeof f.path==="string"&&/^migrations\/sqlite\/\d{3}_[A-Za-z0-9][A-Za-z0-9_.-]{0,80}\.sql$/.test(f.path)&&typeof f.sha256==="string"&&/^[a-f0-9]{64}$/.test(f.sha256)&&Number.isSafeInteger(f.bytes)&&f.bytes>=1&&f.bytes<=65536&&Number.isInteger(f.executable_mode)&&f.executable_mode>=0&&!(f.executable_mode&~0o111));
}

function scrub(value) {
  const ancestors = new Set();
  function visit(current) {
    if (typeof current === "string") return current.replace(SECRET, "[REDACTED]");
    if (current === null || typeof current !== "object") return current;
    if (ancestors.has(current)) throw new Error("RUNTIME_EVIDENCE_CYCLE");
    ancestors.add(current);
    try {
      if (Array.isArray(current)) return current.map(visit);
      const out = {};
      for (const [key, item] of Object.entries(current)) {
        const reasoningBudget = key === "reasoning_budget_tokens" &&
          Number.isSafeInteger(item) && item >= 1 && item <= 8192;
        // The fixed Sandbox isolation receipt reports a public absence
        // enum, not a credential. Retain exactly this literal only in its
        // known candidate-verification shape; all other secret fields keep
        // the normal redaction policy.
        const sandboxAbsence=key==="secret_mounts"&&item==="ABSENT"&&current.backend==="sidecar+landlock+seccomp"&&current.workspace_mount==="ABSENT"&&current.docker_socket==="ABSENT";
        const sensitive = (SECRET_FIELD.test(key) && !isPublicTelemetryMetric(current, key, item) && !isPublicSQLiteViolationCount(current,key,item) && !reasoningBudget) || PRIVATE_REASONING_FIELD.test(key);
        // Only a schema-bound, validated numeric local capacity envelope is
        // public telemetry. Keep arbitrary token-named values redacted.
        const budget = key === "upstream_token_budget" &&
          ((current.schema === "debugai.ai-invocation/v1" && current.phase === "FAILED") ||
           (current.schema === "debugai.execution-failure/v1" && ["AI_CORE_HTTP","COMMAND_GATE_INFERENCE_HTTP"].includes(current.code))) &&
          current.dispatch_mode === "model_gates" &&
          Number.isInteger(current.upstream_http_status) &&
          current.upstream_http_status >= 400 && current.upstream_http_status <= 599
          ? require("./adapters/chat-model-gate.js").validateReportedTokenBudget(item,current.upstream_reported_code)
          : null;
        // The owner API admission receipt is a strict schema of public numeric
        // values. Reject arbitrary objects and unknown keys before retaining it.
        const coreInference=key==="ai_core_inference_support"?require("./adapters/core-inference-support.js").validateSupportReceipt(item):null;
        const coreAudit=key==="ai_core_inference_audit"?require("./adapters/core-inference-support.js").validateAuditReceipt(item):null;
        const coreCove=key==="ai_core_inference_cove"?require("./adapters/core-inference-support.js").validateCoveReceipt(item):null;
        const coreReflection=key==="ai_core_inference_reflection"?require("./adapters/core-inference-support.js").validateReflectionReceipt(item):null;
        const coreUsage=key==="ai_core_usage_alignment"?require("./adapters/core-inference-support.js").validateUsageAlignment(item):null;
        const coreContinuation=key==="ai_core_inference_continuation"?require("./adapters/core-continuation.js").validateContinuationReceipt(item):null;
        const contextRefusal=key==="upstream_context_refusal"&&current.dispatch_mode==="model_gates"&&current.outcome_unknown!==true&&current.upstream_generation_recovery==null&&((current.schema==="debugai.ai-invocation/v1"&&current.phase==="FAILED")||(current.schema==="debugai.execution-failure/v1"&&current.failure_class==="LOCAL_CONTEXT_ADMISSION"))?require("./adapters/core-inference-support.js").validateContextRefusal(item,current.upstream_token_budget,current.upstream_reported_code,current.upstream_http_status):null;
        const generationRecovery=key==="upstream_generation_recovery"&&current.dispatch_mode==="model_gates"&&((current.schema==="debugai.ai-invocation/v1"&&current.phase==="FAILED")||(current.schema==="debugai.execution-failure/v1"&&current.outcome_unknown===true&&current.retryable===false&&current.failure_class==="MODEL_GENERATION_OUTCOME_UNKNOWN"))?require("./adapters/chat-model-gate.js").validateReportedGenerationRecovery(item,current.upstream_reported_code):null;
        const transportPhase=key==="upstream_transport_failure_phase"&&current.dispatch_mode==="model_gates"&&((current.schema==="debugai.ai-invocation/v1"&&current.phase==="FAILED")||(current.schema==="debugai.execution-failure/v1"&&current.outcome_unknown===true&&current.retryable===false&&current.failure_class==="MODEL_GENERATION_OUTCOME_UNKNOWN"))?require("./adapters/chat-model-gate.js").validateReportedTransportFailurePhase(item,current.upstream_generation_recovery,current.upstream_reported_code):null;
        const terminal=key==="upstream_terminal_failure"&&current.dispatch_mode==="model_gates"&&current.dispatch_started===true&&current.retryable===false&&current.outcome_unknown===false&&current.upstream_generation_recovery==null&&((current.schema==="debugai.ai-invocation/v1"&&current.phase==="FAILED")||(current.schema==="debugai.execution-failure/v1"&&current.failure_class==="MODEL_GENERATION_TERMINAL_FAILED"))?require("./adapters/chat-model-gate.js").validateReportedTerminalFailure(item,current.upstream_reported_code):null;
        const nativeScoutRefusal=key==="native_scout_capacity_refusal"?require("./control/native-scout-capacity.js").validateNativeScoutCapacityRefusal(item):null;
        const nativeScoutTimeout=key==="native_scout_transport_failure"?require("./control/native-scout-transport-failure.js").validateNativeScoutTransportFailure(item):null;
        const nativeScoutOwner=key==="native_scout_owner_failure"?require("./control/native-scout-owner-failure.js").validateNativeScoutOwnerFailure(item):null;
        const nativeScoutLifecycle=key==="native_scout_owner_lifecycle"?require("./control/native-scout-owner-failure.js").validateNativeScoutOwnerLifecycle(item):null;
        const nativeScoutWorker=key==="native_scout_worker_failure"?require("./control/native-scout-owner-failure.js").validateNativeScoutWorkerFailure(item):null;
        const nativeScoutEmpty=key==="native_scout_terminal_empty"?require("./control/native-scout-terminal-empty.js").validateNativeScoutTerminalEmpty(item):null;
        const safeValue = key==="native_scout_owner_lifecycle"?(nativeScoutLifecycle??"[REDACTED]"):key==="native_scout_worker_failure"?(nativeScoutWorker??"[REDACTED]"):key==="native_scout_terminal_empty"?(nativeScoutEmpty??"[REDACTED]"):key==="native_scout_owner_failure"?(nativeScoutOwner??"[REDACTED]"):key==="native_scout_transport_failure"?(nativeScoutTimeout??"[REDACTED]"):key==="upstream_transport_failure_phase"?(transportPhase??"[REDACTED]"):key==="native_scout_capacity_refusal"?(nativeScoutRefusal??"[REDACTED]"):key==="upstream_context_refusal"?(contextRefusal??"[REDACTED]"):key==="upstream_terminal_failure"?(terminal??"[REDACTED]"):key==="upstream_generation_recovery"?(generationRecovery??"[REDACTED]"):key==="ai_core_inference_continuation"?(coreContinuation??"[REDACTED]"):key==="ai_core_usage_alignment"?(coreUsage??"[REDACTED]"):key==="ai_core_inference_reflection"?(coreReflection??"[REDACTED]"):key==="ai_core_inference_cove"?(coreCove??"[REDACTED]"):key==="ai_core_inference_audit"?(coreAudit??"[REDACTED]"):key==="ai_core_inference_support"?(coreInference??"[REDACTED]"):budget !== null ? budget : sandboxAbsence ? "ABSENT" : sensitive ? "[REDACTED]" : visit(item);
        Object.defineProperty(out, String(key), { enumerable: true, configurable: true, writable: true, value: safeValue });
      }
      return out;
    } finally {
      ancestors.delete(current);
    }
  }
  return visit(value);
}

function safeRunId(runId) {
  const value = String(runId || "");
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(value)) throw new Error("RUN_ID_INVALID");
  if (RESERVED_DIRECTORIES.has(value.toLowerCase())) throw new Error("RUN_ID_RESERVED");
  return value;
}

function safeType(type) {
  const value = String(type || "");
  if (value.length === 0 || value.length > 80) throw new Error("RUNTIME_EVIDENCE_TYPE_INVALID");
  const filenamePart = value.replace(/[^a-z0-9_-]/gi, "_");
  if (filenamePart.length === 0) throw new Error("RUNTIME_EVIDENCE_TYPE_INVALID");
  return { value, filenamePart };
}

function assertDirectory(directory) {
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("RUNTIME_EVIDENCE_DIRECTORY_UNSAFE");
  return stat;
}

function assertPrivateDirectory(directory) {
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("RUNTIME_EVIDENCE_DIRECTORY_UNSAFE");
  if (typeof process.geteuid === "function") {
    if (stat.uid !== process.geteuid()) throw new Error("RUNTIME_EVIDENCE_DIRECTORY_OWNER_INVALID");
    if ((stat.mode & FORBIDDEN_PERMISSION_MASK) !== 0) throw new Error("RUNTIME_EVIDENCE_DIRECTORY_PERMISSIONS_UNSAFE");
  }
  return stat;
}

function sameVersion(left, right) {
  return left.dev === right.dev && left.ino === right.ino && left.size === right.size && left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs;
}

function readBoundedFile(file, maxBytes, {strictUtf8=false}={}) {
  const initial = fs.lstatSync(file);
  if (!initial.isFile() || initial.isSymbolicLink() || initial.nlink !== 1 || initial.size > maxBytes) return null;
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
  const fd = fs.openSync(file, flags);
  try {
    const before = fs.fstatSync(fd);
    if (!before.isFile() || before.nlink !== 1 || before.size > maxBytes || before.dev !== initial.dev || before.ino !== initial.ino) return null;
    const buffer = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = fs.readSync(fd, buffer, offset, buffer.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    const after = fs.fstatSync(fd);
    const named = fs.lstatSync(file);
    if (offset !== before.size || !sameVersion(before, after) || !sameVersion(after, named)) return null;
    const bytes=buffer.subarray(0,offset);
    return { text: strictUtf8?new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes):bytes.toString("utf8"), stat: after };
  } finally {
    fs.closeSync(fd);
  }
}

class RuntimeEvidenceStore {
  constructor(root, { retentionMs = 24 * 3600e3, maxBytes = 256 * 1024 ** 2, maxRecordBytes = DEFAULT_MAX_RECORD_BYTES, requirePrivateRoot = true } = {}) {
    if (typeof root !== "string" || root.length === 0) throw new Error("RUNTIME_EVIDENCE_ROOT_REQUIRED");
    for (const [name, value] of [["RETENTION", retentionMs], ["MAX_BYTES", maxBytes]]) {
      if (!Number.isFinite(value) || value < 0) throw new Error(`RUNTIME_EVIDENCE_${name}_INVALID`);
    }
    if (!Number.isSafeInteger(maxRecordBytes) || maxRecordBytes < 1024 || maxRecordBytes > 16 * 1024 * 1024) throw new Error("RUNTIME_EVIDENCE_RECORD_LIMIT_INVALID");
    this.root = path.resolve(root);
    this.retentionMs = retentionMs;
    this.maxBytes = maxBytes;
    this.maxRecordBytes = maxRecordBytes;
    fs.mkdirSync(this.root, { recursive: true, mode: 0o700 });
    if (requirePrivateRoot) assertPrivateDirectory(this.root); else assertDirectory(this.root);
    this.root = fs.realpathSync(this.root);
  }

  _runDirectory(runId, create = false) {
    runId = safeRunId(runId);
    assertDirectory(this.root);
    const directory = path.join(this.root, runId);
    try { assertDirectory(directory); return directory; }
    catch (error) { if (error.code !== "ENOENT") throw error; if (!create) return null; }
    try { fs.mkdirSync(directory, { mode: 0o700 }); } catch (error) { if (error.code !== "EEXIST") throw error; }
    assertDirectory(directory);
    return directory;
  }

  _readManagedRecord(runId, filename) {
    if (!RECORD_FILENAME.test(filename)) return null;
    const directory = this._runDirectory(runId, false);
    if (directory === null) return null;
    const file = path.join(directory, filename);
    let loaded, record;
    try { loaded = readBoundedFile(file, this.maxRecordBytes); if (loaded === null) return null; record = JSON.parse(loaded.text); } catch { return null; }
    if (!record || record.schema !== "runtime-evidence/v1" || record.run_id !== runId || typeof record.id !== "string" || typeof record.type !== "string" || typeof record.created_at !== "string" || !Number.isFinite(Date.parse(record.created_at))) return null;
    return { file, filename, runId, record, stat: loaded.stat };
  }

  _parseTimestamp(filename) {
    const match = RECORD_FILENAME.exec(filename);
    return match === null ? Number.NEGATIVE_INFINITY : Number(match[1]);
  }

  write(runId, type, payload) {
    runId = safeRunId(runId);
    const descriptor = safeType(type);
    const directory = this._runDirectory(runId, true);
    const id = crypto.randomUUID();
    const createdAt = Date.now();
    const filename = `${createdAt}-${id}-${descriptor.filenamePart}.json`;
    const file = path.join(directory, filename);
    const temporary = path.join(directory, `.runtime-evidence-${crypto.randomBytes(16).toString("hex")}.tmp`);
    const record = { schema: "runtime-evidence/v1", id, run_id: runId, type: descriptor.value, created_at: new Date(createdAt).toISOString(), payload: scrub(payload) ?? null };
    const encoded = JSON.stringify(record, null, 2);
    if (Buffer.byteLength(encoded, "utf8") > this.maxRecordBytes) throw new Error("RUNTIME_EVIDENCE_RECORD_TOO_LARGE");
    let temporaryCreated = false;
    try {
      fs.writeFileSync(temporary, encoded, { encoding: "utf8", flag: "wx", mode: 0o600 });
      temporaryCreated = true;
      fs.linkSync(temporary, file);
      fs.unlinkSync(temporary);
      temporaryCreated = false;
      return { id, path: file };
    } finally {
      if (temporaryCreated) {
        try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== "ENOENT") throw error; }
      }
    }
  }

  list(runId, { types = null, limit = 32, match = null } = {}) {
    if(match!==null&&typeof match!=="function")throw Error("RUNTIME_EVIDENCE_MATCH_INVALID");
    runId = safeRunId(runId);
    const directory = this._runDirectory(runId, false);
    if (directory === null) return [];
    const boundedLimit = Math.max(1, Math.min(128, Number(limit) || 32));
    const allowed = Array.isArray(types) ? new Set(types.map(String)) : null;
    const filenames = fs.readdirSync(directory).filter(name => RECORD_FILENAME.test(name)).sort((left, right) => {
      const leftTs = this._parseTimestamp(left), rightTs = this._parseTimestamp(right);
      return leftTs !== rightTs ? rightTs - leftTs : right.localeCompare(left);
    });
    const out = [];
    // Random record UUIDs are not a temporal ordering. Read the entire
    // equal-millisecond bucket before applying the limit, and order events
    // of the same invocation by their durable sequence, not by UUID.
    // Independent invocation order remains unspecified within that tick.
    for (let start=0;start<filenames.length&&out.length<boundedLimit;) {
      let end=start+1;
      const tick=this._parseTimestamp(filenames[start]);
      while(end<filenames.length&&this._parseTimestamp(filenames[end])===tick)end++;
      const bucket=[];
      for(const filename of filenames.slice(start,end)){
        const candidate=this._readManagedRecord(runId,filename);
        if(candidate===null||allowed!==null&&!allowed.has(candidate.record.type))continue;
        const record=scrub(candidate.record);
        if(match!==null&&!match(record))continue;
        bucket.push(record);
      }
      const groups=new Map();
      for(const [index,record] of bucket.entries()){
        const p=record.payload;
        if(!["ai_invocation","tool_invocation"].includes(record.type)||
           typeof p?.invocation_id!=="string"||!Number.isSafeInteger(p.event_sequence)||p.event_sequence<1)continue;
        const key=record.type+":"+p.invocation_id;
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(index);
      }
      for(const slots of groups.values()){
        const ordered=slots.map(i=>bucket[i]).sort((a,b)=>b.payload.event_sequence-a.payload.event_sequence);
        slots.forEach((i,j)=>{bucket[i]=ordered[j];});
      }
      out.push(...bucket.slice(0,boundedLimit-out.length));
      start=end;
    }
    return out;
  }

  _scanRoot() {
    assertDirectory(this.root);
    const records = [], orphanTemps = [];
    const directories = fs.readdirSync(this.root, { withFileTypes: true });
    for (const entry of directories) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || RESERVED_DIRECTORIES.has(entry.name.toLowerCase())) continue;
      let runId;
      try { runId = safeRunId(entry.name); } catch { continue; }
      let directory;
      try { directory = this._runDirectory(runId, false); } catch { continue; }
      if (directory === null) continue;
      let entries;
      try { entries = fs.readdirSync(directory); } catch { continue; }
      for (const filename of entries) {
        const file = path.join(directory, filename);
        if (TEMP_FILENAME.test(filename)) {
          let stat; try { stat = fs.lstatSync(file); } catch { continue; }
          if (stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1) orphanTemps.push({ file, stat });
          continue;
        }
        const candidate = this._readManagedRecord(runId, filename);
        if (candidate !== null) records.push(candidate);
      }
    }
    return { records, orphanTemps };
  }

  _removeUnchanged(candidate) {
    const current = this._readManagedRecord(candidate.runId, candidate.filename);
    if (current === null || current.record.id !== candidate.record.id || !sameVersion(current.stat, candidate.stat)) return false;
    try { fs.unlinkSync(current.file); return true; }
    catch (error) { if (error.code === "ENOENT") return false; throw error; }
  }

  rotate(now = Date.now()) {
    if (!Number.isFinite(now)) throw new Error("RUNTIME_EVIDENCE_ROTATION_TIME_INVALID");
    const scan = this._scanRoot();
    let orphansRemoved = 0;
    for (const orphan of scan.orphanTemps) {
      try { fs.unlinkSync(orphan.file); orphansRemoved += 1; } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    const active = [];
    for (const candidate of scan.records) {
      if (now - candidate.stat.mtimeMs > this.retentionMs) { this._removeUnchanged(candidate); continue; }
      try {
        const current = fs.lstatSync(candidate.file);
        if (current.isFile() && !current.isSymbolicLink() && sameVersion(current, candidate.stat)) active.push({ ...candidate, stat: current });
      } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    active.sort((left, right) => right.stat.mtimeMs - left.stat.mtimeMs || right.filename.localeCompare(left.filename));
    let total = active.reduce((sum, candidate) => sum + candidate.stat.size, 0), files = active.length;
    for (let index = active.length - 1; index >= 0 && total > this.maxBytes; index--) {
      const candidate = active[index];
      if (this._removeUnchanged(candidate)) { total -= candidate.stat.size; files -= 1; }
    }
    return { files, bytes: total, orphans_removed: orphansRemoved };
  }
}

module.exports = { RuntimeEvidenceStore, scrub, safeRunId, readBoundedFile };
