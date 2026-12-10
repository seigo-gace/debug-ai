"use strict";

const LICENSE_BASENAME = /^(?:LICEN[CS]E|COPYING)(?:[.-][A-Za-z0-9.]+)?$/i;
const DOC_EXT = /\.(?:md|markdown|rst|txt)$/i;
const SOURCE_EXT =
  /\.(?:js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|c|cc|cpp|h|hpp|cs|php|swift|kt|scala|sh|yaml|yml|json|toml)$/i;

const MIT_GRANT =
  "Permission is hereby granted, free of charge, to any person obtaining a copy";
const MIT_WARRANTY =
  'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND';

function basename(path) {
  if (typeof path !== "string" || !path) return "";
  const slash = path.lastIndexOf("/");
  return slash >= 0 ? path.slice(slash + 1) : path;
}

function normalizeWs(s) {
  return String(s).replace(/\s+/g, " ").trim();
}

function documentKindFromPath(path) {
  const base = basename(path);
  if (LICENSE_BASENAME.test(base)) return "LICENSE";
  if (DOC_EXT.test(base)) return "DOCUMENTATION";
  if (SOURCE_EXT.test(base)) return "SOURCE_FILE";
  return "OTHER";
}

function licenseTextMatch(excerpt) {
  if (typeof excerpt !== "string") return null;
  const rawLines = excerpt.split("\n");
  const matched = [];
  let grantLine = null;
  let warrantyLine = null;
  for (let i = 0; i < rawLines.length; i++) {
    const norm = normalizeWs(rawLines[i].endsWith("\r") ? rawLines[i].slice(0, -1) : rawLines[i]);
    if (grantLine === null && norm.includes(normalizeWs(MIT_GRANT))) grantLine = i + 1;
    if (warrantyLine === null && norm.includes(normalizeWs(MIT_WARRANTY))) warrantyLine = i + 1;
  }
  if (grantLine === null) return null;
  if (grantLine !== null) matched.push(grantLine);
  if (warrantyLine !== null) matched.push(warrantyLine);
  return {
    identifier_candidate: "MIT",
    matched_line_indices: matched,
    method: "CANONICAL_TEXT_LINE_MATCH",
    complete_text_verified: grantLine !== null && warrantyLine !== null,
  };
}

function enrichPrimarySourceIdentity({ evidence_id, source_ref, version, revision, path, excerpt }) {
  const document_kind = documentKindFromPath(path ?? basename(source_ref ?? ""));
  const license_text_match = document_kind === "LICENSE" ? licenseTextMatch(excerpt) : null;
  const identity = { evidence_id, source_ref, version, revision, path, document_kind };
  if (license_text_match !== null) identity.license_text_match = license_text_match;
  return identity;
}

module.exports = {
  documentKindFromPath,
  licenseTextMatch,
  enrichPrimarySourceIdentity,
};