"use strict";
const {parseArtifactZip,hash,LIMITS,fail}=require('./actions-artifact-zip.js');
const {scrub,safeRunId}=require('../runtime-evidence.js');
const {makeEvidenceRecord,assertEvidenceRecord,stableStringify}=require('./evidence-registry.js');
const {makeEvidenceProjection}=require('./evidence-projection.js');
function sanitizeArtifactText(value){
 return scrub(value.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,'[REDACTED PRIVATE KEY]')
  .replace(/(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g,'[REDACTED]')
  .replace(/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi,'$1[REDACTED]@')
  .replace(/((?:authorization|cookie|set-cookie)\s*[:=])[^\r\n]*/gi,'$1 [REDACTED]')
  .replace(/(^|\n)([ \t]*(?:export[ \t]+)?[A-Za-z_][A-Za-z0-9_]*[ \t]*=)[^\r\n]*/g,'$1$2[REDACTED]')
  .replace(/(["']?(?:password|passwd|token|secret|api[_-]?key)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}]+)/gi,'$1[REDACTED]'));
}
function validId(value){if(!Number.isSafeInteger(value)||value<1)fail('ARTIFACT_ID_INVALID');return value;}
function validateRequest({repository,runId,artifactId,headSha,attempt,evidenceRunId}){
 if(typeof repository!=="string"||!/^[-A-Za-z0-9_.]+\/[-A-Za-z0-9_.]+$/.test(repository)||!/^[a-f0-9]{40}$/.test(headSha||""))fail("ARTIFACT_TARGET_INVALID");
 validId(runId);validId(artifactId);validId(attempt);safeRunId(evidenceRunId);
 // Current GitHub Artifact metadata has no attempt identity. A later
 // attempt's current run metadata is not proof of artifact attribution.
 if(attempt!==1)fail("ARTIFACT_ATTEMPT_NOT_VERIFIED");
}
async function authorizeArtifactRepository({repository,registry,reader}){
 const mapping=registry?.repositories?.filter(r=>r.repository===repository);
 if(mapping?.length!==1)fail("ARTIFACT_REPOSITORY_NOT_REGISTERED");const entry=mapping[0];
 if(entry.enabled!==true||entry.revoked!==false||entry.master_principal!==registry.master_principal||entry.project?.node_id!==registry.project?.node_id)fail("ARTIFACT_REPOSITORY_NOT_AUTHORIZED");
 if(registry.schema!=="gace.workspace-master-internal-registry/v1"||entry.schema!=="debugai.master-internal-delegation/v1")fail("ARTIFACT_REGISTRY_INVALID");
 const identity=await reader.json("user"),repo=await reader.json(`repos/${repository}`);
 if(identity.login!==entry.master_principal||repo.id!==entry.repository_id||repo.node_id!==entry.repository_node_id||repo.full_name!==repository||repo.owner?.login!==entry.repository_owner||repo.permissions?.admin!==true)fail("ARTIFACT_GITHUB_IDENTITY_MISMATCH");
 const project=await reader.project(entry.project.owner,entry.project.number);
 if(!project.items?.some(i=>i.id===entry.project.item_id&&i.content?.repository===repository&&i.content?.url===entry.project.control_url))fail("ARTIFACT_PROJECT_NOT_VERIFIED");
 return {repo,scope:Object.freeze({repository_id:repo.id,repository_node_id:repo.node_id,head_repository_id:repo.id,registry_project_node_id:entry.project.node_id,registry_project_item_id:entry.project.item_id}),authorizationBinding:Object.freeze({principal:identity.login,repository_owner:repo.owner.login,project_owner:entry.project.owner,project_number:entry.project.number,control_url:entry.project.control_url})};
}
const same=(a,b)=>stableStringify(a)===stableStringify(b);
const nullableConclusion=value=>value===null||value===undefined?"UNKNOWN":typeof value==="string"&&/^[a-z_]{1,80}$/.test(value)?value:fail("ARTIFACT_CONCLUSION_INVALID");
function runSnapshot(run,repo,{runId,headSha,attempt},historical=false){
 if(run?.id!==runId||run.repository?.id!==repo.id||run.head_repository?.id!==repo.id||run.head_sha!==headSha||
  !Number.isSafeInteger(run.run_attempt)||(historical?run.run_attempt<attempt:run.run_attempt!==attempt)||
  (!historical&&run.status!=="completed")||
  !Number.isSafeInteger(run.workflow_id)||run.workflow_id<1||typeof run.event!=="string"||!/^[a-z_]{1,80}$/.test(run.event))fail("ARTIFACT_RUN_MISMATCH");
 return {id:run.id,repository_id:run.repository.id,head_repository_id:run.head_repository.id,head_sha:run.head_sha,run_attempt:run.run_attempt,status:run.status,workflow_id:run.workflow_id,event:run.event,conclusion:nullableConclusion(run.conclusion)};
}
async function attemptJobs(reader,repository,runId,headSha,attempt){
 const jobs=[],ids=new Set();let total=null;
 for(let page=1;page<=4;page++){
  const out=await reader.json(`repos/${repository}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100&page=${page}`);
  if(!Array.isArray(out?.jobs)||!Number.isSafeInteger(out.total_count)||out.total_count<1||out.total_count>400||out.jobs.length>100)fail("ARTIFACT_JOBS_LIMIT");
  if(total!==null&&total!==out.total_count)fail("ARTIFACT_JOBS_INCOMPLETE");total=out.total_count;
  for(const j of out.jobs){
   if(!Number.isSafeInteger(j?.id)||j.id<1||ids.has(j.id)||j.run_id!==runId||j.head_sha!==headSha||j.run_attempt!==attempt||j.status!=="completed")fail("ARTIFACT_JOB_MISMATCH");
   ids.add(j.id);jobs.push({id:j.id,conclusion:nullableConclusion(j.conclusion)});
  }
  if(jobs.length===total)return jobs.sort((a,b)=>a.id-b.id);
  if(jobs.length>total||page===4||out.jobs.length===0)fail("ARTIFACT_JOBS_INCOMPLETE");
 }
 fail("ARTIFACT_JOBS_INCOMPLETE");
}
function artifactSnapshot(artifact,repo,{runId,artifactId,headSha},at){
 if(artifact?.id!==artifactId||artifact.expired!==false||artifact.workflow_run?.id!==runId||artifact.workflow_run?.head_sha!==headSha||artifact.workflow_run?.head_repository_id!==repo.id||artifact.workflow_run?.repository_id!==repo.id||
  !Number.isSafeInteger(artifact.size_in_bytes)||artifact.size_in_bytes<22||artifact.size_in_bytes>LIMITS.archiveBytes||
  !Number.isFinite(Date.parse(artifact.created_at))||!Number.isFinite(Date.parse(artifact.expires_at))||Date.parse(artifact.expires_at)<=at||!/^sha256:[a-f0-9]{64}$/.test(artifact.digest||""))fail("ARTIFACT_METADATA_MISMATCH");
 return {id:artifact.id,name:String(artifact.name||""),size_in_bytes:artifact.size_in_bytes,digest:artifact.digest,created_at:artifact.created_at,expires_at:artifact.expires_at,workflow_run:{id:artifact.workflow_run.id,head_sha:artifact.workflow_run.head_sha,repository_id:artifact.workflow_run.repository_id,head_repository_id:artifact.workflow_run.head_repository_id}};
}
function matchesTarget(provenance,request){
 return provenance?.repository===request.repository&&provenance.github_run_id===request.runId&&provenance.run_attempt===request.attempt&&provenance.head_sha===request.headSha&&provenance.artifact_id===request.artifactId;
}
function retainedMatching(store,request,at){
 if(!store?.list||!Number.isFinite(store.retentionMs))return [];
 return store.list(request.evidenceRunId,{types:["github_actions_artifact"],limit:128,match:r=>matchesTarget(r.payload?.provenance,request)})
  .filter(r=>Number.isFinite(Date.parse(r.created_at))&&at>=Date.parse(r.created_at)&&at-Date.parse(r.created_at)<=store.retentionMs);
}
function resultFromRecords(evidenceRunId,provenance,records){
 return {schema:"debugai.actions-artifact-intake/v1",evidence_run_id:evidenceRunId,provenance,records,evidence_ids:records.map(r=>r.evidence_id),localEvidence:records.map(r=>r.payload),diagnosis_input:records.map(r=>makeEvidenceProjection({parentEvidenceId:r.evidence_id,parentDigest:r.integrity.content_sha256,repositoryRevision:provenance.head_sha,evidenceKind:"GITHUB_ACTIONS_ARTIFACT",source:r.payload.entry_path,content:r.payload.excerpt,provenanceStatus:"VERIFIED",observedOutcome:"UNKNOWN",projectionCompleteness:"PARTIAL"}))};
}
async function recoverActionsArtifactEvidence({repository,runId,artifactId,headSha,attempt,evidenceRunId,registry,reader,runtimeEvidence,now=()=>new Date()}={}){
 const request={repository,runId,artifactId,headSha,attempt,evidenceRunId};validateRequest(request);
 if(!runtimeEvidence?.list||!Number.isFinite(runtimeEvidence.retentionMs))fail("ARTIFACT_EVIDENCE_SINK_REQUIRED");
 const {repo,scope}=await authorizeArtifactRepository({repository,registry,reader});
 // Reauthorize the immutable run. A later attempt is permitted ONLY for
 // retained historical records; current artifact metadata cannot attribute
 // an earlier attempt, and recovery never downloads a new archive.
 const current=runSnapshot(await reader.json(`repos/${repository}/actions/runs/${runId}`),repo,request,true);
 const at=now().getTime(),found=retainedMatching(runtimeEvidence,request,at);
 if(found.length!==1)fail(found.length?"ARTIFACT_RETAINED_AMBIGUOUS":"ARTIFACT_EVIDENCE_NOT_AVAILABLE");
 const payload=found[0].payload,provenance=payload?.provenance,records=payload?.records;
 if(Object.keys(scope).some(k=>!same(scope[k],provenance?.[k])))fail("ARTIFACT_RETAINED_SCOPE_UNVERIFIED");
 if(payload?.schema!=="debugai.actions-artifact-intake/v1"||payload.evidence_run_id!==evidenceRunId||!matchesTarget(provenance,request)||
  provenance.workflow_id!==current.workflow_id||provenance.event!==current.event||
  !/^[a-f0-9]{64}$/.test(provenance.archive_sha256||"")||!Number.isFinite(Date.parse(provenance.received_at))||
  !Array.isArray(records)||!records.length||records.length>LIMITS.entries)fail("ARTIFACT_RETAINED_INTEGRITY");
 const ids=new Set(),paths=new Set();
 for(const record of records){
  try{assertEvidenceRecord(record);}catch{fail("ARTIFACT_RETAINED_INTEGRITY");}
  const p=record.payload;
  if(record.source_type!=="LOCAL_RUNTIME"||p?.schema!=="debugai.actions-artifact-entry/v1"||
   ids.has(record.evidence_id)||typeof p.entry_path!=="string"||!p.entry_path||paths.has(p.entry_path)||
   !/^[a-f0-9]{64}$/.test(p.content_sha256||"")||!/^([a-f0-9]{64})$/.test(p.sanitized_sha256||"")||
   typeof p.excerpt!=="string"||p.excerpt.length>12000||typeof p.truncated!=="boolean"||
   p.content_trust!=="DATA_NOT_INSTRUCTION"||p.observed_outcome!=="UNKNOWN"||
   Object.keys(provenance).some(k=>!same(p[k],provenance[k])))fail("ARTIFACT_RETAINED_INTEGRITY");
  ids.add(record.evidence_id);paths.add(p.entry_path);
 }
 if(!same(payload.evidence_ids,[...ids]))fail("ARTIFACT_RETAINED_INTEGRITY");
 // Recreate projections and localEvidence from the registered hash-verified
 // material; never trust duplicated presentation fields in the stored record.
 // A lost ZERO outcome stays unknown; no automatic second POST.
 return {...resultFromRecords(evidenceRunId,provenance,records),recovery:{mode:"RETAINED_LOCAL",current_run_attempt:current.run_attempt,source_receipt:"HISTORICAL_VERIFIED_INTAKE",zero_delivery:"NOT_REPLAYED_UNKNOWN"}};
}
async function ingestActionsArtifact({repository,runId,artifactId,headSha,attempt,evidenceRunId,registry,refreshRegistry,reader,runtimeEvidence,tgserver,now=()=>new Date()}={}){
 const request={repository,runId,artifactId,headSha,attempt,evidenceRunId};validateRequest(request);
 if(!runtimeEvidence?.write||!tgserver?.log)fail("ARTIFACT_EVIDENCE_SINK_REQUIRED");
 const {repo,scope,authorizationBinding}=await authorizeArtifactRepository({repository,registry,reader});
 const run=runSnapshot(await reader.json(`repos/${repository}/actions/runs/${runId}`),repo,request);
 // A failed downstream receipt must not create different EVI IDs for the
 // same artifact on a sequential retry. Use explicit retained recovery.
 // The existing single-writer invocation contract remains; not a new lock.
 if(retainedMatching(runtimeEvidence,request,now().getTime()).length)fail("ARTIFACT_ALREADY_RETAINED_USE_RECOVERY");
 const jobs=await attemptJobs(reader,repository,runId,headSha,attempt);
 const received=now().toISOString(),artifact=artifactSnapshot(await reader.json(`repos/${repository}/actions/artifacts/${artifactId}`),repo,request,Date.parse(received));
 const archive=await reader.download(repository,artifactId);
 if(archive.length!==artifact.size_in_bytes||`sha256:${hash(archive)}`!==artifact.digest)fail("ARTIFACT_DOWNLOAD_INTEGRITY");
 try{
  // Read the current run last, after the paginated job read, so a rerun
  // that starts during that read cannot be mistaken for the original attempt.
  const freshJobs=await attemptJobs(reader,repository,runId,headSha,attempt);
  const freshArtifact=artifactSnapshot(await reader.json(`repos/${repository}/actions/artifacts/${artifactId}`),repo,request,now().getTime());
  if(!same(freshArtifact,artifact)||!same(freshJobs,jobs))fail("ARTIFACT_CHANGED_DURING_DOWNLOAD");
 }catch{fail("ARTIFACT_CHANGED_DURING_DOWNLOAD");}
 // Downloading data does not retain permission to publish it. Recheck the
 // existing owner policy and live GitHub authority with the same scope.
 try{
  const currentRegistry=refreshRegistry===undefined?registry:await refreshRegistry();
  const fresh=await authorizeArtifactRepository({repository,registry:currentRegistry,reader});
  if(!same(fresh.scope,scope)||!same(fresh.authorizationBinding,authorizationBinding))fail("ARTIFACT_AUTHORIZATION_CHANGED_DURING_DOWNLOAD");
 }catch{fail("ARTIFACT_AUTHORIZATION_CHANGED_DURING_DOWNLOAD");}
 // Keep run/attempt read last, including after the authorization readback.
 try{
  const freshRun=runSnapshot(await reader.json(`repos/${repository}/actions/runs/${runId}`),repo,request);
  if(!same(freshRun,run))fail("ARTIFACT_CHANGED_DURING_DOWNLOAD");
 }catch{fail("ARTIFACT_CHANGED_DURING_DOWNLOAD");}
 const parsed=parseArtifactZip(archive),records=[];
 const provenance={repository,...scope,github_run_id:runId,run_attempt:attempt,workflow_id:run.workflow_id,event:run.event,head_sha:headSha,run_conclusion:run.conclusion,job_id:null,job_association:"UNKNOWN",jobs,artifact_id:artifactId,artifact_name:sanitizeArtifactText(artifact.name),artifact_created_at:artifact.created_at,artifact_expires_at:artifact.expires_at,archive_sha256:parsed.archive_sha256,received_at:received};
 for(const entry of parsed.entries){const sanitized=sanitizeArtifactText(entry.text),excerpt=sanitized.slice(0,12000);const payload={schema:"debugai.actions-artifact-entry/v1",...provenance,entry_path:entry.path,content_sha256:entry.content_sha256,sanitized_sha256:hash(Buffer.from(sanitized)),excerpt,truncated:sanitized.length>excerpt.length,content_trust:"DATA_NOT_INSTRUCTION",observed_outcome:"UNKNOWN"};records.push(makeEvidenceRecord("LOCAL_RUNTIME",payload));}
 const result=resultFromRecords(evidenceRunId,provenance,records);
 if(Buffer.byteLength(JSON.stringify(result))>runtimeEvidence.maxRecordBytes)fail("ARTIFACT_EVIDENCE_RECORD_LIMIT");
 // Recheck immediately before writing after asynchronous reads. This
 // prevents sequential/reentrant retries within the existing writer scope;
 // cross-process admission still belongs to the existing Host owner.
 if(retainedMatching(runtimeEvidence,request,now().getTime()).length)fail("ARTIFACT_ALREADY_RETAINED_USE_RECOVERY");
 runtimeEvidence.write(evidenceRunId,"github_actions_artifact",result);
 await tgserver.log(scrub({run_id:evidenceRunId,kind:"github_actions_artifact",severity:"info",...provenance,evidence_ids:result.evidence_ids,entry_count:records.length,diagnosis_input_ready:true}));
 return result;
}
function loadArtifactEvidence(runtimeEvidence,runId,ids){safeRunId(runId);if(!Array.isArray(ids)||!ids.length||ids.length>128)fail("ARTIFACT_EVIDENCE_IDS_REQUIRED");const records=runtimeEvidence.list(runId,{types:["github_actions_artifact"],limit:128}).filter(r=>Date.now()-Date.parse(r.created_at)<=runtimeEvidence.retentionMs).flatMap(r=>r.payload.records||[]);return ids.map(id=>{const r=records.find(r=>r.evidence_id===id);if(!r)fail("ARTIFACT_EVIDENCE_NOT_AVAILABLE");assertEvidenceRecord(r);return r.payload;});}
module.exports={ingestActionsArtifact,recoverActionsArtifactEvidence,loadArtifactEvidence,sanitizeArtifactText};
