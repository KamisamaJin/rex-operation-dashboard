import {
  pages,
  initialConfig,
  validateSnapshot,
  mergeSnapshots,
  mapHeaders,
  rankKol,
  brief,
  fmt,
} from "./model.js";
import { context, sidebar, renderPage } from "./view.js";
import { readBook } from "./files.js";
const page = document.body.dataset.page;
async function loadPublished() {
  const response = await fetch(
    new URL("./observations.json", import.meta.url),
    { cache: "no-cache" },
  );
  if (!response.ok) throw Error("观测文件读取失败");
  return response.json();
}
const seed = await loadPublished().catch(() => {
  document.getElementById("toast").textContent =
    "交互数据加载失败，可阅读已生成的静态报告或刷新重试。";
  return null;
});
if (!seed) throw Error("Public observation file unavailable");
const prefix = "guanwu.v1.",
  read = (storage, key, def) => {
    try {
      return JSON.parse(storage.getItem(prefix + key)) ?? def;
    } catch {
      return def;
    }
  };
let scope = read(localStorage, "scope", "public");
const state = () =>
  read(localStorage, "project", { snapshots: [], config: {}, baskets: {} });
let data = state();
let ui = {
  scope,
  period: read(localStorage, "period", 30),
  cutoff: read(sessionStorage, "cutoff." + scope, ""),
  keyword: new URLSearchParams(location.search).get("keyword") || undefined,
  kol: read(sessionStorage, "kol", {}),
};
const scoped = () => ({
  ...data,
  basket: data.baskets?.[scope] || [],
  notes: data.notesByScope?.[scope] || {},
  savedPosts: data.savedPostsByScope?.[scope] || {},
});
const ctx = () => context(seed, scoped(), ui);
const el = (id) => document.getElementById(id);
let timer;
function toast(t) {
  el("toast").textContent = t;
  clearTimeout(timer);
  timer = setTimeout(() => (el("toast").textContent = ""), 6000);
}
function persist(v) {
  localStorage.setItem(prefix + "project", JSON.stringify(v));
  data = v;
}
function setScope(v) {
  localStorage.setItem(prefix + "scope", JSON.stringify(v));
  scope = v;
  ui = {
    scope,
    period: ui.period,
    kol: ui.kol,
    cutoff: read(sessionStorage, "cutoff." + scope, ""),
  };
}
function draw(focusId = "") {
  const c = ctx();
  el("nav").innerHTML = sidebar(page, c);
  el("body").innerHTML = renderPage(page, c);
  if (focusId) el(focusId)?.focus({ preventScroll: true });
}
function noteError(err) {
  toast("操作未完成：" + err.message);
}
function download(name, content, type) {
  const blob = new Blob([content], { type }),
    href = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}
function saveKol(k) {
  sessionStorage.setItem(prefix + "kol", JSON.stringify(k));
  ui.kol = k;
}
function selectSheet(sheets, n) {
  const { rows } = sheets[n];
  const headers = rows[0];
  return {
    sheets,
    sheet: n,
    headers,
    mapping: mapHeaders(headers),
    currency: ctx().cfg.currency,
    window: "发布后 7 天",
  };
}
async function copy(t) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(t);
      return;
    } catch {}
  }
  const area = document.createElement("textarea");
  area.value = t;
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) {
    download("模块提示词.txt", t, "text/plain");
    return "已下载提示词";
  }
}
draw();
document.documentElement.dataset.ready = "true";
document.addEventListener("change", async (ev) => {
  const target = ev.target,
    id = target.id;
  try {
    if (target.dataset.note) {
      data = state();
      const key = target.dataset.key;
      const notes = {
        ...scoped().notes,
        [key]: { ...scoped().notes[key], [target.dataset.note]: target.value },
      };
      persist({
        ...data,
        notesByScope: { ...data.notesByScope, [scope]: notes },
      });
      return;
    }
    if (id === "scope") {
      setScope(target.value);
      draw(id);
      return;
    }
    if (
      id === "cutoff" ||
      [
        "keyword",
        "keywordB",
        "platform",
        "sort",
        "group",
        "to",
        "from",
        "pageId",
      ].includes(id) ||
      id === "postKeyword"
    ) {
      ui[id === "postKeyword" ? "keyword" : id] = target.value;
      if (id === "cutoff")
        sessionStorage.setItem(
          prefix + "cutoff." + scope,
          JSON.stringify(target.value),
        );
      if (id === "group") {
        delete ui.to;
        delete ui.from;
        delete ui.pageId;
      }
      draw(id);
      return;
    }
    if (id === "snapFile") {
      const inputs = [...target.files];
      if (!inputs.length) return;
      let all = [];
      for (const file of inputs) {
        if (file.size > 16e6) throw Error("单个快照请小于 16 MB");
        const json = JSON.parse(await file.text());
        all.push(
          ...(Array.isArray(json) ? json : [json]).map(validateSnapshot),
        );
      }
      if (!all.length) throw Error("文件中没有快照");
      data = state();
      const result = mergeSnapshots(data.snapshots, all);
      persist({ ...data, snapshots: result.snapshots });
      setScope("private");
      draw();
      toast(
        "导入完成：新增 " +
          result.added +
          " 份，重复 " +
          (all.length - result.added) +
          " 份",
      );
      return;
    }
    if (id === "kolFile") {
      if (!target.files.length) return;
      const sheets = await readBook(target.files[0]);
      saveKol(selectSheet(sheets, 0));
      draw();
      toast("合作表已读取，请确认字段映射");
      return;
    }
    if (id === "kolSheet") {
      saveKol(selectSheet(ui.kol.sheets, Number(target.value)));
      draw(id);
    }
  } catch (err) {
    if (target.type === "file") target.value = "";
    noteError(err);
  }
});
document.addEventListener("click", async (ev) => {
  const b = ev.target.closest("button");
  if (!b) {
    if (!ev.target.closest("#side")) document.body.classList.remove("nav-open");
    return;
  }
  try {
    if (b.id === "menu") {
      const on = document.body.classList.toggle("nav-open");
      b.setAttribute("aria-expanded", String(on));
      return;
    }
    if (b.dataset.period) {
      ui.period = Number(b.dataset.period);
      localStorage.setItem(prefix + "period", JSON.stringify(ui.period));
      draw();
      document
        .querySelector('[data-period="' + ui.period + '"]')
        ?.focus({ preventScroll: true });
      return;
    }
    if (b.dataset.basket) {
      data = state();
      const s = new Set(scoped().basket);
      const key = b.dataset.basket,
        saved = { ...scoped().savedPosts };
      if (s.has(key)) {
        s.delete(key);
        delete saved[key];
      } else {
        const post = ctx().all.find((p) => p.key === key);
        if (!post) throw Error("没有找到当前观测记录");
        const { history: observations, ...capture } = post;
        s.add(key);
        saved[key] = capture;
      }
      persist({
        ...data,
        baskets: { ...data.baskets, [scope]: [...s] },
        savedPostsByScope: { ...data.savedPostsByScope, [scope]: saved },
      });
      draw();
      [...document.querySelectorAll("[data-basket]")]
        .find((el) => el.dataset.basket === b.dataset.basket)
        ?.focus({ preventScroll: true });
      toast("选题篮已更新");
      return;
    }
    const c = ctx();
    if (b.id === "exportBrief") {
      const all = c.picked;
      download(
        "选题简报.md",
        brief(all, c.cfg.brand, scoped().notes),
        "text/markdown",
      );
      toast("已导出 " + all.length + " 条选题");
      return;
    }
    if (b.id === "snapTemplate") {
      download(
        "观测快照模板.json",
        JSON.stringify(
          {
            version: 1,
            observed_at: "",
            source: "",
            region: "韩国",
            posts: [],
            topics: [],
            ads: [],
            ad_checks: [],
          },
          null,
          2,
        ),
        "application/json",
      );
      return;
    }
    if (b.id === "kolTemplate") {
      download(
        "KOL合作表模板.csv",
        "\uFEFF账户名,平台,发布链接,合作价格,播放量,点赞数,收藏数,转发数,合作状态,币种,观察窗口,备注\r\n",
        "text/csv;charset=utf-8",
      );
      return;
    }
    if (b.id === "exportData") {
      download(
        "观测快照.json",
        JSON.stringify(c.available, null, 2),
        "application/json",
      );
      return;
    }
    if (b.id === "prompt") {
      const idx = ["topics", "posts", "ads", "kol"].indexOf(page);
      const cfg = c.cfg;
      let text = [seed.prompts[0], seed.prompts[idx + 1]].join("\n\n");
      const fields = {
        品牌名: cfg.brand,
        官网: cfg.site,
        一句话定位: cfg.position,
        目标地区: cfg.region,
        竞品名单: cfg.competitors,
        关键词初版: cfg.keywords,
        币种: cfg.currency,
      };
      text = text.replace(/\{\{([^{}]+)\}\}/g, (m, k) => fields[k] || m);
      let evidence =
        page === "kol"
          ? (ui.kol.result || []).map((r) => ({
              account: r.account,
              row: r.row,
              score: r.score,
              reason: r.reason,
            }))
          : page === "ads"
            ? c.snaps
                .filter((s) => s.ads.length || s.ad_checks.length)
                .slice(-2)
            : (page === "posts" && c.picked.length ? c.picked : c.posts)
                .filter((p) => !ui.keyword || p.keywords.includes(ui.keyword))
                .slice(0, 30)
                .map(({ text, at, source, url, views, keywords }) => ({
                  text,
                  at,
                  source,
                  url,
                  views,
                  keywords,
                }));
      text +=
        "\n\n【本次已观测数据】\n观察市场：" +
        cfg.region +
        "。截至 " +
        c.cutoff +
        "。平台和指标以以下来源为准，缺失项保留为空。\n" +
        JSON.stringify(evidence, null, 2);
      toast((await copy(text)) || "已复制全局要求、模块提示词和观测依据");
      return;
    }
  } catch (err) {
    noteError(err);
  }
});
document.addEventListener("submit", (ev) => {
  const form = ev.target;
  ev.preventDefault();
  try {
    const f = new FormData(form);
    if (form.id === "config") {
      const cfg = Object.fromEntries([...f].map(([k, v]) => [k, v.trim()]));
      new Intl.DateTimeFormat("zh-CN", { timeZone: cfg.timezone });
      if (!cfg.brand || !cfg.region || !cfg.currency)
        throw Error("品牌、地区与币种为必填项");
      data = state();
      persist({ ...data, config: cfg });
      setScope("private");
      draw();
      toast("品牌配置已保存至个人工作区");
      return;
    }
    if (form.id === "kolMapping") {
      const k = ui.kol;
      const mapping = Object.fromEntries(
        Object.keys(k.mapping).map((key) => [
          key,
          Number(el("map-" + key).value),
        ]),
      );
      const currency = f.get("currency").trim(),
        window = f.get("window").trim();
      if (!currency || !window) throw Error("请填写币种和观察窗口");
      const weights = [0, 1, 2, 3].map((i) => Number(f.get("w" + i)) / 100);
      const result = rankKol(
        k.sheets[k.sheet].rows.slice(1),
        mapping,
        currency,
        window,
        weights,
      ).filter((r) =>
        k.sheets[k.sheet].rows[r.row - 1].some((v) => String(v).trim()),
      );
      saveKol({ ...k, mapping, currency, window, weights, result });
      draw();
      toast("已完成合作效率计算");
      return;
    }
    if (form.id === "quote") {
      const r = ui.kol.result.find(
        (r) => r.row === Number(el("quoteRow").value),
      );
      const cost = Number(f.get("price"));
      if (!Number.isFinite(cost) || cost <= 0) throw Error("报价必须大于零");
      el("quoteResult").textContent =
        "原得分 " +
        r.score.toFixed(2) +
        " · 新得分 " +
        (r.weighted / cost).toFixed(2) +
        " · 新报价 " +
        fmt(cost) +
        " " +
        ui.kol.currency;
    }
  } catch (err) {
    noteError(err);
  }
});
window.addEventListener("storage", (ev) => {
  if (ev.key?.startsWith(prefix)) {
    data = state();
    scope = read(localStorage, "scope", "public");
    ui.scope = scope;
    draw();
  }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") {
    document.body.classList.remove("nav-open");
    el("menu")?.setAttribute("aria-expanded", "false");
  }
});
