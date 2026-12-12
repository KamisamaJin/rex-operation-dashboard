import {
  pages,
  esc as e,
  url,
  fmt,
  history,
  days,
  within,
  localDay,
  keywordStats,
  adDiff,
  metaLibraryUrl,
  kolFields,
} from "./model.js";
import { icon as I, logo } from "./icons.js";
const link = (u, t) =>
  url(u)
    ? `<a class="source" href="${e(url(u))}" target="_blank" rel="noreferrer">${e(t)} ${I("link")}</a>`
    : e(t);
const opt = (v, t, chosen) =>
  `<option value="${e(v)}" ${v === chosen ? "selected" : ""}>${e(t)}</option>`;
const select = (id, label, options, val) =>
  `<label>${e(label)}<select id="${id}">${options.map(([v, t]) => opt(v, t, val)).join("")}</select></label>`;
const stat = (name, val, note, ico, tone = "") =>
  `<div class="stat ${tone}"><div class="stat-top"><span>${e(name)}</span><span class="iconbox">${I(ico)}</span></div><strong>${e(val)}</strong><small>${e(note)}</small></div>`;
const empty = (title, detail, action = "") =>
  `<div class="empty"><span class="emptyicon">${I("layers")}</span><strong>${e(title)}</strong><p>${e(detail)}</p>${action}</div>`;
const importLink = '<a class="btn" href="data.html">导入观测快照</a>';
const panel = (title, body, aside = "") =>
  `<section class="panel"><header class="panelhead"><h2>${title}</h2>${aside}</header>${body}</section>`;
const table = (heads, rows) =>
  `<div class="tablewrap" tabindex="0" aria-label="数据表"><table><thead><tr>${heads.map((h) => "<th>" + e(h) + "</th>").join("")}</tr></thead><tbody>${rows.map((r) => "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>").join("")}</tbody></table></div>`;
function paged(items, key, label, size, ui, render) {
  const total = items.length;
  const pages = Math.ceil(total / size);
  if (pages <= 1) return render(items, 0);
  const requested = Number(ui[key] || 0);
  const current = Number.isInteger(requested) ? Math.max(0, Math.min(requested, pages - 1)) : 0;
  const groups = Array.from({ length: pages }, (_, i) => items.slice(i * size, (i + 1) * size));
  return `<div class="paged-results" data-list="${e(key)}" data-current="${current}" data-size="${size}" data-count="${total}">
    ${groups.map((group, i) => `<div class="page-group" data-index="${i}" tabindex="-1" ${i === current ? "" : "hidden"}>${render(group, i * size)}</div>`).join("")}
    <nav class="page-controls interactive" aria-label="${e(label)}分页">
      <span class="page-range" aria-live="polite">第 ${current * size + 1}–${Math.min((current + 1) * size, total)} 条，共 ${total} 条</span>
      <div class="page-buttons"><button type="button" class="btn sm" data-page-step="-1" ${current === 0 ? "disabled" : ""}>上一页</button>
      <label>第 <select data-page-select="${e(key)}" aria-label="${e(label)}页码">${groups.map((_, i) => opt(String(i), String(i + 1), String(current))).join("")}</select> / ${pages} 页</label>
      <button type="button" class="btn sm" data-page-step="1" ${current === pages - 1 ? "disabled" : ""}>下一页</button></div>
    </nav>
    <details class="more-list no-ready-fallback"><summary>查看其余 ${total - size} 条</summary>${render(items.slice(size), size)}</details>
  </div>`;
}
function excerpt(text, key, linkedUrl = "", limit = 180) {
  const full = String(text || "");
  const characters = Array.from(full);
  const short = characters.length > limit ? characters.slice(0, limit).join("").trimEnd() + "…" : full;
  const preview = linkedUrl ? `<h3>${link(linkedUrl, short)}</h3>` : `<p>${e(short)}</p>`;
  return preview + (short === full ? "" : `<details class="more-list more-copy" data-preserve="${e(key)}"><summary><span class="when-closed">展开全文</span><span class="when-open">收起全文</span></summary><p class="copy-full">${e(full)}</p></details>`);
}
const tableText = (value, key) => Array.from(String(value || "")).length > 60
  ? `<div class="table-excerpt">${excerpt(value, key, "", 60)}</div>`
  : e(value);
export function stamp(t, tz, precise = false) {
  return t
    ? new Intl.DateTimeFormat("zh-CN", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        ...(precise ? { second: "2-digit", fractionalSecondDigits: 3 } : {}),
        hourCycle: "h23",
      }).format(new Date(t))
    : "尚无记录";
}
const subtitles = {
  index: "查看内容趋势、品牌动态与最新观测。",
  topics: "查看韩国站内热搜、时尚搜索周报、创作者标签和品牌帖子用词。",
  posts: "筛选近期内容，整理下一份选题简报。",
  ads: "按广告主、地区和观测时间对比创意变化。",
  kol: "统一比较合作表现，试算下一次报价。",
  data: "管理工作区、观测快照和品牌配置。",
};
export function context(seed, local = {}, ui = {}) {
  const cfg = {
    ...seed.config,
    ...(ui.scope === "private" ? local.config || {} : {}),
  };
  const snaps = ui.scope === "private" ? local.snapshots || [] : seed.snapshots;
  const markets = [...new Set(snaps.map((s) => s.region))];
  const market = markets.includes(ui.market)
    ? ui.market
    : markets.includes(cfg.region)
      ? cfg.region
      : markets[0] || cfg.region;
  const scopedSnaps =
    ui.scope === "private" &&
    ["index", "posts", "topics", "ads"].includes(ui.page)
      ? snaps.filter((s) => s.region === market)
      : snaps;
  const snapsSorted = [...scopedSnaps].sort((a, b) =>
    a.observed_at.localeCompare(b.observed_at),
  );
  const selectedCutoff = snapsSorted.some((s) => s.observed_at === ui.cutoff)
    ? ui.cutoff
    : "";
  const cutoff =
    selectedCutoff || snapsSorted.at(-1)?.observed_at || seed.built_at;
  const records = snapsSorted.filter((s) => s.observed_at <= cutoff);
  const all = history(records.filter((s) => !s.tracked_brand));
  const n = Number(ui.period || 30);
  const tz = cfg.timezone;
  const posts = within(all, cutoff, n, tz);
  const picked = (local.basket || [])
    .map((key) => local.savedPosts?.[key] || all.find((p) => p.key === key))
    .filter(Boolean);
  return {
    picked,
    cfg,
    market,
    markets,
    seed,
    local,
    ui: { ...ui, cutoff: selectedCutoff },
    snaps: records,
    available: snapsSorted,
    all,
    cutoff,
    n,
    tz,
    posts,
    ks: keywordStats(posts),
    scope: ui.scope || "public",
  };
}
export function sidebar(page, c) {
  return `<aside id="side"><a class="brand" href="index.html">${logo}<b>观物</b></a><div class="side-caption">内容运营工作台</div><nav aria-label="主要导航">${Object.entries(
    pages,
  )
    .map(
      ([key, [label, ico]], i) =>
        (i === 0
          ? '<div class="navlabel">分析看板</div>'
          : i === 5
            ? '<div class="navlabel tools-label">工作区</div>'
            : "") +
        `<a class="navitem ${key === page ? "active" : ""}" ${key === page ? 'aria-current="page"' : ""} href="${key}.html">${I(ico)}${label}</a>`,
    )
    .join(
      "",
    )}</nav><div class="sidefoot">${I("globe")}<div><b>${e(c.cfg.region)}市场</b><small>${e(c.cfg.timezone)}</small></div></div></aside>`;
}
function timeTools(c) {
  return `<div class="segments interactive" aria-label="观测周期">${[7, 30].map((n) => `<button data-period="${n}" aria-pressed="${c.n === n}" class="${c.n === n ? "chosen" : ""}">${n} 天</button>`).join("")}</div>`;
}
function chart(c) {
  const labels = days(c.cutoff, c.n, c.tz);
  const map = new Map(labels.map((d) => [d, 0]));
  for (const p of c.posts) {
    const day = localDay(p.published_at, c.tz);
    map.set(day, map.get(day) + 1);
  }
  const vals = [...map.values()],
    peak = Math.max(1, ...vals);
  const max = peak <= 4 ? 4 : Math.ceil(peak / 4) * 4;
  function plot(compact) {
    const w = compact ? 340 : 720,
      h = 178,
      x0 = compact ? 24 : 32,
      x1 = w - 15,
      y0 = 10,
      y1 = 145,
      dx = (x1 - x0) / vals.length;
    const ticks = compact
      ? c.n === 7
        ? [0, 2, 4, 6]
        : [0, 9, 19, 29]
      : c.n === 7
        ? [0, 1, 2, 3, 4, 5, 6]
        : [0, 5, 10, 15, 20, 25, 29];
    const grid = Array.from({ length: 5 }, (_, i) => {
      const y = y1 - ((y1 - y0) * i) / 4;
      return `<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="#e8e4e6" stroke-dasharray="3 5"/><text x="18" y="${y + 4}" text-anchor="end">${(max * i) / 4}</text>`;
    }).join("");
    const bars = vals
      .map((v, i) => {
        const height = (v / max) * (y1 - y0);
        return `<rect x="${x0 + i * dx + dx * 0.18}" y="${y1 - height}" width="${dx * 0.64}" height="${height}" rx="3" fill="${v === peak ? "#793753" : "#bf899e"}"><title>${labels[i]}：${v} 条</title></rect>`;
      })
      .join("");
    const axis = ticks
      .map(
        (i) =>
          `<text x="${x0 + (i + 0.5) * dx}" y="170" text-anchor="middle">${labels[i].slice(5).replace("-", "/")}</text>`,
      )
      .join("");
    return `<svg class="chart ${compact ? "chart-small" : "chart-wide"}" role="img" aria-label="近 ${c.n} 天样本发布量，共 ${c.posts.length} 条" viewBox="0 0 ${w} ${h}">${grid}${bars}${axis}</svg>`;
  }
  return `<div class="chart-key"><i></i>已观测样本 · 按发布日期（条）</div>${plot(false)}${plot(true)}<details class="chartdetails"><summary>查看每日数值</summary><div class="daily">${labels.map((d, i) => `<span>${d.slice(5)} <b>${vals[i]}</b></span>`).join("")}</div></details>`;
}
function changes(c) {
  const latest = new Map();
  for (const s of c.snaps) latest.set(JSON.stringify([s.source, s.region]), s);
  const rows = [...latest.values()]
    .sort((a, b) => b.observed_at.localeCompare(a.observed_at))
    .map((s) => {
      const prev = c.snaps
        .filter(
          (x) =>
            x.source === s.source &&
            x.region === s.region &&
            x.observed_at < s.observed_at,
        )
        .at(-1);
      const before = new Map(
        (prev?.posts || []).map((p) => [JSON.stringify([p.platform, p.id]), p]),
      );
      const added = s.posts.filter(
        (p) => !before.has(JSON.stringify([p.platform, p.id])),
      );
      const rise = s.posts.filter((p) => {
        const v = before.get(JSON.stringify([p.platform, p.id]));
        return v && p.views != null && v.views != null && p.views > v.views;
      });
      const adChanges = prev
        ? adDiff(prev, s).filter((a) => a.change !== "连续出现")
        : [];
      const growth = rise
        .map((p) => ({
          p,
          old: before.get(JSON.stringify([p.platform, p.id])).views,
        }))
        .sort((a, b) => b.p.views - b.old - (a.p.views - a.old))
        .slice(0, 2);
      const check = s.ad_checks[0];
      const name =
        check && s.source.startsWith("Meta 广告库 · ")
          ? check.account + " · Meta 广告库"
          : s.source;
      return `<div class="changelog"><div><b>${e(name)}</b><small>${e(s.region)} · ${e(stamp(s.observed_at, c.tz))}</small></div><p>${prev ? `对比 ${e(stamp(prev.observed_at, c.tz))}：新增 ${added.length} 条内容，${rise.length} 条播放上升${(s.ads.length || s.ads_reviewed) && (prev.ads.length || prev.ads_reviewed) ? "，" + adChanges.length + " 条广告变化" : ""}。` : `首次观测，记录 ${s.posts.length} 条内容${s.ads.length || s.ad_checks.length ? "、" + s.ads.length + " 条广告素材" : ""}。`}</p>${growth.map(({ p, old }) => '<div class="growth">' + link(p.url, p.text || p.account) + "<small>播放 " + fmt(old) + " → " + fmt(p.views) + "（+" + fmt(p.views - old) + "）</small></div>").join("")}${added[0] ? link(added[0].url, "查看新增原帖") : ""}${check ? link(check.url, check.reported_count || (check.count != null ? "在投 " + fmt(check.count) + " 条 · 核查来源" : "核查广告主")) : ""}${adChanges[0] ? link(adChanges[0].url, "查看广告") : ""}</div>`;
    });
  const visible = rows.slice(0, 3).join("");
  const remaining = rows.slice(3);
  return visible + (remaining.length
    ? `<details class="more-list more-changes"><summary><span class="when-closed">查看其余 ${remaining.length} 条观测</span><span class="when-open">收起其余观测</span></summary>${remaining.join("")}</details>`
    : "");
}
function overview(c) {
  const accounts = new Set(c.posts.map((p) => p.account));
  const chips = c.ks.slice(0, 5);
  return `<div class="stats">${stat("观测内容", fmt(c.posts.length), "按原帖 ID 去重", "layers")}${stat("覆盖品牌", accounts.size, "周期内发布内容的品牌", "bag", "sage")}${stat("关联关键词", c.ks.length, "命中当前观测样本", "hash", "amber")}${stat("历史快照", c.snaps.length, "截至所选时间", "database", "blue")}</div>
 <div class="dashboard-grid">${panel("内容发布趋势", chart(c), timeTools(c))}${panel("品牌帖子高频词", chips.length ? `<div class="ranklist">${chips.map((k, i) => `<a href="topics.html?keyword=${encodeURIComponent(k.name)}"><span class="rank">${String(i + 1).padStart(2, "0")}</span><div><b>${e(k.name)}</b><div class="meter"><i style="width:${Math.round((k.items.length / chips[0].items.length) * 100)}%"></i></div></div><strong>${k.items.length}<small> 条</small></strong></a>`).join("")}</div>` : empty("暂无关键词", "导入带关键词的内容后可查看排行。"), '<a href="topics.html">查看全部</a>')}</div>
 ${c.scope === "public" ? portalBoards(c, true) : ""}<div class="dashboard-grid lower">${panel("观测变化", changes(c) || empty("等待首份快照", "导入两次观测后可查看变化。", importLink))}${panel("数据来源", health(c), '<a href="data.html">管理</a>')}</div>${spotlight(c)}`;
}
function spotlight(c) {
  const pinned = [...c.posts].sort((a, b) =>
    b.published_at.localeCompare(a.published_at),
  );
  const chosen = [];
  for (const p of pinned) {
    if (!chosen.some((v) => v.account === p.account)) chosen.push(p);
    if (chosen.length === 3) break;
  }
  if (!chosen.length) return "";
  return panel(
    "品牌最新内容",
    `<div class="spotgrid">${chosen.map((p) => `<a class="spot" href="${e(p.url)}" target="_blank" rel="noreferrer" title="${e(p.text || "查看原帖")}">${p.thumbnail ? `<img alt="" loading="lazy" src="${e(p.thumbnail)}">` : ""}<div><small>${e(p.account)} · ${e(localDay(p.published_at, c.tz))}</small><b>${e(p.text || "查看原帖")}</b></div></a>`).join("")}</div>`,
    '<a href="posts.html">查看内容列表</a>',
  );
}
function health(c) {
  if (c.scope === "public" && !c.ui.cutoff && c.seed.social?.checks?.length) {
    const checks = c.seed.social.checks;
    const channels = c.seed.status?.checks || [];
    const youtube = channels.length ? channels.filter(r => r.ok).length + " / " + channels.length + " 频道已更新" : (c.seed.status?.error ? "更新失败" : "已有观测");
    const row = (platform, label, ok) => `<div><span class="point ${ok ? "ok" : ""}"></span><b>${e(platform)}</b><small>${e(label)}</small></div>`;
    return '<div class="healthlist">' + row("YouTube", youtube, !c.seed.status?.error)
      + ["Instagram", "TikTok", "Meta 广告"].map((p) => {
        const group = checks.filter((r) => r.platform === p);
        const current = group.filter(r => r.state === "ok" && localDay(r.last_success, "Asia/Seoul") === localDay(c.seed.social.at, "Asia/Seoul"));
        const count = current.length;
        const mentions = current.filter(r => r.method?.includes("品牌提及")).length;
        return row(p, mentions ? `${count - mentions} 个官号 · ${mentions} 个品牌提及` : `${count} / ${group.length} 品牌已更新`, count === group.length);
      }).join("") + "</div>" + (c.seed.status?.error ? '<p class="notice">YouTube · ' + e(c.seed.status.error) + "</p>" : "") + freshness(c);
  }
  const sources = [
    ...new Set(c.snaps.flatMap((s) => s.posts.map((p) => p.platform))),
  ];
  return `<div class="healthlist">${sources.map((s) => `<div><span class="point ok"></span><b>${e(s)}</b><small>已有观测</small></div>`).join("")}${[
    "Instagram",
    "TikTok",
  ]
    .filter(
      (s) => !sources.map((x) => x.toLowerCase()).includes(s.toLowerCase()),
    )
    .map(
      (s) =>
        `<div><span class="point"></span><b>${s}</b><small>未接入</small></div>`,
    )
    .join(
      "",
    )}<div><span class="point ${c.snaps.some((s) => s.ad_checks.length || s.ads.length) ? "ok" : ""}"></span><b>Meta 广告</b><small>${c.snaps.some((s) => s.ad_checks.length || s.ads.length) ? "已有快照" : "待导入"}</small></div></div>${c.scope === "public" && c.seed.status?.error ? `<p class="notice">最近采集失败 · ${e(stamp(c.seed.status.at, c.tz))} · ${e(c.seed.status.error)}</p>` : ""}${freshness(c)}`;
}
function freshness(c) {
  if (c.scope !== "public" || c.ui.cutoff) return "";
  const sources = [["YouTube", c.seed.status?.at], ["社媒", c.seed.social?.at],
    ...Object.entries(c.seed.searchStatus || {}).map(([name, value]) => [name, value.at])];
  const now = Date.now();
  const today = localDay(new Date(now).toISOString(), "Asia/Seoul");
  const deadline = Date.parse(today + "T09:17:00+09:00");
  const overdue = sources.filter(([, at]) => {
    if (!at) return now >= deadline;
    const observed = Date.parse(at);
    return !Number.isFinite(observed) || now - observed > 26 * 3600000 ||
      (now >= deadline && localDay(at, "Asia/Seoul") !== today);
  });
  return overdue.length ? '<p class="notice">计划更新延迟或超过 26 小时未采集 · ' +
    overdue.map(([name, at]) => e(name) + "（" + e(at && Number.isFinite(Date.parse(at)) ? stamp(at, "Asia/Seoul") : "尚无有效记录") + "）").join("、") + "</p>" : "";
}
function youtubeCoverage(c) {
  const checks = c.seed.status?.checks;
  if (c.scope !== "public" || !checks?.length) return "";
  return panel("YouTube 频道采集", table(["品牌", "本轮结果", "最近成功（韩国时间）"], checks.map(r => [
    e(r.brand), e(r.ok ? "已更新" : r.reason), e(stamp(r.last_success, "Asia/Seoul")),
  ])), '<span class="meta">采集 ' + e(stamp(c.seed.status.at, "Asia/Seoul")) + "</span>");
}
function socialCoverage(c) {
  if (c.scope !== "public" || !c.seed.social?.checks?.length) return "";
  const mode = c.seed.social.mode === "free" ? "仅免费来源" : "免费来源优先，缺失时可使用已配置的 ScrapeCreators 额度";
  return panel("韩国市场每日采集", identityReview(c) + '<p>计划每日韩国时间 08:17 采集，实际时间受调度影响。' + (c.seed.social.mode ? e(mode) + "。" : "") + '互动指标为公开累计值。广告筛选投放国家 KR 和在投状态。数量缺失时保留空值。</p>' +
    table(["品牌", "平台", "核查对象", "本轮结果", "最近成功（韩国时间）"], c.seed.social.checks.map((r) => {
      const id = r.identity;
      const target = !id ? "待确认" : r.platform === "Meta 广告" ? link(metaLibraryUrl(id), id) :
        link(r.platform === "Instagram" ? "https://www.instagram.com/" + encodeURIComponent(id) + "/" : "https://www.tiktok.com/@" + encodeURIComponent(id), "@" + id);
      const result = r.examined == null ? r.samples + " 条" : "检查 " + r.examined + " 条，命中 " + r.samples + " 条";
      const earlier = r.last_success && localDay(r.last_success, "Asia/Seoul") !== localDay(c.seed.social.at, "Asia/Seoul");
      const rejected = Object.values(r.diagnostics?.rejected || {}).reduce((sum, count) => sum + count, 0);
      const label = (r.state === "ok" ? (earlier ? "沿用上次 · " : "") + (r.provider || "ScrapeCreators") + " · " + (r.method || "已采样") + " · " + result : (r.state === "unverified" ? "待核实 · " : "") + r.reason) +
        (rejected && r.state === "ok" ? " · 待核 " + rejected + " 条" : "");
      return [e(r.brand), e(r.platform), target, e(label) + (r.undated_count ? ' · <a href="posts.html#undated-tiktok">' + e(r.undated_count) + " 条待核发布日期</a>" : ""), e(stamp(r.last_success, "Asia/Seoul"))];
    })) + '<p class="meta">本轮结束 ' + e(stamp(c.seed.social.at, "Asia/Seoul")) + "</p>");
}
function portalBoards(c, compact = false) {
  if (c.scope !== "public") return "";
  const cutoff = c.ui.cutoff && Date.parse(c.ui.cutoff);
  const boards = (c.seed.searchBoards || []).filter((b) => !cutoff || Date.parse(b.observed_at) <= cutoff)
    .sort((a, b) => Date.parse(b.observed_at) - Date.parse(a.observed_at));
  const sources = [
    ["naver", "Naver DataLab", "时尚配饰购物热搜", "Naver 购物洞察的时尚配饰日榜。原榜筛选项为「패션잡화 → 일간」。"],
    ["wconcept", "W Concept", "时尚站内热搜", "打开韩国站搜索框可查看「인기 검색어」前十名。平台未注明排名的统计周期。"],
    ["zigzag", "ZIGZAG", "每周搜索涨跌", "KakaoStyle 搜索周报正文披露了这些词的搜索变化。保留原文顺序，每日检查新一期。"],
    ["brunch", "BrunchStory", "创作者文章标签", "从包袋、珠宝、眼镜、发型四个韩文话题各取最近发布的至多三篇，统计与话题共同出现的作者标签。点击原词可看一篇命中文章。"],
    ["daum", "Daum", "韩国综合议题趋势", "Daum 综合搜索、新闻和网页等信号。每天保留一次榜单快照。"],
  ];
  const cards = sources.filter(([key]) => !compact || ["naver", "daum"].includes(key)).map(([key, source, title, explanation]) => {
    const board = boards.find((b) => b.source === source);
    const status = c.seed.searchStatus?.[key];
    const notice = !cutoff && status?.ok === false ? '<p class="notice">' + (status.partial ? "本轮部分更新" : "本轮读取失败") + ' · ' + e(stamp(status.at, c.tz)) + (status.reason ? " · " + e(status.reason) : "") + '</p>' : "";
    if (!board) return panel(source + " · " + title, notice + empty("此时间尚无观测", "可切换到最新观测。"));
    const when = source === "Daum" ? board.period.replace("오늘 ", "当日 ").replace(" 기준", "（韩国时间）") : board.period;
    const entries = board.entries;
    let period = "榜期 " + when;
    let sourceLabel = "平台原榜";
    let metric = "名次";
    let metricValue = (r) => r.rank;
    if (key === "wconcept") {
      period = "";
      sourceLabel = "平台搜索框";
    } else if (key === "zigzag") {
      period = "周报发布 " + when;
      sourceLabel = "阅读本期周报";
      metric = "搜索变化";
      metricValue = (r) => (r.growth_pct > 0 ? "+" : "") + r.growth_pct.toLocaleString("zh-CN") + "%";
    } else if (key === "brunch") {
      period = "文章发布 " + when + " · 核实 " + board.articles.length + "/" + board.attempted + " 篇";
      sourceLabel = "珠宝话题原页";
      metric = "命中文章";
      metricValue = (r) => r.count + " 篇";
    }
    const headers = ["韩文原词", metric];
    if (key === "brunch") headers.push("来源话题");
    const rows = entries.map((r) => {
      const cells = [link(r.url, r.term), e(metricValue(r))];
      if (key === "brunch") {
        const topics = board.articles.filter((a) => a.tags.includes(r.term)).flatMap((a) => a.topics.filter((t) => a.tags.includes(t)));
        cells.push(e([...new Set(topics)].join("、")));
      }
      return cells;
    });
    const initial = rows.slice(0, compact ? 3 : 5);
    const remaining = compact ? [] : rows.slice(5);
    const evidence = rows.length
      ? table(headers, initial) + (remaining.length
        ? `<details class="more-list more-keywords"><summary><span class="when-closed">查看其余 ${remaining.length} 个词</span><span class="when-open">收起其余词</span></summary>${table(headers, remaining)}</details>`
        : "")
      : '<p class="meta">这批文章仅含采样话题本身的标签。</p>';
    return panel(source + " · " + title, '<p class="meta">' + e(explanation) + '</p>' +
      '<p class="meta">' + (period ? e(period) + ' · ' : '') + '采集（韩国时间） ' + e(stamp(board.observed_at, "Asia/Seoul")) + '</p>' + notice + evidence,
      compact ? '<a href="topics.html#korean-search">全部 5 个来源</a>' : link(board.url, sourceLabel));
  });
  return '<div class="dashboard-grid" id="korean-search">' + cards.join("") + '</div>';
}
function identityReview(c) {
  if (c.scope !== "public" || c.ui.cutoff) return "";
  const brand = c.seed.brands?.find((b) => b.name === "J.ESTINA");
  const r = c.seed.social?.checks?.find((row) => row.brand === "J.ESTINA" && row.platform === "TikTok");
  if (!brand?.identity_review || r?.identity) return "";
  const review = brand.identity_review;
  const automatic = r?.identity_note || (Number.isInteger(r?.directory_candidates)
    ? "TikTok 韩文账号检索返回 " + r.directory_candidates + " 个候选" + (r.profiles_reviewed ? "，另核对 " + r.profiles_reviewed + " 个相关主页" : "") + "。尚未确认韩国官号。复核时间 " + stamp(r.identity_checked_at, "Asia/Seoul") + "。"
    : "");
  return '<div class="notice"><b>J.ESTINA 韩国 TikTok 官号尚未核实</b><p>' +
    e(review.date) + ' 人工复核：韩国官网列出 Instagram、Facebook 和 YouTube，两个近名 TikTok 账号均未获得品牌背书。另有可确认的越南市场推广。每日展示品牌提及及实际作者，每周复核官网和官方 Instagram。</p>' +
    (automatic ? '<p>' + e(automatic) + '</p>' : '') + review.sources.map((r) => link(r.url, r.label)).join(" · ") + '</div>';
}
function topics(c) {
  const list = c.ks;
  const name = list.some((k) => k.name === c.ui.keyword)
    ? c.ui.keyword
    : (list[0]?.name ?? "");
  const b = c.ui.keywordB ?? list.find((k) => k.name !== name)?.name ?? "";
  const selection = [...new Set([name, b])]
    .map((n) => list.find((k) => k.name === n))
    .filter(Boolean);
  const options = list.map((k) => [k.name, k.name]);
  const priorEnd = new Date(
    Date.parse(c.cutoff) - c.n * 86400000,
  ).toISOString();
  const prior = new Map(
    keywordStats(within(c.all, priorEnd, c.n, c.tz)).map((k) => [
      k.name,
      k.items.length,
    ]),
  );
  const counts = new Map();
  for (const s of c.snaps)
    for (const t of s.topics)
      counts.set(JSON.stringify([s.region, t.platform, t.keyword]), {
        ...t,
        at: s.observed_at,
        region: s.region,
      });
  const accounts = [...new Set(c.posts.map((p) => p.account))];
  const top = list.slice(0, 10);
  return (
    portalBoards(c) +
    panel(
      "品牌帖子关键词对比",
      list.length
        ? `<div class="filters interactive">${select("keyword", "关键词 A", options, name)}${select("keywordB", "关键词 B", [["", "不比较"], ...options], b)}</div><div class="compare">${selection.map((k) => `<article><span class="tag"># ${e(k.name)}</span><h3>${k.items.length} <small>条内容</small></h3><p>${k.accounts.size} 个品牌 · ${e([...k.accounts].join("、"))}</p><p>前 ${c.n} 天样本 ${prior.get(k.name) || 0} 条 · 变化 ${k.items.length - (prior.get(k.name) || 0) > 0 ? "+" : ""}${k.items.length - (prior.get(k.name) || 0)} 条</p>${link(k.items[0].url, "代表原帖")} <a href="posts.html?keyword=${encodeURIComponent(k.name)}">查看相关内容</a></article>`).join("")}</div>`
        : empty(
            "暂无可比较的词",
            "导入带关键词的帖子后可进行对比。",
            importLink,
          ),
      timeTools(c),
    ) +
    panel(
      "品牌 × 关键词覆盖",
      top.length
        ? table(
            ["关键词", ...accounts],
            top.map((k) => [
              e(k.name),
              ...accounts.map((a) => {
                const n = k.items.filter((p) => p.account === a).length;
                return n ? `<span class="heat">${n}</span>` : "0";
              }),
            ]),
          )
        : empty("没有覆盖记录", "统计单位为观测样本中的帖子数。"),
      "<small>样本帖子数 · 前 10 个词</small>",
    ) +
    panel(
      "平台话题计数",
      counts.size
        ? table(
            ["话题", "平台 / 地区", "帖子量", "观测时间", "来源"],
            [...counts.values()].map((t) => [
              e(t.keyword),
              e(t.platform + " / " + t.region),
              fmt(t.count),
              e(stamp(t.at, c.tz)),
              link(t.url, "核查"),
            ]),
          )
        : empty(
            "暂无平台总量",
            "当前关键词排行采用样本内帖子数。平台话题总量可随快照导入。",
          ),
    )
  );
}
function postsPage(c) {
  const mentions = c.snaps.filter((s) => s.tracked_brand);
  const datedUrls = new Set(c.all.map(p => p.url));
  const undated = new Map();
  for (const snapshot of c.snaps) {
    for (const item of snapshot.undated_videos || []) {
      if (!datedUrls.has(item.url)) undated.set(item.url, [e(snapshot.source), `<div class="table-excerpt">${excerpt(item.text || "查看视频", "undated:" + item.url, item.url, 90)}</div>`, fmt(item.views), e(stamp(snapshot.observed_at, c.tz))]);
    }
  }
  const mentionRows = within(history(mentions), c.cutoff, c.n, c.tz)
    .sort((a, b) => b.published_at.localeCompare(a.published_at));
  let rows = c.posts.filter(
    (p) =>
      (!c.ui.keyword || p.keywords.includes(c.ui.keyword)) &&
      (!c.ui.platform || p.platform === c.ui.platform),
  );
  const sort = c.ui.sort || "views";
  rows.sort((a, b) =>
    sort === "latest"
      ? b.published_at.localeCompare(a.published_at)
      : (b[sort] ?? -Infinity) - (a[sort] ?? -Infinity) ||
        b.published_at.localeCompare(a.published_at),
  );
  const basket = new Set(c.local.basket || []);
  const picked = c.picked;
  const notes = c.local.notes || {};
  const noteFields = (p) =>
    `<div class="formgrid briefnotes"><label>开头手法<input data-note="hook" data-key="${e(p.key)}" value="${e(notes[p.key]?.hook || "")}"></label><label>本品牌改编方向<input data-note="angle" data-key="${e(p.key)}" value="${e(notes[p.key]?.angle || "")}"></label></div>`;
  const renderPosts = (items) => `<div class="postlist">${items.map((p) => `<article class="post"><div class="posthead"><b>${e(p.account)}</b><span>${e(p.platform)} · ${e(localDay(p.published_at, c.tz))}</span></div><div class="postbody">${p.thumbnail ? '<img loading="lazy" referrerpolicy="no-referrer" alt="" src="' + e(p.thumbnail) + '">' : ""}<div>${excerpt(p.text || "查看原帖", "post:" + p.key, p.url)}<div class="tags">${p.keywords.map((k) => "<span># " + e(k) + "</span>").join("")}</div><p class="postnums">播放 <b>${fmt(p.views)}</b>　点赞 <b>${fmt(p.likes)}</b>　评论 <b>${fmt(p.comments)}</b>　收藏 <b>${fmt(p.saves)}</b>　转发 <b>${fmt(p.shares)}</b></p></div></div><footer><small>${p.speed != null ? "每小时新增播放 " + fmt(p.speed) : p.history.length === 1 ? "首次发现" : "暂无可比播放数"} · 观测 ${e(stamp(p.at, c.tz))}</small><button class="btn sm interactive" data-basket="${e(p.key)}" aria-pressed="${basket.has(p.key)}">${I("bookmark")}${basket.has(p.key) ? "移出选题篮" : "加入选题篮"}</button></footer></article>`).join("")}</div>`;
  const renderPicked = (items) => items.map((p) => '<article class="briefitem">' + excerpt(p.text || p.account, "basket:" + p.key) + link(p.url, "查看原帖") + ' <button class="btn sm" data-basket="' + e(p.key) + '">移出</button>' + noteFields(p) + "</article>").join("");
  return (
    panel(
      "品牌账号内容",
      `<div class="filters interactive">${select("postKeyword", "关键词", [["", "全部关键词"], ...c.ks.map((k) => [k.name, k.name])], c.ui.keyword || "")}${select("platform", "平台", [["", "全部平台"], ...[...new Set(c.posts.map((p) => p.platform))].map((p) => [p, p])], c.ui.platform || "")}${select(
        "sort",
        "排序",
        [
          ["views", "播放量"],
          ["likes", "点赞数"],
          ["speed", "每小时新增播放"],
          ["latest", "最新发布"],
        ],
        sort,
      )}</div><p class="meta">按发布时间筛选 · ${rows.length} 条 · 单条最高播放 ${fmt(rows.some((p) => p.views != null) ? Math.max(...rows.map((p) => p.views ?? 0)) : null)} · “—”表示来源未提供该指标</p>
 ${rows.length ? paged(rows, "postPage", "品牌内容", 5, c.ui, renderPosts) : empty("当前条件下没有内容", "可换用 30 天时间窗口，或调整关键词与平台。")}`,
      timeTools(c),
    ) +
    (undated.size ? '<div id="undated-tiktok">' + panel("TikTok 发布日期待核", '<p>官方主页展示了这些视频。核实发布日期后，将计入相应日期的内容统计。</p>' +
      paged([...undated.values()], "undatedPage", "发布日期待核", 5, c.ui, (items) => table(["来源", "视频原帖", "播放", "最近观测"], items))) + '</div>' : "") +
    (mentions.length ? panel("TikTok 品牌提及", identityReview(c) + '<p>使用韩国代理检索，按韩文品牌名核对文案。下表保留视频的实际作者，发布者和受众地区未经筛选。</p>' +
      (mentionRows.length ? paged(mentionRows, "mentionPage", "品牌提及", 5, c.ui, (items) => table(["品牌", "实际作者", "发布日期", "播放", "原帖"], items.map((p) => [
        e(p.tracked_brand), e(p.account), e(localDay(p.published_at, c.tz)), fmt(p.views), `<div class="table-excerpt">${excerpt(p.text || "查看视频", "mention:" + p.key, p.url, 90)}</div>`
      ]))) : empty("本周期内没有收录的提及", "可切换观测周期或历史时间。"))) : "") +
    panel(
      "选题篮",
      `${paged(picked, "basketPage", "选题篮", 5, c.ui, renderPicked)}<p>已选 ${basket.size} 条。导出的 Markdown 含原帖、关键词、观测数据与可编辑的改编提纲。</p><button class="btn primary interactive" id="exportBrief" ${basket.size ? "" : "disabled"}>${I("download")}导出选题简报</button>`,
    )
  );
}
export function adSelection(c) {
  const adsnaps = c.snaps.filter((s) => s.ads.length || s.ad_checks.length);
  const groups = [
    ...new Set(adsnaps.map((s) => JSON.stringify([s.source, s.region]))),
  ];
  const g = groups.includes(c.ui.group) ? c.ui.group : groups[0];
  const ss = adsnaps.filter((s) => JSON.stringify([s.source, s.region]) === g);
  const end = ss.find((s) => s.observed_at === c.ui.to) || ss.at(-1);
  const prevs = ss.filter((s) => s.observed_at < end?.observed_at);
  const prev = prevs.find((s) => s.observed_at === c.ui.from) || prevs.at(-1);
  const ids = new Map(
    [...(prev?.ads || []), ...(end?.ads || []), ...(end?.ad_checks || [])].map(
      (a) => [a.page_id, a.account],
    ),
  );
  const pid = ids.has(c.ui.pageId) ? c.ui.pageId : "";
  return { adsnaps, groups, g, ss, end, prevs, prev, ids, pid };
}
function adsPage(c) {
  const { adsnaps, groups, g, ss, end, prevs, prev, ids, pid } = adSelection(c);
  const options = (items) =>
    items.map((s) => [s.observed_at, stamp(s.observed_at, c.tz, true)]);
  const entries =
    prev && (prev.ads.length || prev.ads_reviewed)
      ? adDiff(prev, end, pid)
      : (end?.ads || [])
          .filter((a) => !pid || pid === a.page_id)
          .map((a) => ({
            ...a,
            change: a.status === "stopped" ? "已确认停投" : "首次观测",
          }));
  const checks = (end?.ad_checks || []).filter(
    (a) => !pid || a.page_id === pid,
  );
  const verified = [
    { account: "GENTLE MONSTER", page_id: "290015664371811" },
    { account: "J.ESTINA", page_id: "454648791264759" },
  ];
  const savedChecks = c.available.flatMap((s) => s.ad_checks);
  const advertisers = new Map(
    [...verified, ...savedChecks].map((a) => [a.page_id, a.account]),
  );
  const editor = `<p>打开广告主的韩国地区查询页，核对在投数量后保存到个人工作区。首次保存会带入同一广告主已有的公开核查，作为对照。素材明细可通过 JSON 快照导入。</p>
  <form id="manualAd" class="formspace interactive"><div class="formgrid">
  ${select("advertiserPreset", "已有广告主", [["", "自定义广告主"], ...[...advertisers]], verified[0].page_id)}
  <label>品牌名称<input required name="account" value="GENTLE MONSTER"></label>
  <label>广告主主页 ID<input required name="advertiserId" inputmode="numeric" pattern="[0-9]+" value="290015664371811"></label>
  <label>页面显示的结果数<input required name="count" type="number" min="0" step="1"></label>
  ${select(
    "countKind",
    "显示口径",
    [
      ["exact", "精确计数"],
      ["approx", "平台标注为约数"],
    ],
    "exact",
  )}</div>
  <div class="actions"><a class="btn" id="checkAdLink" target="_blank" rel="noreferrer" href="${e(metaLibraryUrl(verified[0].page_id))}">核查韩国广告库 ${I("link")}</a><button class="btn primary">保存本次核查</button></div></form>`;
  return (
    panel(
      "广告观测对比",
      end
        ? `<div class="filters interactive">${select(
            "group",
            "来源与地区",
            groups.map((k) => {
              const s = adsnaps.find(
                (s) => JSON.stringify([s.source, s.region]) === k,
              );
              return [
                k,
                (s.source.startsWith("Meta 广告库 · ")
                  ? s.ad_checks[0]?.account || s.source
                  : s.source) +
                  " · " +
                  s.region,
              ];
            }),
            g,
          )}${select("to", "本次观测", options(ss), end.observed_at)}${select("from", "对照观测", prevs.length ? options(prevs) : [["", "尚无上次观测"]], prev?.observed_at || "")}${select("pageId", "广告主", [["", "全部广告主"], ...[...ids]], pid)}</div>${
            checks.length
              ? table(
                  [
                    "广告主",
                    "主页 ID",
                    "在投结果",
                    "上次结果",
                    "核查时间",
                    "来源",
                  ],
                  checks.map((a) => [
                    e(a.account),
                    e(a.page_id),
                    a.reported_count
                      ? e(a.reported_count) + "（平台显示）"
                      : fmt(a.count),
                    (() => {
                      const old = prev?.ad_checks.find(
                        (v) => v.page_id === a.page_id,
                      );
                      return e(old?.reported_count || fmt(old?.count));
                    })(),
                    e(stamp(end.observed_at, c.tz)),
                    link(a.url, "广告主查询") + (end.provider ? "<small> · " + e(end.provider) + "，首批素材样本</small>" : ""),
                  ]),
                )
              : '<p class="meta">本次没有经核实的广告主总量。</p>'
          }`
        : empty(
            "尚未导入广告观测",
            "按韩国地区和广告主主页核查记录后，可导入在投数量与创意明细。",
            importLink,
          ),
    ) +
    panel("广告主核查", editor) +
    panel(
      "广告创意变化",
      entries.length
        ? paged(entries, "adPage", "广告创意", 5, c.ui, (items) => items.map((a) =>
            `<article class="ad"><span class="tag">${e(a.change)}</span> <b>${e(a.account)}</b>${a.thumbnail ? '<img loading="lazy" alt="广告创意" class="adthumb" src="' + e(a.thumbnail) + '">' : ""}${excerpt(a.text || "没有文案", "ad:" + a.page_id + ":" + a.id)}<small>${e(a.kind)} · ID ${e(a.id)} ${a.start ? "· 起投 " + e(a.start.length === 10 ? a.start : localDay(a.start, c.tz)) : ""}</small><p>${link(a.url, "素材来源")} ${a.landing ? link(a.landing, "落地页") : ""}</p></article>`,
          ).join(""))
        : empty("暂无创意明细", "“本次未见”仅表示本次快照没有收录该广告。"),
      link(
        "https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=KR",
        "打开 Meta 广告库",
      ),
    )
  );
}
export function fileInput(id, label, accept, multi = false) {
  return `<label class="filebtn btn interactive">${I("upload")}${e(label)}<input id="${id}" type="file" accept="${accept}" ${multi ? "multiple" : ""}></label>`;
}
function kolPage(c) {
  const k = c.ui.kol || {},
    rows = k.result || [],
    ranked = rows.filter((r) => r.score != null);
  const wait = rows.filter((r) => r.score == null);
  const mapper = k.headers
    ? `<form id="kolMapping" class="formspace"><h3>确认字段映射</h3>${
        k.sheets?.length > 1
          ? select(
              "kolSheet",
              "工作表",
              k.sheets.map((s, i) => [String(i), s.name]),
              String(k.sheet),
            )
          : ""
      }<div class="formgrid">${Object.entries(kolFields)
        .map(([key, label]) =>
          select(
            "map-" + key,
            label,
            [["-1", "未映射"], ...k.headers.map((h, i) => [String(i), h])],
            String(k.mapping[key]),
          ),
        )
        .join(
          "",
        )}</div><div class="formgrid"><label>结算币种<input required name="currency" value="${e(k.currency || c.cfg.currency)}"></label><label>观察窗口<input required name="window" value="${e(k.window || "发布后 7 天")}"></label></div><details><summary>调整指标权重</summary><div class="filters">${["播放", "点赞", "收藏", "转发"].map((t, i) => `<label>${t}（%）<input type="number" required min="0" max="100" step="any" name="w${i}" value="${(k.weights || [0.1, 0.2, 0.3, 0.4])[i] * 100}"></label>`).join("")}</div></details><button class="btn primary">确认并计算</button></form>`
    : "";
  const mappingPanel = mapper && Array.isArray(k.result)
    ? `<details class="more-list kol-mapping" data-preserve="kol-mapping"><summary><span class="when-closed">调整字段映射和计算参数</span><span class="when-open">收起字段映射和计算参数</span></summary>${mapper}</details>`
    : mapper;
  return (
    panel(
      "合作表导入",
      `<p>支持 CSV 和 XLSX。选择文件后确认列名、币种和观察窗口。报价仅在当前浏览器标签页处理。</p><div class="actions">${fileInput("kolFile", "选择合作表", ".csv,.xlsx")}<button class="btn interactive" id="kolTemplate">下载 CSV 模板</button></div>${mappingPanel}`,
    ) +
    (rows.length
      ? `<div class="stats">${stat("可比合作", ranked.length, "指标完整的已结案合作", "users")}${stat("可比总投入", fmt(ranked.reduce((a, r) => a + r.cost, 0)), k.currency, "bag", "sage")}${stat("合计播放", fmt(ranked.reduce((a, r) => a + (r.views || 0), 0)), "可比合作", "eye", "amber")}${stat("平均得分", ranked.length ? fmt(ranked.reduce((a, r) => a + r.score, 0) / ranked.length) : "—", "每单位成本", "chart", "blue")}</div>`
      : "") +
    panel(
      "合作效率排名",
      `<p class="meta">加权互动分 =（播放 × ${(k.weights || [0.1, 0.2, 0.3, 0.4])[0]} + 点赞 × ${(k.weights || [0.1, 0.2, 0.3, 0.4])[1]} + 收藏 × ${(k.weights || [0.1, 0.2, 0.3, 0.4])[2]} + 转发 × ${(k.weights || [0.1, 0.2, 0.3, 0.4])[3]}）÷ 合作价格</p>${
        ranked.length
          ? paged(ranked, "kolRankPage", "合作效率排名", 10, c.ui, (items, offset) => table(
              [
                "排名",
                "账户 / 原始行",
                "平台",
                "原帖",
                "合作价格",
                "播放",
                "点赞",
                "收藏",
                "转发",
                "得分",
              ],
              items.map((r, i) => [
                i + offset < 3 ? '<span class="heat">' + (i + offset + 1) + "</span>" : i + offset + 1,
                e(r.account) + " · " + r.row,
                e(r.platform),
                link(r.url, "查看"),
                fmt(r.cost),
                fmt(r.views),
                fmt(r.likes),
                fmt(r.saves),
                fmt(r.shares),
                "<b>" + r.score.toFixed(2) + "</b>",
              ]),
            ))
          : empty("等待可比合作", "已结案且成本、加权指标完整的合作进入排名。")
      }`,
    ) +
    panel(
      "报价试算",
      ranked.length
        ? `<form id="quote" class="filters">${select(
            "quoteRow",
            "合作对象",
            ranked.map((r) => [
              String(r.row),
              r.account + " · 第 " + r.row + " 行",
            ]),
            String(k.quoteRow || ranked[0].row),
          )}<label>新报价（${e(k.currency)}）<input name="price" required min="0.000001" step="any" type="number"></label><button class="btn">试算</button></form><output id="quoteResult" aria-live="polite"></output>`
        : empty(
            "导入后可试算",
            "选择一个可比合作，输入新报价即可查看预计得分。",
          ),
    ) +
    (wait.length
      ? panel(
          "进行中及待补数据",
          paged(wait, "kolWaitPage", "待补合作数据", 5, c.ui, (items) => table(
            ["账户", "平台", "合作状态", "原始行", "原因", "备注"],
            items.map((r) => [
              e(r.account),
              e(r.platform),
              e(r.status),
              r.row,
              e(r.reason),
              tableText(r.note, "kol-note:" + r.row),
            ]),
          )),
        )
      : "")
  );
}
function dataPage(c) {
  const fields = {
    brand: "品牌 / 观察组",
    site: "官网",
    position: "一句话定位",
    region: "目标市场",
    competitors: "竞品名单",
    keywords: "关键词初版",
    currency: "结算币种",
    timezone: "展示时区",
  };
  return (
    panel(
      "观测快照",
      `<p>将 JSON 快照导入个人工作区，可一次选择多个文件。相同来源、地区、观测时间的相同记录只保留一份。</p><div class="actions">${fileInput("snapFile", "选择快照", ".json", true)}<button class="btn interactive" id="snapTemplate">下载空白模板</button><button class="btn interactive" id="exportData">导出当前快照</button></div><details><summary>快照格式与数据口径</summary><p>每份快照填写 version、observed_at（含时区）、source 和 region。posts 记录原帖 ID、平台、账号、链接、发布时间、关键词及已知指标；topics 保存有来源的平台话题总量；ads 按 page_id 和广告 ID 保存素材；ad_checks 单独记录核实的在投总数。空数组表示未收录，零计数应来自实际查询。导出公开观测可查看完整帖子格式。</p><pre>${e(JSON.stringify({ id: "广告库中的 ID", page_id: "广告主主页 ID", account: "品牌名称", url: "https://www.facebook.com/ads/library/", text: "实际文案", status: "active", kind: "视频" }, null, 2))}</pre></details>`,
    ) +
    panel(
      "历史记录",
      c.available.length
        ? table(
            ["观测时间", "来源", "观察市场", "帖子", "话题", "广告素材"],
            [...c.available]
              .reverse()
              .map((s) => [
                e(stamp(s.observed_at, c.tz)),
                e(s.source),
                e(s.region),
                s.posts.length,
                s.topics.length,
                s.ads.length,
              ]),
          )
        : empty("目前没有快照", "选择 JSON 文件开始第一次观测。"),
    ) +
    panel(
      "品牌配置",
      `<form id="config" class="formspace interactive"><div class="formgrid">${Object.entries(
        fields,
      )
        .map(
          ([k, label]) =>
            `<label>${e(label)}<input name="${k}" value="${e(c.cfg[k])}" ${["brand", "currency", "timezone", "region"].includes(k) ? "required" : ""}></label>`,
        )
        .join("")}</div><button class="btn primary">保存配置</button></form>`,
    ) +
    panel("数据接入状态", health(c)) + youtubeCoverage(c) + socialCoverage(c) +
    (c.scope === "public"
      ? panel(
          "观测品牌与选样依据",
          `<p>当前配置 ${c.seed.brands.length} 个韩国品牌。按眼镜、珠宝、包袋和美妆工具选样，便于同品类对照。覆盖品牌数按所选周期内有内容的品牌计算。各平台本轮结果见上表。</p>` +
            table(["品牌", "品类", "官网", "已配置的内容渠道"], c.seed.brands.map((b) => [
              e(b.name), e(b.category), link(b.website, "品牌官网"),
              [link("https://www.instagram.com/" + b.instagram + "/", "Instagram"),
               b.tiktok ? link("https://www.tiktok.com/@" + b.tiktok, "TikTok") : (b.track_mentions ? "TikTok 监测" : ""),
               b.youtube ? link("https://www.youtube.com/channel/" + b.youtube, "YouTube") : ""].filter(Boolean).join(" · ")
            ]))
        )
      : "")
  );
}
export function renderPage(page, c) {
  const base = pages[page][0];
  const last = c.snaps.at(-1)?.observed_at;
  const scopeOpts = [
    ["public", "公开观测集"],
    ["private", "个人工作区"],
  ];
  const snapshots = [
    ...new Set(c.available.map((s) => s.observed_at)),
  ].reverse();
  const content = {
    index: overview,
    topics,
    posts: postsPage,
    ads: adsPage,
    kol: kolPage,
    data: dataPage,
  }[page](c);
  return `<div class="topbar"><button id="menu" class="mobile-btn" aria-controls="side" aria-expanded="false" aria-label="打开导航">${I("menu")}</button><span class="crumb">${I("overview")}<span>工作台</span><i>/</i><strong>${e(base)}</strong></span><label class="scope">${I("database")}<select id="scope" aria-label="选择工作区">${scopeOpts.map((a) => opt(...a, c.scope)).join("")}</select></label></div>
 <main id="main" tabindex="-1"><div class="pagehead"><div><h1>${base}</h1><p>${subtitles[page]}</p></div><div class="actions">${page === "index" ? '<a class="btn primary" href="data.html">' + I("upload") + "导入快照</a>" : ""}${["topics", "posts", "ads", "kol"].includes(page) ? '<button class="btn interactive" id="prompt">' + I("copy") + "复制模块提示词</button>" : ""}</div></div>
 ${
   !["kol", "data"].includes(page)
     ? `<div class="contextbar"><span class="market">${I("globe")}${e(c.scope === "public" ? "韩国 · 美物与美妆工具" : c.market + " · " + c.cfg.brand)}</span>${
         c.scope === "private" && c.markets.length > 1
           ? select(
               "marketFilter",
               "观测地区",
               c.markets.map((r) => [r, r]),
               c.market,
             )
           : ""
       }<span class="datepick">${I("calendar")}<select id="cutoff" aria-label="截至观测时间">${opt("", "最新观测" + (last ? " · " + localDay(c.available.at(-1).observed_at, c.tz) : ""), c.ui.cutoff || "")}${snapshots.map((t) => opt(t, stamp(t, c.tz, true), c.ui.cutoff)).join("")}</select></span></div>`
     : ""
 }
 ${content}<footer class="pagefoot"><span>${I("clock")}${page === "kol" ? "合作表导入 " + e(stamp(c.ui.kol?.importedAt, c.tz)) : "数据截至 " + e(stamp(last, c.tz))}</span><span>页面构建 ${e(stamp(c.seed.built_at, c.tz))} · ${e(c.tz)}</span></footer></main>`;
}
export function shell(page, seed, assetVersion = "") {
  const c = context(seed);
  const version = assetVersion ? "?v=" + encodeURIComponent(assetVersion) : "";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#742e49"><title>${pages[page][0]} · 观物</title><link rel="icon" href="./mark.svg" type="image/svg+xml"><link rel="stylesheet" href="./style.css${version}"></head><body data-page="${page}"><a class="skip" href="#main">跳到主要内容</a><div id="nav">${sidebar(page, c)}</div><div id="body">${renderPage(page, c)}</div><div id="toast" role="status" aria-live="polite"></div><noscript><style>.interactive,.scope,.datepick select,.mobile-btn{display:none!important}@media(max-width:760px){#side{display:block!important;position:static;width:auto}#side nav{display:flex;overflow:auto}.sidefoot,.side-caption,.navlabel{display:none!important}}</style></noscript><script type="module" src="./app.js${version}"></script></body></html>`;
}
