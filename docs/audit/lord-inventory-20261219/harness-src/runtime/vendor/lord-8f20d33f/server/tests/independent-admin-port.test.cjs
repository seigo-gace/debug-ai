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
