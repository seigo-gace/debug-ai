"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {getRoleModule} = require("../role-modules/index.js");

test("invokeDirect forwards researcher ledger and synthesis options to aiCore", async () => {
  const ids = ["REQ_01", "REQ_02"];
  let seen = null;
  const aiCore = {
    call: async (role, opts) => {
      seen = {role, opts};
      return {content: "{}"};
    },
  };
  await getRoleModule("researcher").execution.invokeDirect({
    aiCore,
    system: "s",
    user: "u",
    researchRequirementItemIds: ids,
    workItemStepKind: "synthesis",
  });
  assert.equal(seen.role, "researcher");
  assert.deepEqual(seen.opts.researchRequirementItemIds, ids);
  assert.equal(seen.opts.workItemStepKind, "synthesis");
});