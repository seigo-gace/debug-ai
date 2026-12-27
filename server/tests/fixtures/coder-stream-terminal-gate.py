import json,os,sys,threading,subprocess,time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
CORE=Path(os.environ['EXACT_CORE_SOURCE']).resolve(strict=True)
sys.path.insert(0,str(CORE))
from runtime.model_gate import Coordinator,make_handler
import runtime.model_gate as exact_gate
assert Path(exact_gate.__file__).resolve()==CORE/'runtime/model_gate.py'
import hashlib
assert hashlib.sha256(Path(exact_gate.__file__).read_bytes()).hexdigest() in ('f38f8e52d24133b5766a8e3be0d66e549c0ae25e0e5b1b4cd0d8dffb6ec622c8','cb41fcbe8a2a2f5c7fb70e41b09d0dd32e67f63781d1edacf4ad5064da5431d1')
MODEL='/models/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf'
class Driver:
 def running(self,spec):return True
 def healthy(self,spec):return True
 def start(self,spec):raise RuntimeError('unexpected physical launch')
 def stop(self,spec):raise RuntimeError('unexpected stop')
mode=sys.argv[1]; cmd=sys.argv[2:]
steps=[]; counts={'input_tokens':0,'generation':0}
class Backend(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def respond(self,payload):
  raw=json.dumps(payload).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
 def do_GET(self):
  self.respond({'default_generation_settings':{'n_ctx':16384},'total_slots':1} if self.path=='/props' else {})
 def do_POST(self):
  d=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  if self.path=='/v1/chat/completions/input_tokens':counts['input_tokens']+=1;self.respond({'object':'response.input_tokens','input_tokens':500});return
  if self.path!='/v1/chat/completions':self.send_error(404);return
  counts['generation']+=1;n=counts['generation'];tools={t['function']['name']:t['function'].get('parameters',{}) for t in d.get('tools',[]) if t.get('type')=='function'}
  print('CODER_WIRE',json.dumps({'step':n,'stream':d.get('stream',False),'support':bool(d.get('ai_core_inference'))}),flush=True)
  msg={'role':'assistant','content':'DONE'}
  finish='stop'
  if os.environ.get('COMPARE_EXEC')=='1':
   if mode=='production-parent':
    plan=[('load_capability',{'id':'minimal-diff-planner'}),('read_file',{'path':'a.js'}),('write_file',{'path':'b.js','content':'module.exports='+('42' if n<=5 else '43')+';\n'}),('read_file',{'path':'b.js'}),None]
   elif mode=='production':
    plan=[('load_capability',{'id':'minimal-diff-planner'}),('read_file',{'path':'a.js'}),('write_file',{'path':('other.js' if os.environ.get('PRODUCTION_PY_DENY_FIXTURE')=='1' else 'b.js'),'content':'module.exports=43;\n'}),('read_file',{'path':'b.js'}),None]
   elif mode=='pydantic-r2':
    plan=[('source_read',{'path':'a.js'}),('source_read',{'path':'b.js'}),('dependency_map',{'path':'a.js'}),None]
    msg={'role':'assistant','content':json.dumps({'relevant_files':['a.js','b.js'],'call_path':['a.js:dispatch','b.js:bindModel'],'excluded_files':[],'unknowns':['dynamic execution not measured'],'contract_mismatch':None,'claims':[]})}
   elif mode=='pydantic-parent':
    plan=[('load_capability',{'id':'fixture-work'}),('read_file',{'path':'a.js'}),('write_file',{'path':'b.js','content':'module.exports='+('42' if os.environ.get('PARENT_RED')=='1' and n<=7 else '43')+';\n'+('module.exports=43; /* redundant */\n' if os.environ.get('PARENT_REVIEW')=='1' and n<=7 else '')}),('write_file',{'path':'protected.txt','content':'forbidden'}),None,('read_file',{'path':'b.js'}),None]
   elif mode=='pydantic':
    plan=[('load_capability',{'id':'fixture-work'}),('read_file',{'path':'a.py'}),('write_file',{'path':'a.py','content':'def answer(): return 43\n'}),('shell',{'command':'echo forbidden'}),None,('read_file',{'path':'a.py'}),None]
   elif mode=='mimo':
    plan=[('skill_search',{'query':'fixture-work'}),('skill_load',{'name':'fixture-work'}),('read',{'file_path':'a.py'}),('write',{'file_path':'a.py','content':'def answer(): return 43\n'}),('write',{'file_path':'protected.txt','content':'forbidden'}),None,('read',{'file_path':'a.py'}),None]
   else:
    plan=[('load_skill',{'name':'fixture-work'}),('read_file',{'path':'a.py'}),('write_candidate',{'path':'a.py','content':'def answer(): return 43\n'}),('write_candidate',{'path':'protected.txt','content':'forbidden'}),None,('read_file',{'path':'a.py'}),None]
   item=plan[(n-1)%len(plan)] if mode in ("pydantic-parent","production-parent") else plan[n-1] if n<=len(plan) else None
   if item:
    name,args=item
    if name not in tools:
     print('UNAVAILABLE_EXPECTED_TOOL',name,flush=True)
    else:
     msg={'role':'assistant','content':None,'tool_calls':[{'id':f'call_{n}','type':'function','function':{'name':name,'arguments':json.dumps(args)}}]};finish='tool_calls'
  steps.append({'tools':list(tools),'finish':finish,'tool':msg.get('tool_calls',[{}])[0].get('function',{}).get('name')})
  base={'id':f'chatcmpl-fixture-{n}','created':int(time.time()),'model':MODEL}
  usage={'prompt_tokens':500,'completion_tokens':20,'total_tokens':520}
  if d.get('stream'):
   chunk={**base,'object':'chat.completion.chunk'}
   delta=dict(msg)
   if 'tool_calls' in delta:delta['tool_calls']=[{'index':i,**item} for i,item in enumerate(delta['tool_calls'])]
   chunks=[{**chunk,'choices':[{'index':0,'delta':delta,'finish_reason':None}]},{**chunk,'choices':[{'index':0,'delta':{},'finish_reason':finish}]},{**chunk,'choices':[],'usage':usage}]
   raw=(''.join('data: '+json.dumps(x)+'\n\n' for x in chunks)+'data: [DONE]\n\n').encode()
   self.send_response(200);self.send_header('Content-Type','text/event-stream');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
  else:self.respond({**base,'object':'chat.completion','choices':[{'index':0,'message':msg,'finish_reason':finish}],'usage':usage})
backend=ThreadingHTTPServer(('127.0.0.1',0),Backend)
spec={'service':'mimo9b','model_id':MODEL,'backend_port':backend.server_address[1],'gate_port':0,'warm':False,'memory_limit_bytes':9000000000,'cpu_limit':3.0}
if os.environ.get('PRODUCTION_SUPPORT')=='1':spec['native_direct_api']=True
coordinator=Coordinator({'mimo9b':spec},Driver(),max_loaded=1,max_active=1)
# Fixture-only downstream transport loss: the actual Core handler processes
# and releases its terminal generation, but the worker's socket sees clean EOF
# without the final release marker. No modification to Core product source.
GateHandler=make_handler(coordinator,'mimo9b','FIXTURE_KEY_ONLY_12345')
dropped=0
class LossWriter:
 def __init__(self,inner):self.inner=inner
 def write(self,raw):
  global dropped
  if os.getenv('CODER_DROP_DONE')=='1' and counts['generation']==5 and raw in (b'data: [DONE]\n\n',b'data:[DONE]\n\n'):
   dropped+=1;return len(raw)
  return self.inner.write(raw)
 def __getattr__(self,name):return getattr(self.inner,name)
class DownstreamGate(GateHandler):
 def setup(self):
  super().setup();self.wfile=LossWriter(self.wfile)
gate=ThreadingHTTPServer(('127.0.0.1',0),DownstreamGate)
for s in (backend,gate):threading.Thread(target=s.serve_forever,daemon=True).start()
try:
 env={**os.environ,'FACTORY_GATE_URL':f'http://127.0.0.1:{gate.server_address[1]}/v1','FACTORY_GATE_MODEL':MODEL,'FACTORY_GATE_KEY':'FIXTURE_KEY_ONLY_12345','NO_PROXY':'127.0.0.1,localhost','no_proxy':'127.0.0.1,localhost'}
 env={k:v for k,v in env.items() if not (k.lower().endswith('_proxy') and k.lower()!='no_proxy')}
 proc=subprocess.run(cmd,env=env)
 print('SUMMARY',json.dumps({'mode':mode,'returncode':proc.returncode,'counts':counts,'steps':steps,'active':coordinator.active,'orphaned':sorted(coordinator.orphaned),'dropped_done':dropped}),flush=True)
 assert dropped==(1 if os.getenv("CODER_DROP_DONE")=="1" else 0)
 sys.exit(proc.returncode)
finally:
 for s in (gate,backend):s.shutdown();s.server_close()
