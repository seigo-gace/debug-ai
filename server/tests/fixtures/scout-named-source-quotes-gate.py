"""Bounded native SDK fixture; actual published Core HTTP, scripted provider."""
import hashlib,json,os,sys,threading,subprocess,time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
CORE=Path(os.environ['B40_CORE_SOURCE']).resolve(strict=True)
sys.path.insert(0,str(CORE))
from runtime.model_gate import Coordinator,make_handler
import runtime.model_gate as exact_gate
assert Path(exact_gate.__file__).resolve()==(CORE/'runtime/model_gate.py').resolve()
gate_source_sha=hashlib.sha256(Path(exact_gate.__file__).read_bytes()).hexdigest()
# Explicit known source candidates only; retain old proof reproducibility.
assert gate_source_sha in ('a4f8cdf1d93dc666797946289db5981f1670b121914c45fa83c7734adef328aa','f38f8e52d24133b5766a8e3be0d66e549c0ae25e0e5b1b4cd0d8dffb6ec622c8','cb41fcbe8a2a2f5c7fb70e41b09d0dd32e67f63781d1edacf4ad5064da5431d1')
# Test-only time compression of the actual native upstream socket. No
# product timeout, SDK setting, lease policy, or model parameter changes.
progress_compare=os.getenv("B40_SCOUT_PROGRESS_COMPARE")=="1"
idle_seconds=.8
if progress_compare:
 original_connection=exact_gate.backend_http_connection
 def compare_connection(spec,*,timeout=3,upstream=False):
  return original_connection(spec,timeout=idle_seconds if upstream and timeout==600 else timeout,upstream=upstream)
 exact_gate.backend_http_connection=compare_connection
progress_observations=[]
MODEL='/models/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf'
class Driver:
 def running(self,spec):return True
 def healthy(self,spec):return True
 def start(self,spec):raise RuntimeError('unexpected physical launch')
 def stop(self,spec):raise RuntimeError('unexpected stop')
counts={'count':0,'gen':0};stream_modes=[]
class Backend(BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def reply(self,payload):
  b=json.dumps(payload).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
 def do_GET(self):self.reply({'default_generation_settings':{'n_ctx':16384},'total_slots':1})
 def do_POST(self):
  d=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  if self.path=='/v1/chat/completions/input_tokens':counts['count']+=1;self.reply({'input_tokens':500});return
  assert self.path=='/v1/chat/completions';counts['gen']+=1;n=counts['gen'];assert n<=3
  stream_modes.append(d.get('stream',False));assert stream_modes[-1] == (os.getenv('B40_SCOUT_STREAM')=='1')
  if n<=2:
   file=('a.js','b.js')[n-1];msg={'role':'assistant','content':None,'tool_calls':[{'id':f'call_{n}','type':'function','function':{'name':'source_read','arguments':json.dumps({'path':file})}}]};finish='tool_calls'
  else:
   rows=[json.loads(m['content']) for m in d['messages'] if m['role']=='tool'];reads={r['data']['path']:r for r in rows if r.get('tool')=='source.read' and r.get('status')=='OK'};assert len(reads)==2
   claims=[] if os.getenv('B40_BAD_CASE')=='1' else [{'type':'FACT','statement':f'{p} contains the quoted assignment','evidence_refs':[r['evidence_id']],'comparison':{'source_ref':r['evidence_id'],'source_quote':r['data']['content'].strip()}} for p,r in reads.items()]
   msg={'role':'assistant','content':json.dumps({'relevant_files':['a.js','b.js'],'call_path':[],'contract_mismatch':None,'excluded_files':[],'unknowns':[],'claims':claims})};finish='stop'
  base={'id':f'fixture-{n}','created':int(time.time()),'model':MODEL};usage={'prompt_tokens':500,'completion_tokens':20,'total_tokens':520}
  if d.get('stream'):
   delta=dict(msg)
   if 'tool_calls' in delta:delta['tool_calls']=[{'index':i,**item} for i,item in enumerate(delta['tool_calls'])]
   ch={**base,'object':'chat.completion.chunk'}
   deltas=[delta]
   delayed=progress_compare and n==3
   if delayed:
    # Identical visible answer, delivered as actual incremental JSON content.
    content=delta['content'];width=max(1,(len(content)+7)//8)
    deltas=[{'role':'assistant','content':content[i:i+width]} if i==0 else {'content':content[i:i+width]} for i in range(0,len(content),width)]
    assert len(deltas)>=7 and ''.join(x['content'] for x in deltas)==content
   rows=[{**ch,'choices':[{'index':0,'delta':item,'finish_reason':None}]} for item in deltas]+[{**ch,'choices':[{'index':0,'delta':{},'finish_reason':finish}]},{**ch,'choices':[],'usage':usage}]
   chunks=[('data: '+json.dumps(x)+'\n\n').encode() for x in rows]
   if not (n==3 and os.getenv('B40_SCOUT_TRUNCATED')=='1'):chunks.append(b'data: [DONE]\n\n')
   self.send_response(200);self.send_header('Content-Type','text/event-stream');self.send_header('Content-Length',str(sum(map(len,chunks))));self.end_headers()
   started=time.monotonic()
   for i,chunk in enumerate(chunks):
    if delayed and i<len(deltas) and i:time.sleep(.2)
    self.wfile.write(chunk);self.wfile.flush()
   if delayed:progress_observations.append({'stream':True,'wall_s':time.monotonic()-started,'content_chunks':len(deltas)})
  else:
   if progress_compare and n==3:
    started=time.monotonic();time.sleep(1.4)
    progress_observations.append({'stream':False,'wall_s':time.monotonic()-started,'content_chunks':0})
   try:self.reply({**base,'object':'chat.completion','choices':[{'index':0,'message':msg,'finish_reason':finish}],'usage':usage})
   except BrokenPipeError:
    if not (progress_compare and n==3):raise
backend=ThreadingHTTPServer(('127.0.0.1',0),Backend)
spec={'service':'mimo9b','model_id':MODEL,'backend_port':backend.server_address[1],'gate_port':0,'warm':False,'memory_limit_bytes':9000000000,'cpu_limit':3.0,'native_direct_api':True}
coordinator=Coordinator({'mimo9b':spec},Driver(),max_loaded=1,max_active=1)
gate=ThreadingHTTPServer(('127.0.0.1',0),make_handler(coordinator,'mimo9b','fixture-only'))
for x in (backend,gate):threading.Thread(target=x.serve_forever,daemon=True).start()
try:
 env={**os.environ,'FACTORY_GATE_URL':f'http://127.0.0.1:{gate.server_address[1]}/v1','FACTORY_GATE_KEY':'fixture-only','NO_PROXY':'127.0.0.1,localhost','no_proxy':'127.0.0.1,localhost'};env={k:v for k,v in env.items() if not(k.lower().endswith('_proxy') and k.lower()!='no_proxy')};p=subprocess.run(sys.argv[1:],env=env)
 if progress_compare:
  # Non-stream worker may finish before the deliberately delayed upstream
  # response attempts to write. Wait only for that synthetic fixture event.
  end=time.monotonic()+2
  while not progress_observations and time.monotonic()<end:time.sleep(.02)
  assert len(progress_observations)==1 and progress_observations[0]['wall_s']>idle_seconds
  print('SCOUT_PROGRESS_COMPARISON',json.dumps({'fixture_upstream_idle_seconds':idle_seconds,'observed':progress_observations[0],'physical_test':False}))
 print('B40_NATIVE_SUMMARY',json.dumps({'counts':counts,'active':coordinator.active,'orphaned':sorted(coordinator.orphaned),'returncode':p.returncode}));assert counts=={'count':3,'gen':3} and coordinator.active['mimo9b']==0 and coordinator.orphaned==({'mimo9b'} if os.getenv('B40_SCOUT_TRUNCATED')=='1' or (progress_compare and os.getenv('B40_SCOUT_STREAM')!='1') else set());print('SCOUT_STREAM_MODES',json.dumps(stream_modes));sys.exit(p.returncode)
finally:
 for x in (gate,backend):x.shutdown();x.server_close()
