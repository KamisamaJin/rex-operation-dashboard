export const pages = {
  index: ["观测总览", "overview"],
  topics: ["搜索与内容热词", "hash"],
  posts: ["内容监测", "layers"],
  ads: ["广告监控", "megaphone"],
  kol: ["KOL 追踪", "users"],
  data: ["数据与配置", "database"],
};
export const initialConfig = {
  brand: "韩国美物观察组",
  site: "",
  position: "观察韩国非化妆品美物、配饰和美妆工具",
  region: "韩国",
  competitors: "",
  keywords: "",
  currency: "KRW",
  timezone: "Asia/Seoul",
};
export const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const fmt = (v) =>
  v == null
    ? "—"
    : Number(v).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
export function url(v) {
  try {
    const u = new URL(v);
    return ["https:", "http:"].includes(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
}
export const postKey = (p) => JSON.stringify([p.platform, p.id]);
export const snapKey = (s) =>
  JSON.stringify([s.source, s.region, s.observed_at]);
const iso = (v) =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v) &&
  Number.isFinite(Date.parse(v));
const str = (v, k) => {
  if (typeof v !== "string" || !v.trim()) throw Error("缺少 " + k);
  return v.trim();
};
const num = (v, k) => {
  if (v == null) return null;
  if (
    typeof v !== "number" ||
    !Number.isFinite(v) ||
    v < 0 ||
    !Number.isSafeInteger(v)
  )
    throw Error(k + " 应为非负整数或 null");
  return v;
};
function link(v, k) {
  if (!url(v)) throw Error(k + " 需要有效的 http(s) 链接");
  return url(v);
}
function date(v, k) {
  if (!iso(v)) throw Error(k + " 需要带时区的 ISO 日期");
  return new Date(v).toISOString();
}
function adStart(v) {
  if (!v) return "";
  if (
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().startsWith(v)
  )
    return v;
  return date(v, "广告开始时间");
}
function array(v, k) {
  if (!Array.isArray(v)) throw Error(k + " 需要是数组");
  return v;
}
export function validateSnapshot(data) {
  if (!data || data.version !== 1) throw Error("仅支持 version 为 1 的快照");
  const s = {
    version: 1,
    source: str(data.source, "source"),
    region: str(data.region, "region"),
    observed_at: date(data.observed_at, "observed_at"),
  };
  for (const k of ["posts", "topics", "ads"]) array(data[k], k);
  if (data.provider) s.provider = str(data.provider, "数据提供方");
  if (data.method) s.method = str(data.method, "采样方式");
  if (data.tracked_brand) s.tracked_brand = str(data.tracked_brand, "提及品牌");
  if (data.examined != null) s.examined = num(data.examined, "核查视频数");
  if (data.undated_videos) {
    s.undated_videos = array(data.undated_videos, "待核日期的视频").map(v => ({
      url: link(v.url, "视频原帖"), text: String(v.text || ""), views: num(v.views, "播放量"),
    }));
  }
  s.posts = data.posts.map((p) => {
    const r = {
      id: str(p.id, "帖子 ID"),
      platform: str(p.platform, "平台"),
      account: str(p.account, "账号"),
      url: link(p.url, "原帖"),
      published_at: date(p.published_at, "发布时间"),
      text: String(p.text ?? ""),
      keywords: [
        ...new Set(
          array(p.keywords, "关键词")
            .map((x) => str(x, "关键词").replace(/^#/, "").trim())
            .filter(Boolean),
        ),
      ],
      thumbnail: url(p.thumbnail),
      kind: String(p.kind || "内容"),
    };
    if (Date.parse(r.published_at) > Date.parse(s.observed_at) + 300000)
      throw Error("发布时间晚于观测时间");
    for (const k of ["views", "likes", "comments", "saves", "shares"])
      r[k] = num(p[k], k);
    return r;
  });
  s.topics = data.topics.map((t) => ({
    keyword: str(t.keyword, "话题"),
    count: num(t.count, "话题帖子量"),
    url: link(t.url, "话题来源"),
    platform: str(t.platform, "话题平台"),
  }));
  s.ads = data.ads.map((a) => ({
    id: str(a.id, "广告 ID"),
    page_id: str(a.page_id, "广告主主页 ID"),
    account: str(a.account, "广告主"),
    text: String(a.text || ""),
    url: link(a.url, "广告来源"),
    status: ["active", "stopped"].includes(a.status)
      ? a.status
      : (() => {
          throw Error("广告状态应为 active 或 stopped");
        })(),
    start: adStart(a.start),
    kind: String(a.kind || "未标注"),
    thumbnail: url(a.thumbnail),
    landing: url(a.landing),
  }));
  s.ad_checks = array(data.ad_checks ?? [], "ad_checks").map((c) => ({
    page_id: str(c.page_id, "主页 ID"),
    account: str(c.account, "广告主"),
    count: num(c.count, "在投数"),
    ...(c.reported_count
      ? { reported_count: str(c.reported_count, "平台数量原文") }
      : {}),
    url: link(c.url, "查询链接"),
  }));
  if (data.ads_reviewed === true) s.ads_reviewed = true;
  for (const [items, key] of [
    [s.posts, postKey],
    [s.ads, (a) => JSON.stringify([a.page_id, a.id])],
    [s.topics, (t) => JSON.stringify([t.platform, t.keyword])],
    [s.ad_checks, (c) => c.page_id],
  ]) {
    const seen = new Set();
    for (const i of items) {
      const id = key(i);
      if (seen.has(id)) throw Error("快照内有重复对象，请按 ID 合并");
      seen.add(id);
    }
  }
  return s;
}
export function mergeSnapshots(previous, next) {
  const records = new Map(previous.map((s) => [snapKey(s), s]));
  let added = 0;
  for (const s of next) {
    const key = snapKey(s);
    if (records.has(key)) {
      if (JSON.stringify(records.get(key)) !== JSON.stringify(s))
        throw Error("同一时间、来源和地区的快照内容冲突");
    } else {
      records.set(key, s);
      added++;
    }
  }
  return {
    snapshots: [...records.values()].sort((a, b) =>
      a.observed_at.localeCompare(b.observed_at),
    ),
    added,
  };
}
export function history(snaps) {
  const map = new Map();
  for (const s of snaps)
    for (const p of s.posts) {
      const k = postKey(p);
      const rows = map.get(k) || [];
      rows.push({
        ...p,
        at: s.observed_at,
        tracked_brand: s.tracked_brand,
        source: s.source,
        region: s.region,
      });
      map.set(k, rows);
    }
  return [...map.values()].map((rows) => {
    rows.sort((a, b) => a.at.localeCompare(b.at));
    const p = rows.at(-1);
    const prev = rows
      .slice(0, -1)
      .reverse()
      .find(
        (x) =>
          x.at < p.at &&
          x.region === p.region &&
          x.source === p.source &&
          x.views != null,
      );
    return {
      ...p,
      key: postKey(p),
      speed:
        prev && p.views != null
          ? (p.views - prev.views) /
            ((Date.parse(p.at) - Date.parse(prev.at)) / 3600000)
          : null,
      history: rows,
      keywords: [...new Set(rows.flatMap((r) => r.keywords))],
    };
  });
}
export function localDay(iso, tz = "Asia/Seoul") {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}
export function days(end, n, tz) {
  const day = localDay(end, tz);
  const ms = Date.parse(day + "T12:00:00Z");
  return Array.from({ length: n }, (_, i) =>
    new Date(ms + (i - n + 1) * 86400000).toISOString().slice(0, 10),
  );
}
export function within(posts, end, n, tz) {
  const labels = days(end, n, tz);
  return posts.filter((p) => {
    const d = localDay(p.published_at, tz);
    return d >= labels[0] && d <= labels.at(-1) && p.published_at <= end;
  });
}
export function keywordStats(posts) {
  const m = new Map();
  for (const p of posts)
    for (const k of p.keywords) {
      const v = m.get(k) ?? { name: k, items: [], accounts: new Set() };
      v.items.push(p);
      v.accounts.add(p.account);
      m.set(k, v);
    }
  return [...m.values()].sort(
    (a, b) =>
      b.items.length - a.items.length ||
      b.accounts.size - a.accounts.size ||
      a.name.localeCompare(b.name),
  );
}
export function adDiff(from, to, pageId = "") {
  if (
    !from ||
    !to ||
    from.source !== to.source ||
    from.region !== to.region ||
    from.observed_at >= to.observed_at
  )
    throw Error("请选择同来源、同地区且先后不同的两个观测时间");
  if (
    (!from.ads.length && !from.ads_reviewed) ||
    (!to.ads.length && !to.ads_reviewed)
  )
    return [];
  const key = (a) => JSON.stringify([a.page_id, a.id]);
  const map = (s) =>
    new Map(
      s.ads
        .filter((a) => !pageId || a.page_id === pageId)
        .map((a) => [key(a), a]),
    );
  const a = map(from),
    b = map(to);
  return [...b]
    .map(([k, item]) => ({
      ...item,
      change:
        item.status === "stopped"
          ? "已确认停投"
          : !a.has(k)
            ? "首次见于本次"
            : "连续出现",
    }))
    .concat(
      [...a]
        .filter(([k]) => !b.has(k))
        .map(([, item]) => ({ ...item, change: "本次未见" })),
    );
}
export const kolFields = {
  account: "账户名",
  platform: "平台",
  url: "发布链接",
  cost: "合作价格",
  views: "播放量",
  likes: "点赞数",
  saves: "收藏数",
  shares: "转发数",
  status: "合作状态",
  currency: "币种",
  window: "观察窗口",
  note: "备注",
};
const aliases = {
  account: ["达人", "账号", "账号名", "kol", "name", "creator"],
  platform: ["渠道"],
  url: ["链接", "link"],
  cost: ["价格", "报价", "投入成本", "fee"],
  views: ["播放", "播放数", "plays"],
  likes: ["点赞"],
  saves: ["收藏"],
  shares: ["转发"],
  status: ["状态"],
  currency: ["货币"],
  window: ["窗口", "统计周期"],
  note: ["说明"],
};
export function mapHeaders(headers) {
  return Object.fromEntries(
    Object.entries(kolFields).map(([k, v]) => [
      k,
      headers.findIndex((h) =>
        [k, v, ...(aliases[k] || [])].includes(h.trim().toLowerCase()),
      ),
    ]),
  );
}
export function rankKol(
  rows,
  mapping,
  currency,
  window,
  weights = [0.1, 0.2, 0.3, 0.4],
) {
  if (
    ["account", "platform", "cost", "status"].some(
      (k) => mapping[k] == null || mapping[k] < 0,
    )
  )
    throw Error("请映射账户名、平台、合作价格和合作状态");
  const mapped = Object.values(mapping).filter((i) => i >= 0);
  if (new Set(mapped).size !== mapped.length)
    throw Error("同一列不能映射到两个字段");
  if (
    weights.length !== 4 ||
    weights.some((x) => !Number.isFinite(x) || x < 0) ||
    Math.abs(weights.reduce((a, b) => a + b, 0) - 1) > 1e-8
  )
    throw Error("四项权重应为非负数，合计 100%");
  const amount = (value) => {
    if (value == null || !String(value).trim() || /^[-—]$/.test(value))
      return null;
    const n = Number(String(value).replaceAll(",", ""));
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  return rows
    .map((row, index) => {
      const val = (k) => String(row[mapping[k]] ?? "").trim();
      const record = Object.fromEntries(
        Object.keys(kolFields).map((k) => [k, val(k)]),
      );
      record.row = index + 2;
      record.currency = record.currency || currency;
      record.window = record.window || window;
      for (const k of ["cost", "views", "likes", "saves", "shares"])
        record[k] = amount(record[k]);
      const values = ["views", "likes", "saves", "shares"].map(
        (k) => record[k],
      );
      const closed = /^(已结案|已完成|结案|completed|closed)$/i.test(
        record.status,
      );
      record.reason = !record.account
        ? "缺少账户"
        : !closed
          ? "待结案"
          : record.currency !== currency
            ? "币种不同"
            : record.window !== window
              ? "观察窗口不同"
              : !(record.cost > 0)
                ? "成本缺失或为零"
                : values.some((v, i) => weights[i] && v == null)
                  ? "指标缺失"
                  : "";
      record.weighted = record.reason
        ? null
        : values.reduce((sum, n, i) => sum + (n ?? 0) * weights[i], 0);
      record.score = record.reason ? null : record.weighted / record.cost;
      return record;
    })
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.row - b.row);
}
export function brief(posts, brand, notes = {}) {
  return [
    "# " + brand + " · 内容选题简报",
    ...posts.flatMap((p) => [
      "",
      "## " + p.account + " · " + p.published_at.slice(0, 10),
      p.text,
      "原帖：" + p.url,
      "关键词：" + p.keywords.join("、"),
      "观测：" + p.at + " · " + p.source,
      "播放 " +
        fmt(p.views) +
        " / 点赞 " +
        fmt(p.likes) +
        " / 评论 " +
        fmt(p.comments),
      "开头手法：" + (notes[p.key]?.hook || "待编辑"),
      "本品牌改编方向：" + (notes[p.key]?.angle || "待编辑"),
    ]),
  ].join("\n");
}

export function metaLibraryUrl(pageId, country = "KR") {
  if (
    !/^\d+$/.test(pageId) ||
    !(/^[A-Z]{2}$/.test(country) || country === "ALL")
  )
    return "";
  const library = new URL("https://www.facebook.com/ads/library/");
  library.search = new URLSearchParams({
    active_status: "active",
    ad_type: "all",
    country,
    view_all_page_id: pageId,
  });
  return library.href;
}
