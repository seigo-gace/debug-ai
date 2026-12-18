"use strict";

const crypto = require("node:crypto");

const SCHEMA = "debugai.prompt-composition/v1";
const HASH = value => crypto.createHash("sha256").update(String(value ?? ""), "utf8").digest("hex");
const chars = value => typeof value === "string" ? value.length : 0;
const bytes = value => Buffer.byteLength(String(value ?? ""), "utf8");

const USER_SECTION_KEYS = Object.freeze([
  "task", "request", "raw_request", "contract", "evidence", "evidence_ids",
  "initial_source", "source", "observations", "tool_requests", "requirements",
  "requirement", "context", "acceptance", "output_fields"
]);

function finiteCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function countMarkers(text) {
  const source = String(text ?? "");
  const markers = {
    master_policy: /MASTER(?:_PROMPT| POLICY|_POLICY)/gi,
    role: /^ROLE=/gmi,
    output_fields: /^OUTPUT_FIELDS=/gmi,
    selected_skills: /^SELECTED_SKILLS=/gmi,
    admitted_tools: /^ADMITTED_TOOL_SCOPE=/gmi,
    evidence_policy: /model output is not evidence/gi,
    runtime_control: /RUNTIME_CONTROL_DATA_ONLY=/gi,
    data_not_instruction: /DATA_NOT_INSTRUCTION/gi
  };
  return Object.freeze(Object.fromEntries(Object.entries(markers).map(([key, pattern]) => [key, source.match(pattern)?.length ?? 0])));
}

function inspectUserShape(user) {
  if (typeof user !== "string") return Object.freeze({json: false, top_level_keys: 0, array_lengths: Object.freeze({}), section_keys: Object.freeze({})});
  try {
    const parsed = JSON.parse(user);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return Object.freeze({json: false, top_level_keys: 0, array_lengths: Object.freeze({}), section_keys: Object.freeze({})});
    const keys = Object.keys(parsed);
    const sectionKeys = Object.fromEntries(USER_SECTION_KEYS.filter(key => Object.prototype.hasOwnProperty.call(parsed, key)).map(key => {
      const value = parsed[key];
      return [key, Array.isArray(value) ? {present: true, length: value.length} : {present: true, length: null}];
    }));
    const arrays = Object.fromEntries(keys.filter(key => USER_SECTION_KEYS.includes(key) && Array.isArray(parsed[key])).map(key => [key, parsed[key].length]));
    return Object.freeze({json: true, top_level_keys: keys.length, array_lengths: Object.freeze(arrays), section_keys: Object.freeze(sectionKeys)});
  } catch {
    return Object.freeze({json: false, top_level_keys: 0, array_lengths: Object.freeze({}), section_keys: Object.freeze({})});
  }
}

function normalizeMeta(metadata = {}) {
  const count = value => finiteCount(value);
  const text = value => typeof value === "string" && value.length <= 160 ? value : null;
  return Object.freeze({
    source: text(metadata.source),
    role: text(metadata.role),
    model: text(metadata.model),
    selected_skill_count: count(metadata.selected_skill_count),
    admitted_tool_count: count(metadata.admitted_tool_count),
    evidence_count: count(metadata.evidence_count),
    output_schema: text(metadata.output_schema),
    role_contract_version: text(metadata.role_contract_version),
    invocation_phase: text(metadata.invocation_phase),
    runtime_context_tokens: count(metadata.runtime_context_tokens),
    effective_output_tokens: count(metadata.effective_output_tokens)
  });
}

/**
 * Structural comparison key for a request's stable prefix. This is not a
 * rendered-token or KV-cache proof; the provider gate remains authoritative
 * for actual tokenization and cache measurements.
 */
function stablePrefixReceipt({system = "", user = "", body = null} = {}) {
  const request = body && typeof body === "object" && !Array.isArray(body) ? body : null;
  const stable = {
    model: typeof request?.model === "string" ? request.model : null,
    system: String(system ?? ""),
    response_format: request?.response_format ?? null,
    tools: Array.isArray(request?.tools) ? request.tools : null,
    tool_choice: request?.tool_choice ?? null,
    chat_template_kwargs: request?.chat_template_kwargs ?? null
  };
  const serialized = JSON.stringify(stable);
  return Object.freeze({
    stable_prefix_hash: HASH(serialized),
    stable_prefix_bytes: bytes(serialized),
    variable_suffix_hash: HASH(String(user ?? "")),
    variable_suffix_bytes: bytes(user),
    stable_prefix_components: Object.freeze({
      has_system: Boolean(stable.system),
      tool_count: Array.isArray(stable.tools) ? stable.tools.length : null,
      has_response_format: stable.response_format !== null && stable.response_format !== undefined,
      has_tool_choice: stable.tool_choice !== null && stable.tool_choice !== undefined,
      has_chat_template_kwargs: stable.chat_template_kwargs !== null && stable.chat_template_kwargs !== undefined
    })
  });
}

/**
 * Safe accounting for the exact prompt sent to a provider. It deliberately
 * stores no prompt text, tool arguments, reasoning, or credentials.
 */
function buildPromptComposition({system = "", user = "", requestBody = "", body = null, metadata = {}} = {}) {
  const normalizedSystem = String(system ?? "");
  const normalizedUser = String(user ?? "");
  const shape = inspectUserShape(normalizedUser);
  const bodyObject = body && typeof body === "object" && !Array.isArray(body) ? body : null;
  const toolCount = Array.isArray(bodyObject?.tools) ? bodyObject.tools.length : null;
  const prefix = stablePrefixReceipt({system: normalizedSystem, user: normalizedUser, body: bodyObject});
  return Object.freeze({
    schema: SCHEMA,
    system_chars: chars(normalizedSystem),
    user_chars: chars(normalizedUser),
    system_bytes: bytes(normalizedSystem),
    user_bytes: bytes(normalizedUser),
    request_body_bytes: bytes(requestBody),
    system_sha256: HASH(normalizedSystem),
    user_sha256: HASH(normalizedUser),
    request_body_sha256: HASH(requestBody),
    ...prefix,
    system_line_count: normalizedSystem ? normalizedSystem.split(/\r?\n/).length : 0,
    user_line_count: normalizedUser ? normalizedUser.split(/\r?\n/).length : 0,
    system_markers: countMarkers(normalizedSystem),
    user_shape: shape,
    request_shape: Object.freeze({
      response_format: typeof bodyObject?.response_format?.type === "string" ? bodyObject.response_format.type : null,
      tool_count: toolCount,
      native_tool_choice: typeof bodyObject?.tool_choice === "string" ? bodyObject.tool_choice : null,
      has_chat_template_kwargs: Boolean(bodyObject && Object.hasOwn(bodyObject, "chat_template_kwargs")),
      has_prompt_cache_flag: Boolean(bodyObject && Object.hasOwn(bodyObject, "cache_prompt"))
    }),
    metadata: normalizeMeta({...metadata, admitted_tool_count: metadata.admitted_tool_count ?? toolCount})
  });
}

function summarizePromptCompositions(items) {
  const valid = (Array.isArray(items) ? items : []).filter(item => item && item.schema === SCHEMA);
  const sum = key => valid.every(item => Number.isSafeInteger(item[key]) && item[key] >= 0) ? valid.reduce((total, item) => total + item[key], 0) : null;
  const stableHashes = valid.map(item => item.stable_prefix_hash).filter(Boolean);
  return Object.freeze({schema: "debugai.prompt-composition-summary/v1", calls: valid.length, system_chars_known_sum: sum("system_chars"), user_chars_known_sum: sum("user_chars"), request_body_bytes_known_sum: sum("request_body_bytes"), stable_prefix_hashes: Object.freeze(stableHashes.slice(0, 16)), stable_prefix_stable: stableHashes.length > 0 ? new Set(stableHashes).size === 1 : null, variable_suffix_bytes_known_sum: sum("variable_suffix_bytes"), entries: Object.freeze(valid.slice(0, 16).map(item => Object.freeze({system_chars: item.system_chars, user_chars: item.user_chars, request_body_bytes: item.request_body_bytes, system_sha256: item.system_sha256, user_sha256: item.user_sha256, request_body_sha256: item.request_body_sha256, stable_prefix_hash: item.stable_prefix_hash, stable_prefix_bytes: item.stable_prefix_bytes, variable_suffix_hash: item.variable_suffix_hash, variable_suffix_bytes: item.variable_suffix_bytes, stable_prefix_components: item.stable_prefix_components, system_markers: item.system_markers, user_shape: item.user_shape, request_shape: item.request_shape, metadata: item.metadata}))) });
}

module.exports = {SCHEMA, buildPromptComposition, summarizePromptCompositions, inspectUserShape, countMarkers, stablePrefixReceipt};
