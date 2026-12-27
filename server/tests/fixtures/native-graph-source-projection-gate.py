"""Bounded native SDK fixture; actual published Core HTTP, scripted provider."""
import hashlib,json,os,sys,threading,subprocess,time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
CORE=Path(os.environ['A_GRAPH_CORE_SOURCE']).resolve(strict=True)
sys.path.insert(0,str(CORE))
from runtime.model_gate import Coordinator,make_handler
import runtime.model_gate as exact_gate
assert Path(exact_gate.__file__).resolve()==(CORE/'runtime/model_gate.py').resolve()
gate_source_sha=hashlib.sha256(Path(exact_gate.__file__).read_bytes()).hexdigest()
# Explicit known source candidates only; retain old proof reproducibility.
assert gate_source_sha in ('a4f8cdf1d93dc666797946289db5981f1670b121914c45fa83c7734adef328aa','f38f8e52d24133b5766a8e3be0d66e549c0ae25e0e5b1b4cd0d8dffb6ec622c8','cb41fcbe8a2a2f5c7fb70e41b09d0dd32e67f63781d1edacf4ad5064da5431d1')
reasoning_alias_fixture=os.getenv('A_GRAPH_REASONING_ALIASES')=='1'
if reasoning_alias_fixture:assert gate_source_sha in ('f38f8e52d24133b5766a8e3be0d66e549c0ae25e0e5b1b4cd0d8dffb6ec622c8','cb41fcbe8a2a2f5c7fb70e41b09d0dd32e67f63781d1edacf4ad5064da5431d1')
MODEL='/models/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf'
class Driver:
 def running(self,spec):return True
 def healthy(self,spec):return True
 def start(self,spec):raise RuntimeError('unexpected physical launch')
 def stop(self,spec):raise RuntimeError('unexpected stop')
counts={'count':0,'gen':0}; wire=[]
class Backend(BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def reply(self,payload):
  b=json.dumps(payload).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
 def do_GET(self):self.reply({'default_generation_settings':{'n_ctx':16384},'total_slots':1})
 def do_POST(self):
  d=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  if self.path=='/v1/chat/completions/input_tokens':counts['count']+=1;self.reply({'input_tokens':500});return
  assert self.path=='/v1/chat/completions';counts['gen']+=1;n=counts['gen'];assert n<=3
  encoded=json.dumps(d['messages'],ensure_ascii=False)
  wire.append({'turn':n,'wire_bytes':len(encoded.encode()),'tail_a':encoded.count('TAIL_a.js'),'tail_b':encoded.count('TAIL_b.js'),'partial':'BOUNDED_SOURCE_READ' in encoded})
  if n<=2:
   file=('a.js','b.js')[n-1];msg={'role':'assistant','content':None,'tool_calls':[{'id':f'call_{n}','type':'function','function':{'name':'source_read','arguments':json.dumps({'path':file})}}]};finish='tool_calls'
  else:
   rows=[json.loads(m['content']) for m in d['messages'] if m['role']=='tool'];reads={r['data']['path']:r for r in rows if r.get('tool')=='source.read' and r.get('status')=='OK'};assert len(reads)==2
   claims=[] if os.getenv('B40_BAD_CASE')=='1' else [{'type':'FACT','statement':f'{p} contains the quoted assignment','evidence_refs':[r['evidence_id']],'comparison':{'source_ref':r['evidence_id'],'source_quote':r['data']['content'].splitlines()[0]}} for p,r in reads.items()]
   msg={'role':'assistant','content':json.dumps({'relevant_files':['a.js','b.js'],'call_path':[],'contract_mismatch':None,'excluded_files':[],'unknowns':[],'claims':claims})};finish='stop'
  base={'id':f'fixture-{n}','created':int(time.time()),'model':MODEL};usage={'prompt_tokens':500,'completion_tokens':20,'total_tokens':520}
  if reasoning_alias_fixture:
   usage.update(({'completion_tokens_details':{'reasoning_tokens':7},'thinking_tokens':7},{'thinking_tokens':8},{'completion_tokens_details':{'reasoning_tokens':9},'thinking_tokens':10})[n-1])
  if d.get('stream'):
   delta=dict(msg)
   if 'tool_calls' in delta:delta['tool_calls']=[{'index':i,**item} for i,item in enumerate(delta['tool_calls'])]
   ch={**base,'object':'chat.completion.chunk'};rows=[{**ch,'choices':[{'index':0,'delta':delta,'finish_reason':None}]},{**ch,'choices':[{'index':0,'delta':{},'finish_reason':finish}]},{**ch,'choices':[],'usage':usage}];raw=(''.join('data: '+json.dumps(x)+'\n\n' for x in rows)+'data: [DONE]\n\n').encode();self.send_response(200);self.send_header('Content-Type','text/event-stream');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
  else:self.reply({**base,'object':'chat.completion','choices':[{'index':0,'message':msg,'finish_reason':finish}],'usage':usage})
backend=ThreadingHTTPServer(('127.0.0.1',0),Backend)
spec={'service':'mimo9b','model_id':MODEL,'backend_port':backend.server_address[1],'gate_port':0,'warm':False,'memory_limit_bytes':9000000000,'cpu_limit':3.0,'native_direct_api':True}
coordinator=Coordinator({'mimo9b':spec},Driver(),max_loaded=1,max_active=1)
gate=ThreadingHTTPServer(('127.0.0.1',0),make_handler(coordinator,'mimo9b','fixture-only'))
for x in (backend,gate):threading.Thread(target=x.serve_forever,daemon=True).start()
try:
 env={**os.environ,'FACTORY_GATE_URL':f'http://127.0.0.1:{gate.server_address[1]}/v1','FACTORY_GATE_KEY':'fixture-only','NO_PROXY':'127.0.0.1,localhost','no_proxy':'127.0.0.1,localhost'};env={k:v for k,v in env.items() if not(k.lower().endswith('_proxy') and k.lower()!='no_proxy')};p=subprocess.run(sys.argv[1:],env=env)
 print('A_GRAPH_NATIVE_SUMMARY',json.dumps({'wire':wire,'counts':counts,'active':coordinator.active,'orphaned':sorted(coordinator.orphaned),'returncode':p.returncode}));assert counts=={'count':3,'gen':3} and coordinator.active['mimo9b']==0 and not coordinator.orphaned;assert wire[0]['partial'] and not wire[0]['tail_a'] and not wire[0]['tail_b'],wire;assert wire[-1]['tail_a']==1 and wire[-1]['tail_b']==1,wire
 if reasoning_alias_fixture:
  reasoning=[row['reasoning_tokens'] for row in coordinator.metric_samples];print('A_GRAPH_CORE_REASONING',json.dumps(reasoning));assert reasoning==[7,8,None],reasoning
 sys.exit(p.returncode)
finally:
 for x in (gate,backend):x.shutdown();x.server_close()
