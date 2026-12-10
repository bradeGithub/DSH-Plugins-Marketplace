import { normalizeRepoRef } from "../domain/normalize.js";
import { isBundlePackage } from "../domain/validation.js";
import { readBodyLimited } from "../http/request.js";

// The installer never accepts a package spec supplied by the client or the remote index.
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export async function fetchCuratedNpmBundle(entry, fetchImpl = fetch) {
  if (!PACKAGE_NAME.test(entry?.npmPackage ?? "")) return null;
  try {
    const res = await fetchImpl(`https://registry.npmjs.org/${encodeURIComponent(entry.npmPackage)}/latest`, {
      redirect: "error",
      headers: { "User-Agent": "dsh-plugin-marketplace", Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const pkg = JSON.parse((await readBodyLimited(res)).toString("utf8"));
    if (pkg?.name !== entry.npmPackage || pkg.private === true || !VERSION.test(pkg.version ?? "") ||
        !isBundlePackage(pkg)) return null;
    const url = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
    if (typeof url !== "string" ||
        !/^(?:git\+)?https:\/\/github\.com\//i.test(url) ||
        normalizeRepoRef(url) !== normalizeRepoRef(entry.to)) return null;
    return { name: pkg.name, version: pkg.version };
  } catch {
    return null;
  }
}
