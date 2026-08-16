window.__ModuleLoader__.load({
	id: "dsh-global-updater",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		var react = require("react");
		var primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		var createElement = react.createElement;
		var Fragment = react.Fragment;
		var useState = react.useState;
		var useEffect = react.useEffect;
		var useCallback = react.useCallback;
		var Button = primitives.Button;

		const name = "global-updater";
		const inject = ["slots", "locale"];
		const NS = "global-updater";

		const zh = {
			nav: "全局插件更新",
			title: "全局插件更新",
			description: "一键体检本机部署的所有插件：自动发现（含未来新装插件）、逐项检查、运行测试并比对 GitHub。检测到 DSH 桌面更新时会先自更新本工具再适配其余插件。",
			run: "更新全局插件",
			running: "检测运行中…",
			lastRun: "上次运行",
			desktop: "桌面版本",
			core: "核心依赖",
			autoNote: "自动检测已启用：DSH 桌面版更新后启动时会自动执行一次",
			selfTitle: "0 · 更新器自身（先自检自更新）",
			selfUpToDate: "已是最新",
			selfUpdated: "已自更新，重启应用后生效",
			envTitle: "1 · 环境检查",
			pluginsTitle: "2 · 全部插件",
			statusOk: "通过",
			statusWarn: "有漂移",
			statusFail: "异常",
			tests: "测试",
			drift: "本地与 GitHub 不一致",
			driftFiles: "待同步文件",
			syncTitle: "3 · GitHub 同步",
			syncHint: "有插件与 GitHub 仓库不一致。粘贴一次性 token（repo 权限，用后请撤销）后点击同步：",
			sync: "同步 GitHub",
			syncing: "同步中…",
			syncDone: "同步完成",
			syncFailed: "同步失败",
			tokenPlaceholder: "ghp_…",
			restart: "重启应用后生效",
			none: "当前没有需要同步的项目",
			loading: "加载中…",
			loadFailed: "加载失败：",
			unknownPlugin: "未登记仓库（已自动发现）",
			triggerAuto: "（自动：检测到桌面版本变化）",
			triggerManual: "（手动）"
		};
		const en = {
			nav: "Global Plugins Update",
			title: "Global Plugins Update",
			description: "One-click health check for every plugin deployed on this machine: auto-discovery (including future plugins), per-plugin checks, tests and GitHub drift comparison. On DSH desktop updates this updater refreshes itself first, then adapts the rest.",
			run: "Update All Plugins",
			running: "Running…",
			lastRun: "Last run",
			desktop: "Desktop",
			core: "Core",
			autoNote: "Auto-detect enabled: runs once after a DSH desktop update",
			selfTitle: "0 · Updater itself (self-check first)",
			selfUpToDate: "Up to date",
			selfUpdated: "Self-updated, restart to apply",
			envTitle: "1 · Environment",
			pluginsTitle: "2 · All plugins",
			statusOk: "OK",
			statusWarn: "Drift",
			statusFail: "Failed",
			tests: "Tests",
			drift: "Local differs from GitHub",
			driftFiles: "Files to sync",
			syncTitle: "3 · GitHub sync",
			syncHint: "Some plugins differ from their GitHub repos. Paste a one-time token (repo scope; revoke afterwards) and click sync:",
			sync: "Sync GitHub",
			syncing: "Syncing…",
			syncDone: "Synced",
			syncFailed: "Sync failed",
			tokenPlaceholder: "ghp_…",
			restart: "Restart required",
			none: "Nothing to sync",
			loading: "Loading…",
			loadFailed: "Failed to load: ",
			unknownPlugin: "No repo registered (auto-discovered)",
			triggerAuto: "(auto: desktop version change detected)",
			triggerManual: "(manual)"
		};

		const text = "var(--dsw-alias-label-primary)";
		const muted = "var(--dsw-alias-label-tertiary)";
		const border = "var(--dsw-alias-border-l1)";
		const accent = "var(--dsw-alias-brand)";
		const okGreen = "#2f9e5f";
		const warnAmber = "#c98a1b";
		const failRed = "var(--dsw-alias-state-error-primary)";

		const card = { border: "1px solid " + border, borderRadius: 12, padding: 14, display: "flex", flexDirection: "column", gap: 8, background: "var(--dsw-alias-bg-base)" };
		const row = { display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: text };
		const mono = { fontFamily: "ui-monospace, monospace", fontSize: 12 };

		function CheckRow({ item }) {
			return createElement("div", { style: { ...row, fontSize: 12 } },
				createElement("span", { style: { width: 14, textAlign: "center", flex: "none" } }, item.ok ? "✅" : "❌"),
				createElement("span", { style: { flex: "none", color: muted } }, item.name),
				createElement("span", { style: { color: item.ok ? muted : failRed, wordBreak: "break-all", fontSize: 11 } }, item.detail)
			);
		}

		function PluginRow({ plugin, t }) {
			const tr = (k) => (t ? t(k) : zh[k]);
			const status = plugin.status === "ok" ? okGreen : plugin.status === "warn" ? warnAmber : failRed;
			const label = plugin.status === "ok" ? tr("statusOk") : plugin.status === "warn" ? tr("statusWarn") : tr("statusFail");
			const hasDrift = (plugin.drift ?? []).length > 0;
			return createElement("div", { style: card },
				createElement("div", { style: row },
					createElement("span", { style: { width: 10, height: 10, borderRadius: "50%", background: status, flex: "none" } }),
					createElement("span", { style: { fontWeight: 600 } }, plugin.id),
					createElement("span", { style: { marginLeft: "auto", fontSize: 12, color: status } }, label),
					plugin.repo ? createElement("a", { href: "https://github.com/" + plugin.repo, target: "_blank", rel: "noreferrer", style: { fontSize: 12, color: accent } }, "GitHub") : null
				),
				plugin.repo ? null : createElement("div", { style: { fontSize: 12, color: muted } }, tr("unknownPlugin")),
				...(plugin.checks ?? []).filter((c) => c.ok !== true || c.name.indexOf("syntax") === 0).map((c, i) => createElement(CheckRow, { key: c.name + i, item: c })),
				plugin.tests && plugin.tests.ran ? createElement("div", { style: { ...row, fontSize: 12 } },
					createElement("span", { style: { flex: "none", color: muted } }, tr("tests")),
					createElement("span", { style: { color: plugin.tests.ok ? okGreen : failRed } }, plugin.tests.ok ? "✓ " + plugin.tests.detail : "✗ " + plugin.tests.detail)
				) : null,
				hasDrift ? createElement("div", { style: { ...row, fontSize: 12, color: warnAmber } },
					createElement("span", null, "⚠ " + tr("drift")),
					createElement("span", { style: { color: muted, wordBreak: "break-all" } }, (plugin.drift ?? []).join(", "))
				) : null
			);
		}

		function GlobalUpdaterViewer({ t }) {
			const tr = (k) => (t ? t(k) : zh[k]);
			const [state, setState] = useState({ loading: true });
			const [token, setToken] = useState("");
			const [syncing, setSyncing] = useState(false);
			const load = useCallback(() => {
				fetch("/global-updater/state").then((r) => r.json()).then((s) => setState(s)).catch((e) => setState({ loading: false, error: e instanceof Error ? e.message : String(e) }));
			}, []);
			useEffect(() => {
				load();
				const timer = window.setInterval(() => { load(); }, 2000);
				return () => window.clearInterval(timer);
			}, [load]);
			const start = useCallback(() => {
				fetch("/global-updater/run", { method: "POST" }).then(() => load()).catch(() => {});
			}, [load]);
			const sync = useCallback(() => {
				if (!token || syncing) return;
				setSyncing(true);
				fetch("/global-updater/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) })
					.then((r) => r.json()).then(() => { setToken(""); load(); }).catch(() => {}).finally(() => setSyncing(false));
			}, [token, syncing, load]);

			const running = !!state.running;
			const env = state.env ?? {};
			const versions = env.versions ?? {};
			const preset = env.preset ?? {};
			const pendingSync = state.pendingSync ?? [];
			return createElement("div", { style: { display: "flex", flexDirection: "column", gap: 16, padding: "4px 0 16px 0", width: "100%" } },
				createElement("div", { style: { ...card, flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "center" } },
					createElement("div", { style: { display: "flex", flexDirection: "column", gap: 2, marginRight: "auto", minWidth: 0 } },
						createElement("div", { style: { fontSize: 15, fontWeight: 600, color: text } }, tr("title")),
						createElement("div", { style: { fontSize: 12, color: muted, maxWidth: 560 } }, tr("description"))
					),
					createElement(Button, { variant: "primary", size: "md", disabled: running, onClick: start }, running ? tr("running") : tr("run"))
				),
				createElement("div", { style: { ...card, flexDirection: "row", flexWrap: "wrap", gap: 16 } },
					createElement("span", { style: { fontSize: 12, color: text } }, tr("desktop") + "：" + createElement("b", null, versions.desktopVersion ?? "?")),
					createElement("span", { style: { fontSize: 12, color: text } }, tr("core") + "：" + createElement("b", null, versions.coreVersion ?? "?")),
					state.ranAt ? createElement("span", { style: { fontSize: 12, color: muted } }, tr("lastRun") + "：" + new Date(state.ranAt).toLocaleString() + (state.trigger === "auto" ? tr("triggerAuto") : tr("triggerManual"))) : null,
					state.restartRequired ? createElement("span", { style: { fontSize: 12, color: warnAmber, fontWeight: 600 } }, "⚠ " + tr("restart")) : null
				),
				createElement("div", { style: { fontSize: 12, color: muted } }, "ℹ " + tr("autoNote") + " · " + (preset.ok === false ? "❌ " + preset.detail : "预设 ✅")),
				state.self ? createElement("div", { style: card },
					createElement("div", { style: { ...row, fontWeight: 600 } }, createElement("span", { style: { color: state.self.ok ? okGreen : failRed } }, state.self.ok ? "✅" : "❌"), createElement("span", null, tr("selfTitle"))),
					createElement("div", { style: { fontSize: 12, color: state.self.update.applied ? warnAmber : muted } }, state.self.update.checked ? (state.self.update.applied ? "⚠ " + tr("selfUpdated") + " — " + state.self.update.detail : tr("selfUpToDate") + " — " + state.self.update.detail) : tr("loading")),
					...(state.self.checks ?? []).filter((c) => c.ok !== true).map((c, i) => createElement(CheckRow, { key: c.name + i, item: c }))
				) : null,
				createElement("div", { style: { fontSize: 13, fontWeight: 600, color: text } }, tr("pluginsTitle") + "（" + (state.plugins ?? []).length + "）"),
				...(state.plugins ?? []).map((p) => createElement(PluginRow, { key: p.id, plugin: p, t })),
				state.error ? createElement("div", { style: { fontSize: 12, color: failRed } }, tr("loadFailed") + state.error) : null,
				createElement("div", { style: { fontSize: 13, fontWeight: 600, color: text } }, tr("syncTitle")),
				pendingSync.length > 0 ? createElement("div", { style: card },
					createElement("div", { style: { fontSize: 12, color: muted } }, tr("syncHint")),
					createElement("div", { style: { fontSize: 12, color: warnAmber, wordBreak: "break-all" } }, pendingSync.map((p) => p.id + " → " + p.repo + "（" + (p.files ?? []).join(", ") + "）").join("；")),
					createElement("div", { style: row },
						createElement("input", { type: "password", value: token, placeholder: tr("tokenPlaceholder"), onChange: (e) => setToken(e.target.value), style: { flex: 1, padding: "6px 10px", borderRadius: 8, border: "1px solid " + border, background: "var(--dsw-alias-bg-base)", color: text, fontSize: 12 } }),
						createElement(Button, { variant: "primary", size: "sm", disabled: syncing || token.length === 0, onClick: sync }, syncing ? tr("syncing") : tr("sync"))
					)
				) : createElement("div", { style: { fontSize: 12, color: muted } }, tr("none"))
			);
		}

		function GlobalUpdaterSection({ renderSlot, t }) {
			return createElement("div", { style: { width: "100%" } }, renderSlot("settings.global-updater.item", {}));
		}

		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "global-updater: dictionaries");
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "global-updater",
				order: 90,
				label: () => (ctx.locale ? ctx.locale.bind(NS)("nav") : zh.nav),
				locale: NS,
				children: { "settings.global-updater.item": { kind: "list", scope: "root" } }
			}, GlobalUpdaterSection));
			ctx.slots.inject("settings.global-updater.item", () => ctx.slots.register({
				name: "settings.global-updater.item",
				id: "viewer",
				order: 0,
				locale: NS
			}, GlobalUpdaterViewer));
		}

		exports.name = name;
		exports.inject = inject;
		exports.apply = apply;
		return exports;
	}
});
