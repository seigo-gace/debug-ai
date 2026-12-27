"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
// These are deployment-source contracts, not proof that an image has a
// working listener. The image deliberately does not copy its Dockerfile.
// Missing source is a failure by default; only an explicitly selected
// image-only test mode may report the unavailable source check as SKIP.
const explicitSourceRoot=process.env.DEBUG_AI_DEPLOYMENT_SOURCE_ROOT;
const root=explicitSourceRoot?path.resolve(explicitSourceRoot):path.resolve(__dirname,"../..");
const imageOnly=process.env.DEBUG_AI_TEST_RUNTIME_IMAGE==="1"&&!explicitSourceRoot;
function deploymentSource(t,file){
 try{return fs.readFileSync(path.join(root,file),"utf8");}
 catch(error){
  if(imageOnly&&error.code==="ENOENT"){t.skip("deployment source unavailable in explicit image-only mode: "+file);return null;}
  throw error;
 }
}
test("source: independent instances can configure the loopback admin port without changing the default or the chat port",t=>{
 const compose=deploymentSource(t,"compose.yaml");if(compose===null)return;
 assert.ok(compose.includes("DEBUG_AI_PORT: ${DEBUG_AI_PORT:-8787}"));
 assert.ok(compose.includes("DEBUG_AI_CHAT_PORT: ${DEBUG_AI_CHAT_PORT:-18788}"));
 assert.ok(compose.includes("DEBUG_AI_HOST: 127.0.0.1"));
});
test("source: Dockerfile healthcheck uses the effective admin port",t=>{
 const dockerfile=deploymentSource(t,"Dockerfile");if(dockerfile===null)return;
 assert.ok(dockerfile.includes("process.env.DEBUG_AI_PORT||8787"));
});

test("source: existing debug-ai service aligns its CLI loopback URL and pinned TypeScript executable PATH",t=>{
 const compose=deploymentSource(t,"compose.yaml");if(compose===null)return;
 const service=compose.split(/^  debug-ai:\s*$/m)[1].split(/^  [A-Za-z0-9_.-]+:\s*$/m)[0];
 const expectedPath="/app/node_modules/.bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
 assert.match(service,/^      DEBUGAI_URL: http:\/\/127\.0\.0\.1:\$\{DEBUG_AI_PORT:-8787\}$/m);
 assert.ok(service.includes("      PATH: "+expectedPath+"\n"));
 // Check the exact single admitted default-port substitution without
 // interpreting arbitrary Compose variables or exposing environment values.
 const url=service.match(/^      DEBUGAI_URL: (.+)$/m)[1];
 for(const [port,expected] of [["","http://127.0.0.1:8787"],["18887","http://127.0.0.1:18887"]])
  assert.equal(url.replace("${DEBUG_AI_PORT:-8787}",port||"8787"),expected);
});
test("source: Pydantic overlay preserves the base service CLI URL and PATH",t=>{
 const overlay=deploymentSource(t,"compose.pydantic.yml");if(overlay===null)return;
 assert.ok(!/^\s+(?:DEBUGAI_URL|PATH):/m.test(overlay));
});
