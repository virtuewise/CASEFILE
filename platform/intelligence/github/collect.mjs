import { mkdir, writeFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { collectGitHubPublicIntelligence } from "./collector.mjs";

function parseOutput(args) {
  const output = args.find((arg) => arg.startsWith("--out="))?.slice(6);
  if (!output || !output.trim()) throw new TypeError("Usage: node collect.mjs --out=<snapshot.json>");
  if (args.some((arg) => !arg.startsWith("--out="))) throw new TypeError("Only --out is supported");
  const destination = resolve(output);
  const archivePath = resolve("archive");
  const pathFromArchive = relative(archivePath, destination);
  if (pathFromArchive === "" || (!pathFromArchive.startsWith(`..${sep}`) && pathFromArchive !== ".." && !pathFromArchive.startsWith(sep))) {
    throw new Error("GitHub intelligence snapshots must never be written under archive/");
  }
  return destination;
}

export async function runGitHubCollection({ args = process.argv.slice(2), env = process.env } = {}) {
  const output = parseOutput(args);
  const repositories = (env.CASEFILE_GITHUB_REPOSITORIES ?? "")
    .split(",").map((value) => value.trim()).filter(Boolean);
  const snapshot = await collectGitHubPublicIntelligence({ repositories });
  await mkdir(dirname(output), { recursive: true, mode: 0o700 });
  await writeFile(output, `${JSON.stringify(snapshot, null, 2)}\n`, { mode: 0o600 });
  return { output, summary: snapshot.summary };
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    const result = await runGitHubCollection();
    process.stdout.write(`GitHub public intelligence snapshot written: ${JSON.stringify(result.summary)}\n`);
  } catch (error) {
    process.stderr.write(`GitHub public intelligence collection failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
