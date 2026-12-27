"""Exact current Core HTTP Gate, scripted tokenizer counts from R2.
No actual inference or physical benchmark; no Host operation."""
import hashlib,json,os,sys,threading,subprocess
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
CORE=Path(os.environ['C_R2_CORE_SOURCE']).resolve(strict=True)
sys.path.insert(0,str(CORE))
from runtime.model_gate import Coordinator,make_handler
import runtime.model_gate as exact_gate
assert Path(exact_gate.__file__).resolve()==(CORE/'runtime/model_gate.py').resolve()
assert hashlib.sha256(Path(exact_gate.__file__).read_bytes()).hexdigest() in ('f38f8e52d24133b5766a8e3be0d66e549c0ae25e0e5b1b4cd0d8dffb6ec622c8','cb41fcbe8a2a2f5c7fb70e41b09d0dd32e67f63781d1edacf4ad5064da5431d1')
MODEL='/models/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf'
class Driver:
 def running(self,spec):return True
 def healthy(self,spec):return True
 def start(self,spec):raise AssertionError("no physical model")
 def stop(self,spec):raise AssertionError("no physical model")
pre=[];gen=[];errors=[];accepted_pages=[]
def digest(d):return hashlib.sha256(json.dumps(d,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
def user(d):return json.JSONDecoder().raw_decode(d['messages'][-1]['content'])[0]
def pages(u):return sum(p['end_offset_chars']-p['offset_chars'] for p in u.get('evidence_pages',[]))
class Backend(BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def reply(self,obj,status=200):
  raw=json.dumps(obj).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
 def do_GET(self):self.reply({'default_generation_settings':{'n_ctx':8192},'total_slots':1})
 def do_POST(self):
  try:
   d=json.loads(self.rfile.read(int(self.headers['Content-Length'])));u=user(d);h=digest(d)
   assert d['max_tokens']==4096 and d.get('stream') is False
   if self.path=='/v1/chat/completions/input_tokens':
    count=([5720,4791,3815,3976,3599][len(pre)] if len(pre)<5 else 3500)
    pre.append({'hash':h,'input':count,'page_chars':pages(u),'is_page':bool(u.get('evidence_pages')),'requested':d['max_tokens']})
    self.reply({'input_tokens':count});return
   assert self.path=='/v1/chat/completions' and len(pre)>2 and pre[-1]['hash']==h and pre[-1]['input']+4096+32<=8192
   assert all(r['hash']!=h for r in gen)
   gen.append({'hash':h,'input':pre[-1]['input'],'page_chars':pages(u),'is_page':bool(u.get('evidence_pages'))});accepted_pages.extend(u.get('evidence_pages',[]))
   # Every page is completed with no fabricated semantic claim. The final
   # source inventory is independently constrained by the real workflow reads.
   out={'relevant_files':[] if u.get('evidence_pages') else ['a.js','b.js'],'call_path':[],'excluded_files':[],'unknowns':[],'contract_mismatch':None,'claims':[]}
   ct=([302,328,1040][len(gen)-1] if len(gen)<=3 else 20);pt=pre[-1]['input']
   self.reply({'model':MODEL,'choices':[{'index':0,'message':{'role':'assistant','content':json.dumps({'status':'COMPLETE','result':out})},'finish_reason':'stop'}],'usage':{'prompt_tokens':pt,'completion_tokens':ct,'total_tokens':pt+ct}})
  except Exception as e:
   errors.append(type(e).__name__+':'+str(e));self.reply({'error':{'message':'fixture assertion failed'}},500)
backend=ThreadingHTTPServer(('127.0.0.1',0),Backend)
spec={'service':'mimo9b','model_id':MODEL,'backend_port':backend.server_address[1],'gate_port':0,'warm':False,'memory_limit_bytes':9000000000,'cpu_limit':3.0,'native_direct_api':True}
coordinator=Coordinator({'mimo9b':spec},Driver(),max_loaded=1,max_active=1)
gate=ThreadingHTTPServer(('127.0.0.1',0),make_handler(coordinator,'mimo9b','fixture-only'))
for x in (backend,gate):threading.Thread(target=x.serve_forever,daemon=True).start()
try:
 env={**os.environ,'C_R2_GATE_URL':f'http://127.0.0.1:{gate.server_address[1]}','NO_PROXY':'127.0.0.1,localhost','no_proxy':'127.0.0.1,localhost'}
 env={k:v for k,v in env.items() if not(k.lower().endswith('_proxy') and k.lower()!='no_proxy')}
 p=subprocess.run(sys.argv[1:],env=env)
 units={}
 for p0 in accepted_pages:
  key=p0['sha256'];prior=units.get(key,'')
  assert p0['offset_chars']==len(prior) and p0['end_offset_chars']==len(prior)+len(p0['content'])
  units[key]=prior+p0['content']
  if len(units[key])==p0['total_chars']:assert hashlib.sha256(units[key].encode()).hexdigest()==key
 assert all(hashlib.sha256(v.encode()).hexdigest()==k for k,v in units.items())
 print('C_R2_CAPACITY_CORE',json.dumps({'exact_contiguous_units':len(units),'covered_chars':sum(map(len,units.values())),'pre':pre,'gen':gen,'errors':errors,'active':coordinator.active,'orphaned':sorted(coordinator.orphaned),'rc':p.returncode}),flush=True)
 assert not errors and len(pre)==len(gen)+2 and pre[0]['input']==5720 and pre[1]['input']==4791
 assert not pre[0]['is_page'] and pre[1]['is_page'] and 0<pre[2]['page_chars']<pre[1]['page_chars']
 assert not set(r['hash'] for r in pre[:2])&set(r['hash'] for r in gen)
 assert coordinator.active['mimo9b']==0 and not coordinator.orphaned
 sys.exit(p.returncode)
finally:
 for x in (gate,backend):x.shutdown();x.server_close()
