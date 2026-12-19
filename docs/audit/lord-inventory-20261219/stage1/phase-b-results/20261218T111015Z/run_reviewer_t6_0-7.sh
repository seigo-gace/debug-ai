#!/usr/bin/env bash
set -euo pipefail
BENCH_ROOT="/home/admin1/mimo-phase-b-20261217/bench"
export BENCH_LIB_ONLY=1
export LLAMA_IMAGE="ghcr.io/ggml-org/llama.cpp:server-b13409@sha256:bb30a85b3f1963cb1b731c0dc989a6762a5e9cfbb19005796aa0ee9cd8e01ba1"
export CTX_SIZE=16384
export RESULTS_DIR="/home/admin1/mimo-phase-b-20261217/bench/results/20261218T111126Z"
# shellcheck source=../../run-mimo-bench.sh
source "${BENCH_ROOT}/run-mimo-bench.sh"
RESULTS_DIR="${RESULTS_DIR:-/home/admin1/mimo-phase-b-20261217/bench/results/20261218T111126Z}"
LOG="${RESULTS_DIR}/run.log"
mkdir -p "${RESULTS_DIR}"
LOG="${RESULTS_DIR}/run.log"
PORT=18411

log() { echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*" | tee -a "${LOG}"; }

stop_server_with_logs() {
  local sname="$1"
  local logf="${RESULTS_DIR}/server_${sname}.log"
  {
    echo "--- docker logs ${sname} ---"
    docker logs "mimo-bench-${sname}" 2>&1 || true
  } >>"${logf}" 2>&1 || true
  docker rm -f "mimo-bench-${sname}" >/dev/null 2>&1 || true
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

run_model() {
  local tag="$1" model_file="$2"
  local model_path="/models/base/${model_file}"
  local smoke_variant="${tag}_t6_0-7_smoke"
  local long_variant="${tag}_t6_0-7_review_t04"
  validate_cpuset "0-7"
  assert_threads_policy 6

  log "RUN ${smoke_variant} cpuset=0-7 t=6 smoke"
  start_server "${smoke_variant}" "${PORT}" "${model_path}" "0-7" 6
  run_completion_timed "${smoke_variant}" "${PORT}" "${RESULTS_DIR}/payload_smoke_review.json"
  stop_server_with_logs "${smoke_variant}"
  curl -fsS --max-time 3 "http://127.0.0.1:${PORT}/health" 2>/dev/null && log "WARN port still bound after smoke" || true

  log "RUN ${long_variant} cpuset=0-7 t=6 review_t04"
  record_loadavg "before_${tag}_long"
  start_server "${long_variant}" "${PORT}" "${model_path}" "0-7" 6
  run_completion_timed "${long_variant}" "${PORT}" "${RESULTS_DIR}/payload_review_t04.json"
  record_loadavg "after_${tag}_long"
  stop_server_with_logs "${long_variant}"
}

init_metrics() {
  echo -e "variant\tmodel_path\tcpuset\tthreads\tprompt_tokens\tcompletion_tokens\tfinish_reason\tprompt_per_second\tpredicted_per_second\twall_ms" \
    >"${RESULTS_DIR}/reviewer_server_metrics.tsv"
}

record_metrics() {
  local variant="$1" model_path="$2"
  python3 - "${RESULTS_DIR}/completion_${variant}.json" "${RESULTS_DIR}/reviewer_server_metrics.tsv" \
    "${variant}" "${model_path}" "0-7" 6 <<'PY'
import json, pathlib, sys
cj, tsv, variant, model_path, cpuset, threads = sys.argv[1:7]
d = json.load(open(cj))
u = d.get("usage") or {}
tim = d.get("timings") or {}
fr = (d.get("choices") or [{}])[0].get("finish_reason", "")
wall = pathlib.Path(cj.replace(".json", ".wall_ms")).read_text().strip()
row = [variant, model_path, cpuset, threads,
       u.get("prompt_tokens"), u.get("completion_tokens"), fr,
       tim.get("prompt_per_second"), tim.get("predicted_per_second"), wall]
with open(tsv, "a") as f:
    f.write("\t".join(str(x) for x in row) + "\n")
print("\t".join(str(x) for x in row))
PY
}

mkdir -p "${RESULTS_DIR}"
FIX_SRC="/home/admin1/mimo-phase-b-20261217/bench/results/20261218T101403Z"
cp -a "${FIX_SRC}/payload_review_t04.json" "${RESULTS_DIR}/"
cp -a "${FIX_SRC}/payload_smoke_review.json" "${RESULTS_DIR}/"

{
  echo "measurement=reviewer_t6_cpuset_0-7"
  echo "image=${LLAMA_IMAGE}"
  echo "server_flags=ctx${CTX_SIZE} cache_ram${CACHE_RAM_MB} ctk_q8_0 ctv_q8_0 np1 no_fa (match 060459Z t8 server)"
  echo "payload_review=${RESULTS_DIR}/payload_review_t04.json (unchanged from 101403Z)"
  echo "port=${PORT}"
} >"${RESULTS_DIR}/measurement_note.txt"

log "reviewer t6 0-7 start results=${RESULTS_DIR}"
init_metrics

run_model "qwen38" "${REVIEWER_QWEN}"
record_metrics "qwen38_t6_0-7_smoke" "/models/base/${REVIEWER_QWEN}"
record_metrics "qwen38_t6_0-7_review_t04" "/models/base/${REVIEWER_QWEN}"

run_model "deepseek4b" "${REVIEWER_DEEPSEEK}"
record_metrics "deepseek4b_t6_0-7_smoke" "/models/base/${REVIEWER_DEEPSEEK}"
record_metrics "deepseek4b_t6_0-7_review_t04" "/models/base/${REVIEWER_DEEPSEEK}"

log "reviewer t6 0-7 complete"