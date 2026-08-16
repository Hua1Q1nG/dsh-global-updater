import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile, rm, lstat, unlink, rename } from "node:fs/promises";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";

const PLUGIN = "dsh-global-updater";
const name = "global-updater";
export { name };

const DEFAULT_UPDATER_REPO = "Hua1Q1nG/dsh-global-updater";
const API = "https://api.github.com";

export function dshHome() {
  return process.env.DSH_HOME ?? join(homedir(), ".dsh");
}
export function dataDir() { return join(dshHome(), "global-updater"); }
export function statePath() { return join(dataDir(), "state.json"); }
export function registryPath() { return join(dataDir(), "registry.json"); }
export function reposDir() { return join(dshHome(), "profiles", "global-updater-repos"); }

export function findInstallDir() {
  if (process.env.DSH_INSTALL_DIR) return process.env.DSH_INSTALL_DIR;
  let dir = dirname(process.execPath);
  for (let i = 0; i < 10; i++) {
    if (existsSync(join(dir, "resources", "app", "package.json"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

export function normalizeEol(text) {
  return String(text ?? "").replace(/\r\n/g, "\n").trimEnd();
}
export function readJsonSafe(path) {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return undefined; }
}
export function readTextSyncSafe(path) {
  try { return readFileSync(path, "utf8"); } catch { return undefined; }
}
export async function readTextSafe(path) {
  try { return await readFile(path, "utf8"); } catch { return undefined; }
}

export function parseBootManifest(html) {
  if (typeof html !== "string") return undefined;
  const i = html.indexOf("__DSH_BOOT__ = ");
  if (i < 0) return undefined;
  const j = html.indexOf("</script>", i);
  if (j < 0) return undefined;
  try { return JSON.parse(html.slice(i + "__DSH_BOOT__ = ".length, j).trim()); } catch { return undefined; }
}

export function parsePatchInserts(text) {
  const out = [];
  const re = /-\s+id:\s*(\S+)\s*\n\s+name:\s*['"]?([^'"\s]+)['"]?/g;
  let m;
  while ((m = re.exec(text ?? "")) !== null) out.push({ id: m[1], name: m[2] });
  return out;
}
export function parsePresetPluginPaths(text) {
  const out = [];
  const re = /-\s+id:\s*(\S+)\s*\n\s+name:\s*['"]([^'"]+\.(?:js|mjs|cjs))['"]/g;
  let m;
  while ((m = re.exec(text ?? "")) !== null) out.push({ id: m[1], module: m[2] });
  return out;
}

export function defaultRegistry() {
  return {
    schema: 1,
    updater: { repo: DEFAULT_UPDATER_REPO },
    plugins: [
      { id: "dsh-prompt-self-client", dir: "profiles/node_modules/dsh-prompt-self-client", guide: "prompt-self/UPDATE-GUIDE.md", repo: "Hua1Q1nG/dsh-prompt-self", tests: "tests/engine.test.mjs" },
      { id: "dsh-prompt-dots", dir: "profiles/node_modules/dsh-prompt-dots", guide: "prompt-dots/UPDATE-GUIDE.md", repo: "Hua1Q1nG/dsh-prompt-dots", tests: "tests/client.test.mjs" }
    ]
  };
}
export async function loadRegistry() {
  const parsed = readJsonSafe(registryPath());
  if (parsed && parsed.schema === 1 && Array.isArray(parsed.plugins)) return parsed;
  const fresh = defaultRegistry();
  try { await mkdir(dataDir(), { recursive: true }); await writeFile(registryPath(), JSON.stringify(fresh, null, 2) + "\n", "utf8"); } catch {}
  return fresh;
}

export async function discoverPlugins(registry, home) {
  const merged = new Map();
  for (const row of registry.plugins ?? []) {
    if (row && row.id) merged.set(row.id, { ...row, discovered: false, checks: [], drift: [] });
  }
  const modulesDir = join(home, "profiles", "node_modules");
  try {
    const entries = await readdir(modulesDir);
    for (const entry of entries) {
      if (entry.startsWith("@") || entry.startsWith(".pnpm") || entry === PLUGIN) continue;
      const full = join(modulesDir, entry);
      let isLink = false;
      try { isLink = (await lstat(full)).isSymbolicLink(); } catch { continue; }
      if (isLink) continue;
      const pkg = readJsonSafe(join(full, "package.json"));
      if (!pkg || !pkg.name) continue;
      const dsh = pkg.dsh;
      if (!dsh || (!dsh.client && !dsh.bundle)) continue;
      if (!merged.has(pkg.name)) merged.set(pkg.name, { id: pkg.name, dir: join("profiles", "node_modules", entry), discovered: true, checks: [], drift: [] });
      else merged.get(pkg.name).discovered = true;
    }
  } catch {}
  try {
    const patch = await readTextSafe(join(home, "profiles", "web", "cordis.patch.yml"));
    for (const ins of parsePatchInserts(patch)) {
      if (ins.name === PLUGIN) continue;
      if (!merged.has(ins.name)) merged.set(ins.name, { id: ins.name, dir: "profiles/node_modules/" + ins.name, discovered: true, checks: [], drift: [] });
      else merged.get(ins.name).discovered = true;
    }
  } catch {}
  return [...merged.values()];
}

export function checkApiSurface(installDir) {
  const checks = [];
  const probe = (label, relFile, needles) => {
    const path = join(installDir ?? "", relFile);
    const text = readTextSyncSafe(path);
    if (text === undefined) { checks.push({ name: label, ok: false, detail: "file missing: " + relFile }); return; }
    const missing = needles.filter((n) => !text.includes(n));
    checks.push({ name: label, ok: missing.length === 0, detail: missing.length === 0 ? "ok" : "missing: " + missing.join(", ") });
  };
  probe("slots inventory", "resources/app/node_modules/@deepseek-ai/dsh-cordis-client-runner/lib/client.js", ['key: "settings.section"', 'key: "conversation.input.dock"']);
  probe("module loader", "resources/app/node_modules/@deepseek-ai/dsh-client-modules/lib/client.js", ["__ModuleLoader__"]);
  probe("webServer exact route", "resources/app/node_modules/@deepseek-ai/dsh-host-webserver/lib/index.js", ['route.kind === "exact"']);
  probe("profile bundle layer", "resources/app/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js", ["dsh.bundle", "cordis.patch.yml"]);
  return checks;
}

export function readVersions(installDir) {
  const desktopPkg = installDir ? readJsonSafe(join(installDir, "resources", "app", "package.json")) : undefined;
  const corePkg = installDir ? readJsonSafe(join(installDir, "resources", "app", "node_modules", "@deepseek-ai", "dsh", "package.json")) : undefined;
  return { desktopVersion: desktopPkg ? desktopPkg.version : null, coreVersion: corePkg ? corePkg.version : null };
}

export async function loadState() {
  return (await readJsonSafe(statePath())) ?? { schema: 1 };
}

export async function saveState(state) {
  await mkdir(dataDir(), { recursive: true });
  const json = JSON.stringify(state, null, 2);
  const tmp = statePath() + ".tmp";
  await writeFile(tmp, json, "utf8");
  await rename(tmp, statePath()).catch(() => {});
}

export async function githubJson(urlPath, token, opts = {}) {
  const headers = {
    "user-agent": PLUGIN,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28"
  };
  if (token) headers.authorization = "Bearer " + token;
  const init = { headers };
  if (opts.method) init.method = opts.method;
  if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(API + urlPath, init);
  if (!res.ok) {
    const err = new Error("github " + res.status + " " + urlPath);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export async function downloadRepo(ownerRepo, destDir, token) {
  const repoUrl = "/repos/" + ownerRepo;
  const headers = {
    "user-agent": PLUGIN,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28"
  };
  if (token) headers.authorization = "Bearer " + token;
  // tarball 路线：每仓库 2 次 API 调用。旧 per-blob 路线每仓库 10~30 次调用，
  // 一轮 5 个仓库会把匿名配额（60/小时）烧光 → 之后每次点按钮全部 403。
  let head = "main";
  try {
    const commit = await githubJson(repoUrl + "/commits/main", token);
    if (commit && commit.sha) head = commit.sha;
  } catch {}
  const res = await fetch(API + repoUrl + "/tarball/main", { headers });
  if (!res.ok) {
    const err = new Error("github " + res.status + " " + repoUrl + "/tarball/main");
    err.status = res.status;
    throw err;
  }
  const tgz = destDir + ".tgz";
  await rm(destDir, { recursive: true, force: true });
  await mkdir(destDir, { recursive: true });
  await writeFile(tgz, Buffer.from(await res.arrayBuffer()));
  let extracted = false;
  try {
    const r = spawnSync("tar", ["-xzf", tgz, "-C", destDir, "--strip-components", "1"], { timeout: 120000, encoding: "utf8", windowsHide: true });
    if (!r.error && r.status === 0) extracted = true;
  } catch {}
  await rm(tgz, { force: true }).catch(() => {});
  if (!extracted) {
    // 回退：tar 不可用时退回 Git Data per-blob（仅兜底，仍会消耗较多配额）
    await rm(destDir, { recursive: true, force: true });
    await mkdir(destDir, { recursive: true });
    const branch = await githubJson(repoUrl + "/branches/main", token);
    head = branch.commit.sha;
    const tree = await githubJson(repoUrl + "/git/trees/" + head + "?recursive=1", token);
    const files = [];
    for (const item of tree.tree ?? []) {
      if (item.type !== "blob" || item.path.includes("node_modules") || item.path.startsWith(".git")) continue;
      const target = join(destDir, item.path);
      await mkdir(dirname(target), { recursive: true });
      const blob = await githubJson(repoUrl + "/git/blobs/" + item.sha, token);
      const bytes = Buffer.from(String(blob.content ?? "").replace(/\s/g, ""), "base64");
      await writeFile(target, bytes);
      files.push(item.path);
    }
    return { head, files };
  }
  const files = [];
  const walk = async (dir, rel) => {
    let entries = [];
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "pax_global_header") continue;
      const p = join(dir, entry.name);
      const r = rel ? rel + "/" + entry.name : entry.name;
      if (entry.isDirectory()) await walk(p, r);
      else if (entry.isFile()) files.push(r.replace(/\\/g, "/"));
    }
  };
  await walk(destDir, "");
  return { head, files };
}

export function diffLocalVsRepo(localDir, repoDir, relFiles) {
  const drift = [];
  for (const rel of relFiles) {
    const a = readTextSyncSafe(join(localDir, rel));
    const b = readTextSyncSafe(join(repoDir, rel));
    if (a === undefined && b === undefined) continue;
    if (a === undefined || b === undefined || normalizeEol(a) !== normalizeEol(b)) drift.push(rel);
  }
  return drift;
}

export function runTests(repoDir, testRel) {
  const testPath = join(repoDir, testRel);
  if (!existsSync(testPath)) return { ran: false, ok: false, detail: "test file missing: " + testRel };
  const result = spawnSync(process.execPath, ["--test", testRel], { cwd: repoDir, timeout: 180000, encoding: "utf8" });
  const text = (result.stdout ?? "") + (result.stderr ?? "");
  const lines = text.trim().split(/\r?\n/).filter((l) => /pass|fail|error|tests/i.test(l)).slice(-6);
  return { ran: true, ok: result.status === 0, detail: lines.join(" | ") || ("exit " + result.status) };
}

export async function checkSettingsPreset(home) {
  const text = await readTextSafe(join(home, "settings.yaml"));
  if (text === undefined) return { ok: false, detail: "settings.yaml missing" };
  const m = /agent-presets:\s*\n\s*default:\s*(\S+)/.exec(text);
  if (!m) return { ok: false, detail: "agent-presets.default not found" };
  const value = m[1].trim();
  const ok = value === "code-prompt-self";
  return { ok, detail: ok ? "default=" + value : "default reset to " + value + " (expect code-prompt-self)" };
}


// ── 流水线（自更新优先 → 环境 → 全插件体检 → 漂移/GitHub 同步）────────────

const OWN_FILES = ["lib/index.js", "lib/client.js", "package.json", "cordis.patch.yml"];

function jsonResponse(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function createPipeline(deps) {
  let running = false;
  let state = { schema: 1, loading: true };

  async function selfStep(result) {
    const checks = [];
    for (const rel of OWN_FILES) {
      const path = join(deps.selfDir, rel);
      const exists = existsSync(path);
      let syntax = true;
      let syntaxDetail = "";
      if (exists && rel.endsWith(".js")) {
        const r = spawnSync(process.execPath, ["--check", path], { timeout: 30000, encoding: "utf8" });
        syntax = r.status === 0;
        if (!syntax) syntaxDetail = String(r.stderr ?? "").split(/\r?\n/)[0] ?? "syntax error";
      }
      checks.push({ name: rel, ok: exists && syntax, detail: exists ? (syntax ? "ok" : syntaxDetail) : "missing" });
    }
    for (const c of checkApiSurface(deps.installDir)) checks.push(c);
    const update = { checked: false, drift: [], applied: false, detail: "" };
    try {
      const repo = deps.registry?.updater?.repo ?? DEFAULT_UPDATER_REPO;
      const dest = join(reposDir(), "self");
      const { head } = await downloadRepo(repo, dest, deps.token);
      update.checked = true;
      update.drift = diffLocalVsRepo(deps.selfDir, dest, OWN_FILES);
      if (update.drift.length > 0) {
        for (const rel of update.drift) {
          const src = join(dest, rel);
          const dst = join(deps.selfDir, rel);
          await mkdir(dirname(dst), { recursive: true });
          await writeFile(dst, await readFile(src));
        }
        update.applied = true;
        update.detail = "self-updated: " + update.drift.join(", ") + " (restart to apply)";
      } else {
        update.detail = "up to date (" + head.slice(0, 7) + ")";
      }
      const t = runTests(dest, "tests/host.test.mjs");
      checks.push({ name: "self tests", ok: t.ok, detail: t.detail });
    } catch (error) {
      update.checked = true;
      update.detail = "repo check failed: " + (error instanceof Error ? error.message : String(error));
      checks.push({ name: "self repo", ok: false, detail: update.detail });
    }
    result.self = { ok: checks.every((c) => c.ok), checks, update };
  }

  async function envStep(result) {
    const versions = readVersions(deps.installDir);
    const preset = await checkSettingsPreset(deps.home);
    result.env = { versions, preset };
  }

  async function pluginStep(plugin) {
    const checks = [];
    const pkgDir = join(deps.home, plugin.dir ?? "");
    const pkg = readJsonSafe(join(pkgDir, "package.json"));
    checks.push({ name: "package.json", ok: !!pkg, detail: pkg ? pkg.name + " v" + (pkg.version ?? "?") : "missing" });
    const dsh = pkg?.dsh;
    if (!dsh) checks.push({ name: "dsh metadata", ok: false, detail: "package.json 缺 dsh 字段" });
    else checks.push({ name: "dsh metadata", ok: true, detail: (dsh.client ? "client(web) " : "") + (dsh.bundle ? "bundle " : "") });
    const mainRel = typeof pkg?.main === "string" ? pkg.main : undefined;
    if (mainRel) {
      const exists = existsSync(join(pkgDir, mainRel));
      checks.push({ name: "main entry " + mainRel, ok: exists, detail: exists ? "ok" : "missing" });
      if (exists) {
        const r = spawnSync(process.execPath, ["--check", join(pkgDir, mainRel)], { timeout: 30000, encoding: "utf8" });
        checks.push({ name: "syntax " + mainRel, ok: r.status === 0, detail: r.status === 0 ? "ok" : String(r.stderr ?? "").split(/\r?\n/)[0] });
      }
    }
    const clientRel = pkg?.exports?.["./client"]?.default;
    if (clientRel) {
      const exists = existsSync(join(pkgDir, clientRel));
      checks.push({ name: "client entry " + clientRel, ok: exists, detail: exists ? "ok" : "missing" });
      if (exists) {
        const r = spawnSync(process.execPath, ["--check", join(pkgDir, clientRel)], { timeout: 30000, encoding: "utf8" });
        checks.push({ name: "syntax " + clientRel, ok: r.status === 0, detail: r.status === 0 ? "ok" : String(r.stderr ?? "").split(/\r?\n/)[0] });
      }
    }
    let wired = false;
    let wireDetail = "not found";
    const patchText = readTextSyncSafe(join(deps.home, "profiles", "web", "cordis.patch.yml")) ?? "";
    if (patchText.includes("'" + plugin.id + "'") || patchText.includes('"' + plugin.id + '"')) { wired = true; wireDetail = "cordis.patch.yml insert"; }
    if (!wired) {
      const webPkg = readJsonSafe(join(deps.home, "profiles", "web", "package.json"));
      const bundles = webPkg?.dsh?.profile?.bundles ?? [];
      if (bundles.includes(plugin.id)) { wired = true; wireDetail = "profile bundles"; }
    }
    checks.push({ name: "wiring", ok: wired, detail: wireDetail });
    try {
      const html = await (await fetch("http://127.0.0.1:" + deps.port + "/")).text();
      const manifest = parseBootManifest(html);
      const entry = (manifest?.entries ?? []).find((e) => e.id === plugin.id);
      if (entry) checks.push({ name: "boot manifest", ok: true, detail: "inject=" + (entry.inject ?? []).length + " items" });
      else checks.push({ name: "boot manifest", ok: false, detail: "no entry (id=" + plugin.id + ")" });
      if (pkg?.dsh?.client) {
        const res = await fetch("http://127.0.0.1:" + deps.port + "/plugins/" + plugin.id + "/client.js");
        checks.push({ name: "client bundle", ok: res.ok, detail: res.ok ? "HTTP " + res.status : "HTTP " + res.status });
      }
    } catch (error) {
      checks.push({ name: "runtime probe", ok: false, detail: error instanceof Error ? error.message : String(error) });
    }
    let testsResult = { ran: false, ok: false, detail: "no repo/tests in registry" };
    let drift = [];
    if (plugin.repo) {
      const dest = join(reposDir(), plugin.id);
      try {
        await downloadRepo(plugin.repo, dest, deps.token);
        if (plugin.tests) testsResult = runTests(dest, plugin.tests);
        drift = diffLocalVsRepo(pkgDir, dest, OWN_FILES);
      } catch (error) {
        checks.push({ name: "repo download", ok: false, detail: error instanceof Error ? error.message : String(error) });
      }
    }
    plugin.checks = checks;
    plugin.tests = testsResult;
    plugin.drift = drift;
    const failed = checks.filter((c) => c.ok === false).length;
    plugin.status = failed === 0 && drift.length === 0 ? "ok" : failed > 0 ? "fail" : "warn";
  }

  async function run(trigger) {
    if (running) return state;
    running = true;
    const result = { schema: 1, running: true, trigger, startedAt: Date.now(), ranAt: null, self: null, env: null, plugins: [], pendingSync: [], restartRequired: false };
    state = result;
    try {
      await saveState(result);
      try {
        deps.registry = await loadRegistry();
      await selfStep(result);
      if (result.self?.update?.applied) result.restartRequired = true;
      await envStep(result);
      const plugins = await discoverPlugins(deps.registry, deps.home);
      for (const plugin of plugins) {
        try { await pluginStep(plugin); } catch (error) { plugin.status = "fail"; (plugin.checks ??= []).push({ name: "error", ok: false, detail: error instanceof Error ? error.message : String(error) }); }
        result.plugins.push(plugin);
        await saveState(result);
      }
      result.pendingSync = result.plugins
        .filter((p) => (p.drift ?? []).length > 0 && p.repo)
        .map((p) => ({ id: p.id, repo: p.repo, files: p.drift }));
      const versions = readVersions(deps.installDir);
      result.desktopVersion = versions.desktopVersion;
      result.coreVersion = versions.coreVersion;
      result.lastSeenDesktopVersion = versions.desktopVersion;
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
      }
    } finally {
      result.running = false;
      result.ranAt = Date.now();
      state = result;
      running = false;
      try {
        await saveState(result);
      } catch {}
    }
    return result;
  }

  async function syncRepoWithApi(ownerRepo, token, files) {
    const branch = await githubJson("/repos/" + ownerRepo + "/branches/main", token);
    const head = branch.commit.sha;
    const commitInfo = await githubJson("/repos/" + ownerRepo + "/git/commits/" + head, token);
    const baseTree = commitInfo.tree.sha;
    const tree = [];
    for (const f of files) {
      const content = readFileSync(f.local, "utf8");
      const b64 = Buffer.from(content, "utf8").toString("base64");
      const blob = await githubJson("/repos/" + ownerRepo + "/git/blobs", token, { method: "POST", body: { content: b64, encoding: "base64" } });
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const newTree = await githubJson("/repos/" + ownerRepo + "/git/trees", token, { method: "POST", body: { base_tree: baseTree, tree } });
    const commit = await githubJson("/repos/" + ownerRepo + "/git/commits", token, { method: "POST", body: { message: "chore(global-updater): sync " + files.map((f) => f.path).join(", "), tree: newTree.sha, parents: [head] } });
    await githubJson("/repos/" + ownerRepo + "/git/refs/heads/main", token, { method: "PATCH", body: { sha: commit.sha, force: false } });
    return commit.sha;
  }

  async function syncPending(token) {
    const results = [];
    const pending = (state.pendingSync ?? []).slice();
    for (const item of pending) {
      const plugin = (state.plugins ?? []).find((p) => p.id === item.id);
      const pkgDir = join(deps.home, plugin?.dir ?? "");
      const files = (item.files ?? []).map((rel) => ({ path: rel, local: join(pkgDir, rel) }));
      try {
        const sha = await syncRepoWithApi(item.repo, token, files);
        results.push({ id: item.id, ok: true, detail: "commit " + sha.slice(0, 7) });
      } catch (error) {
        results.push({ id: item.id, ok: false, detail: error instanceof Error ? error.message : String(error) });
      }
    }
    state.syncResults = results;
    state.pendingSync = pending.filter((p) => results.find((r) => r.id === p.id)?.ok !== true);
    await saveState(state);
    return results;
  }

  return {
    run,
    syncPending,
    getState: () => state,
    setState: (next) => { state = next; }
  };
}

// ── 插件主体 ──────────────────────────────────────────────────────────────

function apply(ctx) {
  const home = dshHome();
  const installDir = findInstallDir();
  const selfDir = join(home, "profiles", "node_modules", PLUGIN);
  const deps = { home, installDir, port: 0, selfDir, registry: undefined, token: undefined };
  const pipeline = createPipeline(deps);
  let booted = false;

  ctx.inject(["webServer"], (sctx) => {
    const server = sctx.get("webServer");
    deps.port = server.port;
    sctx.effect(() => server.register({ kind: "exact", path: "/global-updater/state", handler: (req, res) => {
      if (req.method !== "GET") return jsonResponse(res, 405, { ok: false, error: "method not allowed" });
      jsonResponse(res, 200, { ok: true, ...pipeline.getState() });
    } }), "global-updater: state route");
    sctx.effect(() => server.register({ kind: "exact", path: "/global-updater/run", handler: async (req, res) => {
      if (req.method !== "POST") return jsonResponse(res, 405, { ok: false, error: "method not allowed" });
      try {
        const raw = await readRequestBody(req);
        const body = raw.length === 0 ? {} : JSON.parse(raw);
        if (typeof body.token === "string" && body.token.length > 0) deps.token = body.token;
      } catch {}
      jsonResponse(res, 200, { ok: true, started: true });
      pipeline.run("manual").finally(() => { deps.token = undefined; }).catch(() => {});
    } }), "global-updater: run route");
    sctx.effect(() => server.register({ kind: "exact", path: "/global-updater/sync", handler: async (req, res) => {
      if (req.method !== "POST") return jsonResponse(res, 405, { ok: false, error: "method not allowed" });
      try {
        const raw = await readRequestBody(req);
        const body = raw.length === 0 ? {} : JSON.parse(raw);
        if (typeof body.token !== "string" || body.token.length === 0) return jsonResponse(res, 400, { ok: false, error: "token required" });
        const results = await pipeline.syncPending(body.token);
        jsonResponse(res, 200, { ok: results.every((r) => r.ok), results });
      } catch (error) {
        jsonResponse(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    } }), "global-updater: sync route");
  });

  (async () => {
    try {
      const saved = await loadState();
      if (!pipeline.getState().loading) return;
      pipeline.setState(saved ?? { schema: 1 });
      if (booted) return;
      booted = true;
      const versions = readVersions(installDir);
      const prev = saved?.lastSeenDesktopVersion;
      if (prev !== undefined && prev !== null && versions.desktopVersion && prev !== versions.desktopVersion) {
        ctx.logger?.info(PLUGIN + ": desktop version changed " + prev + " -> " + versions.desktopVersion + ", auto-running update pipeline");
        pipeline.run("auto").catch(() => {});
      } else if (prev === undefined || prev === null) {
        const next = { ...(pipeline.getState()), lastSeenDesktopVersion: versions.desktopVersion, desktopVersion: versions.desktopVersion, coreVersion: versions.coreVersion };
        pipeline.setState(next);
        saveState(next).catch(() => {});
      }
    } catch (error) {
      ctx.logger?.warn(PLUGIN + ": boot check failed: " + (error instanceof Error ? error.message : String(error)));
    }
  })();
}

export { apply };
