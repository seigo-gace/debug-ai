"use strict";

const LICENSE_STEM =
  /^(?:LICEN[CS]E|COPYING|NOTICE|COPYRIGHT)(?:[.-][A-Za-z0-9.]+)?$/i;
const DOC_EXT = /\.(?:md|markdown|rst|txt)$/i;
const SOURCE_EXT =
  /\.(?:js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|c|cc|cpp|h|hpp|cs|php|swift|kt|scala|sh|yaml|yml|json|toml)$/i;

const LICENSE_TOPIC_EN =
  /(?:license|licence|licensing|copyright|redistribution|terms\s+of\s+use)/i;
const LICENSE_TOPIC_JA =
  /(?:ライセンス|利用許諾|使用許諾|著作権|再配布|利用規約|利用条件)/;

const SCOPE_LINE =
  /(?:third[-\s]?party|externally\s+maintained|separately\s+licensed|applies?\s+(?:only\s+)?to\s+(?:the\s+)?(?:following\s+)?(?:parts?|portions?|files?|modules?)|except\s+as\s+(?:noted|otherwise)|subcomponent|dual\s+licen)/i;

/** @type {Record<string, {id: string, markers: string[]}>} */
const LICENSE_MARKER_SETS = [
  {
    id: "MIT",
    markers: [
      "Permission is hereby granted, free of charge, to any person obtaining a copy",
      "The above copyright notice and this permission notice shall be included in",
      'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND',
    ],
  },
  {
    id: "Apache-2.0",
    markers: [
      "Licensed under the Apache License, Version 2.0",
      "http://www.apache.org/licenses/LICENSE-2.0",
      "TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION",
    ],
  },
  {
    id: "BSD-2-Clause",
    markers: [
      "Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met",
      "Redistributions in binary form must reproduce the above copyright notice",
    ],
  },
  {
    id: "BSD-3-Clause",
    markers: [
      "Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met",
      "Redistributions of source code must retain the above copyright notice",
      "Neither the name of",
    ],
  },
  {
    id: "ISC",
    markers: [
      "Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted",
    ],
  },
  {
    id: "GPL-2.0",
    markers: [
      "GNU GENERAL PUBLIC LICENSE",
      "Version 2, June 1991",
      "This program is free software",
    ],
  },
  {
    id: "GPL-3.0",
    markers: [
      "GNU GENERAL PUBLIC LICENSE",
      "Version 3",
      "This program is free software: you can redistribute it and/or modify",
    ],
  },
  {
    id: "LGPL-3.0",
    markers: [
      "GNU LESSER GENERAL PUBLIC LICENSE",
      "Version 3",
      "This library is free software",
    ],
  },
  {
    id: "MPL-2.0",
    markers: [
      "Mozilla Public License Version 2.0",
      "Source Form",
      "Distribution of a Larger Work",
    ],
  },
];

function basename(path) {
  if (typeof path !== "string" || !path) return "";
  const normalized = path.replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  return slash >= 0 ? normalized.slice(slash + 1) : normalized;
}

function normalizeWs(s) {
  return String(s).replace(/\s+/g, " ").trim();
}

function pathLooksDocumentation(path, base) {
  const p = String(path || "").replace(/\\/g, "/");
  if (/(?:^|\/)docs\//i.test(p)) return true;
  if (/^README(?:[._-][A-Za-z0-9.+-]*)?$/i.test(base)) return true;
  if (/^CHANGELOG(?:[._-][A-Za-z0-9.+-]*)?$/i.test(base)) return true;
  return false;
}

function documentKindFromPath(path) {
  const base = basename(path);
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;

  if (SOURCE_EXT.test(base) && LICENSE_STEM.test(stem)) return "SOURCE_FILE";
  if (SOURCE_EXT.test(base)) return "SOURCE_FILE";

  if (LICENSE_STEM.test(stem) || LICENSE_STEM.test(base)) return "LICENSE";

  if (pathLooksDocumentation(path, base)) return "DOCUMENTATION";
  if (DOC_EXT.test(base)) return "DOCUMENTATION";
  return "OTHER";
}

function rawLinesFromExcerpt(excerpt) {
  return String(excerpt).split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
}

function findMarkerOrder(normLines, markers) {
  const matchedMarkers = [];
  const matchedLineIndices = [];
  let searchFrom = 0;
  for (const marker of markers) {
    const normMarker = normalizeWs(marker);
    let found = null;
    for (let i = searchFrom; i < normLines.length; i++) {
      if (normLines[i].includes(normMarker)) {
        found = i + 1;
        break;
      }
    }
    if (found === null) return null;
    matchedMarkers.push(marker);
    matchedLineIndices.push(found);
    searchFrom = found;
  }
  return { matchedMarkers, matchedLineIndices };
}

function partialMarkerMatch(normLines, markers) {
  const matchedMarkers = [];
  const matchedLineIndices = [];
  for (let i = 0; i < markers.length; i++) {
    const normMarker = normalizeWs(markers[i]);
    for (let line = 0; line < normLines.length; line++) {
      if (normLines[line].includes(normMarker)) {
        matchedMarkers.push(markers[i]);
        matchedLineIndices.push(line + 1);
        break;
      }
    }
  }
  if (!matchedMarkers.length) return null;
  return { matchedMarkers, matchedLineIndices };
}

/**
 * Deterministic license excerpt facts (not a legal conclusion).
 * @param {string} excerpt
 * @param {{ truncated?: boolean }} [options]
 */
function analyzeLicenseText(excerpt, options = {}) {
  if (typeof excerpt !== "string") {
    return {
      identifier_candidates: [],
      partial_line_matches: [],
      full_text_verified: false,
      full_text_method: null,
      scope_markers: [],
      method: "CANONICAL_MARKER_MATCH",
    };
  }
  const truncated = options.truncated === true;
  const rawLines = rawLinesFromExcerpt(excerpt);
  const normLines = rawLines.map((line) => normalizeWs(line));

  const scope_markers = [];
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (SCOPE_LINE.test(line)) scope_markers.push(line.trim());
  }

  const partial_line_matches = [];
  const identifier_candidates = [];
  let full_text_verified = false;
  let full_text_method = null;

  for (const spec of LICENSE_MARKER_SETS) {
    const ordered = findMarkerOrder(normLines, spec.markers);
    const partial = partialMarkerMatch(normLines, spec.markers);
    if (partial) {
      identifier_candidates.push(spec.id);
      const entry = {
        identifier: spec.id,
        matched_line_indices: partial.matchedLineIndices,
        matched_markers: partial.matchedMarkers,
      };
      partial_line_matches.push(entry);
    }
    if (!truncated && ordered && ordered.matchedMarkers.length === spec.markers.length) {
      full_text_verified = true;
      full_text_method = spec.id;
      if (!identifier_candidates.includes(spec.id)) identifier_candidates.push(spec.id);
    }
  }

  return {
    identifier_candidates,
    partial_line_matches,
    full_text_verified,
    full_text_method,
    scope_markers,
    method: "CANONICAL_MARKER_MATCH",
  };
}

/** Relaxed ordered markers for legacy `complete_text_verified` (passthrough hints only). */
const LEGACY_COMPLETE_MARKERS = {
  MIT: [
    "Permission is hereby granted, free of charge, to any person obtaining a copy",
    'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND',
  ],
};

function legacyCompleteVerified(excerpt, identifier) {
  const legacy = LEGACY_COMPLETE_MARKERS[identifier];
  if (!legacy) return false;
  const normLines = rawLinesFromExcerpt(excerpt).map((line) => normalizeWs(line));
  return findMarkerOrder(normLines, legacy) !== null;
}

function legacyLicenseTextMatchFromAnalysis(analysis, excerpt) {
  if (!analysis?.partial_line_matches?.length) return null;
  const verifiedId = analysis.full_text_verified ? analysis.full_text_method : null;
  const pick =
    (verifiedId &&
      analysis.partial_line_matches.find((m) => m.identifier === verifiedId)) ||
    analysis.partial_line_matches[0];
  const complete_text_verified =
    typeof excerpt === "string" && legacyCompleteVerified(excerpt, pick.identifier);
  return {
    identifier_candidate: pick.identifier,
    matched_line_indices: pick.matched_line_indices,
    method: analysis.method,
    complete_text_verified,
  };
}

function licenseTextMatch(excerpt, options) {
  const analysis = analyzeLicenseText(excerpt, options);
  return legacyLicenseTextMatchFromAnalysis(analysis, excerpt);
}

const LICENSE_TOPIC_RE = new RegExp(
  `${LICENSE_TOPIC_EN.source.slice(3, -1)}|${LICENSE_TOPIC_JA.source.slice(3, -1)}`,
  "i"
);

function splitRequirementClauses(text) {
  return text
    .split(/[;；,，、]\s*|(?<=[.!?。！？])|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function requirementClausesForTopic(requirementText, topic) {
  const text = typeof requirementText === "string" ? requirementText : "";
  if (!text || topic !== "license") return [];
  const seen = new Set();
  const out = [];
  for (const clause of splitRequirementClauses(text)) {
    if (!LICENSE_TOPIC_RE.test(clause)) continue;
    if (seen.has(clause)) continue;
    seen.add(clause);
    out.push(clause);
  }
  return out;
}

function licenseRequirementClauses(requirement) {
  const text =
    typeof requirement === "string"
      ? requirement
      : typeof requirement?.task === "string"
        ? requirement.task
        : "";
  return requirementClausesForTopic(text, "license");
}

function enrichPrimarySourceIdentity({
  evidence_id,
  source_ref,
  version,
  revision,
  path,
  excerpt,
  excerpt_truncated,
}) {
  const document_kind = documentKindFromPath(path ?? basename(source_ref ?? ""));
  const license_opts =
    excerpt_truncated === true ? { truncated: true } : {};
  const license_text_analysis =
    document_kind === "LICENSE" ? analyzeLicenseText(excerpt, license_opts) : null;
  const license_text_match =
    document_kind === "LICENSE" ? licenseTextMatch(excerpt, license_opts) : null;
  const identity = { evidence_id, source_ref, version, revision, path, document_kind };
  if (license_text_match !== null) identity.license_text_match = license_text_match;
  if (
    license_text_analysis !== null &&
    (license_text_analysis.identifier_candidates.length > 0 ||
      license_text_analysis.scope_markers.length > 0)
  ) {
    identity.license_text_analysis = license_text_analysis;
  }
  return identity;
}

module.exports = {
  documentKindFromPath,
  analyzeLicenseText,
  licenseTextMatch,
  requirementClausesForTopic,
  licenseRequirementClauses,
  enrichPrimarySourceIdentity,
};