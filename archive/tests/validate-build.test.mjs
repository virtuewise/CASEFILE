import assert from "node:assert/strict";
import test from "node:test";
import { validateHtmlDocument } from "../scripts/validate-build.mjs";

const valid = `<!doctype html><html lang="en"><head><title>CASEFILE</title></head><body><a href="#main">Skip to content</a><main id="main"><img src="/logo.svg" alt="CASEFILE mark"><a href="/methodology/">Methodology</a></main></body></html>`;

test("accepts a document with language, title, landmark, skip link and image text alternative", async () => {
  assert.deepEqual(await validateHtmlDocument(valid), []);
});

test("rejects missing document language, title, main landmark and skip link", async () => {
  const errors = await validateHtmlDocument("<html><head><title></title></head><body><p>Archive</p></body></html>");
  assert.ok(errors.some((error) => error.includes("missing lang")));
  assert.ok(errors.some((error) => error.includes("non-empty title")));
  assert.ok(errors.some((error) => error.includes("main landmark")));
  assert.ok(errors.some((error) => error.includes("skip link")));
});

test("rejects images without alt attributes and duplicate identifiers", async () => {
  const errors = await validateHtmlDocument('<html lang="en"><title>Archive</title><a href="#main">Skip</a><main id="main"><img src="photo.jpg"><div id="main"></div></main></html>');
  assert.ok(errors.some((error) => error.includes("image is missing an alt")));
  assert.ok(errors.some((error) => error.includes('duplicate id "main"')));
});
