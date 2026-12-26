# DebugAI MCP Adapter

Status: **SOURCE/CI CONTRACT VERIFIED; EXISTING DEPLOYED CONTAINER MCP INITIALIZE + 13 TOOLS + LIVE HEALTH VERIFIED 2026-11-01; DURABLE RUN E2E AND CURRENT-SOURCE RUNTIME NOT VERIFIED**

Read [`CURRENT_STATE.md`](CURRENT_STATE.md) for the exact current repository/runtime boundary.

## Purpose

Expose the existing DebugAI parent-agent interface through Model Context Protocol without creating a second orchestrator, workflow, state engine, or mutation path.

```text
Parent AI / Codex
  -> bin/debugai-mcp.mjs
  -> mcp/server.mjs
  -> existing bin/debugai.js execute contract
  -> http://127.0.0.1:8787
  -> existing DebugAI RunAuthority/workflow/approval gates
```

MCP is transport/integration only.

## Implementation

- factory: `mcp/server.mjs`
- stdio entry: `bin/debugai-mcp.mjs`
- delegated client: `bin/debugai.js`
- adapter contract tests: `mcp/tests/mcp-adapter.test.mjs`
- durable-continuation source contract: `mcp/tests/mcp-durable-continuation.test.mjs`
- real stdio protocol regression: `mcp/tests/mcp-stdio.test.mjs`

The MCP entry is ESM because the MCP SDK is ESM; the existing runtime/CLI remains CommonJS where already designed.

## Exact tool surface

Fourteen tools; all original thirteen remain available. See [Personal development API](PERSONAL_DEVELOPMENT_API.md) for the shared command-planner entry:

```text
debugai_health
debugai_analyze
debugai_start
debugai_resume
debugai_wait
debugai_patch_candidate
debugai_verify
debugai_status
debugai_inspect
debugai_server_read
debugai_server_status
debugai_gitops_request
debugai_gitops_status
debugai_develop
```

No approve/apply shortcut is allowed.

Run-scoped tools require explicit `run_id`. Repository-scoped operations require an explicit repository path.

## Durable continuation surface

```text
debugai_start
-> returns exact run_id
-> debugai_status
-> debugai_resume only when the run is actually resumable/interrupted
-> bounded debugai_wait
-> debugai_inspect
```

The adapter does not own continuation state; it delegates to the existing runtime. The source regression now locks this as one explicit-run chain: the same caller-supplied/returned `run_id` must be forwarded through status/resume/wait/inspect, execution errors stay fail-closed, and the MCP adapter does not synthesize replacement run identity.

### Optional compact polling (Cursor workflow rule)

- Keep the original user request, exact repository, role and original
  `request_id` identical; start once with `debugai_develop`. When accepted,
  reuse the returned exact `run_id`; never start a replacement on timeout.
- Use `compact:true` on `debugai_develop` lookup, `debugai_status`, or
  `debugai_wait` if only polling. This is an MCP display option, not an API
  input or change to the admitted request. Existing behavior is full by default.
- Read the omitted evidence only when needed using the provided
  `compact_view.detail_read` (progressive inspection below). For example:
  `debugai_status({"run_id":"run_exact","compact":true})`, then
  `debugai_inspect({"run_id":"run_exact","page":{"max_chars":4096}})`.
  The reference is to the **current retained inspection**, not a saved
  copy of the previous poll result. Omit compact for exact full output.
- Do not infer completion from a compact view. State, durable cursor and
  errors, candidate delivery, requested-result/mission completion and
  follow-up flags remain exact. Plan-only, unrecognized or blocked states,
  structured uncertainty and errors, or non-settled graph rows return the
  existing full result instead. Known bulky admitted graph/catalog and
  retained graph/scout evidence can be omitted; settled task IDs/statuses
  remain visible. Other fields (including diagnosis and current review) are
  not compressed by this option. There is no wire-byte/token cap guarantee.

### Optional progressive inspection (Cursor and other MCP clients)

The existing `debugai_inspect({run_id})` response is unchanged. To limit context,
request only a page from the existing authorized retained/redacted inspection:

```json
{"run_id":"run_exact","page":{"artifact":"analysis","max_chars":4096}}
```

Omit `artifact` to page the full inspection. The response lists observed artifact
keys (not paths), a `snapshot_sha256`, `json_fragment` and `next_offset_chars`.
For continuation, pass the same run/artifact, `offset_chars` equal to the last
`next_offset_chars`, and `expected_sha256` equal to the prior snapshot hash.
Offsets are UTF-16 character positions; fragments are JSON text, concatenate
before decoding, and verify SHA-256 of the resulting UTF-8 JSON bytes.
`page_complete` means only that the final fragment was returned, not that the
Run or requested mission is complete. The per-page raw text cap is 8192
UTF-16 units (default 4096), not a model-token or wire-byte guarantee.

Every page uses the original read-only inspect endpoint; no new stored copy,
Run, tool execution or permission is created. If the retained selected result
changes, the next page is denied with `MCP_INSPECTION_SNAPSHOT_CHANGED`; restart
only the read, not the Run. An unobserved artifact or invalid offset fails
closed. Legacy full inspection and existing error responses remain available.
This is progressive retrieval from existing evidence, not a guarantee that
any retained evidence has passed independent review, and not a measured token
saving in Cursor.


## Mutation boundary

`debugai_patch_candidate` creates a candidate only.

Patch application remains behind the established approval boundary:

```text
explicit controlling-parent/orchestrator approval
+ exact candidate identity
+ repository revision validation
+ apply receipt
+ deterministic retest
+ reviews
+ Strict Completion
```

MCP must not weaken or bypass this contract. In the current development workflow ChatGPT is the technical approval authority for ordinary candidate decisions; Master is asked only at separately defined Master-gated operations such as Production deploy/recreate, main merge, Secret/Provider/Model changes, or destructive state changes.

## Output

Successful tools return MCP text containing `debugai.mcp-result/v1` JSON. Transport/delegated execution failures return `isError=true` with the MCP error schema. A DebugAI verdict other than PASS is not rewritten into transport PASS semantics.

## Dependencies

```text
@modelcontextprotocol/server 2.2.0
@modelcontextprotocol/client 2.2.0 (test only)
zod 4.6.5
Node 24.20.0
```

## Current verified source/protocol boundary

Behavior/test anchor before this documentation synchronization:

```text
source anchor                    = 0cee91391fd86075b1bf8b9a0412946c3c562b5b
Verify #562 / run 37258254053  = SUCCESS
repository tests                 = 436/436 PASS / 0 FAIL / 0 SKIP
pre-server source_ready          = true
MCP factory                      = PASS
MCP stdio initialize/handshake   = PASS
tools/list                       = PASS
exact exposed tools              = 9
health fixture call              = PASS
durable continuation mapping     = PASS
durable explicit run-id chain    = PASS
durable error fail-closed        = PASS
approve/apply MCP tool           = ABSENT
runtime-image MCP assets         = PASS
```

The stdio regression uses an official MCP client against the real MCP entry with a controlled loopback HTTP fixture. The durable-continuation regression delegates through the same existing `execute` contract and proves explicit source-level start/status/resume/wait/inspect routing. These prove the source/protocol behavior. Separate 2026-11-01 Host evidence below verifies a live health call only; it is not full durable-run or exact-current-source acceptance.

## 2026-11-01 live container acceptance (historical evidence, not current-source parity)

Read-only common Host verification on deployed checkout `70689ec0fdb9201742625d5d8a0054feeb31320d` started the preexisting `node bin/debugai-mcp.mjs` through the preexisting Docker app (Host OS Node was absent). A sequential, stdin-open JSON-RPC test passed **initialize**, **tools/list (13 tools, no approve/apply)**, and **debugai_health** against the real local DebugAI HTTP API with `debugai.mcp-result/v1` and `ok=true`. The Host command exited 0. [Host receipt](https://github.com/G-ACE-inc/server-core/issues/10#issuecomment-6556037071), [Actions run](https://github.com/G-ACE-inc/server-core/actions/runs/41292688159), and [owning Current](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-6556103804) provide exact request/Run correlation; full output was independently checked in a private artifact.

The previous archived Run `run_mvrnydib_f5e96251e5` was **not** successfully read through `debugai_status` or the direct CLI status route. Both errored; retention/GC and API status remain unqualified causes, not a proven MCP defect. This check must not be replaced with a synthetic PASS or a duplicate model run.

The trusted installed Host policy was separately read back as stale: it did not authorize the PR #115 branch nor the benchmark path. The canonical Source policy permits them but is not a grant. **No protected policy update, source reflection, six_role activation, remote MCP registration, or six-role product E2E was performed.** Those require their independent existing admission, exact-source acceptance, and protected Master decision when applicable.

## Runtime-image contract

The Current Docker runtime source explicitly packages `bin/`, `mcp/`, `scripts/`, and `docs/` needed for live MCP/qualification. A regression test protects that packaging contract.

A healthy older image does not prove the current source MCP contract is live. Current exact-source deployment/readback remains a separate state and approval boundary.

## Current state separation

```text
MCP_SOURCE=PASS
MCP_UNIT_CONTRACT=PASS
MCP_STDIO_PROTOCOL=PASS
MCP_ORIGINAL_TOOLS_9_OF_9=PASS
MCP_DURABLE_CONTINUATION_SOURCE_CHAIN=PASS
MCP_RUNTIME_IMAGE_ASSETS=PASS
MCP_LIVE_DEPLOYED_OLD_SOURCE_INITIALIZE=PASS_2026_11_01
MCP_LIVE_DEPLOYED_OLD_SOURCE_TOOLS_LIST_13=PASS_2026_11_01
MCP_LIVE_DEPLOYED_OLD_SOURCE_HEALTH=PASS_2026_11_01
MCP_LIVE_RUN_STATUS_INSPECT_RESUME=NOT_VERIFIED
VS_CODEX_MCP_REGISTRATION=NOT_VERIFIED
REAL_SERVER_TOOL_CALLS=NOT_VERIFIED
CURRENT_SOURCE_SERVER_REFLECTION=NOT_EXECUTED
MAIN_MERGE=NOT_EXECUTED
```

## Server/Codex execution context

Known intended live checkout:

```text
/home/admin1/projects/debug-ai
```

MCP entry:

```text
/home/admin1/projects/debug-ai/bin/debugai-mcp.mjs
```

Delegated API:

```text
http://127.0.0.1:8787
```

Container repository root:

```text
/workspace
```

Do not invent an SSH alias, Windows wrapper, or Codex config. Read the actual execution context first.

## Representative live proof

After Current source/runtime parity is proven:

```text
1. discover all fourteen tools
2. debugai_health
3. debugai_start on an explicitly allowed repository
4. capture exact run_id
5. debugai_status with that run_id
6. debugai_resume only if actually applicable
7. bounded debugai_wait
8. debugai_inspect
9. optional read-only debugai_verify
10. confirm no approve/apply MCP shortcut exists
```

Do not mark Workspace MCP `AVAILABLE_VERIFIED` before representative real-runtime calls pass.

## References

- `README.md`
- `CURRENT_STATE.md`
- `PRE_SERVER_QUALIFICATION.md`
- `CODEX_MCP_LIVE_HANDOFF.md`
- `../DEBUGAI.md`

## Control surface extension — 2026-10-07

The original ordered nine-tool surface is preserved and four tools are appended:

| MCP tool | CLI command | HTTP POST route |
| --- | --- | --- |
| `debugai_server_read` | `server-command request --input-json <json>` | `/v1/server-command/request` |
| `debugai_server_status` | `server-command status --input-json <json>` | `/v1/server-command/status` |
| `debugai_gitops_request` | `gitops request --input-json <json>` | `/v1/gitops/request` |
| `debugai_gitops_status` | `gitops status --input-json <json>` | `/v1/gitops/status` |

`debugai_server_read` takes `command_id`, optional `repo`, and optional string-array `arguments`; it accepts no shell field. `debugai_server_status` takes `id`. GitOps request forwards the existing service object unchanged, including approval, expected SHA and action-specific candidate/files or deploy SHA fields. GitOps status takes `repo` and `id`. These control tools use server-visible paths exactly as supplied, without CLI path remapping or run/session identity inference.

Server Command request/status delegate to the same `ServerCommandRequestService` instance already passed to workflow and GitHub gateway by `server/main.js`; request returns HTTP 202 and status returns HTTP 200. GitOps reuses its existing routes and `GitOpsRequestService`. The request result means queued, not executed or verified; follow the returned id with status. No executor, queue, workflow, MCP server, allowlist or approval engine is added. No registration, Production reflection or live qualification was performed for this extension.

Allowlist/argument/RepoPolicy decisions remain service-owned. GitOps approval, exact SHA, candidate identity, file scope and remote readback remain service/Host-runner-owned. No approve/apply MCP shortcut exists. Thrown CLI/HTTP errors and nonzero delegated control-command exits return MCP `isError=true` while retaining structured result evidence.

GitOps deploy optionally accepts `delegation:{id,scope}` under the existing tool.
It references a Host-only policy; caller text and `human_approved` are not delegation
proof. No approve/apply tool is added. See [Standing Delegation](GITOPS_STANDING_DELEGATION.md).
