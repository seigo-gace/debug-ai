"use strict";

const path = require("node:path");

function lordRoot() {
  return process.env.MIMO_LORD_ROOT || path.join(__dirname, "vendor", "lord-8f20d33f");
}

function loadLord() {
  const root = lordRoot();
  return {
    invocation: require(path.join(root, "server/control/invocation-compiler.js")),
    registry: require(path.join(root, "server/control/skill-registry.js")),
  };
}

function main() {
  const op = process.argv[2];
  const payload = JSON.parse(process.argv[3] || "{}");
  const {invocation, registry} = loadLord();
  let result;
  if (op === "getRoleSkills") {
    result = registry.getRoleSkills(payload.role).map((skill) => skill.id);
  } else if (op === "keywordScore") {
    result = invocation.keywordScore({id: payload.skillId}, payload.task || "");
  } else if (op === "selectSkills") {
    result = invocation.selectSkills(payload.role, {
      task: payload.task || "",
      maxSkills: payload.maxSkills ?? null,
    }).map((skill) => skill.id);
  } else if (op === "resolveSkills") {
    const resolved = invocation.resolveSkills(payload.role, {
      task: payload.task || "",
      maxSkills: payload.maxSkills ?? null,
      selectedSkillIds: payload.selectedSkillIds ?? null,
    });
    result = {mode: resolved.mode, skill_ids: resolved.skills.map((skill) => skill.id)};
  } else if (op === "compileInvocation") {
    const compiled = invocation.compileInvocation(payload.role, {
      task: payload.task || "",
      maxSkills: payload.maxSkills ?? null,
    });
    result = {
      role: compiled.role,
      selected_skill_ids: [...compiled.selected_skill_ids],
      skill_selection_mode: compiled.skill_selection_mode,
    };
  } else {
    throw new Error("LORD_SKILL_BRIDGE_OP_INVALID");
  }
  process.stdout.write(JSON.stringify({
    schema: "ai-core.mimo-lord-skill-bridge/v1",
    pinned: "8f20d33f0b0c03757631235191b9ac871e723c7b",
    op,
    result,
  }));
}

main();
