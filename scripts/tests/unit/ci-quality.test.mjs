import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL("../../..", import.meta.url)));
const workflowPath = join(ROOT, ".github", "workflows", "quality.yml");
const workflow = existsSync(workflowPath) ? readFileSync(workflowPath, "utf8") : "";
const hostToolsPath = "scripts/tests/host-tools/package.json";
const hostTools = JSON.parse(readFileSync(join(ROOT, hostToolsPath), "utf8"));
const bootstrap = workflow.split("      - name: Bootstrap host tools\n")[1]?.split("\n      - ")[0] ?? "";

let pass = 0;
let fail = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) pass++; else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`);
}

check("quality workflow 存在", workflow.length > 0, true);
check("quality workflow 只读 contents 权限", /permissions:\n  contents: read/.test(workflow), true);
check("quality workflow 不声明 contents write", /contents:\s*write/.test(workflow), false);
check("checkout 使用 immutable SHA", /actions\/checkout@[0-9a-f]{40}/.test(workflow), true);
check("setup-node 使用 immutable SHA", /actions\/setup-node@[0-9a-f]{40}/.test(workflow), true);
check("upload-artifact 使用 immutable SHA", /actions\/upload-artifact@[0-9a-f]{40}/.test(workflow), true);
check("CI bootstrap 使用宿主工具配置", bootstrap.includes(`cp ${hostToolsPath} "$tools_dir/package.json"`), true);
check("CI bootstrap 在独立目录安装并使用宿主工具", bootstrap.includes('tools_dir="$RUNNER_TEMP/dsh-marketplace-host-tools"') && bootstrap.includes('npm install --prefix "$tools_dir"') && bootstrap.includes('echo "$tools_dir/node_modules/.bin" >> "$GITHUB_PATH"'), true);
check("CI bootstrap 固定 pnpm 版本", hostTools.dependencies?.pnpm, "9.15.9");
check("CI bootstrap 固定 DSH 版本", hostTools.dependencies?.["@deepseek-ai/dsh"], "0.1.2-rc.1");
check("CI bootstrap 固定兼容的 Cordis Include", hostTools.overrides?.["@deepseek-ai/cordis-plugin-include"], "1.1.0");
check("CI 执行严格 Node E2E", /--only=e2e/.test(workflow) && /DSH_REQUIRE_E2E: "1"/.test(workflow), true);
check("CI 安装锁定 browser 依赖", /working-directory: scripts\/tests\/browser/.test(workflow) && /npm ci/.test(workflow), true);
check("CI 安装 Playwright Chromium", /playwright install --with-deps chromium/.test(workflow), true);
check("CI 执行 browser E2E", /scripts\/tests\/frontend-e2e\.mjs/.test(workflow), true);
check("CI 执行 coverage 与 mutation", /--only=coverage/.test(workflow) && /scripts\/mutation-test\.mjs/.test(workflow), true);
check("CI 执行性能基准并上传趋势", /scripts\/benchmarks\/marketplace\.mjs --json=benchmark-results\.json/.test(workflow) && /benchmark-trend/.test(workflow), true);
check("CI 上传 browser 诊断产物", /actions\/upload-artifact@[0-9a-f]{40}/.test(workflow) && /test-results/.test(workflow), true);

// ---- registry.yml：写权限 workflow（contents: write + GITHUB_TOKEN）----
// tag 引用可被强制移动，权限倒挂（写权限 job 用可变 tag 比只读 job 用 tag 更危险）——
// 全部 actions/* 引用必须 pin 到不可变 commit SHA。
const registryPath = join(ROOT, ".github", "workflows", "registry.yml");
const registry = existsSync(registryPath) ? readFileSync(registryPath, "utf8") : "";
check("registry workflow 存在", registry.length > 0, true);
check("registry workflow checkout 使用 immutable SHA", /actions\/checkout@[0-9a-f]{40}/.test(registry), true);
check("registry workflow setup-node 使用 immutable SHA", /actions\/setup-node@[0-9a-f]{40}/.test(registry), true);
check("registry workflow 无 tag 引用 action", /uses:\s*[^\s]+@v\d/.test(registry), false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
