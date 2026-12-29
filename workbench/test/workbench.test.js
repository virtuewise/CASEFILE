import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = await readFile(join(root, "index.html"), "utf8");
const app = await readFile(join(root, "app.js"), "utf8");
const readme = await readFile(join(root, "README.md"), "utf8");

test("workbench browser script passes Node syntax validation", () => {
  const result = spawnSync(process.execPath, ["--check", join(root, "app.js")], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});

test("workbench distinguishes live account access from workspace-backed data", () => {
  assert.match(html, /LIVE ACCESS · INVESTIGATIONS LIVE/);
  assert.match(html, /Your identity and workspace membership are verified by the private server/i);
  assert.match(html, /collector-to-workspace ingestion is the remaining connection/i);
  assert.match(html, /id="workspace-name"/);
  assert.match(html, /id="account-name"/);
  assert.match(app, /loadAuthenticatedWorkspaceContext/);
  assert.match(readme, /private authenticated runtime/i);
});

test("every navigation destination has a corresponding panel", () => {
  const destinations = [...html.matchAll(/data-view="([^"]+)"/g)].map((match) => match[1]);
  const panels = [...html.matchAll(/data-panel="([^"]+)"/g)].map((match) => match[1]);
  for (const destination of destinations) assert.ok(panels.includes(destination), "Missing panel: " + destination);
});

test("investigation search and durable create controls call the private workspace API", () => {
  assert.match(html, /id="investigation-search"/);
  assert.match(app, /investigation-search/);
  assert.match(app, /new-form/);
  assert.match(app, /api\/workspaces\/.*\/investigations/);
  assert.match(app, /method: "POST"/);
  assert.match(app, /loadInvestigations/);
  assert.match(html, /id="detail-title"/);
  assert.match(app, /async function openInvestigation/);
  assert.match(app, /nextInvestigationCursor/);
  assert.match(app, /query\.set\("cursor", nextInvestigationCursor\)/);
  assert.match(html, /id="load-more-investigations"/);
});

test("governance screens do not imply client-side access control or publication approval", () => {
  assert.match(html, /Team controls will not be simulated as secure/i);
  assert.match(html, /No approval action is available in this preview/i);
  assert.match(html, /Audit events require a trusted server/i);
});

test("investigation rows are fetched from the authorized workspace rather than hardcoded", () => {
  assert.match(html, /id="investigation-rows"/);
  assert.match(html, /id="all-investigation-rows"/);
  assert.match(app, /const incoming = payload\.data\.items/);
  assert.match(app, /investigations = incoming/);
  assert.doesNotMatch(html, /CF-2026-00[1-4]/);
  assert.doesNotMatch(html, /data-search="cf 2026/);
});

test("intelligence inbox has a workspace-backed navigation destination", () => {
  assert.match(html, /data-view="intelligence"/);
  assert.match(html, /data-panel="intelligence"/);
  assert.match(html, /WORKSPACE DATA/);
  assert.match(html, /id="intel-investigation"/);
  assert.match(html, /VERIFIED WORKSPACE RECORDS/);
});

test("intelligence inbox loads persisted records and submits revision-checked decisions", () => {
  assert.match(html, /id="intel-search"/);
  assert.match(html, /id="intel-status"/);
  assert.match(html, /id="intel-topic"/);
  assert.match(app, /renderIntelligenceInbox/);
  assert.match(app, /loadIntelligenceInbox/);
  assert.match(app, /intelligence\/decisions/);
  assert.match(app, /expectedRevision: intelligenceRevision/);
  assert.match(app, /accept-as-lead/);
  assert.match(app, /mark-duplicate/);
  assert.match(app, /createElement\("article"\)/);
  assert.match(app, /textContent = item\.title/);
  assert.match(app, /rel = "noopener noreferrer"/);
  assert.match(app, /safeUrl\.protocol !== "https:"/);
  assert.doesNotMatch(app, /intelligenceList\.innerHTML/);
  assert.doesNotMatch(app, /OSINT-DEMO-/);
  assert.doesNotMatch(app, /Fictional, read-only records/);
});

test("intelligence inbox is explicit when no workspace collection exists", () => {
  assert.match(html, /Only collection snapshots stored for the selected investigation are shown/i);
  assert.match(app, /No collection snapshot has been ingested into this investigation yet/i);
  assert.match(html, /Accepting a report creates an unverified lead/i);
  assert.match(readme, /Collection artifact ingestion into/i);
});

test("caseboard has a canvas, accessible card index and explicit persistence boundary", () => {
  assert.match(html, /data-view="caseboard"/);
  assert.match(html, /data-panel="caseboard"/);
  assert.match(html, /id="caseboard-canvas"/);
  assert.match(html, /id="caseboard-card-list"/);
  assert.match(html, /WORKING CANVAS · NOT YET PERSISTED/);
  assert.match(html, /Do not use it as the sole record of evidence/);
});

test("caseboard module supports card creation, relationships and pointer movement", async () => {
  const board = await readFile(join(root, "caseboard.js"), "utf8");
  const result = spawnSync(process.execPath, ["--check", join(root, "caseboard.js")], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(board, /function addCard/);
  assert.match(board, /function addLink/);
  assert.match(board, /function setConnectMode/);
  assert.match(board, /function clampCards/);
  assert.match(board, /if \(index === -1\)/);
  assert.match(board, /event\.key === "Escape"/);
  assert.match(board, /pointerdown/);
  assert.match(board, /pointermove/);
  assert.match(board, /aria-pressed/);
  assert.doesNotMatch(board, /localStorage|sessionStorage/);
});

test("AI investigator review UI validates URLs, shows amendments and gates decisions by role", () => {
  assert.match(app, /function safeHttpsUrl/);
  assert.match(app, /const href = safeHttpsUrl\(evidence\.url\)/);
  assert.match(app, /record\.amended_findings\?\.summary/);
  assert.match(app, /RECORDED DECISION:/);
  assert.match(app, /activeWorkspaceRole !== "reviewer"/);
  assert.match(app, /canRunAnalysis = \["owner", "administrator", "investigator", "editor"\]/);
  assert.match(app, /void loadIntelligenceInbox\(payload\.data\.id\)/);
  assert.match(app, /AI findings could not be loaded\. Reload to retry\./);
  assert.match(app, /describeAIError/);
});

test("workbench uses an accessible methodology dialog instead of browser alerts", () => {
  assert.match(html, /id="help-dialog"/);
  assert.match(app, /helpDialog\.showModal\(\)/);
  assert.doesNotMatch(app, /CASEFILE methodology and evidence definitions will be linked here/);
  assert.doesNotMatch(html, /ILLUSTRATIVE DASHBOARD DATA/);
  assert.doesNotMatch(html, />DEMO<\/span>/);
});

test("sources, chronology, entities, tasks and audit views connect to live private APIs", () => {
  for (const id of [
    "sources-investigation", "source-form", "sources-list",
    "chronology-investigation", "chronology-form", "chronology-list",
    "entities-investigation", "entity-form", "entities-list",
    "tasks-investigation", "task-form", "tasks-list",
    "audit-list", "refresh-audit", "load-more-audit",
    "source-count", "claim-count", "open-task-count",
  ]) {
    assert.match(html, new RegExp('id="' + id + '"'), "Missing live element: " + id);
  }
  assert.match(app, /async function fetchRecordList/);
  assert.match(app, /async function postResearchRecord/);
  assert.match(app, /async function patchResearchRecord/);
  assert.match(app, /method: "PATCH"/);
  assert.match(app, /expectedRevision/);
  assert.match(app, /async function loadAuditEvents/);
  assert.match(app, /\/audit\?/);
  assert.doesNotMatch(app, /\.innerHTML\s*=/);
});
