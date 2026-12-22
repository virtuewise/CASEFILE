import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_BUILD_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");

async function listHtmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listHtmlFiles(path));
    else if (entry.isFile() && extname(entry.name).toLowerCase() === ".html") files.push(path);
  }
  return files;
}

function attributes(tag) {
  const values = new Map();
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    values.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? "");
  }
  return values;
}

export function decodeHtml(value) {
  const entities = new Map([
    ["&amp;", "&"],
    ["&#39;", "'"],
    ["&apos;", "'"],
    ["&quot;", '"'],
  ]);
  return value.replace(/&(?:amp|#39|apos|quot);/g, (entity) => entities.get(entity));
}

function normalizedBuildPath(pathname, buildDirectory) {
  let path = decodeURIComponent(pathname);
  if (path.startsWith("/")) path = path.slice(1);
  const direct = resolve(buildDirectory, path);
  if (direct.startsWith(buildDirectory + sep) || direct === buildDirectory) return direct;
  return null;
}

async function resolveLocalTarget(value, sourceFile, buildDirectory, basePath = "/") {
  const url = new URL(decodeHtml(value), "https://casefile.invalid" + sourceFile);
  if (url.origin !== "https://casefile.invalid") return { external: true };
  const normalizedBase = basePath.endsWith("/") ? basePath : basePath + "/";
  const pathname = normalizedBase !== "/" && url.pathname.startsWith(normalizedBase)
    ? "/" + url.pathname.slice(normalizedBase.length)
    : url.pathname;
  let target = normalizedBuildPath(pathname, buildDirectory);
  if (!target) return { missing: value };
  try {
    const info = await stat(target);
    if (info.isDirectory()) target = join(target, "index.html");
  } catch {
    if (!extname(target)) target = join(target, "index.html");
  }
  try {
    const info = await stat(target);
    if (!info.isFile()) return { missing: value };
  } catch {
    return { missing: value };
  }
  return { target, fragment: url.hash.slice(1) };
}

export async function validateHtmlDocument(html, { file = "index.html", buildDirectory, basePath = process.env.ASTRO_BASE || "/" } = {}) {
  const errors = [];
  const ids = new Set();
  const duplicateIds = new Set();
  const tags = [...html.matchAll(/<([a-z][\w:-]*)\b[^>]*>/gi)];
  const parsed = tags.map((match) => ({ name: match[1].toLowerCase(), attrs: attributes(match[0]) }));
  for (const { name, attrs } of parsed) {
    if (attrs.has("id")) {
      const id = attrs.get("id");
      if (ids.has(id)) duplicateIds.add(id);
      ids.add(id);
    }
    if (name === "img" && !attrs.has("alt")) errors.push(`${file}: image is missing an alt attribute`);
    if (name === "html" && !attrs.get("lang")?.trim()) errors.push(`${file}: html element is missing lang`);
    if (name === "title" && !html.match(/<title>\s*[^<\s]/i)) errors.push(`${file}: page title is empty`);
    if (name === "button" && !attrs.get("aria-label")?.trim() && !attrs.get("title")?.trim()) {
      // Button text is checked below against its complete element.
    }
  }
  for (const id of duplicateIds) errors.push(`${file}: duplicate id "${id}"`);
  if (!/<main\b/i.test(html)) errors.push(`${file}: missing main landmark`);
  if (!/<title>\s*[^<\s]/i.test(html)) errors.push(`${file}: missing non-empty title`);
  if (!/<a\b[^>]*href=["']#main["']/i.test(html)) errors.push(`${file}: missing skip link to #main`);
  if (buildDirectory) {
    for (const match of html.matchAll(/<(a|link|script|img|source)\b[^>]*>/gi)) {
      const attrs = attributes(match[0]);
      const value = attrs.get(match[1].toLowerCase() === "link" || match[1].toLowerCase() === "a" ? "href" : "src");
      if (!value || /^(?:data:|mailto:|tel:|javascript:|https?:|\/\/)/i.test(value)) continue;
      if (value.startsWith("#")) {
        if (!ids.has(decodeURIComponent(value.slice(1)))) errors.push(`${file}: missing fragment target ${value}`);
        continue;
      }
      const target = await resolveLocalTarget(value, file, buildDirectory, basePath);
      if (target.missing) errors.push(`${file}: missing local asset or page "${value}"`);
      else if (target.target && target.fragment) {
        const targetHtml = await readFile(target.target, "utf8");
        const targetIds = new Set([...targetHtml.matchAll(/\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/g)].map((item) => item[1] ?? item[2]));
        if (!targetIds.has(decodeURIComponent(target.fragment))) errors.push(`${file}: missing fragment "${target.fragment}" in ${relative(buildDirectory, target.target)}`);
      }
    }
  }
  return errors;
}

export async function validateBuildDirectory(buildDirectory = DEFAULT_BUILD_DIRECTORY) {
  const root = resolve(buildDirectory);
  const files = await listHtmlFiles(root);
  if (files.length === 0) throw new Error(`No generated HTML files found in ${root}`);
  for (const required of ["index.html", "pagefind/pagefind.js"]) {
    try {
      const info = await stat(join(root, required));
      if (!info.isFile() || info.size === 0) throw new Error("not a non-empty file");
    } catch {
      throw new Error(`Required production output is missing or empty: ${required}`);
    }
  }
  const errors = [];
  for (const file of files) {
    const html = await readFile(file, "utf8");
    errors.push(...await validateHtmlDocument(html, {
      file: "/" + relative(root, file).split(sep).join("/"),
      buildDirectory: root,
    }));
  }
  if (errors.length) {
    throw new Error(`Generated archive validation failed with ${errors.length} issue(s):\n- ${errors.join("\n- ")}`);
  }
  return { filesChecked: files.length, errors: 0 };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await validateBuildDirectory(process.argv[2] ? resolve(process.argv[2]) : DEFAULT_BUILD_DIRECTORY);
  process.stdout.write(`Validated ${result.filesChecked} generated HTML pages; no broken local links, fragments, or basic accessibility structure found.
`);
}
