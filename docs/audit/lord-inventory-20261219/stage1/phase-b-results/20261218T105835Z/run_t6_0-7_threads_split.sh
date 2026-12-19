#!/usr/bin/env bash
set -euo pipefail
BENCH_ROOT="/home/admin1/mimo-phase-b-20261217/bench"
export BENCH_LIB_ONLY=1
export BENCH_HOST_PORT=18410
export LLAMA_IMAGE="ghcr.io/ggml-org/llama.cpp:server-b13409@sha256:bb30a85b3f1963cb1b731c0dc989a6762a5e9cfbb19005796aa0ee9cd8e01ba1"
export CTX_SIZE=16384
# shellcheck source=../../run-mimo-bench.sh
source "${BENCH_ROOT}/run-mimo-bench.sh"
RESULTS_DIR="/home/admin1/mimo-phase-b-20261217/bench/results/20261218T105835Z"
LOG="${RESULTS_DIR}/run.log"

log() { echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*" | tee -a "${LOG}"; }

MIMO_MODEL="/models/base/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf"
PORT="${BENCH_HOST_PORT}"
FA_ARGS=(-fa on -ub 512)

stop_server_with_logs() {
  local sname="$1"
  local logf="${RESULTS_DIR}/server_${sname}.log"
  {
    echo "--- docker logs ${sname} ---"
    docker logs "mimo-bench-${sname}" 2>&1 || true
  } >>"${logf}" 2>&1 || true
  docker rm -f "mimo-bench-${sname}" >/dev/null 2>&1 || true
}

start_server_logged() {
  local name="$1" port="$2" model_path="$3" cpuset="$4" threads="$5"
  shift 5
  local extra_args=("$@")
  validate_cpuset "${cpuset}"
  assert_threads_policy "${threads}"
  local logf="${RESULTS_DIR}/server_${name}.log"
  log "server ${name} port=${port} cpuset=${cpuset} t=${threads} model=${model_path}"
  nice -n 10 ionice -c2 -n7 docker run -d --name "mimo-bench-${name}" \
    --entrypoint '' \
    --cpuset-cpus="${cpuset}" \
    -p "127.0.0.1:${port}:8080" \
    -v "${MODELS_BASE}:/models/base:ro" \
    -v "${QUANTS_DIR}:/models/quants:ro" \
    -v "${DRAFTS_DIR}:/models/drafts:ro" \
    "${LLAMA_IMAGE}" /app/llama-server \
    -m "${model_path}" -c "${CTX_SIZE}" -t "${threads}" -tb "${threads}" \
    --cache-ram "${CACHE_RAM_MB}" -ctk q8_0 -ctv q8_0 -np 1 \
    --host 0.0.0.0 --port 8080 \
    "${extra_args[@]}" >"${logf}" 2>&1
  local i
  for i in $(seq 1 90); do
    if curl -fsS --max-time 2 "http://127.0.0.1:${port}/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  docker logs --tail 60 "mimo-bench-${name}" >>"${logf}" 2>&1 || true
  die "server ${name} unhealthy"
}

run_completion_timed() {
  local variant="$1" port="$2" payload="$3"
  local out="${RESULTS_DIR}/completion_${variant}.json"
  local t0 t1
  t0=$(date +%s%3N)
  curl -fsS "http://127.0.0.1:${port}/v1/chat/completions" \
    -H 'Content-Type: application/json' -d @"${payload}" >"${out}"
  t1=$(date +%s%3N)
  echo "$((t1 - t0))" >"${out%.json}.wall_ms"
}

record_loadavg() {
  local label="$1"
  echo "loadavg_${label}=$(cat /proc/loadavg)" | tee -a "${RESULTS_DIR}/loadavg.txt"
}

log "t6 cpuset 0-7 threads-vs-cores split start results=${RESULTS_DIR}"
log "image=${LLAMA_IMAGE}"
validate_cpuset "0-7"
[[ -f "${MODELS_BASE}/${MIMO_BASELINE}" ]] || die "missing model"

{
  echo "measurement=mimo_t6_0-7_candidate_t04"
  echo "hypothesis=threads_vs_cores_on_same_cpuset_0-7"
  echo "cpuset=0-7 threads=6 fa=on ub=512 kv=q8_0 ctx=16384"
  echo "payload=${RESULTS_DIR}/payload_candidate_t04.json"
} >"${RESULTS_DIR}/measurement_note.txt"

VARIANT_SMOKE="mimo_t6_0-7_smoke"
log "RUN ${VARIANT_SMOKE} cpuset=0-7 t=6 (short smoke max_tokens=16)"
start_server_logged "${VARIANT_SMOKE}" "${PORT}" "${MIMO_MODEL}" "0-7" 6 "${FA_ARGS[@]}"
run_completion_timed "${VARIANT_SMOKE}" "${PORT}" "${RESULTS_DIR}/payload_smoke_short.json"
stop_server_with_logs "${VARIANT_SMOKE}"
curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/health" 2>/dev/null && log "WARN: port still up after smoke stop" || log "smoke ok, port free"

VARIANT_LONG="mimo_t6_0-7_candidate_t04"
log "RUN ${VARIANT_LONG} cpuset=0-7 t=6 (long)"
record_loadavg "before_long"
start_server_logged "${VARIANT_LONG}" "${PORT}" "${MIMO_MODEL}" "0-7" 6 "${FA_ARGS[@]}"
run_completion_timed "${VARIANT_LONG}" "${PORT}" "${RESULTS_DIR}/payload_candidate_t04.json"
record_loadavg "after_long"
stop_server_with_logs "${VARIANT_LONG}"

python3 - "${RESULTS_DIR}/completion_${VARIANT_LONG}.json" "${RESULTS_DIR}/split_metrics.tsv" "${VARIANT_LONG}" <<'PY'
import json, pathlib, sys
cj, tsv, variant = sys.argv[1:4]
d = json.load(open(cj))
u = d.get("usage") or {}
tim = d.get("timings") or {}
wall = pathlib.Path(cj.replace(".json", ".wall_ms")).read_text().strip()
row = {
  "variant": variant,
  "prompt_tokens": u.get("prompt_tokens"),
  "completion_tokens": u.get("completion_tokens"),
  "prompt_per_second": tim.get("prompt_per_second"),
  "predicted_per_second": tim.get("predicted_per_second"),
  "wall_ms": wall,
}
with open(tsv, "w") as f:
    f.write("\t".join(str(row[k]) for k in row) + "\n")
    f.write("keys\t" + "\t".join(row.keys()) + "\n")
print(json.dumps(row, indent=2))
PY

log "t6 cpuset 0-7 long complete — bench container stopped"