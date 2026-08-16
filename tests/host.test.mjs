import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";

const HOME = join(tmpdir(), "dsh-updater-test-" + Date.now());
const INSTALL = join(HOME, "install");
process.env.DSH_HOME = HOME;
process.env.DSH_INSTALL_DIR = INSTALL;

const mod = await import("../lib/index.js");

function write(rel, content) {
  const path = join(HOME, rel);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content, "utf8");
}
function writeInstall(rel, content) {
  const path = join(INSTALL, rel);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content, "utf8");
}

const PASS_TEST = [
  "import test from 'node:test';",
  "import assert from 'node:assert/strict';",
  "test('pass', () => assert.ok(true));",
  ""
].join("\n");

const PLUGIN_FILES = (name) => ({
  "lib/index.js": "const name = '" + name + "';\nfunction apply() {}\nexport { apply, name };\n",
  "lib/client.js": "window.__ModuleLoader__.load({ id: '" + name + "', factory: (r) => { var m = { exports: {} }; var e = m.exports; e.name = '" + name + "'; e.apply = () => {}; return e; } });\n",
  "package.json": JSON.stringify({ name, version: "0.1.0", main: "lib/index.js", exports: { ".": { default: "./lib/index.js" }, "./client": { default: "./lib/client.js" } }, dsh: { client: { platform: "web", inject: [] } } }),
  "cordis.patch.yml": "- insert:\n    - id: " + name + "\n      name: '" + name + "'\n"
});

function setupHome() {
  rmSync(HOME, { recursive: true, force: true });
  mkdirSync(HOME, { recursive: true });
  // settings.yaml
  write("settings.yaml", "agent-presets:\n  default: code-prompt-self\n");
  // 两个已部署插件
  for (const [name, files] of [
    ["dsh-prompt-self-client", PLUGIN_FILES("dsh-prompt-self-client")],
    ["dsh-prompt-dots", PLUGIN_FILES("dsh-prompt-dots")]
  ]) {
    for (const [rel, content] of Object.entries(files)) write(join("profiles", "node_modules", name, rel), content);
  }
  // 更新器自身
  for (const [rel, content] of Object.entries(PLUGIN_FILES("dsh-global-updater"))) write(join("profiles", "node_modules", "dsh-global-updater", rel), content);
  // web profile 补丁
  write("profiles/web/cordis.patch.yml", [
    "- insert:",
    "    - id: prompt-self-client",
    "      name: 'dsh-prompt-self-client'",
    "- insert:",
    "    - id: prompt-dots",
    "      name: 'dsh-prompt-dots'",
    ""
  ].join("\n"));
  write("profiles/web/package.json", JSON.stringify({ name: "dsh-profile-web", dependencies: {}, dsh: { profile: { bundles: [] } } }));
}

function setupInstall() {
  rmSync(INSTALL, { recursive: true, force: true });
  writeInstall("resources/app/package.json", JSON.stringify({ name: "dsh-desktop", version: "0.1.9" }));
  writeInstall("resources/app/node_modules/@deepseek-ai/dsh/package.json", JSON.stringify({ name: "@deepseek-ai/dsh", version: "0.1.0-rc.6" }));
  writeInstall("resources/app/node_modules/@deepseek-ai/dsh-cordis-client-runner/lib/client.js", 'key: "settings.section" ... key: "conversation.input.dock"');
  writeInstall("resources/app/node_modules/@deepseek-ai/dsh-client-modules/lib/client.js", "__ModuleLoader__");
  writeInstall("resources/app/node_modules/@deepseek-ai/dsh-host-webserver/lib/index.js", 'route.kind === "exact"');
  writeInstall("resources/app/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js", "dsh.bundle cordis.patch.yml");
}

// 内存 GitHub 假实现
function makeGithubFake(repos, calls) {
  const blobStore = new Map();
  const sha1 = (s) => createHash("sha1").update("blob " + Buffer.byteLength(s) + "\u0000" + s, "utf8").digest("hex");
  return async (url, init = {}) => {
    const u = String(url);
    calls.push(u);
    const m = u.match(/^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)(.*)$/);
    if (!m) throw new Error("unexpected github url " + u);
    const [, ownerRepo, rest] = m;
    const repo = repos[ownerRepo];
    if (!repo) return { ok: false, status: 404, json: async () => ({}) };
    if (rest.startsWith("/branches/main")) return ok({ commit: { sha: "HEAD" } });
    if (rest === "/commits/main") return ok({ sha: "HEAD" });
    if (rest === "/tarball/main") return ok(makeTarGz(repo));
    if (rest.startsWith("/git/commits/HEAD")) return ok({ tree: { sha: "TREE1" } });
    if (rest.startsWith("/git/trees/HEAD")) {
      const tree = Object.entries(repo).map(([path, content]) => ({ path, type: "blob", sha: sha1(content) }));
      return ok({ truncated: false, tree });
    }
    if (rest.startsWith("/git/blobs") && init.method === "POST") {
      const body = JSON.parse(init.body);
      const content = Buffer.from(body.content, "base64").toString("utf8");
      const sha = sha1(content);
      blobStore.set(sha, content);
      return ok({ sha });
    }
    if (rest.startsWith("/git/blobs/")) {
      const sha = rest.slice("/git/blobs/".length);
      const content = repo[Object.keys(repo).find((k) => sha1(repo[k]) === sha)] ?? blobStore.get(sha) ?? "";
      return ok({ content: Buffer.from(content, "utf8").toString("base64"), encoding: "base64" });
    }
    if (rest.startsWith("/git/trees") && init.method === "POST") return ok({ sha: "TREE2" });
    if (rest.startsWith("/git/commits") && init.method === "POST") return ok({ sha: "COMMIT2" });
    if (rest.startsWith("/git/refs/heads/main") && init.method === "PATCH") return ok({ object: { sha: "COMMIT2" } });
    throw new Error("unhandled github endpoint " + rest);
  };
}

function ok(body, status = 200) {
  const bytes = body instanceof Uint8Array ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(bytes.toString("utf8")),
    text: async () => bytes.toString("utf8"),
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  };
}

// 构造真实可解的 ustar + gzip 包（模拟 /repos/{owner}/{repo}/tarball/main）
function makeTarGz(repo) {
  const chunks = [];
  const top = "repo-main";
  for (const [path, content] of Object.entries(repo)) {
    const header = Buffer.alloc(512);
    header.write(top + "/" + path, 0, 100, "utf8");
    header.write("0000644", 100, 8, "utf8"); // mode + 末尾 \0
    header.write("0000000", 108, 8, "utf8"); // uid
    header.write("0000000", 116, 8, "utf8"); // gid
    const size = Buffer.byteLength(content, "utf8");
    header.write(size.toString(8).padStart(11, "0"), 124, 12, "utf8"); // size（八进制）
    header.write("00000000000", 136, 12, "utf8"); // mtime
    header.write("        ", 148, 8, "utf8"); // 校验和占位
    header.write("0", 156, 1, "utf8"); // typeflag: 普通文件
    header.write("ustar", 257, 6, "utf8"); // magic
    header.write("00", 263, 2, "utf8"); // version
    let sum = 0;
    for (const b of header) sum += b;
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "utf8");
    const body = Buffer.from(content, "utf8");
    chunks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  chunks.push(Buffer.alloc(1024)); // 归档结束标记
  return gzipSync(Buffer.concat(chunks));
}

test("helpers: 解析启动图谱/补丁/预设", () => {
  const html = "<script>window.__DSH_BOOT__ = {\"entries\":[{\"id\":\"x\"}]}</script>";
  assert.equal(mod.parseBootManifest(html).entries[0].id, "x");
  assert.equal(mod.parseBootManifest("nope"), undefined);
  const patch = "- insert:\n    - id: a\n      name: 'pkg-a'\n- insert:\n    - id: b\n      name: pkg-b\n";
  assert.deepEqual(mod.parsePatchInserts(patch), [{ id: "a", name: "pkg-a" }, { id: "b", name: "pkg-b" }]);
  const preset = "- id: engine\n  name: 'C:/home/profiles/node_modules/xxx/lib/index.js'\n";
  assert.deepEqual(mod.parsePresetPluginPaths(preset), [{ id: "engine", module: "C:/home/profiles/node_modules/xxx/lib/index.js" }]);
});

test("helpers: 版本/预设/API 面/漂移", async () => {
  setupHome();
  setupInstall();
  assert.deepEqual(mod.readVersions(INSTALL), { desktopVersion: "0.1.9", coreVersion: "0.1.0-rc.6" });
  const preset = await mod.checkSettingsPreset(HOME);
  assert.equal(preset.ok, true);
  const surface = mod.checkApiSurface(INSTALL);
  assert.ok(surface.every((c) => c.ok), JSON.stringify(surface));
  write("a-dir/a.txt", "same\n");
  write("a-dir/b.txt", "local-only\n");
  write("a-dir2/a.txt", "same\n");
  write("a-dir2/b.txt", "remote-only\n");
  const drift = mod.diffLocalVsRepo(join(HOME, "a-dir"), join(HOME, "a-dir2"), ["a.txt", "b.txt"]);
  assert.ok(drift.length >= 1);
});

test("流水线：自更新优先 + 全插件体检 + 漂移与同步", async () => {
  setupHome();
  setupInstall();
  // 内存仓库：自仓库 lib/index.js 比本地多一行（触发自更新）；prompt-dots 的 cordis.patch.yml 多一行（触发漂移）
  const selfRepo = { ...PLUGIN_FILES("dsh-global-updater"), "tests/host.test.mjs": PASS_TEST };
  selfRepo["lib/index.js"] += "// self-updated line\n";
  const dotsRepo = { ...PLUGIN_FILES("dsh-prompt-dots"), "tests/client.test.mjs": PASS_TEST };
  dotsRepo["cordis.patch.yml"] += "# extra line\n";
  const selfRepo2 = { ...PLUGIN_FILES("dsh-prompt-self-client"), "tests/engine.test.mjs": PASS_TEST };
  const repos = {
    "Hua1Q1nG/dsh-global-updater": selfRepo,
    "Hua1Q1nG/dsh-prompt-dots": dotsRepo,
    "Hua1Q1nG/dsh-prompt-self": selfRepo2
  };
  const calls = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("http://127.0.0.1:9999/")) {
      if (u.endsWith("/")) return ok("<script>window.__DSH_BOOT__ = {\"entries\":[{\"id\":\"dsh-prompt-self-client\",\"inject\":[]},{\"id\":\"dsh-prompt-dots\",\"inject\":[]},{\"id\":\"dsh-global-updater\",\"inject\":[]}]}</script>");
      return ok("// bundle", 200);
    }
    if (u.startsWith("https://api.github.com")) return makeGithubFake(repos, calls)(url, init);
    throw new Error("unexpected fetch " + u);
  };
  try {
    const pipeline = mod.createPipeline({
      home: HOME,
      installDir: INSTALL,
      port: 9999,
      selfDir: join(HOME, "profiles", "node_modules", "dsh-global-updater"),
      registry: mod.defaultRegistry(),
      token: undefined
    });
    const result = await pipeline.run("manual");
    assert.equal(result.error, undefined);
    // 自更新：更新器自身先执行且检测到仓库更新
    assert.equal(result.self.update.checked, true);
    assert.equal(result.self.update.applied, true, result.self.update.detail);
    assert.equal(result.restartRequired, true);
    assert.equal(result.self.ok, true, JSON.stringify(result.self.checks));
    // 环境
    assert.equal(result.env.preset.ok, true);
    assert.equal(result.env.versions.desktopVersion, "0.1.9");
    // 插件发现与体检
    assert.equal(result.plugins.length, 2, JSON.stringify(result.plugins.map((p) => p.id)));
    const selfP = result.plugins.find((p) => p.id === "dsh-prompt-self-client");
    const dotsP = result.plugins.find((p) => p.id === "dsh-prompt-dots");
    assert.equal(selfP.status, "ok", JSON.stringify(selfP.checks));
    assert.equal(dotsP.status, "warn", "drift expected: " + JSON.stringify(dotsP.drift));
    assert.deepEqual(dotsP.drift, ["cordis.patch.yml"]);
    assert.equal(selfP.tests.ok, true, selfP.tests.detail);
    assert.equal(dotsP.tests.ok, true, dotsP.tests.detail);
    // 待同步
    assert.equal(result.pendingSync.length, 1);
    assert.equal(result.pendingSync[0].id, "dsh-prompt-dots");
    // 同步（假 token）
    const syncResults = await pipeline.syncPending("fake-token");
    assert.equal(syncResults[0].ok, true, syncResults[0].detail);
    assert.equal(pipeline.getState().pendingSync.length, 0);
    // 同步后漂移消失（repo 已更新为本地内容）
    dotsRepo["cordis.patch.yml"] = PLUGIN_FILES("dsh-prompt-dots")["cordis.patch.yml"];
    // 回归：连续第二次运行必须真正执行（闭包 running 复位）
    const again = await pipeline.run("manual");
    assert.equal(again.error, undefined);
    assert.ok(again.ranAt >= result.ranAt, "second run must execute (closure reset)");
    assert.equal(again.plugins.length, 2);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("自动发现：登记表外的新插件也能被纳入", async () => {
  setupHome();
  // 新装插件（无登记表条目）
  for (const [rel, content] of Object.entries(PLUGIN_FILES("dsh-future-plugin"))) write(join("profiles", "node_modules", "dsh-future-plugin", rel), content);
  const registry = mod.defaultRegistry();
  const found = await mod.discoverPlugins(registry, HOME);
  const future = found.find((p) => p.id === "dsh-future-plugin");
  assert.ok(future, "future plugin discovered");
  assert.equal(future.discovered, true);
  assert.equal(future.repo, undefined, "unregistered plugin has no repo");
  assert.equal(found.length, 3, "registry(2) + future(1)");
});

test.after(() => {
  rmSync(HOME, { recursive: true, force: true });
});
