import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import {
  validateSnapshot,
  mergeSnapshots,
  history,
  within,
  days,
  keywordStats,
  adDiff,
  rankKol,
  mapHeaders,
  brief,
  esc,
  url,
  initialConfig,
} from "../web/model.js";
import { csv } from "../web/files.js";
import { sample, times, kolCsv } from "./fixtures.mjs";
import { context, renderPage } from "../web/view.js";
const a = validateSnapshot(sample(0)),
  b = validateSnapshot(sample(1));
test("imports are chronological, idempotent and reject conflicting observations", () => {
  const m = mergeSnapshots([], [b, a, a]);
  assert.equal(m.added, 2);
  assert.deepEqual(m.snapshots, [a, b]);
  assert.deepEqual(mergeSnapshots(m.snapshots, [a, b]).snapshots, m.snapshots);
  assert.throws(
    () => mergeSnapshots(m.snapshots, [{ ...a, posts: [] }]),
    /冲突/,
  );
  assert.equal(m.snapshots[0].posts.length, 1);
});
test("snapshot validation distinguishes unknown and zero and rejects incomplete evidence", () => {
  assert.equal(b.posts[0].shares, null);
  assert.equal(b.topics[0].count, 0);
  assert.equal(b.ad_checks[1].count, 0);
  for (const mutate of [
    (s) => (s.observed_at = "bad"),
    (s) => (s.posts[0].views = -1),
    (s) => s.posts.push(s.posts[0]),
    (s) => (s.posts[0].url = "wrong"),
    (s) => (s.ads[0].page_id = ""),
    (s) => (s.posts[0].published_at = "2030-01-01T12:00:00Z"),
  ]) {
    const x = sample(0);
    mutate(x);
    assert.throws(() => validateSnapshot(x));
  }
});
test("source failures and overdue observations remain visible", () => {
  const at = "2025-01-01T00:00:00Z";
  const seed = {
    config: initialConfig, snapshots: [b], built_at: at, brands: [],
    status: { at, error: "1 / 2 个频道未更新", checks: [
      { brand: "A", ok: true, last_success: at },
      { brand: "B", ok: false, last_success: at, reason: "HTTP Error 503" },
    ] },
    social: { at, mode: "free", checks: [
      { brand: "A", platform: "Instagram", state: "failed", reason: "暂不可读", last_success: at },
    ] },
    searchStatus: { brunch: { at, ok: false, partial: true, reason: "文章请求失败 1 次" } },
    searchBoards: [],
  };
  const data = renderPage("data", context(seed, {}, { page: "data", scope: "public" }));
  assert.match(data, /YouTube 频道采集/);
  assert.match(data, /HTTP Error 503/);
  assert.match(data, /超过 26 小时未采集/);
  const topics = renderPage("topics", context(seed, {}, { page: "topics", scope: "public" }));
  assert.match(topics, /本轮部分更新/);
  assert.match(topics, /文章请求失败 1 次/);
});
test("the dashboard flags a delayed daily observation after the grace period", () => {
  const before = Date.now;
  const last = "2026-12-11T12:03:00Z";
  const seed = {
    config: initialConfig, snapshots: [b], built_at: last, brands: [],
    status: { at: last, error: "" },
    social: { at: last, checks: [{ brand: "A", platform: "Instagram", state: "ok", last_success: last, samples: 1 }] },
    searchStatus: { naver: { at: last, ok: true } }, searchBoards: [],
  };
  try {
    Date.now = () => Date.parse("2026-12-11T23:30:00Z");
    assert.doesNotMatch(renderPage("data", context(seed, {}, { page: "data", scope: "public" })), /计划更新延迟/);
    Date.now = () => Date.parse("2026-12-12T00:30:00Z");
    assert.match(renderPage("data", context(seed, {}, { page: "data", scope: "public" })), /计划更新延迟/);
  } finally {
    Date.now = before;
  }
});
test("long dashboard lists keep all entries behind an expandable summary", () => {
  const snapshots = Array.from({ length: 7 }, (_, i) =>
    validateSnapshot({ ...sample(1), source: "来源" + i }));
  const seed = {
    config: initialConfig, snapshots, built_at: times[1], brands: [],
    status: {}, searchStatus: {}, searchBoards: [],
  };
  const overview = renderPage("index", context(seed, {}, { page: "index", scope: "public" }));
  const [preview, rest] = overview.split('<details class="more-list more-changes">');
  assert.equal((preview.match(/class="changelog"/g) || []).length, 3);
  assert.equal((rest.match(/class="changelog"/g) || []).length, 4);
  assert.match(rest, /查看其余 4 条观测/);

  const entries = Array.from({ length: 8 }, (_, i) => ({
    term: "词" + i, count: 1, url: "https://brunch.co.kr/@writer/" + i,
  }));
  seed.searchBoards = [{
    source: "BrunchStory", observed_at: times[1], period: "2026-11-03",
    url: "https://brunch.co.kr/keyword/test", attempted: 1,
    articles: [{ tags: entries.map(r => r.term), topics: [] }], entries,
  }];
  const topics = renderPage("topics", context(seed, {}, { page: "topics", scope: "public" }));
  const [first, extra] = topics.split('<details class="more-list more-keywords">');
  assert.match(first, /词4/);
  assert.doesNotMatch(first, /词5/);
  assert.match(extra, /查看其余 3 个词/);
  assert.match(extra, /词7/);
  assert.match(extra, /brunch.co.kr\/@writer\/7/);
});
test("periods use publication day in market time; one video may match two keywords", () => {
  const rows = history([a, b]);
  assert.equal(rows.length, 2);
  assert.equal(rows.find((p) => p.id === "a").speed, 2);
  assert.equal(rows.find((p) => p.id === "b").speed, null);
  assert.equal(keywordStats(rows)[0].items.length, 2);
  assert.equal(within(rows, times[1], 7, "Asia/Seoul").length, 2);
  assert.equal(days("2026-11-02T17:00:00Z", 1, "Asia/Seoul")[0], "2026-11-03");
  assert.equal(
    within(rows, "2026-12-02T05:00:00.000Z", 7, "Asia/Seoul").length,
    0,
  );
  assert.equal(
    history([a, { ...b, region: "其他地区" }]).find((p) => p.id === "a").speed,
    null,
  );
  assert.match(brief(rows, "验收"), /原帖：https:/);
});
test("ad differences preserve non-observation, confirmed stop and comparison boundaries", () => {
  assert.deepEqual(
    adDiff(a, b)
      .map((x) => x.change)
      .sort(),
    ["连续出现", "首次见于本次", "已确认停投", "本次未见"].sort(),
  );
  for (const bad of [{ ...b, source: "other" }, { ...b, region: "other" }, a])
    assert.throws(() => adDiff(a, bad));
});
test("quote scoring and currency, incomplete and open collaboration handling", () => {
  const [h, ...r] = csv(kolCsv);
  const m = mapHeaders(h),
    rows = rankKol(r, m, "KRW", "发布后 7 天");
  assert.deepEqual(
    rows.slice(0, 2).map((x) => x.score),
    [1.2, 1.14],
  );
  assert.equal(rows[0].row, 2);
  assert.deepEqual(
    rows.slice(2).map((x) => x.reason),
    ["待结案", "指标缺失", "币种不同"],
  );
  const zero = r[0].slice();
  zero[3] = "0";
  assert.equal(rankKol([zero], m, "KRW", "发布后 7 天")[0].score, null);
  assert.throws(() => rankKol(r, m, "KRW", "7", [1, 1, 1, 1]));
  assert.throws(() => rankKol(r, { ...m, shares: m.likes }, "KRW", "7"));
  assert.equal(rankKol(r, m, "KRW", "发布后 30 天")[0].score, null);
});
test("CSV accepts BOM, escaped quotes, embedded commas and line breaks", () => {
  assert.deepEqual(csv('\uFEFFa,b\r\n"甲,乙","x""y\nz"'), [
    ["a", "b"],
    ["甲,乙", 'x"y\nz'],
  ]);
  assert.throws(() => csv('"unclosed'));
  assert.equal(url("missing protocol"), "");
  assert.equal(esc("<&"), "&lt;&amp;");
});
test("published input has verified Korean brand sources and unique source-linked records", async () => {
  const files = (await readdir("data/public")).filter((n) =>
    n.endsWith(".json"),
  );
  assert.ok(files.length >= 2);
  const snapshots = [];
  for (const n of files) {
    const raw = JSON.parse(await readFile("data/public/" + n));
    assert.equal(raw.region, "韩国");
    for (const account of raw.accounts || [])
      assert.ok(url(account.verification_url));
    snapshots.push(validateSnapshot(raw));
  }
  const his = history(mergeSnapshots([], snapshots).snapshots);
  assert.ok(his.length >= 3);
  assert.ok(new Set(his.map((p) => p.account)).size >= 3);
  assert.ok(his.every((p) => p.url && p.history.length >= 1));
  assert.ok(his.some((p) => p.history.length >= 2));
});

test("manual Meta observations preserve platform approximations and date precision", async () => {
  const names = (await readdir("data/public")).filter((n) =>
    n.startsWith("meta-"),
  );
  const snapshots = await Promise.all(
    names.map(async (n) =>
      validateSnapshot(JSON.parse(await readFile("data/public/" + n))),
    ),
  );
  assert.equal(snapshots.length >= 2, true);
  for (const s of snapshots) {
    assert.match(s.ad_checks[0].reported_count, /约.+条结果/);
    assert.equal(s.ad_checks[0].count, null);
    assert.ok(
      s.ads.every((a) => a.start.length === 10 && a.url.includes(a.id)),
    );
    assert.deepEqual(
      adDiff(s, { ...s, observed_at: "2099-01-01T00:00:00Z", ads: [] }),
      [],
    );
  }
});

test("published daily checks agree with the referenced Korean-market snapshots", async () => {
  const files = await readdir("data");
  if (!files.includes("social-status.json")) return;
  const { checks } = JSON.parse(await readFile("data/social-status.json"));
  const brands = JSON.parse(await readFile("data/brands.json"));
  const expected = brands.flatMap((b) => [
    [b.name, "Instagram"], [b.name, "Meta 广告"], ...(b.tiktok || b.track_mentions ? [[b.name, "TikTok"]] : []),
  ]).map((r) => JSON.stringify(r));
  assert.deepEqual(checks.map((r) => JSON.stringify([r.brand, r.platform])).sort(), expected.sort());
  const history = await Promise.all((await readdir("data/public")).filter((n) => n.endsWith(".json")).map(async (n) =>
    validateSnapshot(JSON.parse(await readFile("data/public/" + n)))));
  for (const check of checks) {
    if (check.state !== "ok") {
      assert.ok(check.reason);
      continue;
    }
    const ads = check.platform === "Meta 广告";
    const mentioned = check.method?.includes("品牌提及");
    const source = ads ? "Meta 广告库 · " + check.identity : (mentioned ? "TikTok 品牌提及" : check.platform) + " · " + check.brand;
    const snapshot = history.find((s) => s.source === source && s.observed_at === check.last_success);
    assert.equal(snapshot?.region, "韩国");
    assert.equal(snapshot.provider, check.provider || "ScrapeCreators");
    assert.ok(["ScrapeCreators", "TikTok 公开主页", "Instagram 公开主页", "TikTok 公开主页 + ScrapeCreators"].includes(snapshot.provider));
    const items = ads ? snapshot.ads : snapshot.posts;
    const undated = snapshot.undated_videos || [];
    assert.equal(undated.length, check.undated_count || 0);
    assert.ok(undated.every(v => new URL(v.url).hostname === "www.tiktok.com" && new URL(v.url).pathname.startsWith("/@" + check.identity + "/video/") && !v.published_at));
    assert.equal(items.length + undated.length, check.samples);
    assert.ok(items.every((r) => r.url && (mentioned ? r.account.startsWith("@") : r.account === check.brand)));
    if (mentioned) assert.equal(snapshot.tracked_brand, check.brand);
    if (ads) {
      assert.ok(items.every((r) => r.page_id === check.identity && r.status === "active"));
      assert.equal(new URL(snapshot.ad_checks[0].url).searchParams.get("country"), "KR");
      assert.equal(snapshot.ad_checks[0].count, null);
    } else {
      assert.ok((mentioned || check.samples > 0) && items.every((r) => r.platform === check.platform && r.published_at));
    }
  }
});

test("Korean keyword observations retain their platform units and evidence", async () => {
  const seen = new Set();
  for (const name of await readdir("data/search")) {
    const b = JSON.parse(await readFile("data/search/" + name));
    seen.add(b.source);
    assert.ok(Date.parse(b.observed_at) && b.period);
    assert.equal(new Set(b.entries.map(r => r.term)).size, b.entries.length);
    if (b.source === "ZIGZAG") {
      assert.equal(new URL(b.url).hostname, "partnerlounge.kakaostyle.com");
      assert.ok(b.entries.length && b.entries.every(r => Number.isFinite(r.growth_pct) && r.url === b.url && !("rank" in r)));
      continue;
    }
    if (b.source === "BrunchStory") {
      assert.ok(b.articles.length <= b.attempted && b.attempted <= 3 * b.topics.length);
      assert.equal(new Set(b.articles.map(a => a.url)).size, b.articles.length);
      const tags = new Set(b.articles.flatMap(a => a.tags).filter(t => !b.topics.includes(t)));
      assert.deepEqual(tags, new Set(b.entries.map(r => r.term)));
      for (const a of b.articles) {
        assert.equal(new URL(a.url).hostname, "brunch.co.kr");
        assert.ok(a.topics.some(t => b.topics.includes(t) && a.tags.includes(t)) && Date.parse(a.published_at));
      }
      for (const r of b.entries) {
        const docs = b.articles.filter(a => a.tags.includes(r.term));
        assert.equal(r.count, docs.length);
        assert.ok(docs.some(a => a.url === r.url) && !("rank" in r));
      }
      continue;
    }
    assert.deepEqual(b.entries.map((r) => r.rank), Array.from({length: 10}, (_, i) => i + 1));
    const sources = {"Naver DataLab": ["search.naver.com", "query"], Daum: ["m.search.daum.net", "q"], "W Concept": ["display.wconcept.co.kr", "keyword"]};
    const [host, parameter] = sources[b.source];
    for (const r of b.entries) {
      const u = new URL(r.url);
      assert.equal(u.hostname, host);
      assert.equal(u.searchParams.get(parameter), r.term);
    }
  }
  assert.deepEqual(seen, new Set(["Naver DataLab", "Daum", "W Concept", "ZIGZAG", "BrunchStory"]));
});
