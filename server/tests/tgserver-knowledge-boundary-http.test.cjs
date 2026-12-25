"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createTgserverAdapter}=require('../adapters/tgserver.js'),{createWorkflow}=require('../workflow.js');
const {createReadOnlyToolRuntime,assertToolResultIntegrity,evidenceProjection}=require('../control/read-only-tool-runtime.js');
const {RepoPolicy}=require('../repo-policy.js');
test('existing TGserver actual HTTP malformed response is not empty evidence; returned empty/valid hits have unknown search coverage',{timeout:15000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lord-kb-boundary-')),repo=path.join(root,'repo');fs.mkdirSync(repo);const policy=new RepoPolicy({workspaceRoot:root});
 let payload={};const searches=[];
 const server=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);res.writeHead(200,{'content-type':'application/json'});if(req.url==='/search'){searches.push(body);res.end(JSON.stringify(payload));}else if(req.url==='/ingest/bulk'){res.end(JSON.stringify({results:[]}));}else res.end(JSON.stringify({status:'accepted'}));});
 try{await new Promise(r=>server.listen(0,'127.0.0.1',r));const adapter=createTgserverAdapter({baseUrl:'http://127.0.0.1:'+server.address().port,logProjectId:'fixture-log',kbProjectId:'fixture-kb',maxRetries:0}),runtime=createReadOnlyToolRuntime({repo,repoPolicy:policy,tgserver:adapter});
  const ctx=runtime.createEvidenceContext({user:JSON.stringify({task:'Investigate original known failure'}),baseEvidenceIds:[],observations:[]});
  const call={role:'researcher',selectedSkillIds:['evidence-first-research'],tool:'knowledge.search',arguments:{query:'known fix'},evidenceContext:ctx};
  for(const malformed of [{},null,{hits:null},{hits:{}},{hits:'none'},{error:'not searched',total:0}]){payload=malformed;await assert.rejects(adapter.search('known fix'),{code:'TGSERVER_ENVELOPE'});await assert.rejects(runtime.execute(call),{code:'TGSERVER_ENVELOPE'});assert.equal(ctx.records.size,0);}
  payload={hits:[],total:0,complete:true,pagination:{next:null}};assert.deepEqual(await adapter.search('known fix'),[]);
  const empty=await runtime.execute(call);assertToolResultIntegrity(empty);assert.deepEqual(empty.data,[]);assert.equal(empty.integrity.search_coverage.state,'UNKNOWN');assert.equal(empty.integrity.search_coverage.returned_hits,0);assert.equal(empty.integrity.search_coverage.absence_proven,false);assert.ok(ctx.records.has(empty.evidence_id));assert.match(JSON.stringify(evidenceProjection(empty)),/TGSERVER_RETURNED_HITS_ONLY/);
  const reviewer=runtime.createEvidenceContext({user:JSON.stringify({task:'Independently check whether any record exists',registered:[empty]}),baseEvidenceIds:[empty.evidence_id],observations:[]});
  const verdict=await runtime.execute({role:'local_reviewer',selectedSkillIds:['claim-evidence-review'],tool:'source.verify',arguments:{evidence_id:empty.evidence_id,claim:'No KB record exists anywhere.'},evidenceContext:reviewer});assert.equal(verdict.data.usable_for_supported_claim,false);assert.equal(verdict.data.claim_support_status,'UNKNOWN');
  payload={hits:[{id:'K1',message:'Observed known contract'}],complete:true,total:1};assert.deepEqual(await adapter.search('known fix',{projectId:'fixture-project',severity:'error',from:'2026-01-01',to:'2026-02-01'}),payload.hits);assert.deepEqual(searches.at(-1),{query:'known fix',project_id:'fixture-project',severity:'error',from:'2026-01-01',to:'2026-02-01'});
  const nonempty=await runtime.execute(call);assertToolResultIntegrity(nonempty);assert.deepEqual(nonempty.data,payload.hits);assert.equal(nonempty.integrity.search_coverage.state,'UNKNOWN');assert.equal(nonempty.integrity.search_coverage.returned_hits,1);assert.equal(nonempty.integrity.search_coverage.absence_proven,false);
  // Actual legacy Workflow invokes search before Researcher; malformed HTTP
  // success must not become an empty knowledge array or support hypothesis.
  payload={error:'not actually searched'};const roles=[];
  const aiCore={call:async(role)=>{roles.push(role);return{content:JSON.stringify(role==='researcher'?{research_status:'SUPPORTED',answer:'wrongly inferred absence'}:{claims:[{type:'UNKNOWN',statement:'fixture'}]})};}};
  const w=createWorkflow({aiCore,tgserver:adapter,evidenceSearch:{search:async()=>[]},externalReview:{hypothesis:async()=>assert.fail('no hypothesis admission after invalid KB response')}});
  await assert.rejects(w.runAnalysis({failure:{message:'Investigate known failure'}}),{code:'TGSERVER_ENVELOPE'});assert.ok(!roles.includes('researcher'));assert.ok(!roles.includes('diagnoser'));
  await adapter.shutdownLogSink();
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});}
});
