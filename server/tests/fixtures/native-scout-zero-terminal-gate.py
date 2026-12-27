"""Actual exact Core handler + scripted zero-tool SSE provider; no model."""
import hashlib,json,os,sys,threading,subprocess,time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
CORE=Path(os.environ['R2_ZERO_CORE_SOURCE']).resolve(strict=True);sys.path.insert(0,str(CORE))
from runtime.model_gate import Coordinator,make_handler
import runtime.model_gate as exact_gate
assert Path(exact_gate.__file__).resolve()==(CORE/'runtime/model_gate.py').resolve()
assert hashlib.sha256(Path(exact_gate.__file__).read_bytes()).hexdigest()=='c5f2086aee50b36c82bb97fd8718f0e5793b05086fdfb49c26719a84efea5eee'
MODEL='/models/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf';arm=os.environ['R2_ZERO_ARM'];counts={'count':0,'gen':0};done=0
class Driver:
 def running(self,spec):return True
 def healthy(self,spec):return True
 def start(self,spec):raise RuntimeError('unexpected physical launch')
 def stop(self,spec):raise RuntimeError('unexpected physical stop')
class Backend(BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def reply(self,payload):
  b=json.dumps(payload).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
 def do_GET(self):self.reply({'default_generation_settings':{'n_ctx':8192},'total_slots':1})
 def do_POST(self):
  d=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  if self.path=='/v1/chat/completions/input_tokens':
   counts['count']+=1;self.reply({'input_tokens':500});return
  assert self.path=='/v1/chat/completions';counts['gen']+=1;assert d.get('stream') is True
  valid=json.dumps({'relevant_files':['a.js'],'call_path':[],'excluded_files':[],'unknowns':['dynamic execution not observed'],'contract_mismatch':None,'claims':[]})
  text='not a Scout JSON' if arm=='invalid' else valid
  delta={'role':'assistant','content':text}
  if arm in ('empty','empty-length'):delta={'role':'assistant','content':''}
  if arm=='reasoning':delta={'role':'assistant','reasoning_content':'deliberation fixture only'}
  if arm=='reasoning-visible':delta={'role':'assistant','reasoning_content':'deliberation fixture only','content':valid}
  finish='length' if arm in ('length','empty-length') else 'stop'
  if arm=='tool' and counts['gen']==1:
   delta={'role':'assistant','tool_calls':[{'index':0,'id':'read1','type':'function','function':{'name':'source_read','arguments':'{"path":"a.js"}'}}]};finish='tool_calls'
  ch={'id':'fixture-zero','created':int(time.time()),'model':MODEL,'object':'chat.completion.chunk'}
  rows=[{**ch,'choices':[{'index':0,'delta':delta,'finish_reason':None}]},{**ch,'choices':[{'index':0,'delta':{},'finish_reason':finish}]},{**ch,'choices':[],'usage':{'prompt_tokens':500,'completion_tokens':20,'total_tokens':520}}]
  raw=(''.join('data: '+json.dumps(x)+'\n\n' for x in rows)+'data: [DONE]\n\n').encode()
  self.send_response(200);self.send_header('Content-Type','text/event-stream');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
backend=ThreadingHTTPServer(('127.0.0.1',0),Backend)
spec={'service':'mimo9b','model_id':MODEL,'backend_port':backend.server_address[1],'gate_port':0,'warm':False,'memory_limit_bytes':9000000000,'cpu_limit':3.0,'native_direct_api':True}
coordinator=Coordinator({'mimo9b':spec},Driver(),max_loaded=1,max_active=1)
Base=make_handler(coordinator,'mimo9b','fixture-only')
class Gate(Base):
 def setup(self):
  super().setup();original=self.wfile
  class Writer:
   def __getattr__(self,n):return getattr(original,n)
   def write(self,raw):
    global done
    if raw in (b'data: [DONE]\n\n',b'data:[DONE]\n\n'):
     done+=1
     if arm=='drop':return len(raw)
    return original.write(raw)
  self.wfile=Writer()
gate=ThreadingHTTPServer(('127.0.0.1',0),Gate)
for x in (backend,gate):threading.Thread(target=x.serve_forever,daemon=True).start()
try:
 env={**os.environ,'FACTORY_GATE_URL':f'http://127.0.0.1:{gate.server_address[1]}/v1','FACTORY_GATE_KEY':'fixture-only','NO_PROXY':'127.0.0.1,localhost','no_proxy':'127.0.0.1,localhost'};env={k:v for k,v in env.items() if not(k.lower().endswith('_proxy') and k.lower()!='no_proxy')};p=subprocess.run(sys.argv[1:],env=env)
 print('R2_ZERO_GATE',json.dumps({'arm':arm,'counts':counts,'active':coordinator.active,'orphaned':sorted(coordinator.orphaned),'done':done,'returncode':p.returncode}));assert counts=={'count':2 if arm=='tool' else 1,'gen':2 if arm=='tool' else 1} and coordinator.active['mimo9b']==0;sys.exit(p.returncode)
finally:
 for x in (gate,backend):x.shutdown();x.server_close()
