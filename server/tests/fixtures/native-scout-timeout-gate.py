"""Bounded native SDK fixture; actual published Core HTTP, scripted provider."""
import hashlib,json,os,sys,threading,subprocess,time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
CORE=Path(os.environ['C_NATIVE_TIMEOUT_CORE_SOURCE']).resolve(strict=True)
sys.path.insert(0,str(CORE))
from runtime.model_gate import Coordinator,make_handler
import runtime.model_gate as exact_gate
assert Path(exact_gate.__file__).resolve()==(CORE/'runtime/model_gate.py').resolve()
gate_source_sha=hashlib.sha256(Path(exact_gate.__file__).read_bytes()).hexdigest()
# Explicit known source candidates only; retain old proof reproducibility.
assert gate_source_sha=='cb41fcbe8a2a2f5c7fb70e41b09d0dd32e67f63781d1edacf4ad5064da5431d1'
MODEL='/models/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf'
class Driver:
 def running(self,spec):return True
 def healthy(self,spec):return True
 def start(self,spec):raise RuntimeError('unexpected physical launch')
 def stop(self,spec):raise RuntimeError('unexpected stop')
sse_body=os.getenv('C_NATIVE_TIMEOUT_SSE_BODY')=='1';retry=os.getenv('C_NATIVE_TIMEOUT_AFTER_REFUSAL')=='1';counts={'count':0,'gen':0};stream_modes=[];actual_counts=[];request_digests=[];sse_observed={'partial':0,'timeout':0}
class Backend(BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def reply(self,payload):
  b=json.dumps(payload).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
 def do_GET(self):self.reply({'default_generation_settings':{'n_ctx':8192},'total_slots':1})
 def do_POST(self):
  d=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  if self.path=='/v1/chat/completions/input_tokens':
   counts['count']+=1
   assert d['max_tokens']==4096
   count=([500,800,5720,3600] if retry else [500,800,900])[min(counts['count']-1,3 if retry else 2)]
   actual_counts.append(count);request_digests.append(hashlib.sha256(json.dumps(d,sort_keys=True).encode()).hexdigest())
   self.reply({'input_tokens':count});return
  assert self.path=='/v1/chat/completions';counts['gen']+=1;n=counts['gen'];assert n<=3
  stream_modes.append(d.get('stream',False));assert stream_modes[-1] == (os.getenv('C_NATIVE_TIMEOUT_STREAM')=='1')
  if n==3:
   if sse_body:
    assert d.get('stream') is True
    part={'id':'fixture-3','created':int(time.time()),'model':MODEL,'object':'chat.completion.chunk','choices':[{'index':0,'delta':{'content':'PRIVATE_PARTIAL_PROGRESS_FIXTURE'},'finish_reason':None}]}
    raw=('data: '+json.dumps(part)+'\n\n').encode()
    self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers();self.wfile.write(raw);self.wfile.flush()
   time.sleep(0.5) # fixture socket inactivity only, no real model
   return
  file=('a.js','b.js')[n-1];msg={'role':'assistant','content':None,'tool_calls':[{'id':f'call_{n}','type':'function','function':{'name':'source_read','arguments':json.dumps({'path':file})}}]};finish='tool_calls'
  base={'id':f'fixture-{n}','created':int(time.time()),'model':MODEL};usage={'prompt_tokens':500,'completion_tokens':20,'total_tokens':520}
  if d.get('stream'):
   delta=dict(msg)
   if 'tool_calls' in delta:delta['tool_calls']=[{'index':i,**item} for i,item in enumerate(delta['tool_calls'])]
   ch={**base,'object':'chat.completion.chunk'};rows=[{**ch,'choices':[{'index':0,'delta':delta,'finish_reason':None}]},{**ch,'choices':[{'index':0,'delta':{},'finish_reason':finish}]},{**ch,'choices':[],'usage':usage}];raw=(''.join('data: '+json.dumps(x)+'\n\n' for x in rows)+'data: [DONE]\n\n').encode();self.send_response(200);self.send_header('Content-Type','text/event-stream');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
  else:self.reply({**base,'object':'chat.completion','choices':[{'index':0,'message':msg,'finish_reason':finish}],'usage':usage})
backend=ThreadingHTTPServer(('127.0.0.1',0),Backend)
spec={'service':'mimo9b','model_id':MODEL,'backend_port':backend.server_address[1],'gate_port':0,'warm':False,'memory_limit_bytes':9000000000,'cpu_limit':3.0,'native_direct_api':True}
coordinator=Coordinator({'mimo9b':spec},Driver(),max_loaded=1,max_active=1)
# Compress only the fixture's third generation socket inactivity threshold.
original_connection=exact_gate.backend_http_connection
def fixture_connection(spec,*,timeout=3,upstream=False):
 return original_connection(spec,timeout=0.15 if upstream and counts['count']==(4 if retry else 3) else timeout,upstream=upstream)
exact_gate.backend_http_connection=fixture_connection
OriginalHandler=make_handler(coordinator,'mimo9b','fixture-only')
class Gate(OriginalHandler):
 def setup(self):
  super().setup()
  if not sse_body:return
  original=self.wfile;mode=os.getenv('C_NATIVE_TIMEOUT_WIRE','canonical')
  class Writer:
   def __getattr__(self,name):return getattr(original,name)
   def write(self,raw):
    if b'PRIVATE_PARTIAL_PROGRESS_FIXTURE' in raw:sse_observed['partial']+=1
    if b'event: error\ndata: ' in raw and b'"transport_failure_phase": "SSE_BODY"' in raw:
     sse_observed['timeout']+=1
     # Mutate only the real Core terminal diagnostic for negative tests;
     # never invent the upstream fault or touch the preceding progress.
     if mode=='duplicate':raw=raw[:-3]+b',"transport_failure_phase":"SSE_BODY"}\n\n'
     elif mode=='foreign':raw=raw.replace(b'SSE_BODY',b'RESPONSE_HEADERS')
     elif mode=='legacy':raw=raw.replace(b', "transport_failure_phase": "SSE_BODY"',b'')
     elif mode=='oversize':raw=raw[:-3]+b',"padding":"'+b'x'*1024+b'"}\n\n'
     elif mode=='truncated':raw=raw[:-1]
     elif mode=='trailing':raw+=b'data: [DONE]\n\n'
     elif mode=='split':
      for chunk in (raw[:13],raw[13:27],raw[27:]):original.write(chunk);original.flush();time.sleep(0.02)
      return len(raw)
     elif mode!='canonical':raise AssertionError(mode)
    return original.write(raw)
  self.wfile=Writer()
 def _send(self,status,payload,*,headers=()):
  mode=os.getenv('C_NATIVE_TIMEOUT_WIRE','canonical')
  if status==503 and payload.get('transport_failure_phase')=='RESPONSE_HEADERS' and mode!='canonical':
   raw=json.dumps(payload).encode()
   if mode=='duplicate':raw=raw[:-1]+b',"transport_failure_phase":"RESPONSE_HEADERS"}'
   elif mode=='foreign':raw=raw.replace(b'RESPONSE_HEADERS',b'SSE_BODY')
   elif mode=='legacy':payload=dict(payload);payload.pop('transport_failure_phase');return super()._send(status,payload,headers=headers)
   elif mode=='oversize':raw=raw[:-1]+b',"padding":"'+b'x'*1024+b'"}'
   else:raise AssertionError(mode)
   self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw);return
  return super()._send(status,payload,headers=headers)
gate=ThreadingHTTPServer(('127.0.0.1',0),Gate)
for x in (backend,gate):threading.Thread(target=x.serve_forever,daemon=True).start()
try:
 env={**os.environ,'FACTORY_GATE_URL':f'http://127.0.0.1:{gate.server_address[1]}/v1','FACTORY_GATE_KEY':'fixture-only','NO_PROXY':'127.0.0.1,localhost','no_proxy':'127.0.0.1,localhost'};env={k:v for k,v in env.items() if not(k.lower().endswith('_proxy') and k.lower()!='no_proxy')};p=subprocess.run(sys.argv[1:],env=env)
 if sse_body:assert sse_observed=={'partial':1,'timeout':1};print('OBSERVED_CORE_SSE',json.dumps(sse_observed))
 print('NATIVE_TIMEOUT_SUMMARY',json.dumps({'counts':counts,'active':coordinator.active,'orphaned':sorted(coordinator.orphaned),'returncode':p.returncode}));assert counts=={'count':4 if retry else 3,'gen':3} and coordinator.active['mimo9b']==0 and coordinator.orphaned=={'mimo9b'};print('TIMEOUT_COUNTS',json.dumps({'counts':actual_counts,'request_digests':request_digests,'model_dispatches':counts['gen']}));print('SCOUT_STREAM_MODES',json.dumps(stream_modes));sys.exit(p.returncode)
finally:
 for x in (gate,backend):x.shutdown();x.server_close()
