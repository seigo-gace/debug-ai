"""Actual pinned SDK worker HTTP correlation scope controls; no physical model."""
import hashlib,json,os,sys,threading,subprocess,time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
MODEL='/models/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf'
binding='ab'*32
worker=Path(__file__).resolve().parents[1]/'control/pydantic-coder-worker.py'
def run(arm):
    seen=[]
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*_):pass
        def do_POST(self):
            assert self.path=='/v1/chat/completions'
            raw=self.rfile.read(int(self.headers['Content-Length']))
            body=json.loads(raw)
            seen.append((self.headers.get_all('X-AI-Core-Scout-Correlation') or [],body))
            response={'id':'fixture','created':int(time.time()),'object':'chat.completion','model':MODEL,'choices':[{'index':0,'message':{'role':'assistant','content':'fixture result'},'finish_reason':'stop'}],'usage':{'prompt_tokens':10,'completion_tokens':2,'total_tokens':12}}
            b=json.dumps(response).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        support={'schema':'gace.ai-core.inference-support/v1','purpose':'code_scout' if arm!='other-purpose' else 'patch_engineer','budget_mode':'auto','answer_reserve_tokens':128}
        config={'mode':'scout','binding_digest':binding if arm!='invalid-binding' else 'invalid','task':'fixture source investigation','system':'fixture only','procedures':[],'tools':['source.read'],'recommended_skills':[],'model':MODEL,'max_tokens':512,'request_limit':1,'inference_support':None if arm=='legacy' else support,'gate_url':f'http://127.0.0.1:{server.server_port}/v1','api_key':'fixture-only'}
        process=subprocess.Popen([sys.executable,str(worker)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,env={**os.environ,'PYDANTIC_AI_NO_VERSION_CHECK':'1','PYDANTIC_AI_NO_BANNER':'1','PYTHONNOUSERSITE':'1'})
        process.stdin.write(json.dumps(config)+'\n');process.stdin.flush();messages=[]
        for line in process.stdout:
            message=json.loads(line);messages.append(message)
            process.stdin.write('{"ok":true,"value":null}\n');process.stdin.flush()
        assert process.wait(timeout=15)==0 and len(seen)==1
        headers,body=seen[0]
        expected=hashlib.sha256(('debugai.native-scout-correlation/v1\n'+binding+'\n1').encode()).hexdigest()
        assert headers==([expected] if arm=='native' else []),(arm,headers)
        assert body.get('ai_core_inference')==config['inference_support']
        assert sum(row.get('event',{}).get('kind')=='MODEL_REQUEST' for row in messages)==1
        assert sum(row.get('event',{}).get('kind')=='MODEL_USAGE' for row in messages)==1
        assert sum(row.get('kind')=='complete' for row in messages)==1
        assert not any(row.get('kind')=='scout_worker_failure' for row in messages)
        print('SCOUT_CORRELATION_SCOPE',json.dumps({'arm':arm,'headers':len(headers),'exact':headers==([expected] if arm=='native' else []),'model_requests':1,'model_usage':1,'complete':True}),flush=True)
    finally:server.shutdown();server.server_close()
if __name__=='__main__':
    for arm in ('native','legacy','other-purpose','invalid-binding'):run(arm)
