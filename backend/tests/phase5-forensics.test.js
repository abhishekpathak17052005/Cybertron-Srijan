import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeDocumentMetadata,
  checkOwnerDuplicateHash,
  _resetOwnerHashRegistry,
} from "../src/services/forensicMetadataService.js";

describe("LegalLens 2.0 Phase 5 — Forensic Metadata & Structural Integrity", () => {
  beforeEach(() => {
    _resetOwnerHashRegistry();
  });

  it("flags editing software, modification timestamp delta, and incremental saves", () => {
    const pdf = Buffer.from(
      `%PDF-1.5
1 0 obj << /Creator (Adobe Photoshop CC) /Producer (Canva) /CreationDate (D:20260110100000Z) /ModDate (D:20260215153000Z) >> endobj
%%EOF
2 0 obj << /Type /Catalog >> endobj
%%EOF`,
      "latin1"
    );

    const res = analyzeDocumentMetadata(pdf, "application/pdf", "lease.pdf");
    assert.equal(res.isPdf, true);
    assert.equal(res.editorFlagged, true);
    assert.equal(res.producer, "Canva");
    assert.equal(res.incrementalUpdates, 1);
    assert.ok(res.findings.some((f) => /editing\/design tool/i.test(f)));
    assert.ok(res.findings.some((f) => /later than creation/i.test(f)));
    assert.ok(res.findings.some((f) => /incremental save/i.test(f)));
    assert.match(res.honestNotice, /cannot prove forgery/i);
  });

  it("detects digital signature marker without claiming CA chain verification", () => {
    const signedPdf = Buffer.from(
      `%PDF-1.7
1 0 obj << /Type /Sig /ByteRange [0 100 200 300] >> endobj
%%EOF`,
      "latin1"
    );
    const res = analyzeDocumentMetadata(signedPdf, "application/pdf", "signed.pdf");
    assert.equal(res.hasDigitalSignature, true);
    assert.ok(res.findings.some((f) => /not performed offline/i.test(f)));
  });

  it("detects duplicate hashes strictly within the same owner (zero cross-user leak)", () => {
    const hash = "abc123def456";
    assert.equal(checkOwnerDuplicateHash("user_a", hash, "sess_1").isDuplicate, false);

    // Different user uploading identical hash must NOT learn about user_a's upload
    assert.equal(checkOwnerDuplicateHash("user_b", hash, "sess_2").isDuplicate, false);

    // Same user re-uploading identical hash IS flagged
    const dup = checkOwnerDuplicateHash("user_a", hash, "sess_3");
    assert.equal(dup.isDuplicate, true);
    assert.equal(dup.previousSessionId, "sess_1");
  });
});
