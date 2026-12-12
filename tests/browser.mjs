import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { sample, kolCsv } from "./fixtures.mjs";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const base =
  (process.env.TEST_BASE_URL || "http://127.0.0.1:48751").replace(/\/$/, "") +
  "/";
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_BINARY
    ? { executablePath: process.env.CHROME_BINARY }
    : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  permissions: ["clipboard-read", "clipboard-write"],
});
const p = await ctx.newPage();
p.setDefaultTimeout(6500);
const errors = [];
const requestedModules = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("request", (request) => {
  const u = new URL(request.url());
  if (u.pathname.endsWith(".js")) requestedModules.push(u);
});
const files = ["index", "topics", "posts", "ads", "kol", "data"];
const shots = "output/playwright";
await mkdir(shots, { recursive: true });
const go = async (name) => {
  const res = await p.goto(base + name + ".html", {
    waitUntil: "domcontentloaded",
  });
  assert.equal(res.status(), 200);
  await p.waitForFunction(
    () => document.documentElement.dataset.ready === "true",
  );
};
const textOf = (sel) => p.locator(sel).innerText();
const has = async (sel, t) => {
  await p
    .locator(sel)
    .filter({ hasText: t })
    .first()
    .waitFor({ state: "visible" });
};
const file = (name, content, type = "application/json") => ({
  name,
  mimeType: type,
  buffer: Buffer.from(content),
});
const shot = async (name) =>
  p.screenshot({
    path: shots + "/" + name + ".png",
    animations: "disabled",
    timeout: 15000,
  });
const ok = (s) => console.log("PASS " + s);
try {
  for (const page of files) {
    await go(page);
    assert.equal(await p.locator("h1").count(), 1);
    assert.ok((await textOf("h1")).length);
    assert.equal(await p.locator('[aria-current="page"]').count(), 1);
    if (page === "index") {
      const script = new URL(await p.locator('script[type="module"]').getAttribute("src"), base);
      const style = new URL(await p.locator('link[rel="stylesheet"]').getAttribute("href"), base);
      const version = script.searchParams.get("v");
      assert.match(version || "", /^[a-f0-9]{12}$/);
      assert.equal(style.searchParams.get("v"), version);
      for (const name of ["app.js", "view.js", "model.js", "icons.js", "files.js"]) {
        assert.ok(requestedModules.some(u => u.pathname.endsWith("/" + name) && u.searchParams.get("v") === version));
      }
    }
    await shot("desktop-" + page);
  }
  const daily = p.locator("section").filter({ has: p.getByRole("heading", { name: "韩国市场每日采集" }) });
  if (await daily.count()) {
    const roster = JSON.parse(await readFile("data/brands.json", "utf8"));
    for (const b of roster) {
      const sourceCount = b.tiktok || b.track_mentions ? 3 : 2;
      assert.equal(await daily.locator("tbody tr").filter({ hasText: b.name }).count(), sourceCount);
    }
    await go("topics");
    for (const source of ["Naver DataLab", "Daum", "W Concept", "ZIGZAG", "BrunchStory"]) {
      const board = p.locator("#korean-search section").filter({ has: p.getByRole("heading", { name: new RegExp(source) }) });
      assert.ok(await board.isVisible());
      const rows = board.locator("tbody tr");
      if (source === "ZIGZAG") assert.match(await rows.first().innerText(), /%/);
      else if (source === "BrunchStory") {
        if (await rows.count()) assert.match(await rows.first().innerText(), /篇/);
        else assert.match(await board.innerText(), /仅含采样话题/);
      } else assert.equal(await rows.count(), 10);
      if (await rows.count() > 5) {
        assert.equal(await board.locator("tbody tr:visible").count(), 5);
        const more = board.locator(".more-keywords");
        await more.locator("summary").click();
        assert.equal(await board.locator("tbody tr:visible").count(), await rows.count());
        await more.locator("summary").click();
        assert.equal(await board.locator("tbody tr:visible").count(), 5);
      }
    }
    await go("posts");
    for (const platform of ["Instagram", "TikTok"]) {
      if (await p.locator(`#platform option[value="${platform}"]`).count()) {
        await p.locator("#platform").selectOption(platform);
        await has(".posthead", platform);
        const source = await p.locator(".post h3 a").first().getAttribute("href");
        assert.equal(new URL(source).hostname, platform === "TikTok" ? "www.tiktok.com" : "www.instagram.com");
      }
    }
    ok("brand-by-platform coverage, five Korean keyword sources and live social post filters");
  }
  await go("posts");
  const postsPage = p.locator('[data-list="postPage"]');
  if (await postsPage.count()) {
    assert.equal(await postsPage.locator(".post:visible").count(), 5);
    await postsPage.locator("[data-page-select]").selectOption("1");
    console.log("PAGE_SELECTION", await postsPage.evaluate((list) => ({
      current: list.dataset.current,
      value: list.querySelector("[data-page-select]").value,
      ready: document.documentElement.dataset.ready,
      toast: document.querySelector("#toast").textContent,
      groups: [...list.querySelectorAll(":scope > .page-group")].filter((group) => !group.hidden).map((group) => group.dataset.index),
    })), errors);
    assert.equal(await postsPage.getAttribute("data-current"), "1", "page selection");
    const longPost = postsPage.locator(".page-group:not([hidden]) .more-copy").first();
    if (await longPost.count()) await longPost.locator("summary").click();
    assert.equal(await postsPage.getAttribute("data-current"), "1", "expanded post");
    await postsPage.locator(".page-group:not([hidden]) [data-basket]").first().click();
    assert.equal(await postsPage.getAttribute("data-current"), "1", "basket redraw");
    assert.equal(await p.locator(".briefitem").count(), 1);
    if (await longPost.count()) assert.equal(await longPost.getAttribute("open"), "");
    await p.locator(".briefitem [data-basket]").first().click();
    assert.equal(await postsPage.getAttribute("data-current"), "1");
    await p.locator("#sort").selectOption("latest");
    assert.equal(await postsPage.getAttribute("data-current"), "0");
  }
  ok("content pagination, expanded text and basket survive redraw");
  await go("ads");
  await p.locator("#to").selectOption({ index: 0 });
  await has("table", "平台显示");
  const adSources = await p.locator("#group option").allTextContents();
  assert.ok(adSources.some((n) => n.includes("J.ESTINA")));
  await p.locator("#group").selectOption({ label: "J.ESTINA · 韩国" });
  await p.locator("#to").selectOption({ index: 0 });
  await has(".ad", "J Week");
  if (adSources.includes("BLUE ELEPHANT · 韩国")) {
    await p.locator("#group").selectOption({ label: "BLUE ELEPHANT · 韩国" });
    const adsPage = p.locator('[data-list="adPage"]');
    if (await adsPage.count()) {
      assert.equal(await adsPage.locator(".ad:visible").count(), 5);
      await adsPage.locator("[data-page-step='1']").click();
      assert.match(await adsPage.locator(".page-range").innerText(), /6–10/);
    }
    await p.locator("#group").selectOption({ label: "J.ESTINA · 韩国" });
  }
  const longAd = p.locator(".ad:visible .more-copy").first();
  if (await longAd.count()) {
    await longAd.locator("summary").click();
    assert.ok((await longAd.locator(".copy-full").innerText()).length > 180);
  }
  await p.locator("#prompt").click();
  assert.match(
    await p.evaluate(() => navigator.clipboard.readText()),
    /广告监控|广告投放/,
  );
  await go("index");
  const changes = p.locator("section").filter({ has: p.getByRole("heading", { name: "观测变化" }) });
  const moreChanges = changes.locator(".more-changes");
  if (await moreChanges.count()) {
    const total = await changes.locator(".changelog").count();
    assert.equal(await changes.locator(".changelog:visible").count(), 3);
    await moreChanges.locator("summary").click();
    assert.equal(await changes.locator(".changelog:visible").count(), total);
    await moreChanges.locator("summary").click();
    assert.equal(await changes.locator(".changelog:visible").count(), 3);
  }
  await p.locator('[data-period="7"]').click();
  await has(".chart-key", "按发布日期");
  assert.equal(
    await p.locator('[data-period="7"]').getAttribute("aria-pressed"),
    "true",
  );
  await p.locator(".chartdetails summary").click();
  assert.equal(await p.locator(".daily span").count(), 7);
  await p.locator('[data-period="30"]').click();
  const oldest = await p.locator("#cutoff option").last().getAttribute("value");
  await p.locator("#cutoff").selectOption(oldest);
  await has(".changelog", "首次观测");
  ok("6 desktop routes, chart, dates, 7/30-day controls");
  await go("topics");
  await p.locator("#keyword").selectOption({ index: 1 });
  await p.locator("#keywordB").selectOption("");
  assert.equal(await p.locator(".compare article").count(), 1);
  await p.locator("#prompt").click();
  assert.match(
    await p.evaluate(() => navigator.clipboard.readText()),
    /竞品热词|关键词作战地图/,
  );
  ok("keyword comparison and evidence-backed prompt");
  await go("posts");
  await p.locator("#sort").selectOption("speed");
  await p.locator("#platform").selectOption({ index: 1 });
  await p.locator("#postKeyword").selectOption({ index: 1 });
  await p.locator("[data-basket]").first().click();
  await p.locator('[data-note="hook"]').fill("产品特写");
  await p.locator('[data-note="angle"]').fill("比较包内收纳");
  await p.locator('[data-note="angle"]').blur();
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.waitForFunction(
    () => document.documentElement.dataset.ready === "true",
  );
  let down = p.waitForEvent("download");
  await p.locator("#exportBrief").click();
  let download = await down;
  const exported = await readFile(await download.path(), "utf8");
  assert.match(exported, /原帖：https:/);
  assert.match(exported, /开头手法：产品特写/);
  assert.match(exported, /本品牌改编方向：比较包内收纳/);
  await p.locator(".briefitem [data-basket]").first().click();
  assert.equal(await p.locator("#exportBrief").isDisabled(), true);
  ok("post filters, speed, persistent basket, brief export and removal");
  await go("data");
  down = p.waitForEvent("download");
  await p.locator("#snapTemplate").click();
  download = await down;
  assert.equal(
    JSON.parse(await readFile(await download.path(), "utf8")).version,
    1,
  );
  down = p.waitForEvent("download");
  await p.locator("#exportData").click();
  download = await down;
  assert.ok(
    JSON.parse(await readFile(await download.path(), "utf8")).length >= 2,
  );
  const input = p.locator("#snapFile");
  const samples = [sample(0), sample(1)];
  await input.setInputFiles(file("验收.json", JSON.stringify(samples)));
  await has("#toast", "新增 2 份");
  assert.equal(await p.locator("#scope").inputValue(), "private");
  await input.setInputFiles(file("duplicate.json", JSON.stringify(samples)));
  await has("#toast", "新增 0 份");
  await input.setInputFiles(file("bad.json", "{}"));
  await has("#toast", "操作未完成");
  const conflict = sample(0);
  conflict.posts = [];
  await input.setInputFiles(file("conflict.json", JSON.stringify(conflict)));
  await has("#toast", "冲突");
  await p.locator("#config [name=brand]").fill("韩国配饰验收");
  await p.locator("#config button").click();
  await has("#toast", "已保存");
  // Hold the data request to exercise a slow connection on the published site.
  let releaseData;
  const delayedData = new Promise((resolve) => { releaseData = resolve; });
  const received = p.waitForRequest((request) => new URL(request.url()).pathname.endsWith("/observations.json"));
  await p.route("**/observations.json", async (route) => {
    await delayedData;
    await route.continue();
  }, { times: 1 });
  await p.reload({ waitUntil: "domcontentloaded" });
  await received;
  try {
    assert.equal(await p.locator("#config [name=brand]").isVisible(), false);
    assert.equal(await p.locator("main h1").isVisible(), true);
  } finally {
    releaseData();
  }
  await p.waitForFunction(() => document.documentElement.dataset.ready === "true");
  assert.equal(
    await p.locator("#config [name=brand]").inputValue(),
    "韩国配饰验收",
  );
  ok(
    "templates, export, import, atomic duplicate/conflict/error paths and configuration",
  );
  await go("index");
  await has(".changelog", "新增 1 条内容");
  await p.locator("#cutoff").selectOption({ index: 2 });
  await has(".changelog", "首次观测");
  await p.locator("#cutoff").selectOption("");
  await go("topics");
  await has("table", "梳具");
  await go("posts");
  await p.locator("#sort").selectOption("speed");
  await has(".post", "每小时新增播放 2");
  await p.locator("#prompt").click();
  assert.match(
    await p.evaluate(() => navigator.clipboard.readText()),
    /爆款视频/,
  );
  await go("ads");
  for (const t of ["首次见于本次", "连续出现", "本次未见", "已确认停投"])
    await has(".ad", t);
  await p.locator("#pageId").selectOption("101");
  await p.locator("#to").selectOption({ index: 0 });
  await has(".ad", "首次观测");
  await p.locator("#to").selectOption({ index: 1 });
  await shot("ads-populated");
  await p.locator("#advertiserPreset").selectOption("");
  await p.locator("#manualAd [name=account]").fill("手工核查验收");
  await p.locator("#manualAd [name=advertiserId]").fill("303");
  assert.match(
    await p.locator("#checkAdLink").getAttribute("href"),
    /country=KR.*view_all_page_id=303/,
  );
  await p.locator("#manualAd [name=count]").fill("0");
  await p.locator("#manualAd button").click();
  await has("#toast", "已保存本次广告主核查");
  const verifiedRow = p.locator("tr").filter({ hasText: "手工核查验收" });
  assert.equal(await verifiedRow.locator("td").nth(2).innerText(), "0");
  await p.locator("#advertiserPreset").selectOption("454648791264759");
  await p.locator("#manualAd [name=count]").fill("23");
  await p.locator("#countKind").selectOption("approx");
  await p.locator("#manualAd button").click();
  await has("table", "约23条结果");
  await has("table", "约22条结果");
  ok(
    "cross-date deltas, exact zero, approximate counts, baseline and 4 ad lifecycle states",
  );
  await go("data");
  const differentMarket = sample(1);
  differentMarket.region = "日本";
  differentMarket.posts = [differentMarket.posts[0]];
  await p
    .locator("#snapFile")
    .setInputFiles(file("另一地区.json", JSON.stringify(differentMarket)));
  await has("#toast", "新增 1 份");
  await go("index");
  await p.locator("#marketFilter").selectOption("日本");
  assert.equal(await p.locator(".stat strong").first().innerText(), "1");
  await go("topics");
  assert.equal(await p.locator("#marketFilter").inputValue(), "日本");
  await p.locator("#marketFilter").selectOption("韩国");
  ok("market scope does not combine independent regions");
  await go("kol");
  down = p.waitForEvent("download");
  await p.locator("#kolTemplate").click();
  assert.match(await readFile(await (await down).path(), "utf8"), /合作价格/);
  await p
    .locator("#kolFile")
    .setInputFiles(file("kos.csv", kolCsv, "text/csv"));
  await has("#kolMapping", "确认字段映射");
  await p.locator("#kolMapping button").click();
  await has("table", "1.20");
  await has("table", "1.14");
  await p.locator("#prompt").click();
  assert.match(await p.evaluate(() => navigator.clipboard.readText()), /1.14/);
  await has("table", "指标缺失");
  await has("table", "币种不同");
  await p.locator("#quote [name=price]").fill("200");
  await p.locator("#quote button").click();
  await has("#quoteResult", "0.60");
  await shot("kol-populated");
  await p.locator(".kol-mapping > summary").click();
  await p.locator("#kolMapping details summary").click();
  await p.locator("[name=w0]").fill("90");
  await p.locator("#kolMapping button").click();
  await has("#toast", "合计 100%");
  await go("kol");
  await has("table", "1.20");
  const xl = execFileSync("python3", ["tests/workbook.py"]);
  await p
    .locator("#kolFile")
    .setInputFiles(
      file(
        "book.xlsx",
        xl,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ),
    );
  await p.locator("#kolSheet").selectOption("1");
  await p.locator("#kolMapping button").click();
  await has("table", "乙表 · 3");
  const largeKol = [
    kolCsv.split("\r\n")[0],
    ...Array.from({ length: 13 }, (_, i) => `可比${i + 1},IG,https://example.com/${i},100,1000,50,20,10,已结案,KRW,发布后 7 天,`),
    ...Array.from({ length: 12 }, (_, i) => `待补${i + 1},IG,,100,,,,,进行中,KRW,,${"较长的合作备注".repeat(30)}`),
  ].join("\r\n");
  await p.locator("#kolFile").setInputFiles(file("many.csv", largeKol, "text/csv"));
  await p.locator("#kolMapping button").click();
  const rankPage = p.locator('[data-list="kolRankPage"]');
  const waitPage = p.locator('[data-list="kolWaitPage"]');
  assert.equal(await rankPage.locator("tbody tr:visible").count(), 10);
  assert.equal(await waitPage.locator("tbody tr:visible").count(), 5);
  await p.locator(".kol-mapping > summary").click();
  await p.locator('#kolMapping [name="window"]').fill("尚未保存的窗口");
  await rankPage.locator("[data-page-select]").selectOption("1");
  assert.equal(await rankPage.locator("tbody tr:visible").first().locator("td").first().innerText(), "11");
  assert.equal(await p.locator('#kolMapping [name="window"]').inputValue(), "尚未保存的窗口");
  assert.equal(await p.locator("#quoteRow option").count(), 13);
  await p.locator("#quoteRow").selectOption("14");
  await p.locator("#quote [name=price]").fill("200");
  await waitPage.locator("[data-page-step='1']").click();
  assert.equal(await p.locator("#quote [name=price]").inputValue(), "200");
  await p.locator("#quote button").click();
  await has("#quoteResult", "0.60");
  const longNote = waitPage.locator(".page-group:not([hidden]) .more-copy").first();
  await longNote.locator("summary").click();
  assert.equal(await longNote.getAttribute("open"), "");
  ok(
    "CSV/XLSX import, paged ranking and pending rows, private mapping, weights and quote",
  );
  await p.locator("#scope").selectOption("public");
  await go("index");
  await p.locator("#cutoff").selectOption("");
  for (const width of [390, 320, 810]) {
    await p.setViewportSize({ width, height: 850 });
    for (const pg of files) {
      await go(pg);
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "overflow " + pg + " " + width,
      );
      if (width === 390) await shot("mobile-" + pg);
    }
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator("#menu").click();
  await p
    .getByRole("navigation")
    .getByRole("link", { name: "观测总览" })
    .click();
  await has("h1", "观测总览");
  ok("6 routes at 320/390/810px and mobile navigation");
  const raw = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 1280, height: 800 },
  });
  const nojs = await raw.newPage();
  for (const pg of files) {
    const r = await nojs.goto(base + pg + ".html", {
      waitUntil: "domcontentloaded",
    });
    assert.equal(r.status(), 200);
    assert.ok(await nojs.locator("main h1").isVisible());
    assert.ok((await nojs.locator("main section").count()) > 0);
    if (pg === "index" || pg === "topics") {
      const more = nojs.locator(pg === "index" ? ".more-changes" : ".more-keywords").first();
      if (await more.count()) {
        await more.locator("summary").click();
        assert.equal(await more.getAttribute("open"), "");
      }
    }
    if (pg === "posts") {
      const list = nojs.locator('[data-list="postPage"]');
      if (await list.count()) {
        assert.equal(await list.locator(".post:visible").count(), 5);
        await list.locator(".no-ready-fallback > summary").click();
        assert.ok((await list.locator(".post:visible").count()) > 5);
      }
    }
  }
  await raw.close();
  assert.deepEqual(errors, []);
  ok("6 no-JavaScript reports; zero uncaught browser errors");
} finally {
  await browser.close();
}
