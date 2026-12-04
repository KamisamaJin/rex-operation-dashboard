import { chromium } from "playwright";

// The public ranked list appears when a visitor focuses the site's search box.
const base = process.argv[2];
const browser = await chromium.launch(process.env.CHROME_BINARY
  ? { executablePath: process.env.CHROME_BINARY }
  : { channel: "chrome" });
try {
  const page = await browser.newPage({ locale: "ko-KR", timezoneId: "Asia/Seoul" });
  await page.goto(base, { waitUntil: "domcontentloaded", timeout: 25000 });
  await page.locator("#searchInpHeader").click({ timeout: 10000 });
  const popular = page.locator("div.popular").filter({
    has: page.getByRole("heading", { name: "인기 검색어", exact: true }),
  });
  const rows = popular.locator("ol li");
  await rows.nth(9).waitFor({ timeout: 12000 });
  const entries = await rows.evaluateAll((items) => items.map(item => {
    const rank = Number(item.querySelector(".num")?.textContent);
    const term = item.querySelector(".word")?.textContent.trim();
    const url = new URL("/search", location.origin);
    url.search = new URLSearchParams({ keyword: term, type: "popular" });
    return { rank, term, url: url.href };
  }));
  console.log(JSON.stringify(entries));
} finally {
  await browser.close();
}
