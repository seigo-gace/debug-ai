"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,"../..");
test("independent instances can configure the loopback admin port without changing the default or the chat port",()=>{
 const compose=fs.readFileSync(path.join(root,"compose.yaml"),"utf8"),dockerfile=fs.readFileSync(path.join(root,"Dockerfile"),"utf8");
 assert.ok(compose.includes("DEBUG_AI_PORT: ${DEBUG_AI_PORT:-8787}"));
 assert.ok(compose.includes("DEBUG_AI_CHAT_PORT: ${DEBUG_AI_CHAT_PORT:-18788}"));
 assert.ok(compose.includes("DEBUG_AI_HOST: 127.0.0.1"));
 assert.ok(dockerfile.includes("process.env.DEBUG_AI_PORT||8787"));
});

test("existing debug-ai service aligns its CLI loopback URL and pinned TypeScript executable PATH",()=>{
 const compose=fs.readFileSync(path.join(root,"compose.yaml"),"utf8");
 const service=compose.split(/^  debug-ai:\s*$/m)[1].split(/^  [A-Za-z0-9_.-]+:\s*$/m)[0];
 const expectedPath="/app/node_modules/.bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
 assert.match(service,/^      DEBUGAI_URL: http:\/\/127\.0\.0\.1:\$\{DEBUG_AI_PORT:-8787\}$/m);
 assert.ok(service.includes("      PATH: "+expectedPath+"\n"));
 // Check the exact single admitted default-port substitution without
 // interpreting arbitrary Compose variables or exposing environment values.
 const url=service.match(/^      DEBUGAI_URL: (.+)$/m)[1];
 for(const [port,expected] of [["","http://127.0.0.1:8787"],["18887","http://127.0.0.1:18887"]])
  assert.equal(url.replace("${DEBUG_AI_PORT:-8787}",port||"8787"),expected);
 const overlay=fs.readFileSync(path.join(root,"compose.pydantic.yml"),"utf8");
 assert.ok(!/^\s+(?:DEBUGAI_URL|PATH):/m.test(overlay));
});
