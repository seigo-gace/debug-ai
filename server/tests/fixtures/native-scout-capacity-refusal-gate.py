"""Bounded native SDK fixture; actual published Core HTTP, scripted provider."""
import hashlib,json,os,sys,threading,subprocess,time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
CORE=Path(os.environ['C_NATIVE_422_CORE_SOURCE']).resolve(strict=True)
sys.path.insert(0,str(CORE))
from runtime.model_gate import Coordinator,make_handler
import runtime.model_gate as exact_gate
assert Path(exact_gate.__file__).resolve()==(CORE/'runtime/model_gate.py').resolve()
gate_source_sha=hashlib.sha256(Path(exact_gate.__file__).read_bytes()).hexdigest()
# Explicit known source candidates only; retain old proof reproducibility.
assert gate_source_sha in ('a4f8cdf1d93dc666797946289db5981f1670b121914c45fa83c7734adef328aa','f38f8e52d24133b5766a8e3be0d66e549c0ae25e0e5b1b4cd0d8dffb6ec622c8','cb41fcbe8a2a2f5c7fb70e41b09d0dd32e67f63781d1edacf4ad5064da5431d1','9612523487c38b00252792d05a81d631d925f4371ff313f5a11c02aa3c8b172a','7ad10d87d36126532a464683680c5d116beebfd3788fa39a906a3c5f0e3d72de','7c4db757e09072077ed351adfb8e7fb1fbfa9afbdac3f7b9b82b0945d92bd609','2bce5d933855481ccd2a252afea991813ffbb0b98795e600e5850b1c998ebbc6')
MODEL='/models/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf'
class Driver:
 def running(self,spec):return True
 def healthy(self,spec):return True
 def start(self,spec):raise RuntimeError('unexpected physical launch')
 def stop(self,spec):raise RuntimeError('unexpected stop')
counts={'count':0,'gen':0};stream_modes=[];correlations=[];correlation_test=os.getenv('C_NATIVE_CORRELATION')=='1';actual_counts=[];request_digests=[];source_rows={};retry=os.getenv('C_NATIVE_422_RETRY')=='1';second=os.getenv('C_NATIVE_422_SECOND')=='1';bad=os.getenv('C_NATIVE_422_BAD','');projected=os.getenv('C_NATIVE_422_PROJECTED')=='1'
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
   count=5720 if os.getenv('C_NATIVE_422_INITIAL')=='1' else [500,3800 if projected else 800,5720,5720 if second else 3600][min(counts['count']-1,3)]
   actual_counts.append(count);request_digests.append(hashlib.sha256(json.dumps(d,sort_keys=True).encode()).hexdigest())
   self.reply({'input_tokens':count});return
  assert self.path=='/v1/chat/completions';counts['gen']+=1;n=counts['gen'];assert n<=(3 if retry else 2)
  stream_modes.append(d.get('stream',False));assert stream_modes[-1] == (os.getenv('C_NATIVE_422_STREAM')=='1')
  rows=[json.loads(m['content']) for m in d['messages'] if m['role']=='tool']
  if n<=2:
   for row in rows:
    if row.get('tool')=='source.read' and row.get('status')=='OK':source_rows[row['data']['path']]=row
   file=('a.js','b.js')[n-1];msg={'role':'assistant','content':None,'tool_calls':[{'id':f'call_{n}','type':'function','function':{'name':'source_read','arguments':json.dumps({'path':file})}}]};finish='tool_calls'
  else:
   pointer=next(r for r in rows if r.get('schema')=='debugai.scout-source-history-pointer/v1');assert pointer['evidence_id']==source_rows['a.js']['evidence_id']
   current=next(r for r in rows if r.get('tool')=='source.read' and r.get('status')=='OK');assert current['data']['path']=='b.js';source_rows['b.js']=current
   claims=[{'type':'FACT','statement':f'{p} contains the quoted assignment','evidence_refs':[r['evidence_id']],'comparison':{'source_ref':r['evidence_id'],'source_quote':r['data']['content'].splitlines()[0]}} for p,r in source_rows.items()]
   msg={'role':'assistant','content':json.dumps({'relevant_files':['a.js','b.js'],'call_path':[],'contract_mismatch':None,'excluded_files':[],'unknowns':[],'claims':claims})};finish='stop'
  base={'id':f'fixture-{n}','created':int(time.time()),'model':MODEL};usage={'prompt_tokens':actual_counts[-1],'completion_tokens':20,'total_tokens':actual_counts[-1]+20}
  if d.get('stream'):
   delta=dict(msg)
   if 'tool_calls' in delta:delta['tool_calls']=[{'index':i,**item} for i,item in enumerate(delta['tool_calls'])]
   ch={**base,'object':'chat.completion.chunk'};rows=[{**ch,'choices':[{'index':0,'delta':delta,'finish_reason':None}]},{**ch,'choices':[{'index':0,'delta':{},'finish_reason':finish}]},{**ch,'choices':[],'usage':usage}];raw=(''.join('data: '+json.dumps(x)+'\n\n' for x in rows)+'data: [DONE]\n\n').encode();self.send_response(200);self.send_header('Content-Type','text/event-stream');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
  else:self.reply({**base,'object':'chat.completion','choices':[{'index':0,'message':msg,'finish_reason':finish}],'usage':usage})
backend=ThreadingHTTPServer(('127.0.0.1',0),Backend)
spec={'service':'mimo9b','model_id':MODEL,'backend_port':backend.server_address[1],'gate_port':0,'warm':False,'memory_limit_bytes':9000000000,'cpu_limit':3.0,'native_direct_api':True}
coordinator=Coordinator({'mimo9b':spec},Driver(),max_loaded=1,max_active=1)
GateHandler=make_handler(coordinator,'mimo9b','fixture-only')
class FixtureGate(GateHandler):
 def do_POST(self):
  if correlation_test and self.path=='/v1/chat/completions':
   correlations.append(self.headers.get_all('X-AI-Core-Scout-Correlation') or [])
  return super().do_POST()
 def _send(self,status,payload,*,headers=()):
  if status!=422 or not bad:return super()._send(status,payload,headers=headers)
  raw=json.dumps(payload,ensure_ascii=False).encode()
  # Corrupt only the actual final refusal transport; no backend dispatch.
  if bad=='duplicate-json':raw=b'{"\\u0065rror":{"code":"OTHER"},'+raw[1:]
  if bad=='nonfinite':raw=raw.replace(b'"context_capacity": {',b'"context_capacity": {"overflow":1e999,',1)
  self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)))
  if bad=='encoded':self.send_header('Content-Encoding','gzip')
  if bad=='conflicting-length':self.send_header('Content-Length',str(len(raw)+1))
  for key,value in headers:
   self.send_header(key,value)
   if bad=='duplicate-header' and key.lower()=='x-ai-core-context-refusal':self.send_header(key,value)
  self.end_headers();self.wfile.write(raw)
gate=ThreadingHTTPServer(('127.0.0.1',0),FixtureGate)
for x in (backend,gate):threading.Thread(target=x.serve_forever,daemon=True).start()
try:
 env={**os.environ,'FACTORY_GATE_URL':f'http://127.0.0.1:{gate.server_address[1]}/v1','FACTORY_GATE_KEY':'fixture-only','NO_PROXY':'127.0.0.1,localhost','no_proxy':'127.0.0.1,localhost'};env={k:v for k,v in env.items() if not(k.lower().endswith('_proxy') and k.lower()!='no_proxy')};p=subprocess.run(sys.argv[1:],env=env,**({'capture_output':True,'text':True} if correlation_test else {}))
 if correlation_test:
  print(p.stdout,end='');print(p.stderr,end='',file=sys.stderr);rows=[json.loads(line.split('SCOUT_CORRELATION_EXPECTED ',1)[1]) for line in p.stdout.splitlines() if 'SCOUT_CORRELATION_EXPECTED ' in line];assert len(rows)==1
  assert len(correlations)==4 and correlations==[[v] for v in rows[0]] and len(set(rows[0]))==4,(correlations,rows)
  print('SCOUT_CORRELATION_EXACT',json.dumps({'attempts':len(correlations),'unique':len(set(rows[0])),'exact_binding_ordinal':True,'one_header_per_attempt':True,'retries':1}))
 print('B40_NATIVE_SUMMARY',json.dumps({'counts':counts,'active':coordinator.active,'orphaned':sorted(coordinator.orphaned),'returncode':p.returncode}));assert counts==({'count':1,'gen':0} if os.getenv('C_NATIVE_422_INITIAL')=='1' else {'count':4,'gen':2} if second else {'count':4,'gen':3} if retry and not bad and not projected and not os.getenv('C_NATIVE_422_LIMIT') else {'count':3,'gen':2}) and coordinator.active['mimo9b']==0 and not coordinator.orphaned;print('CAPACITY_REFUSAL_COUNTS',json.dumps({'counts':actual_counts,'request_digests':request_digests,'model_dispatches':counts['gen']}));print('SCOUT_STREAM_MODES',json.dumps(stream_modes));sys.exit(p.returncode)
finally:
 for x in (gate,backend):x.shutdown();x.server_close()
