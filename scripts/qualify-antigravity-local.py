"""Qualification only: real Antigravity wheel against a synthetic local endpoint.
No provider credentials, real model, production endpoint, tool execution, or adoption.
"""
import argparse
import asyncio
import importlib.metadata
import json
import os
from pathlib import Path
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = "0.1.24"
MODEL = "Qwen/Qwen3.5-4B"
ANSWER = "LOCAL_OK"


def main(bearer_probe=False):
    from google.antigravity import Agent, LocalOpenAIAgentConfig, types
    assert importlib.metadata.version("google-antigravity") == VERSION
    for key in ("GOOGLE_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY",
                "OPENROUTER_API_KEY", "GOOGLE_APPLICATION_CREDENTIALS"):
        if os.environ.get(key):
            raise RuntimeError("provider credential must not enter fixture process")
    marker = "fixture-only-not-a-provider-credential"
    state = {"calls": 0, "active": 0, "peak": 0, "bearer_calls": 0,
             "models_calls": 0, "models_bearer_calls": 0}
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, body):
            data = json.dumps(body).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path != "/v1/models":
                self.send_error(404)
                return
            with lock:
                state["models_calls"] += 1
                state["models_bearer_calls"] += int(self.headers.get("Authorization") == "Bearer " + marker)
            self.reply({"object": "list", "data": [{"id": MODEL, "object": "model",
                        "created": 0, "owned_by": "fixture"}]})

        def do_POST(self):
            if self.path != "/v1/chat/completions":
                self.send_error(404)
                return
            n = int(self.headers.get("Content-Length", "0"))
            if not 0 < n <= 1000000:
                self.send_error(400)
                return
            request = json.loads(self.rfile.read(n))
            if request.get("model") != MODEL or request.get("tools"):
                self.send_error(400)
                return
            with lock:
                state["calls"] += 1
                state["bearer_calls"] += int(self.headers.get("Authorization") == "Bearer " + marker)
                state["active"] += 1
                state["peak"] = max(state["peak"], state["active"])
            try:
                time.sleep(0.6)
                common = {"id": "fixture", "created": 0, "model": MODEL}
                if request.get("stream"):
                    chunks = [
                        {**common, "object": "chat.completion.chunk", "choices": [
                            {"index": 0, "delta": {"role": "assistant", "content": ANSWER},
                             "finish_reason": None}]},
                        {**common, "object": "chat.completion.chunk", "choices": [
                            {"index": 0, "delta": {}, "finish_reason": "stop"}]},
                    ]
                    body = "".join("data: " + json.dumps(c) + "\\n\\n" for c in chunks)
                    data = (body + "data: [DONE]\\n\\n").replace("\\n", "\n").encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "text/event-stream")
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                else:
                    self.reply({**common, "object": "chat.completion", "choices": [
                        {"index": 0, "message": {"role": "assistant", "content": ANSWER},
                         "finish_reason": "stop"}],
                         "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}})
            finally:
                with lock:
                    state["active"] -= 1

    with tempfile.TemporaryDirectory(prefix="dq-antigravity-fixture-") as root:
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        async def run_one(index):
            folder = Path(root) / str(index)
            folder.mkdir()
            config = LocalOpenAIAgentConfig(
                model=MODEL, base_url=f"http://127.0.0.1:{server.server_port}/v1",
                workspaces=[str(folder)], save_dir=str(folder / "sessions"),
                app_data_dir=str(folder / "app"),
                capabilities=types.CapabilitiesConfig(enable_subagents=False,
                    enabled_tools=[], agent_behavior=types.AgentBehavior.MINIMAL),
                tools=[], mcp_servers=[], subagents=[],
                **({"env": {"OPENAI_API_KEY": marker}} if bearer_probe else {}))
            assert not config.capabilities.enable_subagents
            assert config.capabilities.enabled_tools == []
            async with Agent(config) as agent:
                response = await agent.chat("Reply only LOCAL_OK.")
                parts = []
                async for token in response:
                    parts.append(token)
                return "".join(parts).strip()
        async def run():
            return await asyncio.wait_for(asyncio.gather(run_one(1), run_one(2)), 25)
        try:
            answers = asyncio.run(run())
            assert answers == [ANSWER, ANSWER], "unexpected fixture answer"
            assert state["calls"] >= 2 and state["peak"] >= 2, "no concurrent requests observed"
            print(json.dumps({"status": "SDK_LOCAL_FIXTURE_PASS", "version": VERSION,
                  "calls": state["calls"], "peak": state["peak"], "real_inference": False,
                  "bearer_probe": bearer_probe, "bearer_calls": state["bearer_calls"],
                  "models_calls": state["models_calls"], "models_bearer_calls": state["models_bearer_calls"],
                  "bearer_forwarded": bearer_probe and state["bearer_calls"] == state["calls"]
                      and state["models_bearer_calls"] == state["models_calls"],
                  "config_fields": sorted(LocalOpenAIAgentConfig.model_fields)}))
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--bearer-probe", action="store_true", help="Observe a synthetic marker only; no real credential")
    main(parser.parse_args().bearer_probe)
