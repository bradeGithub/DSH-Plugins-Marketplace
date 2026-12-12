export function createAdaptorRules({ redirects, normalizeRepo }) {
  const entries = Array.isArray(redirects)
    ? redirects.filter((entry) => entry && typeof entry.from === "string" && typeof entry.to === "string")
    : [];
  // GitHub 仓库名大小写不敏感，但 registry/adaptor.json 的 from 与列表 full_name 可能漂移
  // （如 adaptor.json 写 yejiming/MuseAI，索引或用户输入给 yejiming/museai）——建图与查询
  // 统一小写归一，漂移时重定向仍命中，避免用户装到未重定向的本体。
  const keyOf = (value) => String(value ?? "").toLowerCase();
  const fromMap = new Map();
  for (const entry of entries) fromMap.set(keyOf(entry.from), entry);

  function adaptorRedirectRepo(fullName) {
    const entry = fromMap.get(keyOf(fullName));
    return entry ? entry.to : null;
  }

  function curatedNpmEntry(fullName) {
    const key = keyOf(fullName);
    return entries.find((entry) => typeof entry.npmPackage === "string" &&
      (key === keyOf(entry.from) || key === keyOf(entry.to))) ?? null;
  }

  function applyAdaptorList(repos) {
    if (entries.length === 0 || !Array.isArray(repos)) return repos;
    const out = repos.filter((repo) => !fromMap.has(keyOf(repo?.full_name)));
    for (const entry of entries) {
      if (!entry.meta || typeof entry.meta.full_name !== "string") continue;
      const idx = out.findIndex((repo) => keyOf(repo?.full_name) === keyOf(entry.meta.full_name));
      if (typeof entry.npmPackage !== "string") {
        if (idx < 0) out.push(normalizeRepo(entry.meta));
        continue;
      }
      const row = idx < 0 ? {} : out[idx];
      const verified = row.npm_pkg_name === entry.npmPackage && row.npm_version ? row.npm_version : null;
      const canonical = normalizeRepo({
        ...entry.meta, ...row, full_name: entry.to, name: entry.meta.name,
        html_url: entry.meta.html_url, aliases: [entry.from],
        pkg_name: entry.npmPackage, npm_pkg_name: verified ? entry.npmPackage : null,
        version: verified, npm_version: verified,
        // GitHub-root risk/badges do not certify the published npm artifact.
        market_tags: Array.isArray(row.market_tags) ? row.market_tags.filter((tag) => tag !== "verified-install") : undefined,
        risk_tier: undefined, risk_flags: undefined,
        installable: verified ? undefined : "manual",
      });
      if (idx < 0) out.push(canonical);
      else out[idx] = canonical;
    }
    const owners = new Map(entries.filter((entry) => typeof entry.npmPackage === "string")
      .map((entry) => [entry.npmPackage, entry.to]));
    return out.filter((repo) => !owners.has(repo?.pkg_name) || owners.get(repo.pkg_name) === repo.full_name);
  }

  return { adaptorRedirectRepo, applyAdaptorList, curatedNpmEntry };
}
