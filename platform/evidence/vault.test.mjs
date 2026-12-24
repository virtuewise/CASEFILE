import assert from "node:assert/strict";
import test from "node:test";
import { createEvidenceVault, verifyCustodyChain } from "./vault.mjs";
import { createWorkspaceRequestContext } from "../security/request-context.mjs";

const workspaceId = "11111111-1111-4111-8111-111111111111";
const investigationId = "case-1";
const evidenceId = "evidence-1";
const now = "2026-12-24T08:00:00.000Z";
const pdf = Buffer.from("%PDF-1.7\nCASEFILE test evidence\n");

async function contextFor(role = "investigator", userId = "22222222-2222-4222-8222-222222222222", memberWorkspace = workspaceId) {
  const resolve = createWorkspaceRequestContext({
    verifySession: async () => ({ userId }),
    loadMembership: async ({ userId: memberId, workspaceId: memberWorkspace }) => ({
      userId: memberId, workspaceId: memberWorkspace, role, status: "active",
    }),
  });
  const result = await resolve({
    request: { headers: { cookie: "verified-in-test" } },
    workspaceId: memberWorkspace,
    action: role === "reader" ? "evidence.read" : "evidence.create",
  });
  assert.equal(result.ok, true);
  return result.context;
}

function adapters({ scanStatus = "clean" } = {}) {
  const objects = new Map();
  const records = new Map();
  const audit = [];
  let scanCalls = 0;
  const storage = {
    async putImmutable({ storageKey, bytes, ifAbsent }) {
      assert.equal(ifAbsent, true);
      if (objects.has(storageKey)) throw Object.assign(new Error("exists"), { code: "PRECONDITION_FAILED" });
      objects.set(storageKey, Buffer.from(bytes));
    },
    async read({ storageKey }) {
      if (!objects.has(storageKey)) throw new Error("missing");
      return Buffer.from(objects.get(storageKey));
    },
    async delete({ storageKey }) { objects.delete(storageKey); },
  };
  const scanner = {
    async scan({ bytes, mediaType, sha256 }) {
      scanCalls += 1;
      assert.ok(bytes.length > 0);
      assert.equal(mediaType, "application/pdf");
      assert.match(sha256, /^[a-f0-9]{64}$/);
      return { status: scanStatus };
    },
  };
  const repository = {
    async commitCapture({ record, auditEvent }) {
      const key = [record.workspaceId, record.investigationId, record.evidenceId].join(":");
      if (records.has(key)) throw Object.assign(new Error("duplicate"), { code: "DUPLICATE_EVIDENCE" });
      records.set(key, structuredClone(record));
      audit.push(structuredClone(auditEvent));
      return structuredClone(record);
    },
    async getRecord({ workspaceId: ws, investigationId: investigation, evidenceId: evidence }) {
      return structuredClone(records.get([ws, investigation, evidence].join(":")) ?? null);
    },
    async appendCustodyEvent(input) {
      const key = [input.workspaceId, input.investigationId, input.evidenceId].join(":");
      const current = records.get(key);
      if (!current) throw Object.assign(new Error("missing"), { code: "RESOURCE_NOT_FOUND" });
      if (current.recordVersion !== input.expectedRecordVersion) {
        throw Object.assign(new Error("conflict"), { code: "REVISION_CONFLICT" });
      }
      const updated = {
        ...current,
        recordVersion: input.recordVersion,
        custodyEvents: [...current.custodyEvents, structuredClone(input.event)],
      };
      records.set(key, updated);
      audit.push(structuredClone(input.auditEvent));
      return structuredClone(updated);
    },
    async recordIntegrityFailure({ auditEvent }) { audit.push(structuredClone(auditEvent)); },
  };
  return {
    objects, records, audit, storage, scanner, repository,
    get scanCalls() { return scanCalls; },
  };
}

function vaultFor(adaptersValue, role = "investigator", options = {}) {
  return createEvidenceVault({
    ...adaptersValue,
    maxBytes: options.maxBytes ?? 1024 * 1024,
    clock: () => new Date(now),
    idFactory: (() => {
      let next = 1;
      return () => `00000000-0000-4000-8000-${String(next++).padStart(12, "0")}`;
    })(),
  });
}

const captureInput = (context, overrides = {}) => ({
  context,
  investigationId,
  evidenceId,
  bytes: pdf,
  filename: "../../original.pdf",
  classification: "restricted",
  acquisition: { method: "manual-upload" },
  requestId: "request-001",
  ...overrides,
});

test("requires private storage, malware scanner and atomic repository adapters", () => {
  assert.throws(() => createEvidenceVault(), TypeError);
  assert.throws(() => createEvidenceVault({
    storage: { putImmutable() {}, read() {}, delete() {} },
    scanner: { scan() {} },
    repository: {
      commitCapture() {}, getRecord() {}, appendCustodyEvent() {}, recordIntegrityFailure() {},
    },
    maxBytes: 101 * 1024 * 1024,
  }), /100 MiB/);
  assert.throws(() => createEvidenceVault({
    storage: { putImmutable() {}, read() {}, delete() {} },
    repository: {},
  }), /scanner/);
});

test("captures privately after clean scan with server-computed SHA-256 and chained custody", async () => {
  const deps = adapters();
  const vault = vaultFor(deps);
  const record = await vault.capture(captureInput(await contextFor()));
  assert.equal(record.workspaceId, workspaceId);
  assert.equal(record.artifact.mediaType, "application/pdf");
  assert.equal(record.artifact.byteLength, pdf.length);
  assert.match(record.artifact.digest.value, /^[a-f0-9]{64}$/);
  assert.equal(record.artifact.originalFilename, "original.pdf");
  assert.equal(record.artifact.storageKey, `${workspaceId}/${record.id}`);
  assert.ok(!record.artifact.storageKey.includes(investigationId));
  assert.ok(!record.artifact.storageKey.includes(evidenceId));
  assert.equal(record.custodyEvents.length, 2);
  assert.equal(record.custodyEvents[0].previousEventHash, null);
  assert.equal(record.custodyEvents[1].previousEventHash, record.custodyEvents[0].eventHash);
  assert.equal(verifyCustodyChain(record.custodyEvents), true);
  assert.equal(deps.audit[0].action, "evidence.created");
  assert.equal(deps.objects.size, 1);
});

test("rejects forged contexts and reader write attempts before scanning or storage", async () => {
  const deps = adapters();
  const vault = vaultFor(deps);
  await assert.rejects(vault.capture(captureInput({
    actorId: "attacker", workspaceId, role: "owner",
  })), (error) => error.code === "INVALID_REQUEST_CONTEXT");
  const reader = await contextFor("reader");
  await assert.rejects(vault.capture(captureInput(reader)), (error) => error.code === "FORBIDDEN");
  assert.equal(deps.scanCalls, 0);
  assert.equal(deps.objects.size, 0);
});

test("fails closed on oversized, empty, binary-unknown and scanner non-clean artifacts", async () => {
  const deps = adapters({ scanStatus: "suspicious" });
  const vault = vaultFor(deps, "investigator", { maxBytes: 8 });
  const context = await contextFor();
  await assert.rejects(vault.capture(captureInput(context)), (error) => error.code === "ARTIFACT_TOO_LARGE");
  const roomy = vaultFor(deps);
  await assert.rejects(roomy.capture(captureInput(context, { bytes: Buffer.alloc(0) })), (error) => error.code === "INVALID_ARTIFACT");
  await assert.rejects(roomy.capture(captureInput(context, { bytes: Buffer.from([0, 255, 1, 2, 3]) })), (error) => error.code === "UNSUPPORTED_MEDIA_TYPE");
  await assert.rejects(roomy.capture(captureInput(context)), (error) => error.code === "SCAN_NOT_CLEAN");
  assert.equal(deps.objects.size, 0);
});

test("scanner outage prevents any private object write", async () => {
  const deps = adapters();
  deps.scanner.scan = async () => { throw new Error("scanner offline"); };
  const vault = vaultFor(deps);
  await assert.rejects(vault.capture(captureInput(await contextFor())), (error) => error.code === "SCANNER_UNAVAILABLE");
  assert.equal(deps.objects.size, 0);
});

test("removes a stored object when atomic metadata/audit commit fails", async () => {
  const deps = adapters();
  deps.repository.commitCapture = async () => { throw Object.assign(new Error("database transaction rolled back"), { code: "TRANSACTION_ROLLED_BACK" }); };
  const vault = vaultFor(deps);
  await assert.rejects(vault.capture(captureInput(await contextFor())), /database transaction rolled back/);
  assert.equal(deps.objects.size, 0);
});

test("retains a private object when the metadata commit outcome is ambiguous", async () => {
  const deps = adapters();
  deps.repository.commitCapture = async () => { throw new Error("connection lost during commit"); };
  const vault = vaultFor(deps);
  await assert.rejects(vault.capture(captureInput(await contextFor())),
    (error) => error.code === "CAPTURE_COMMIT_UNKNOWN");
  assert.equal(deps.objects.size, 1);
  assert.equal(deps.records.size, 0);
});

test("reports an orphaned private object if rollback cleanup also fails", async () => {
  const deps = adapters();
  deps.repository.commitCapture = async () => { throw Object.assign(new Error("database transaction rolled back"), { code: "TRANSACTION_ROLLED_BACK" }); };
  deps.storage.delete = async () => { throw new Error("storage unavailable"); };
  const vault = vaultFor(deps);
  await assert.rejects(vault.capture(captureInput(await contextFor())), (error) => error.code === "ORPHANED_PRIVATE_OBJECT");
});

test("reads verify bytes and append access custody/audit before returning them", async () => {
  const deps = adapters();
  const vault = vaultFor(deps);
  await vault.capture(captureInput(await contextFor()));
  const result = await vault.read({
    context: await contextFor(), investigationId, evidenceId, requestId: "request-read",
  });
  assert.deepEqual(result.bytes, pdf);
  assert.equal(result.record.custodyEvents.at(-1).action, "accessed");
  assert.equal(result.record.recordVersion, 2);
  assert.equal(deps.audit.at(-1).action, "evidence.accessed");
});

test("detects stored-byte tampering, records failure, and withholds bytes", async () => {
  const deps = adapters();
  const vault = vaultFor(deps);
  const record = await vault.capture(captureInput(await contextFor()));
  deps.objects.set(record.artifact.storageKey, Buffer.from("%PDF-1.7\\ntampered"));
  await assert.rejects(vault.read({
    context: await contextFor(), investigationId, evidenceId, requestId: "request-tamper",
  }), (error) => error.code === "INTEGRITY_MISMATCH");
  assert.equal(deps.audit.at(-1).action, "evidence.integrity_failed");
});

test("verification appends a custody event only when the stored digest matches", async () => {
  const deps = adapters();
  const vault = vaultFor(deps);
  await vault.capture(captureInput(await contextFor()));
  const verified = await vault.verify({
    context: await contextFor(), investigationId, evidenceId, requestId: "request-verify",
  });
  assert.equal(verified.integrity, true);
  assert.equal(verified.record.custodyEvents.at(-1).action, "integrity-verified");
  assert.equal(verifyCustodyChain(verified.record.custodyEvents), true);
});

test("rejects tampered custody history before reading private bytes", async () => {
  const deps = adapters();
  const vault = vaultFor(deps);
  const record = await vault.capture(captureInput(await contextFor()));
  const key = [workspaceId, investigationId, evidenceId].join(":");
  deps.records.set(key, {
    ...record,
    custodyEvents: record.custodyEvents.map((event, index) => index === 0
      ? { ...event, summary: "rewritten history" } : event),
  });
  await assert.rejects(vault.read({
    context: await contextFor(), investigationId, evidenceId, requestId: "request-chain",
  }), (error) => error.code === "CUSTODY_CHAIN_INVALID");
});

test("rejects cross-workspace and credential-bearing acquisition provenance", async () => {
  const deps = adapters();
  const vault = vaultFor(deps);
  await assert.rejects(vault.capture(captureInput(await contextFor(), {
    acquisition: { method: "public-web", sourceUri: "https://user:secret@example.org/item" },
  })), (error) => error.code === "INVALID_SOURCE_URI");
  await vault.capture(captureInput(await contextFor()));
  await assert.rejects(vault.read({
    context: await contextFor("investigator", "33333333-3333-4333-8333-333333333333", "44444444-4444-4444-8444-444444444444"),
    investigationId, evidenceId, requestId: "request-foreign",
  }), (error) => error.code === "RESOURCE_NOT_FOUND");
});

test("rejects invalid classification and missing provenance", async () => {
  const deps = adapters();
  const vault = vaultFor(deps);
  const context = await contextFor();
  await assert.rejects(vault.capture(captureInput(context, { classification: "top-secret" })),
    (error) => error.code === "INVALID_CLASSIFICATION");
  await assert.rejects(vault.capture(captureInput(context, { acquisition: null })),
    (error) => error.code === "INVALID_ACQUISITION");
});
