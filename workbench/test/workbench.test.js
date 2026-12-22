import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = await readFile(join(root, "index.html"), "utf8");
const app = await readFile(join(root, "app.js"), "utf8");
const readme = await readFile(join(root, "README.md"), "utf8");

test("workbench is explicitly marked as a non-operational preview", () => {
  assert.match(html, /INTERFACE PREVIEW/);
  assert.match(html, /no account connected/i);
  assert.match(html, /Do not enter confidential or real investigative material/i);
  assert.match(readme, /There is no authentication, authorization, server API, database, object storage, audit service or team collaboration/i);
});

test("every navigation destination has a corresponding panel", () => {
  const destinations = [...html.matchAll(/data-view="([^"]+)"/g)].map((match) => match[1]);
  const panels = [...html.matchAll(/data-panel="([^"]+)"/g)].map((match) => match[1]);
  for (const destination of destinations) assert.ok(panels.includes(destination), `Missing panel: ${destination}`);
});

test("investigation search and preview creation controls have handlers", () => {
  assert.match(html, /id="investigation-search"/);
  assert.match(app, /investigation-search/);
  assert.match(app, /new-form/);
  assert.match(app, /no record was created or saved/i);
});

test("governance screens do not imply client-side access control or publication approval", () => {
  assert.match(html, /There is no sign-in, invitation acceptance, user directory or permission enforcement/i);
  assert.match(html, /No approval action is available in this preview/i);
  assert.match(html, /Audit events require a trusted server/i);
});

test("searchable dossier fixtures are clearly illustrative and non-sensitive", () => {
  assert.match(html, /ILLUSTRATIVE/);
  assert.match(html, /data-search="cf 2026 001 procurement network"/);
  assert.match(html, /data-search="cf 2026 004 historic court records"/);
});

test("intelligence inbox has a navigation destination and matching panel", () => {
  assert.match(html, /data-view="intelligence"/);
  assert.match(html, /data-panel="intelligence"/);
  assert.match(html, /LOCAL UI SPECIMEN/);
  assert.match(html, /These illustrative records are fictional/);
});

test("intelligence specimen filters records and creates safe source links", () => {
  assert.match(html, /id="intel-search"/);
  assert.match(html, /id="intel-status"/);
  assert.match(html, /id="intel-topic"/);
  assert.match(app, /renderIntelligenceInbox/);
  assert.match(app, /createElement\("article"\)/);
  assert.match(app, /textContent = item\.title/);
  assert.match(app, /rel = "noopener noreferrer"/);
  assert.match(app, /safeUrl\.protocol !== "https:"/);
  assert.doesNotMatch(app, /intelligenceList\.innerHTML/);
  assert.match(app, /Fictional, read-only records/);
});

test("intelligence preview does not offer analyst actions or imply a live connection", () => {
  assert.match(html, /no live feed, private inbox, or persistent analyst decisions are connected/i);
  assert.match(html, /Analyst actions are disabled/i);
  assert.match(readme, /intelligence inbox/i);
});
