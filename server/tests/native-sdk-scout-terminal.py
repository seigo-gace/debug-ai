import json, threading, importlib.util
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from openai import AsyncOpenAI
from pydantic_ai import Agent
from pydantic_ai.providers.openai import OpenAIProvider
from pydantic_ai.profiles.openai import OpenAIModelProfile
import httpx2
spec=importlib.util.spec_from_file_location("worker",Path(__file__).resolve().parents[1]/"control/pydantic-coder-worker.py")
w=importlib.util.module_from_spec(spec);spec.loader.exec_module(w)
arm="complete";posts=0
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_POST(self):
        global posts
        body=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert body["stream"] is True
        posts+=1
        frame={"id":"fixture","object":"chat.completion.chunk","created":0,"model":"fixture","choices":[{"index":0,"delta":{"content":"fixture result"},"finish_reason":"stop"}],"usage":{"prompt_tokens":30,"completion_tokens":5,"total_tokens":35}}
        payload=b"data: "+json.dumps(frame).encode()+b"\n\n"+(b"data: [DONE]\n\n" if arm!="missing" else b"")
        if arm=="reordered":payload+=b"data: {}\n\n"
        if arm=="duplicate":payload+=b"data: [DONE]\n\n"
        if arm=="crlf":payload=payload.replace(b"\n",b"\r\n")
        self.send_response(200);self.send_header("Content-Type","text/event-stream");self.end_headers()
        if arm=="split":
            self.wfile.write(payload[:-5]);self.wfile.flush()
            __import__("time").sleep(0.02)
            self.wfile.write(payload[-5:])
        else:self.wfile.write(payload)
server=HTTPServer(("127.0.0.1",0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
async def drain(_ctx,events):
    async for _ in events: pass
try:
    for arm in ["complete","missing","reordered","duplicate","split","crlf"]:
        observed=[]
        async def hook(response):
            proof=w.ScoutTerminalStream(response.stream);response.stream=proof;observed.append(proof)
        model=w.TextGateModel("fixture",provider=OpenAIProvider(openai_client=AsyncOpenAI(base_url=f"http://127.0.0.1:{server.server_port}/v1",api_key="fixture",max_retries=0,http_client=httpx2.AsyncClient(trust_env=False,event_hooks={"response":[hook]}))),profile=OpenAIModelProfile(openai_chat_supports_max_completion_tokens=False))
        try:
            result=Agent(model).run_sync("fixture",event_stream_handler=drain)
            accepted=result.output=="fixture result" and observed[0].verified
        except Exception:accepted=False
        print("SDK_EOF_PROBE",json.dumps({"arm":arm,"accepted":accepted,"verified":observed[0].verified if observed else False,"posts":posts}))
        assert accepted==(arm in ("complete","crlf","split"))
finally:server.shutdown();server.server_close()
