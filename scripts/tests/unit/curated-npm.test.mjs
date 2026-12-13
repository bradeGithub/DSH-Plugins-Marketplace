import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createAdaptorRules } from "../../../lib/domain/adaptor.js";
import { normalizeRepo } from "../../../lib/domain/normalize.js";
import { repoMatchScore } from "../../../lib/domain/list.js";
import { isCliInstallTarget } from "../../../lib/domain/validation.js";
import { fetchCuratedNpmBundle } from "../../../lib/infra/curated-npm.js";
import { createInstallCliFlow } from "../../../lib/app/install.js";
import { enrichCuratedNpmRepos } from "../../build-registry.mjs";

const { redirects } = JSON.parse(await readFile(new URL("../../../adaptor.json", import.meta.url), "utf8"));
const entry = redirects.find((row) => row.npmPackage);
const fakeVersion = "2.0.0";
const valid = {
  name: entry.npmPackage, version: fakeVersion,
  repository: { url: `git+https://github.com/${entry.to}.git` },
  dsh: { bundle: { patch: "./plugin.yml" } },
};
const metadata = async (pkg) => await fetchCuratedNpmBundle(entry, async (url, options) => {
  assert.equal(url, `https://registry.npmjs.org/${encodeURIComponent(entry.npmPackage)}/latest`);
  assert.equal(options.redirect, "error");
  return Response.json(pkg);
});
const artifact = { name: entry.npmPackage, version: fakeVersion };
assert.deepEqual(await metadata(valid), artifact);
for (const bad of [
  { name: "@other/package" }, { version: "latest" }, { private: true },
  { dsh: {} }, { repository: { url: "https://github.com/other/repo" } },
]) assert.equal(await metadata({ ...valid, ...bad }), null);

const rules = createAdaptorRules({ redirects: [entry], normalizeRepo });
assert.equal(rules.curatedNpmEntry(entry.from.toUpperCase()), entry);
assert.equal(rules.curatedNpmEntry(entry.to), entry);
assert.equal(rules.curatedNpmEntry("elsewhere/other"), null);
const rows = [
  { full_name: entry.to, stargazers_count: 7, name: "officesdk-plugin", version: "0.0.0",
    installable: "non-plugin", risk_tier: "safe", market_tags: ["verified-install"] },
  { full_name: entry.from.toUpperCase(), name: "old" },
  { full_name: "elsewhere/other", pkg_name: entry.npmPackage, stargazers_count: 9 },
];
const [unverified] = rules.applyAdaptorList(rows);
assert.equal(unverified.installable, "manual");
assert.equal(unverified.version, null);
await enrichCuratedNpmRepos(rows, [entry], async () => artifact);
const result = rules.applyAdaptorList(rows);
assert.equal(result.length, 1);
assert.equal(result[0].name, "OfficeSDK");
assert.equal(result[0].full_name, entry.to);
assert.equal(result[0].stargazers_count, 7);
assert.equal(result[0].version, fakeVersion);
assert.equal(result[0].npm_pkg_name, entry.npmPackage);
assert.equal(result[0].risk_tier, undefined);
assert.equal(result[0].market_tags, undefined);
assert.ok(repoMatchScore(result[0], entry.from) > 0);

async function run({ host = null, profile = "desktop", approved, packageResult = artifact } = {}) {
  const calls = [];
  const unexpected = async () => { calls.push(["unexpected-fallback"]); throw new Error("unexpected fallback"); };
  const flow = createInstallCliFlow({
    scanCliInstallHint: unexpected, scanExternalCliHint: unexpected, findCliInstall: unexpected,
    installNpmTargetToTemp: unexpected, isCliInstallTarget,
    fetchCuratedNpmBundle: async (received) => { calls.push(["verify", received]); return packageResult; },
    buildFilteredEnv: () => ({}), getInstalledRecord: () => null,
    pluginManager: host ? {
      available: () => true,
      installBundle: async (...args) => { calls.push(["host", ...args]); return host; },
    } : null,
    builtinAllowed: () => Boolean(host),
    runDsh: async (args) => calls.push(["dsh", args]),
    translate: (_lang, key) => key,
    saveInstalled: async (...args) => calls.push(["save", ...args]),
    queueFeedbackSafe: async () => {}, buildEnvProfile: async () => ({}),
    buildFeedbackLogSnapshot: () => "", cleanupCache: async () => {},
  });
  const result = await flow({
    repo: entry.to, cacheDir: null, installProfile: profile,
    log: [], logLine: () => {}, lang: "en", curatedEntry: entry,
    answers: approved === undefined ? {} : { __confirm_cli__: approved },
  });
  return { result, calls };
}

const confirm = await run({ host: { ok: true } });
assert.equal(confirm.result.status, "awaiting-input");
assert.equal(confirm.result.questions[0].id, "__confirm_cli__");
assert.deepEqual(confirm.calls, []);
assert.deepEqual((await run({ approved: "cancel" })).calls, []);

const spec = `${entry.npmPackage}@${fakeVersion}`;
const desktop = await run({ host: { ok: true }, approved: "continue" });
assert.equal(desktop.result.status, "done");
assert.deepEqual(desktop.calls.map(([key]) => key), ["verify", "host", "save"]);
assert.deepEqual(desktop.calls[1], ["host", spec, { activate: true }]);
assert.equal(desktop.calls[2][1], entry.to);
assert.equal(desktop.calls[2][2].name, entry.npmPackage);
assert.equal(desktop.calls[2][2].bundle, true);

const web = await run({ profile: "web", approved: "continue" });
assert.equal(web.result.status, "done");
assert.deepEqual(web.calls[1], ["dsh", ["plugin", "--profile", "web", "add", spec]]);
for (const host of [null, { ok: false, error: "incompatible-version" }, { unavailable: true }]) {
  const blocked = await run({ host, approved: "continue" });
  assert.equal(blocked.result.status, "failed");
  assert.deepEqual(blocked.calls.map(([key]) => key), host ? ["verify", "host"] : ["verify"]);
}
const unavailable = await run({ packageResult: null, host: { ok: true }, approved: "continue" });
assert.equal(unavailable.result.status, "failed");
assert.deepEqual(unavailable.calls.map(([key]) => key), ["verify"]);
console.log("curated npm registry, list/alias, confirmation, desktop and web install: PASS");
