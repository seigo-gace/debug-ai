"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),{once}=require("node:events");
const {createServer}=require("../../http.js");
const {RuntimeEvidenceStore}=require("../../runtime-evidence.js");
const {contentHash}=require("../../../orchestrator/durable-contracts.js");

// Read one already-settled owner's graph result through the existing MCP
// stdio -> CLI -> HTTP inspect route. Never admit or resume a new Work.
async function assertRetainedGraphMcp({workflow,authority,runId,root,runtimeRoot,expectedComplete,expectedCapability=null}){
 const snapshot=authority.loadDurable(runId),original=snapshot.manifest.workflow_input_refs.read_only_research_result;
 const final=original?authority.readDurableRecord(original):null;
 const expected=workflow.status(runId).read_only_research;
 const {Client}=await import("@modelcontextprotocol/client"),{StdioClientTransport}=await import("@modelcontextprotocol/client/stdio");
 const server=createServer({workflow}),client=new Client({name:"retained-graph-fixture",version:"1.0.0"});
 try{
  new RuntimeEvidenceStore(runtimeRoot,{retentionMs:0}).rotate(Date.now()+1000);
  server.listen(0,"127.0.0.1");await once(server,"listening");
  await client.connect(new StdioClientTransport({command:process.execPath,args:["bin/debugai-mcp.mjs"],cwd:process.cwd(),env:{DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_STATE_FILE:path.join(root,"retained-graph-cli.json")}}));
  const call=page=>client.callTool({name:"debugai_inspect",arguments:{run_id:runId,page}});
  const response=await call({artifact:"read_only_research_result",max_chars:4096});
  if(!expectedComplete){
   assert.equal(snapshot.state.job_status,"BLOCKED");assert.notEqual(expected?.mission_complete,true);
   assert.equal(response.isError,true,response.content[0].text);assert.match(response.content[0].text,/MCP_INSPECTION_ARTIFACT_NOT_OBSERVED/);
   assert.deepEqual(authority.loadDurable(runId),snapshot);return null;
  }
  assert.equal(snapshot.state.job_status,"DONE");assert.equal(expected.mission_complete,true);assert.equal(expected.patch_applied,false);
  assert.equal(expected.planning_completion.complete,true);assert.equal(expected.planning_capability,expectedCapability);
  assert.notEqual(response.isError,true,response.content[0].text);
  const first=JSON.parse(response.content[0].text).result,parts=[first.json_fragment];let offset=first.next_offset_chars;
  new RuntimeEvidenceStore(runtimeRoot).write(runId,"workflow_progress",{step:"FIXTURE_TELEMETRY",phase:"RUNNING"});
  while(offset!==null){
   const response=await call({artifact:"read_only_research_result",max_chars:4096,offset_chars:offset,expected_sha256:first.snapshot_sha256});
   assert.notEqual(response.isError,true,response.content[0].text);
   const page=JSON.parse(response.content[0].text).result;parts.push(page.json_fragment);offset=page.next_offset_chars;
  }
  const artifact=JSON.parse(parts.join(""));
  assert.equal(artifact.schema,"debugai.retained-research-view/v1");assert.equal(artifact.run_id,runId);assert.equal(artifact.id,final.workflow_data_id);
  assert.equal(artifact.provenance.stage_payload_digest,final.payload_digest);assert.equal(contentHash(artifact.payload),contentHash(final.payload));assert.deepEqual(artifact.payload,expected);
  assert.doesNotMatch(JSON.stringify(artifact),/fixture private reasoning must not escape/);assert.deepEqual(authority.loadDurable(runId),snapshot);
  console.log("RETAINED_GRAPH_MCP",JSON.stringify({runId,capability:expectedCapability,stage:artifact.id,payloadDigest:artifact.provenance.stage_payload_digest,pages:parts.length,mission_complete:artifact.payload.mission_complete,patch_applied:artifact.payload.patch_applied}));
  return artifact;
 }finally{await client.close().catch(()=>{});if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}}
}
module.exports={assertRetainedGraphMcp};
