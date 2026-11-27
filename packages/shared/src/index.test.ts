import assert from "node:assert/strict";
import test from "node:test";
import {
  canEditDocument,
  canEditWorkspace,
  canViewDocument,
  DocumentTitleSchema,
  ShareDocumentSchema,
} from "./index.ts";

test("workspace and document roles grant the expected access", () => {
  assert.equal(canViewDocument(undefined, undefined), false);
  assert.equal(canViewDocument(undefined, "VIEWER"), true);
  assert.equal(canViewDocument("VIEWER", undefined), true);

  assert.equal(canEditWorkspace("OWNER"), true);
  assert.equal(canEditWorkspace("EDITOR"), true);
  assert.equal(canEditWorkspace("VIEWER"), false);
  assert.equal(canEditDocument(undefined, "EDITOR"), true);
  assert.equal(canEditDocument(undefined, "VIEWER"), false);
  assert.equal(canEditDocument("VIEWER", "EDITOR"), true);
  assert.equal(canEditDocument("VIEWER", undefined), false);
});

test("document titles are trimmed and limited to 160 characters", () => {
  assert.equal(DocumentTitleSchema.parse("  Notes  "), "Notes");
  assert.equal(DocumentTitleSchema.safeParse(" ").success, false);
  assert.equal(DocumentTitleSchema.safeParse("x".repeat(161)).success, false);
});

test("share input normalizes email and rejects invalid roles", () => {
  const parsed = ShareDocumentSchema.parse({
    documentId: "doc-1",
    email: "  PERSON@example.com ",
    role: "VIEWER",
  });
  assert.equal(parsed.email, "person@example.com");
  assert.equal(
    ShareDocumentSchema.safeParse({
      documentId: "doc-1",
      email: "person@example.com",
      role: "OWNER",
    }).success,
    false,
  );
});
