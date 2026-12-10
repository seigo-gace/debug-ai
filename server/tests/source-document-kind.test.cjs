"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  documentKindFromPath,
  analyzeLicenseText,
  licenseTextMatch,
  requirementClausesForTopic,
  licenseRequirementClauses,
  enrichPrimarySourceIdentity,
} = require("../control/source-document-kind.js");

const MIT_FULL = `Copyright (c) Example

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

test("documentKindFromPath classifies license basenames and documentation paths", () => {
  const cases = [
    ["LICENSE", "LICENSE"],
    ["LICENSE-MIT", "LICENSE"],
    ["LICENSE.txt", "LICENSE"],
    ["LICENCE", "LICENSE"],
    ["license.md", "LICENSE"],
    ["COPYING", "LICENSE"],
    ["COPYING.LESSER", "LICENSE"],
    ["NOTICE", "LICENSE"],
    ["COPYRIGHT", "LICENSE"],
    ["licenses.js", "SOURCE_FILE"],
    ["license.js", "SOURCE_FILE"],
    ["lib/test.js", "SOURCE_FILE"],
    ["doc/api/test.md", "DOCUMENTATION"],
    ["docs/guide.rst", "DOCUMENTATION"],
    ["README", "DOCUMENTATION"],
    ["README.ja.md", "DOCUMENTATION"],
    ["CHANGELOG.md", "DOCUMENTATION"],
    ["random.dat", "OTHER"],
  ];
  for (const [p, expected] of cases) assert.equal(documentKindFromPath(p), expected);
});

test("requirementClausesForTopic splits English and Japanese license clauses", () => {
  const en = "Compare use and version. What is the license? Also check redistribution terms;";
  assert.deepEqual(requirementClausesForTopic(en, "license"), [
    "What is the license?",
    "Also check redistribution terms",
  ]);
  const ja = "利用方法を調べる。本ソフトウェアのライセンスは何か。著作権表示も確認。";
  assert.deepEqual(requirementClausesForTopic(ja, "license"), [
    "本ソフトウェアのライセンスは何か。",
    "著作権表示も確認。",
  ]);
  const mixed = "Check MIT license。再配布条件を確認；利用許諾の範囲";
  const clauses = requirementClausesForTopic(mixed, "license");
  assert.ok(clauses.some((c) => /MIT license/i.test(c)));
  assert.ok(clauses.some((c) => c.includes("再配布条件")));
  assert.ok(clauses.some((c) => c.includes("利用許諾")));
});

test("licenseRequirementClauses accepts requirement objects", () => {
  assert.deepEqual(licenseRequirementClauses({ task: "version, license and docs" }), [
    "license and docs",
  ]);
  assert.deepEqual(licenseRequirementClauses("filtering and license"), ["filtering and license"]);
  assert.deepEqual(
    licenseRequirementClauses({ task: "Compare use, version and license; cite URLs." }),
    ["version and license"]
  );
});

test("MIT full text verifies strictly; partial and truncated do not", () => {
  const full = analyzeLicenseText(MIT_FULL);
  assert.equal(full.full_text_verified, true);
  assert.equal(full.full_text_method, "MIT");
  assert.ok(full.identifier_candidates.includes("MIT"));

  const partial =
    "Permission is hereby granted, free of charge, to any person obtaining a copy\n" +
    'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND';
  const p = analyzeLicenseText(partial);
  assert.equal(p.full_text_verified, false);
  assert.ok(p.partial_line_matches.some((m) => m.identifier === "MIT"));

  const truncated = analyzeLicenseText(MIT_FULL, { truncated: true });
  assert.equal(truncated.full_text_verified, false);

  const legacy = licenseTextMatch(partial);
  assert.equal(legacy.complete_text_verified, true);
  assert.equal(legacy.identifier_candidate, "MIT");
});

test("Apache-2.0 header vs full excerpt", () => {
  const header =
    "Licensed under the Apache License, Version 2.0 (the \"License\");\n" +
    "you may not use this file except in compliance with the License.\n" +
    "You may obtain a copy of the License at\n" +
    "http://www.apache.org/licenses/LICENSE-2.0";
  const h = analyzeLicenseText(header);
  assert.equal(h.full_text_verified, false);
  assert.ok(h.partial_line_matches.some((m) => m.identifier === "Apache-2.0"));
});

test("BSD-3-Clause and GPL-3 notice markers", () => {
  const bsd =
    "Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:\n" +
    "1. Redistributions of source code must retain the above copyright notice\n" +
    "2. Neither the name of the authors may be used to endorse or promote products";
  const b = analyzeLicenseText(bsd);
  assert.equal(b.full_text_verified, true);
  assert.equal(b.full_text_method, "BSD-3-Clause");

  const gpl =
    "GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007\n\nThis program is free software: you can redistribute it and/or modify";
  const g = analyzeLicenseText(gpl);
  assert.equal(g.full_text_verified, true);
  assert.equal(g.full_text_method, "GPL-3.0");
});

test("Japanese README license mention is not LICENSE path kind", () => {
  const jaReadme =
    "# 概要\n本ソフトウェアはMITライセンスの下で公開されています。\n利用条件に従ってください。";
  assert.equal(documentKindFromPath("README.ja.md"), "DOCUMENTATION");
  const analysis = analyzeLicenseText(jaReadme);
  assert.equal(analysis.full_text_verified, false);
  assert.ok(
    analysis.partial_line_matches.some((m) => m.identifier === "MIT") ||
      analysis.identifier_candidates.length === 0
  );
});

test("dual-license excerpt records scope markers", () => {
  const dual =
    "Node.js is licensed under the MIT license.\n\n" +
    MIT_FULL +
    "\n\nThe following applies to third-party components in deps/.\n" +
  MIT_FULL;
  const d = analyzeLicenseText(dual);
  assert.ok(d.scope_markers.some((l) => /third-party/i.test(l)));
  assert.equal(d.full_text_verified, true);
});

test("enrichPrimarySourceIdentity attaches analysis for LICENSE only", () => {
  const doc = enrichPrimarySourceIdentity({
    evidence_id: "e1",
    source_ref: "https://example/doc.md",
    path: "doc/api/test.md",
    excerpt: MIT_FULL,
  });
  assert.equal(doc.document_kind, "DOCUMENTATION");
  assert.equal(doc.license_text_match, undefined);
  assert.equal(doc.license_text_analysis, undefined);

  const lic = enrichPrimarySourceIdentity({
    evidence_id: "e2",
    source_ref: "https://example/LICENSE",
    path: "LICENSE",
    excerpt: MIT_FULL,
  });
  assert.equal(lic.document_kind, "LICENSE");
  assert.ok(lic.license_text_analysis);
  assert.ok(lic.license_text_match);
});

test("non-license documentation excerpt has no license analysis in enrich", () => {
  const id = enrichPrimarySourceIdentity({
    evidence_id: "e",
    source_ref: "u",
    path: "guide.md",
    excerpt: "## Options\n--foo",
  });
  assert.equal(id.document_kind, "DOCUMENTATION");
  assert.equal(id.license_text_match, undefined);
});