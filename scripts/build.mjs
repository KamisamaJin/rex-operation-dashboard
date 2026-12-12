import {
  readFile,
  readdir,
  mkdir,
  writeFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  initialConfig,
  pages,
  validateSnapshot,
  mergeSnapshots,
} from "../web/model.js";
import { shell } from "../web/view.js";
import { logo } from "../web/icons.js";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist");
await mkdir(out, { recursive: true });
const assets = await Promise.all((await readdir(join(root, "web"))).sort().map(async (name) => ({
  name, content: await readFile(join(root, "web", name)),
})));
const hash = createHash("sha256");
for (const asset of assets) {
  hash.update(asset.name);
  hash.update("\0");
  hash.update(asset.content);
}
const assetVersion = hash.digest("hex").slice(0, 12);
let snapshots = [];
const raw = [];
for (const name of (await readdir(join(root, "data/public")))
  .filter((n) => n.endsWith(".json"))
  .sort()) {
  const data = JSON.parse(
    await readFile(join(root, "data/public", name), "utf8"),
  );
  raw.push(data);
  snapshots = mergeSnapshots(snapshots, [validateSnapshot(data)]).snapshots;
}
const promptText = await readFile(
  join(root, "社媒内容运营看板提示词.txt"),
  "utf8",
);
const prompts = promptText
  .split(/^━+[^━\n]+━+[ \t]*$/m)
  .slice(1)
  .map((x) => x.trim());
if (prompts.length !== 5) throw Error("预期 5 段原图提示词");
const last =
  raw
    .filter((s) => s.accounts?.length)
    .sort((a, b) => a.observed_at.localeCompare(b.observed_at))
    .at(-1) || {};
const accountHistory = new Map();
for (const snapshot of raw.filter((s) => s.accounts?.length).sort((a, b) => a.observed_at.localeCompare(b.observed_at))) {
  for (const account of snapshot.accounts)
    accountHistory.set(account.id, { ...account, last_success: snapshot.observed_at });
}
let status = {};
try {
  status = JSON.parse(
    await readFile(join(root, "data/collection-status.json"), "utf8"),
  );
} catch (err) {
  if (err.code !== "ENOENT") throw err;
}
const brands = JSON.parse(await readFile(join(root, "data/brands.json"), "utf8"));
const searchDir = join(root, "data/search");
const searchBoards = await Promise.all((await readdir(searchDir)).filter((n) => n.endsWith(".json")).map(async (n) =>
  JSON.parse(await readFile(join(searchDir, n), "utf8"))));
const seed = {
  brands, searchBoards,
  searchStatus: JSON.parse(await readFile(join(root, "data/search-status.json"), "utf8")),
  snapshots,
  status,
  social: await readFile(join(root, "data/social-status.json"), "utf8")
    .then(JSON.parse)
    .catch((err) => { if (err.code === "ENOENT") return null; throw err; }),
  built_at: new Date().toISOString(),
  config: {
    ...initialConfig,
    competitors: brands.map((a) => a.name).join("、"),
    keywords: last.terms?.join("、") || "",
  },
  accounts: [...accountHistory.values()],
  coverage: last.coverage || "",
  prompts,
};
await writeFile(join(out, "observations.json"), JSON.stringify(seed));
for (const page of Object.keys(pages))
  await writeFile(join(out, page + ".html"), shell(page, seed, assetVersion));
for (const asset of assets) {
  const content = asset.name.endsWith(".js")
    ? asset.content.toString("utf8").replace(
        /(from\s+["'])(\.\/[^"']+\.js)(["'])/g,
        (_, prefix, path, suffix) => prefix + path + "?v=" + assetVersion + suffix,
      )
    : asset.content;
  await writeFile(join(out, asset.name), content);
}
await writeFile(
  join(out, "mark.svg"),
  logo.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '),
);
await writeFile(join(out, ".nojekyll"), "");
console.log(
  "Built " +
    Object.keys(pages).length +
    " pages from " +
    snapshots.length +
    " verified snapshots.",
);
