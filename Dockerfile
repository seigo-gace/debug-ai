FROM debian:bookworm-slim AS sandbox-builder
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential linux-libc-dev \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY server/control/sandbox-exec.c ./sandbox-exec.c
RUN cc -O2 -std=c11 -Wall -Wextra -Werror -o /debugai-sandbox-exec sandbox-exec.c

FROM node:24.20.0-bookworm-slim AS durable-native-builder
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY orchestrator/contracts.js ./orchestrator/contracts.js
COPY server/native/durable-lock.c ./server/native/durable-lock.c
COPY scripts/build-durable-native.cjs ./scripts/build-durable-native.cjs
RUN node scripts/build-durable-native.cjs \
    && test -s build/native/debugai-durable-lock.node \
    && test -s build/native/debugai-durable-lock.provenance.json

FROM node:24.20.0-bookworm-slim AS debugmcp-builder
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN git init \
    && git remote add origin https://github.com/microsoft/DebugMCP.git \
    && git fetch --depth 1 origin df6f2e8b890c4d7ae3d8b5d2a7211db0836a8cc6 \
    && git checkout --detach FETCH_HEAD \
    && test "$(git rev-parse HEAD)" = "df6f2e8b890c4d7ae3d8b5d2a7211db0836a8cc6"
RUN npm ci --ignore-scripts --no-audit --no-fund \
    && node npm/cli/scripts/prepare-package.js \
    && node -e "const j=require('./npm/cli/package.json');if(j.name!=='debugmcp'||j.version!=='0.1.1')throw new Error(JSON.stringify(j))" \
    && test -s npm/cli/dist/debugmcp.js

FROM node:24.20.0-bookworm-slim AS app-base
ADD --checksum=sha256:1dedddb9cf7cf14b1e15192a5b8fc916a0fcab9517ada3a1a861f9cbcdd3a3cf https://github.com/astral-sh/ruff/releases/download/0.17.7/ruff-x86_64-unknown-linux-gnu.tar.gz /tmp/ruff.tar.gz
RUN tar -xzf /tmp/ruff.tar.gz -C /usr/local/bin --strip-components=1 ruff-x86_64-unknown-linux-gnu/ruff \
    && chmod 0555 /usr/local/bin/ruff \
    && rm /tmp/ruff.tar.gz
RUN apt-get update \
    && apt-get install -y --no-install-recommends git jq python3 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=sandbox-builder /debugai-sandbox-exec /usr/local/bin/debugai-sandbox-exec
COPY package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund
COPY bin ./bin
COPY mcp ./mcp
COPY tests ./tests
COPY scripts ./scripts
COPY docs ./docs
COPY compose.yaml ./compose.yaml
COPY compose.pydantic.yml ./compose.pydantic.yml
RUN chmod 0555 /app/bin/debugai.js /app/bin/debugai-mcp.mjs && ln -s /app/bin/debugai.js /usr/local/bin/debugai
COPY orchestrator ./orchestrator
COPY server ./server
# Fixed read-only TypeScript/Swift and document metadata locators, original MIT assets.
COPY vendor/agent-scripts-project-structure/docs-list.ts vendor/agent-scripts-project-structure/map.ts vendor/agent-scripts-project-structure/SKILL.md vendor/agent-scripts-project-structure/LICENSE vendor/agent-scripts-project-structure/DEBUGAI_PROVENANCE.json vendor/agent-scripts-project-structure/package.json vendor/agent-scripts-project-structure/package-lock.json /opt/debugai-project-structure/
RUN cd /opt/debugai-project-structure \
    && npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && node -e "const e=require('/app/server/control/project-structure-equipment.js');if(!e.available()||!e.docsAvailable())throw Error('source locator asset integrity')" \
    && chown -R root:root /opt/debugai-project-structure \
    && chmod -R a-w /opt/debugai-project-structure
COPY --from=durable-native-builder /src/build/native/debugai-durable-lock.node ./build/native/debugai-durable-lock.node
COPY --from=durable-native-builder /src/build/native/debugai-durable-lock.provenance.json ./build/native/debugai-durable-lock.provenance.json
RUN chmod 0555 /app/build/native/debugai-durable-lock.node \
    && chmod 0444 /app/build/native/debugai-durable-lock.provenance.json
RUN node server/main.js --check-imports
ENV DEBUG_AI_SANDBOX_COMMAND=/usr/local/bin/debugai-sandbox-exec

FROM app-base AS sandbox-runner
USER root
# Whole exact Bats v1.12.0 runtime, source-pinned vendored MIT with licence.
# Installed only in existing network-none sidecar; no install/download at run.
COPY vendor/bats-core/ /usr/local/lib/debugai-bats/
RUN /usr/local/lib/debugai-bats/bin/bats --version | grep -Fx 'Bats 1.12.0' \
    && chown -R root:root /usr/local/lib/debugai-bats \
    && chmod -R a-w /usr/local/lib/debugai-bats
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates python3 python3-pip python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /opt/debugai-dap
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund \
    && node -e "require('./server/control/sandbox-artifact-provision.js').writeSandboxDependencyProvenance({repositoryRoot:'/app',output:'/app/.debugai-sandbox-deps-provenance.json'})" \
    && chmod 0444 /app/.debugai-sandbox-deps-provenance.json
RUN npm install --prefix /opt/debugai-dap --omit=dev --ignore-scripts --no-audit --no-fund \
      @modelcontextprotocol/sdk@1.30.0 zod@3.25.76 \
    && node -e "const fs=require('fs');for(const [p,v] of [['@modelcontextprotocol/sdk','1.30.0'],['zod','3.25.76']]){const j=JSON.parse(fs.readFileSync('/opt/debugai-dap/node_modules/'+p+'/package.json','utf8'));if(j.version!==v)throw new Error(p+':'+j.version)}"
COPY --from=debugmcp-builder /src/npm/cli/dist/debugmcp.js /opt/debugai-dap/debugmcp.js
ADD --checksum=sha256:ad8d04ede9d4b75cc290fd5438a65047a06f786d04f604b6112485b36f090772 https://github.com/microsoft/vscode-js-debug/releases/download/v1.117.0/js-debug-dap-v1.117.0.tar.gz /tmp/js-debug-dap-v1.117.0.tar.gz
RUN tar -xzf /tmp/js-debug-dap-v1.117.0.tar.gz -C /opt/debugai-dap \
    && rm /tmp/js-debug-dap-v1.117.0.tar.gz \
    && test -f /opt/debugai-dap/js-debug/src/dapDebugServer.js
RUN python3 -m venv /opt/debugai-dap/debugpy-venv \
    && /opt/debugai-dap/debugpy-venv/bin/pip install --no-cache-dir debugpy==1.8.21 \
    && /opt/debugai-dap/debugpy-venv/bin/python -c "import debugpy; assert debugpy.__version__ == '1.8.21', debugpy.__version__"
COPY server/control/js-debug-stdio-bridge.mjs /opt/debugai-dap/js-debug-stdio-bridge.mjs
COPY server/control/dap-supervisor-stdio-bridge.mjs /opt/debugai-dap/dap-supervisor-stdio-bridge.mjs
COPY server/control/dap-sandbox-worker.cjs /opt/debugai-dap/dap-sandbox-worker.cjs
RUN test -s /opt/debugai-dap/debugmcp.js \
    && chmod 0555 /opt/debugai-dap/debugmcp.js /opt/debugai-dap/js-debug-stdio-bridge.mjs /opt/debugai-dap/dap-supervisor-stdio-bridge.mjs /opt/debugai-dap/dap-sandbox-worker.cjs \
    && chown -R root:root /opt/debugai-dap /app/node_modules /app/build/native /app/.debugai-sandbox-deps-provenance.json \
    && chmod -R a-w /opt/debugai-dap /app/node_modules /app/build/native \
    && mkdir -p /sandbox-jobs \
    && chown -R node:node /sandbox-jobs
USER node
ENV DEBUG_AI_SANDBOX_JOB_ROOT=/sandbox-jobs \
    DEBUG_AI_SANDBOX_POLL_MS=250 \
    DEBUG_AI_SANDBOX_RUNTIME_ROOT=/app \
    DEBUG_AI_SANDBOX_NATIVE_ARTIFACT_ROOT=/app/build/native \
    DEBUG_AI_DAP_ROOT=/opt/debugai-dap
CMD ["node","server/control/sandbox-sidecar.js"]

FROM app-base AS verify
USER root
# The verification image must contain repository-level contracts that canonical verify tests inspect. Keep this target separate from app-base so production/runtime images retain their existing source boundary.
COPY Dockerfile ./Dockerfile
COPY compose.yaml ./compose.yaml
COPY .github ./.github
COPY operations ./operations
COPY .dockerignore ./.dockerignore
COPY ops ./ops
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /app/runtime /workspace \
    && chown -R node:node /app /workspace
USER node
ENV DEBUG_AI_RUNTIME_ROOT=/app/runtime \
    DEBUG_AI_WORKSPACE_ROOT=/workspace \
    DEBUG_AI_TS_LSP_COMMAND=/app/node_modules/.bin/tsc
CMD ["npm","run","verify"]

FROM app-base AS debug-ai
# Existing offline OSV static.analysis asset. The DB is the existing read-only
# Compose mount; do not download or refresh it at image build or scan time.
# Official OSV-Scanner v2.4.0 linux/amd64 release (Apache-2.0).
ADD --checksum=sha256:15314940c10d26af9c6649f150b8a47c1262e8fc7e17b1d1029b0e479e8ed8a0 https://github.com/google/osv-scanner/releases/download/v2.4.0/osv-scanner_linux_amd64 /opt/debugai-tools/osv-scanner
ADD --checksum=sha256:cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30 https://raw.githubusercontent.com/google/osv-scanner/b56b5191101d5f27d4787d5583d8d01e9518a7af/LICENSE /opt/debugai-tools/osv-scanner.LICENSE
RUN test "$(dpkg --print-architecture)" = amd64 \
    && chown root:root /opt/debugai-tools/osv-scanner /opt/debugai-tools/osv-scanner.LICENSE \
    && chmod 0555 /opt/debugai-tools/osv-scanner \
    && chmod 0444 /opt/debugai-tools/osv-scanner.LICENSE \
    && /opt/debugai-tools/osv-scanner --version | grep -Eq '(^|[[:space:]])v?2\.4\.0([[:space:]]|$)'
RUN mkdir -p /app/runtime /workspace && chown -R node:node /app /workspace
USER node
ENV DEBUG_AI_HOST=0.0.0.0 \
    DEBUG_AI_PORT=8787 \
    DEBUG_AI_RUNTIME_ROOT=/app/runtime \
    DEBUG_AI_WORKSPACE_ROOT=/workspace \
    DEBUG_AI_TS_LSP_COMMAND=/app/node_modules/.bin/tsc
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.DEBUG_AI_PORT||8787)+'/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node","server/main.js"]

# Optional native Coder runtime; original product image remains debug-ai.
FROM debug-ai AS debug-ai-pydantic
USER root
ARG DEBUG_AI_PYDANTIC_OFFLINE_WHEELS=false
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3-venv git ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/lord-pydantic \
    && if [ "$DEBUG_AI_PYDANTIC_OFFLINE_WHEELS" = "true" ]; then \
         test -d /app/.pydantic-wheelhouse/wheels-cp311 \
         && test "$(find /app/.pydantic-wheelhouse/wheels-cp311 -maxdepth 1 -type f | wc -l)" -eq 31 \
         && /opt/lord-pydantic/bin/pip install --no-cache-dir --no-index --find-links=/app/.pydantic-wheelhouse/wheels-cp311 --only-binary=:all: --require-hashes -r /app/server/control/requirements-pydantic-coder-cp311-hashes.txt; \
       else \
         /opt/lord-pydantic/bin/pip install --no-cache-dir --only-binary=:all: --require-hashes -r /app/server/control/requirements-pydantic-coder-cp311-hashes.txt; \
       fi \
    && /opt/lord-pydantic/bin/pip check \
    && /opt/lord-pydantic/bin/python -B -c "import runpy; runpy.run_path('/app/server/control/pydantic-coder-worker.py',run_name='dependency_check')" \
    && chown -R root:root /opt/lord-pydantic /app/server/control/pydantic-coder-worker.py \
    && chmod -R a-w /opt/lord-pydantic /app/server/control/pydantic-coder-worker.py
USER node
FROM debug-ai AS default-debug-ai
