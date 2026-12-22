import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decodeHtml, validateBuildDirectory, validateHtmlDocument } from "../scripts/validate-build.mjs";

const valid = `<!doctype html><html lang="en"><head><title>CASEFILE</title></head><body><a href="#main">Skip to content</a><main id="main"><img src="/logo.svg" alt="CASEFILE mark"><a href="/methodology/">Methodology</a></main></body></html>`;

test("decodes HTML entities exactly once without recursively decoding nested references", () => {
  assert.equal(decodeHtml("&amp;#39;"), "&#39;");
  assert.equal(decodeHtml("&amp;apos;"), "&apos;");
  assert.equal(decodeHtml("&amp;quot;"), "&quot;");
  assert.equal(decodeHtml("&amp; &apos; &#39; &quot;"), "& ' ' \"");
});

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

test("checks generated local links, fragments and GitHub Pages base paths", async () => {
  const directory = await mkdtemp(join(tmpdir(), "casefile-build-check-"));
  try {
    await mkdir(join(directory, "methodology"), { recursive: true });
    await mkdir(join(directory, "pagefind"), { recursive: true });
    await writeFile(join(directory, "pagefind", "pagefind.js"), "export {};");
    await mkdir(join(directory, "CASEFILE", "methodology"), { recursive: true });
    await writeFile(join(directory, "index.html"), '<html lang="en"><head><title>Archive</title></head><body><a href="#main">Skip</a><main id="main"><a href="/methodology/">Methodology</a><img src="/mark.svg" alt="Mark"></main></body></html>');
    await writeFile(join(directory, "mark.svg"), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    await writeFile(join(directory, "methodology", "index.html"), '<html lang="en"><head><title>Methodology</title></head><body><a href="#main">Skip</a><main id="main"></main></body></html>');
    await writeFile(join(directory, "CASEFILE", "methodology", "index.html"), '<html lang="en"><head><title>Methodology</title></head><body><a href="#main">Skip</a><main id="main"></main></body></html>');
    const valid = await validateHtmlDocument('<html lang="en"><head><title>Archive</title></head><body><a href="#main">Skip</a><main id="main"><a href="/CASEFILE/methodology/">Methodology</a></main></body></html>', {
      file: "/index.html",
      buildDirectory: directory,
      basePath: "/CASEFILE",
    });
    assert.deepEqual(valid, []);
    await writeFile(join(directory, "broken.html"), '<html lang="en"><head><title>Broken</title></head><body><a href="#main">Skip</a><main id="main"><a href="/missing/">Missing</a><a href="#absent">Broken fragment</a></main></body></html>');
    await assert.rejects(validateBuildDirectory(directory), /missing local asset or page|missing fragment/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
