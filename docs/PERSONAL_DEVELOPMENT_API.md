# Lord — Personal development API / Cursor MCP

Lord is the user-facing product name. Existing `debugai_*` MCP tool names, API routes, role IDs, schema identifiers and stored Run identities remain unchanged for compatibility.

Use the existing private loopback listener (use the owner-verified Runtime port; 18787 was the original isolated deployment) and existing stdio MCP. No public listener, second workflow or agent scheduler. No learning or external teacher calls. The UI is optional.

GET /v1/develop/capabilities identifies the active profile, command planner, models, six role defaults. POST /v1/develop/start accepts request_id (UUID), repo (server workspace path), request (original task), and optional role from capabilities.direct_roles. Without role it uses the existing command module, then admits the validated plan to RunAuthority. With role it uses the existing direct specialist entry. No unrelated Host baseline survey for explicit Repo requests. The start call returns PLANNING promptly, so long model inference does not hold the MCP transport. Poll lookup with the identical request_id/repo/request/role until a durable run_id or explicit PLAN_ONLY/PLANNING_FAILED_OR_UNCERTAIN result appears. Before admission, the request UUID, original task and target revision are durably bound by RunAuthority; startup recovery may resume a newly versioned reservation only when its durable before-effect intent proves no admission attempt was started. An existing accepted Run or known outcome remains authoritative. If the attempt outcome is unknown, including an unversioned historical reservation without proof of no dispatch, preserve the same UUID as PLANNING_FAILED_OR_UNCERTAIN with follow-up required; do not replay the Planner or invent a Run. A PLAN_ONLY response is not execution. POST /v1/develop/lookup with identical inputs recovers the accepted run without executing. During planning it reports PLANNING; a missing accepted run is not success. The same UUID, normalized repo and exact original task identify the same operation; changing the task for an existing UUID is HTTP 409. Duplicate start and lookup return the current accepted run state rather than an older transport receipt. For patch-based development, complete is true only when the existing workflow reports COMPLETE with strict mission completion evidence. Never submit a replacement UUID to recover an unknown response. Existing /v1/status, /v1/inspect, /v1/runs/resume, patch-candidate and verify remain the authoritative routes. Existing candidate/approval boundaries unchanged.

Cursor tool debugai_develop supports operation start or lookup. Keep all thirteen previous tools. Use debugai_status, debugai_wait, debugai_inspect, debugai_resume only when appropriate, debugai_patch_candidate and debugai_verify. Cursor remains the controlling parent; it may explicitly select a specialist using optional role, or omit role for planner selection. No bypass of the existing approval paths. MCP is a tool, not a replacement for Cursor's own base model provider.

Remote-SSH Cursor: reuse the existing /home/admin1/.cursor/mcp.json debugai entry with /usr/bin/docker exec -i and the actual personal runtime container, node /app/bin/debugai-mcp.mjs, env DEBUGAI_URL=http://127.0.0.1:<owner-verified-port> supplied inside docker exec. Do not expose the main loopback HTTP listener to the internet. Existing authenticated SSH remains the network boundary. Actual Cursor client recognition requires live verification.

An explicit controlling parent may add `role: "local_reviewer"` or `role: "code_scout"` to the existing start/lookup body for direct read-only repository work. `capabilities.direct_roles` is the canonical list; direct entry is not a claim of formal role qualification. Original request, target revision and role are durably bound to the same UUID. Keep the same role for lookup; a changed role conflicts. Omitting role preserves the planner path. Existing verification, continuation and application permission boundaries remain unchanged.

### Existing native Pydantic runtime option

The current source has an existing optional Docker build target and `compose.pydantic.yml` overlay. It is not enabled by the default image. The authorized Runtime owner must verify the pinned interpreter/SDK and the actual Core support/model identity before using this option. Native Scout streaming follows the existing owner-configured `DEBUG_AI_MIMO_ROLE_STREAMING` flag; do not enable it by default or infer physical performance from a fixture. Both native Scout streaming and the existing Coder SDK streaming require the exact Core terminal marker after the completed transport, before accepting a result or further tool effects. Route identity includes the actual worker source hash and selected Scout stream mode. A change to either does not authorize rebinding a historical intent: retain the original compatible runtime or hold the unresolved Run for existing owner recovery. Use a fresh authorized comparison for new runtime settings; do not resend an unknown request. Idle durable BLOCKED or FAILED status remains incomplete even if the legacy display state is stale.


### Optional Pydantic image: preverified local Python wheels (build only)

The normal `debug-ai` image, runtime defaults and existing Core Gate settings
are unchanged. The existing `compose.pydantic.yml` overlay opts into the
`debug-ai-pydantic` target and native owner. Its normal build still uses the
hash-pinned online CP311 wheel lock.

For an authorized owner-provisioned Debian bookworm x86_64/CPython 3.11 wheel
bundle, verify its original 31-file SHA256 manifest and the repository's
`server/control/requirements-pydantic-coder-cp311-hashes.txt` before staging
only `wheels-cp311/` under the Git-ignored `.pydantic-wheelhouse/` directory in
the isolated build checkout. Do not commit wheel bytes or put secrets or other
files there. The fixed BuildKit bind mount is read-only by default and mounts
only this directory for the Python package install; wheels are not copied into
the app image. Opt in to the existing target's offline Python install:

```sh
DEBUG_AI_PYDANTIC_OFFLINE_WHEELS=true docker compose -f compose.yaml -f compose.pydantic.yml build debug-ai
```

This is a build request only, not `up` or permission to replace a running
container. Use the existing authorized Compose project, environment and
isolated candidate image naming; verify the exact built image and dependency
import check before any separately approved startup/qualification. Base
images, apt, npm and other existing Docker stages may still need their
previously authorized sources. This flag does not make the whole Docker build
offline. Missing, extra, symlinked or hash-invalid wheels fail closed; there
is no online fallback in the true branch. The native owner route now binds
both the plain declaration and actual wheel hash lock; a changed route is
not evidence that an old accepted intent can be rebound. Retain the exact
old qualified owner/image for existing outcomes; do not force recovery on
a new binding. Actual installed bytes, physical model and R2/E07 acceptance
remain separate qualifications.
