import { Pool } from "pg";
import { createEditorialPublicationWorker, createGitHubPagesPublisher } from "./editorial-publication-worker.mjs";

function required(name) {
  const value = process.env[name];
  if (typeof value !== "string" || !value.trim()) throw new Error("Missing required publication worker setting: " + name);
  return value.trim();
}

const pool = new Pool({
  connectionString: required("DATABASE_URL"),
  max: 2,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  statement_timeout: 10000,
  application_name: "casefile-editorial-publication-worker",
  ...(process.env.PGSSL === "require" ? { ssl: { rejectUnauthorized: true } } : {}),
});
const publisher = createGitHubPagesPublisher({
  token: required("CASEFILE_PUBLICATION_GITHUB_TOKEN"),
  repository: required("CASEFILE_PUBLICATION_REPOSITORY"),
  branch: process.env.CASEFILE_PUBLICATION_BRANCH?.trim() || "main",
});
const worker = createEditorialPublicationWorker({
  pool,
  publisher,
  actorId: required("CASEFILE_PUBLICATION_WORKER_ACTOR_ID"),
  maxAttempts: 8,
});

let stopping = false;
process.once("SIGINT", () => { stopping = true; });
process.once("SIGTERM", () => { stopping = true; });

try {
  while (!stopping) {
    const result = await worker.runOnce();
    if (!result.processed) await new Promise((resolve) => setTimeout(resolve, 5000));
    else if (result.status === "failed") {
      process.stderr.write("CASEFILE publication delivery failed for outbox " + result.outboxId + ": " + result.error + "\n");
      await new Promise((resolve) => setTimeout(resolve, 15000));
    }
  }
} finally {
  await pool.end();
}
