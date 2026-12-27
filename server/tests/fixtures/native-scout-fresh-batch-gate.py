"""Actual fixed Core HTTP + pinned SDK fresh source-page batch, scripted provider."""
import hashlib,json,os,subprocess,sys,threading,time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
CORE=Path(os.environ['AC_SCOUT_CORE_SOURCE']).resolve(strict=True)
sys.path.insert(0,str(CORE))
from runtime.model_gate import Coordinator,make_handler
import runtime.model_gate as exact_gate
assert Path(exact_gate.__file__).resolve()==CORE/'runtime/model_gate.py'
assert hashlib.sha256(Path(exact_gate.__file__).read_bytes()).hexdigest() in ('c5f2086aee50b36c82bb97fd8718f0e5793b05086fdfb49c26719a84efea5eee','7ad10d87d36126532a464683680c5d116beebfd3788fa39a906a3c5f0e3d72de','7c4db757e09072077ed351adfb8e7fb1fbfa9afbdac3f7b9b82b0945d92bd609','2bce5d933855481ccd2a252afea991813ffbb0b98795e600e5850b1c998ebbc6')
MODEL='/models/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf'
class Driver:
 def running(self,spec):return True
 def healthy(self,spec):return True
 def start(self,spec):raise RuntimeError('no physical start')
 def stop(self,spec):raise RuntimeError('no physical stop')
counts={'count':0,'gen':0};capacities=[];wire_views=[];wire_preflights=[];observed={};stream=os.getenv('AC_SCOUT_STREAM')=='1';reverse_calls=os.getenv('AC_SCOUT_REVERSE_CALLS')=='1';refusal=os.getenv('AC_SCOUT_BATCH_REFUSAL')=='1';preprojected=os.getenv('AC_SCOUT_PREPROJECTED_REFUSAL')=='1';second=os.getenv('AC_SCOUT_PREPROJECTED_SECOND')=='1';refusal=refusal or preprojected
def key(row):
 d=row['data'];return (d['path'],d['offset_chars'])
class Backend(BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def reply(self,value):
  raw=json.dumps(value).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
 def do_GET(self):self.reply({'default_generation_settings':{'n_ctx':8192},'total_slots':1})
 def do_POST(self):
  d=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  if self.path=='/v1/chat/completions/input_tokens':
   counts['count']+=1
   sequence=([500,6200,7300,7300 if second else 6500] if preprojected else [500,800,7300,6500] if refusal else [500,6200,6500])
   count=sequence[min(counts['count']-1,len(sequence)-1)];capacities.append(count)
   rows=[(m['tool_call_id'],json.loads(m['content']),m['content']) for m in d['messages'] if m['role']=='tool']
   wire_preflights.append({'full':[(id,*key(r)) for id,r,text in rows if r.get('tool')=='source.read' and r.get('status')=='OK'],
    'pointers':[(id,r['source_rehydrate']['arguments']['path'],r['source_rehydrate']['arguments']['offset_chars'],hashlib.sha256(text.encode()).hexdigest()) for id,r,text in rows if r.get('schema')=='debugai.scout-source-history-pointer/v1']})
   self.reply({'input_tokens':count});return
  assert self.path=='/v1/chat/completions';counts['gen']+=1;n=counts['gen'];assert n<=3
  assert d.get('stream',False)==stream and d['max_tokens']==1024
  tool_messages=[m for m in d['messages'] if m['role']=='tool']
  rows=[json.loads(m['content']) for m in tool_messages]
  expected={'old':('old.js',0),'fresh_first':('target.js',0),'fresh_second':('target.js',1200)}
  # Actual SDK call ID remains tied to its original source page even when
  # owner IPC arrivals happen in a different order.
  for m,r in zip(tool_messages,rows):
   pair=key(r) if r.get('tool')=='source.read' and r.get('status')=='OK' else (r['source_rehydrate']['arguments']['path'],r['source_rehydrate']['arguments']['offset_chars'])
   assert expected[m['tool_call_id']]==pair, 'TOOL_CALL_SOURCE_REPLY_MISMATCH'
  full={key(r):r for r in rows if r.get('tool')=='source.read' and r.get('status')=='OK'}
  ptr=[(r['source_rehydrate']['arguments']['path'],r['source_rehydrate']['arguments']['offset_chars']) for r in rows if r.get('schema')=='debugai.scout-source-history-pointer/v1']
  observed.update(full);wire_views.append({'model_request':n,'full':list(full),'pointers':ptr})
  def tool(id,path,offset=0,max_chars=1200,expected=None):
   args={'path':path,'offset_chars':offset,'max_chars':max_chars}
   if expected:args['expected_sha256']=expected
   return {'id':id,'type':'function','function':{'name':'source_read','arguments':json.dumps(args)}}
  if n==1:
   msg={'role':'assistant','content':None,'tool_calls':[tool('old','old.js')]};finish='tool_calls'
  elif n==2:
   assert ('old.js',0) in full
   calls=[tool('fresh_first','target.js',0),tool('fresh_second','target.js',1200)]
   if reverse_calls:calls.reverse()
   msg={'role':'assistant','content':None,'tool_calls':calls};finish='tool_calls'
  else:
   # Only quote content actually observed on the wire, not a hidden source
   # fixture or a pointer. The RED result cannot invent the absent first page.
   claims=[{'type':'FACT','statement':f'{p} page {off} contains the quoted text','evidence_refs':[r['evidence_id']],'comparison':{'source_ref':r['evidence_id'],'source_quote':r['data']['content'].splitlines()[0]}} for (p,off),r in observed.items()]
   msg={'role':'assistant','content':json.dumps({'relevant_files':['old.js','target.js'],'call_path':[],'contract_mismatch':None,'excluded_files':[],'unknowns':['runtime edges unobserved']+(['first requested target page not visible'] if ('target.js',0) not in full else []),'claims':claims})};finish='stop'
  base={'id':f'fixture-{n}','created':int(time.time()),'model':MODEL};usage={'prompt_tokens':capacities[-1],'completion_tokens':20,'total_tokens':capacities[-1]+20}
  if stream:
   delta=dict(msg)
   if 'tool_calls' in delta:delta['tool_calls']=[{'index':i,**item} for i,item in enumerate(delta['tool_calls'])]
   ch={**base,'object':'chat.completion.chunk'}
   payloads=[{**ch,'choices':[{'index':0,'delta':delta,'finish_reason':None}]},{**ch,'choices':[{'index':0,'delta':{},'finish_reason':finish}]},{**ch,'choices':[],'usage':usage}]
   raw=(''.join('data: '+json.dumps(x)+'\n\n' for x in payloads)+'data: [DONE]\n\n').encode()
   self.send_response(200);self.send_header('Content-Type','text/event-stream');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
  else:self.reply({**base,'object':'chat.completion','choices':[{'index':0,'message':msg,'finish_reason':finish}],'usage':usage})
backend=ThreadingHTTPServer(('127.0.0.1',0),Backend)
spec={'service':'mimo9b','model_id':MODEL,'backend_port':backend.server_address[1],'gate_port':0,'warm':False,'memory_limit_bytes':9000000000,'cpu_limit':3.0,'native_direct_api':True}
coordinator=Coordinator({'mimo9b':spec},Driver(),max_loaded=1,max_active=1)
gate=ThreadingHTTPServer(('127.0.0.1',0),make_handler(coordinator,'mimo9b','fixture-only'))
for x in (backend,gate):threading.Thread(target=x.serve_forever,daemon=True).start()
try:
 env={**os.environ,'FACTORY_GATE_URL':f'http://127.0.0.1:{gate.server_address[1]}/v1','FACTORY_GATE_KEY':'fixture-only','NO_PROXY':'127.0.0.1,localhost','no_proxy':'127.0.0.1,localhost'}
 env={k:v for k,v in env.items() if not(k.lower().endswith('_proxy') and k.lower()!='no_proxy')}
 result=subprocess.run(sys.argv[1:],env=env)
 print('SCOUT_FRESH_BATCH_WIRE',json.dumps({'views':wire_views,'counts':counts,'active':coordinator.active,'orphaned':sorted(coordinator.orphaned),'stream':stream,'returncode':result.returncode,'reverse_calls':reverse_calls,'refusal':refusal,'preflight_views':wire_preflights,'preprojected':preprojected,'second':second}))
 assert counts=={'count':4 if refusal else 3,'gen':2 if second else 3} and coordinator.active['mimo9b']==0 and not coordinator.orphaned
 if preprojected:
  prior=wire_preflights[2];retry=wire_preflights[3]
  assert len(prior['full'])==2 and len(prior['pointers'])==1 and prior['pointers'][0][:3]==('old','old.js',0)
  assert retry['pointers'][0]==prior['pointers'][0], 'PREPROJECTED_POINTER_CHANGED'
  assert len(retry['pointers'])==2 and len(retry['full'])==1, 'NO_ADDITIONAL_EXACT_PROJECTION'
 if second:sys.exit(result.returncode)
 if refusal:
  last=0 if reverse_calls else 1200
  assert wire_views[-1]['full']==[('target.js',last)],'CAPACITY_RETRY_WRONG_WIRE_ORDER'
  assert wire_views[-1]['pointers']==[('old.js',0),('target.js',1200-last)]
 else:
  assert sorted(wire_views[-1]['full'])==[('target.js',0),('target.js',1200)],'FRESH_BATCH_PAGE_NOT_VISIBLE'
  assert wire_views[-1]['pointers']==[('old.js',0)]
 sys.exit(result.returncode)
finally:
 for x in (gate,backend):x.shutdown();x.server_close()
