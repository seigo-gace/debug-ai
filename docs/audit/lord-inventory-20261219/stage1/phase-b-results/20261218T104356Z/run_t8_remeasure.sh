#!/usr/bin/env bash
set -euo pipefail
BENCH_ROOT="/home/admin1/mimo-phase-b-20261217/bench"
RESULTS_DIR="/home/admin1/mimo-phase-b-20261217/bench/results/20261218T104356Z"
LOG="${RESULTS_DIR}/run.log"
export BENCH_LIB_ONLY=1
export BENCH_HOST_PORT=18410
export LLAMA_IMAGE="ghcr.io/ggml-org/llama.cpp:server-b13409@sha256:bb30a85b3f1963cb1b731c0dc989a6762a5e9cfbb19005796aa0ee9cd8e01ba1"
export CTX_SIZE=16384
# shellcheck source=../../run-mimo-bench.sh
source "${BENCH_ROOT}/run-mimo-bench.sh"
RESULTS_DIR="/home/admin1/mimo-phase-b-20261217/bench/results/20261218T104356Z"
LOG="${RESULTS_DIR}/run.log"

log() { echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*" | tee -a "${LOG}"; }

MIMO_MODEL="/models/base/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf"
PORT="${BENCH_HOST_PORT}"
FA_ARGS=(-fa on -ub 512)

record_prod_snapshot() {
  local label="$1"
  local out="${RESULTS_DIR}/prod_snapshot_${label}.txt"
  {
    echo "timestamp_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "loadavg=$(cat /proc/loadavg)"
    docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' \
      ai-mimo9b ai-qwen38 ai-deepseek4b 2>/dev/null || true
  } | tee "${out}"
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

log "t8 long remeasure start results=${RESULTS_DIR}"
log "image=${LLAMA_IMAGE}"
validate_cpuset "0-7"
[[ -f "${MODELS_BASE}/${MIMO_BASELINE}" ]] || die "missing model"

echo "remeasure=mimo_t8_0-7_candidate_t04" >"${RESULTS_DIR}/measurement_note.txt"
echo "prior_anomalous_predicted_per_second=1.05 wall_ms=363568 cpuset=0-7 t=8" >>"${RESULTS_DIR}/measurement_note.txt"
echo "payload_candidate=${RESULTS_DIR}/payload_candidate_t04.json (unchanged from 20261218T101403Z)" >>"${RESULTS_DIR}/measurement_note.txt"

# Short smoke (NOT 7613-token prompt)
VARIANT_SMOKE="mimo_t8_0-7_smoke_remeasure"
log "RUN ${VARIANT_SMOKE} cpuset=0-7 t=8 (short smoke max_tokens=16)"
start_server "${VARIANT_SMOKE}" "${PORT}" "${MIMO_MODEL}" "0-7" 8 "${FA_ARGS[@]}"
run_completion_timed "${VARIANT_SMOKE}" "${PORT}" "${RESULTS_DIR}/payload_smoke_short.json"
stop_server "${VARIANT_SMOKE}"
curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/health" 2>/dev/null && log "WARN: port still up after smoke stop" || log "smoke ok, port free"

VARIANT_LONG="mimo_t8_0-7_candidate_t04_remeasure"
log "RUN ${VARIANT_LONG} cpuset=0-7 t=8 (long)"
start_server "${VARIANT_LONG}" "${PORT}" "${MIMO_MODEL}" "0-7" 8 "${FA_ARGS[@]}"
record_prod_snapshot "before_long"
run_completion_timed "${VARIANT_LONG}" "${PORT}" "${RESULTS_DIR}/payload_candidate_t04.json"
record_prod_snapshot "after_long"
stop_server "${VARIANT_LONG}"

python3 - "${RESULTS_DIR}/completion_${VARIANT_LONG}.json" "${RESULTS_DIR}/remeasure_metrics.tsv" "${VARIANT_LONG}" <<'PY'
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

log "t8 long remeasure complete"
log "bench container stopped"