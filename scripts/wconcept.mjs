import { chromium } from "playwright";

// The public ranked list appears when a visitor focuses the site's search box.
const base = process.argv[2];
const browser = await chromium.launch(process.env.CHROME_BINARY
  ? { executablePath: process.env.CHROME_BINARY }
  : { channel: "chrome" });
const page = await browser.newPage({ locale: "ko-KR", timezoneId: "Asia/Seoul" });
let stage = "打开韩国站";
const failures = new Set();
page.on("response", response => {
  const url = new URL(response.url());
  if (url.hostname.endsWith(".wconcept.co.kr") && response.status() >= 400)
    failures.add(response.status() + " " + url.hostname);
});
try {
  const res = await page.goto(base, { waitUntil: "domcontentloaded", timeout: 25000 });
  if (!res?.ok()) throw Error("HTTP " + res?.status());
  stage = "等待搜索框";
  const field = page.locator("#searchInpHeader");
  await field.waitFor({ timeout: 10000 });
  stage = "查看热门搜索";
  await field.click({ timeout: 10000 });
  const popular = page.locator("div.popular").filter({
    has: page.getByRole("heading", { name: "인기 검색어", exact: true }),
  });
  const rows = popular.locator("ol li");
  try {
    await rows.nth(9).waitFor({ timeout: 8000 });
  } catch {
    // A server-rendered input can become visible before the site's event handlers load.
    await page.keyboard.press("Escape");
    await field.blur();
    await field.click({ timeout: 5000 });
    await rows.nth(9).waitFor({ timeout: 8000 });
  }
  const entries = await rows.evaluateAll((items) => items.map(item => {
    const rank = Number(item.querySelector(".num")?.textContent);
    const term = item.querySelector(".word")?.textContent.trim();
    const url = new URL("/search", location.origin);
    url.search = new URLSearchParams({ keyword: term, type: "popular" });
    return { rank, term, url: url.href };
  }));
  console.log(JSON.stringify(entries));
} catch (err) {
  console.error([stage, new URL(page.url()).hostname, (await page.title()).slice(0, 55), ...failures, err.name].join(" · "));
  process.exitCode = 1;
} finally {
  await browser.close();
}
