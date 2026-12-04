"""Daily Korean-market samples, obtained through the configured provider's public-data API."""
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlencode, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

from collect_public import BRANDS, keywords, write_snapshot

ROOT = Path(__file__).resolve().parents[1]
PLATFORMS = ("Instagram", "TikTok", "Meta 广告")
STATUS = ROOT / "data/social-status.json"
ARCHIVE = ROOT / "data/public"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class SourceError(ValueError):
    pass


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def unixtime(value):
    if isinstance(value, bool) or not str(value).isdigit() or int(value) <= 0:
        raise SourceError("原帖缺少有效发布时间")
    n = int(value)
    if n > datetime.now(timezone.utc).timestamp() + 300:
        raise SourceError("平台返回的发布时间晚于观测")
    return datetime.fromtimestamp(n, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def integer(obj, field):
    v = obj.get(field)
    if v is None:
        return None
    if isinstance(v, bool) or not str(v).isdigit() or int(v) > 9007199254740991:
        raise SourceError("平台返回无效指标 " + field)
    return int(v)


def api(path, **params):
    key = os.environ.get("SCRAPECREATORS_API_KEY")
    if not key:
        raise SourceError("仓库尚未提供 SCRAPECREATORS_API_KEY")
    request = Request("https://api.scrapecreators.com" + path + "?" + urlencode(params),
                      headers={"x-api-key": key, "Accept": "application/json"})
    try:
        with build_opener(NoRedirect()).open(request, timeout=45) as response:
            result = json.load(response)
    except HTTPError as exc:
        hint = {401: "请检查密钥", 403: "授权受限", 402: "请检查服务额度", 429: "频率或额度受限"}.get(exc.code, "服务未完成查询")
        raise SourceError(f"服务 HTTP {exc.code} · {hint}") from None
    except (URLError, TimeoutError, ValueError) as exc:
        raise SourceError("数据服务暂时无有效响应") from exc
    if not isinstance(result, dict) or result.get("success") is not True:
        raise SourceError("数据服务未确认查询成功")
    return result


def rows(result, key):
    items = result.get(key)
    if not isinstance(items, list):
        raise SourceError("服务未返回可核对的 " + key)
    return items


def matches(value, handle):
    return str(value or "").casefold() == handle.casefold()


def instagram(brand, handle):
    result = api("/v2/instagram/user/posts", handle=handle, region="KR")
    if not matches((result.get("user") or {}).get("username"), handle):
        raise SourceError("返回的 Instagram 账号与观测配置不符")
    posts = {}
    for item in rows(result, "items"):
        if not matches((item.get("user") or {}).get("username"), handle):
            continue  # Exclude co-author grid posts primarily owned by another account.
        code = str(item.get("code") or "")
        if not re.fullmatch(r"[\w-]+", code, re.ASCII):
            raise SourceError("缺少有效 Instagram 原帖编号")
        caption = (item.get("caption") or {}).get("text") or ""
        posts[code] = dict(id="ig:" + code, platform="Instagram", account=brand,
                           url="https://www.instagram.com/p/" + code + "/", text=caption,
                           published_at=unixtime(item.get("taken_at")), keywords=keywords(caption),
                           kind="视频" if item.get("media_type") == 2 else "图文",
                           views=integer(item, "play_count"), likes=integer(item, "like_count"),
                           comments=integer(item, "comment_count"))
    if not posts:
        raise SourceError("本次未返回可确认归属的公开原帖")
    return list(posts.values())


def tiktok_posts(items, brand, handle=None, uid=None, mention=None):
    posts = {}
    matching = 0
    for item in items:
        if not isinstance(item, dict):
            if mention:
                continue
            raise SourceError("平台未返回有效的视频记录")
        caption = item.get("desc") or ""
        if mention and not any(term in caption.casefold() for term in (mention, "j.estina", "jestina")):
            continue
        matching += 1
        author = item.get("author") or {}
        owner = str(author.get("unique_id") or "")
        video = str(item.get("aweme_id") or "")
        if mention:
            # The keyword endpoint may include creator cards and removed videos.
            raw_url = item.get("url")
            if raw_url:
                u = urlparse(raw_url)
                path = re.fullmatch(r"/@([\w.]+)/video/(\d+)/?", unquote(u.path))
                if u.hostname not in ("www.tiktok.com", "tiktok.com") or not path or video != path[2]:
                    continue
                if owner and not matches(owner, path[1]):
                    continue
                owner = path[1]
            if not re.fullmatch(r"[\w.]+", owner) or not video.isdigit() or not item.get("create_time"):
                continue
        elif not matches(owner, handle) or (uid and str(author.get("uid")) != uid):
            raise SourceError("返回的 TikTok 作者与观测配置不符")
        if not video.isdigit():
            raise SourceError("缺少有效 TikTok 视频编号")
        stats = item.get("statistics") or {}
        posts[video] = dict(id="tt:" + video, platform="TikTok", account=("@" + owner if mention else brand),
                            url=f"https://www.tiktok.com/@{owner}/video/{video}", text=caption,
                            published_at=unixtime(item.get("create_time")), keywords=keywords(caption), kind="视频",
                            views=integer(stats, "play_count"), likes=integer(stats, "digg_count"),
                            comments=integer(stats, "comment_count"), shares=integer(stats, "share_count"),
                            saves=integer(stats, "collect_count"))
    if not posts and (not mention or matching):
        raise SourceError("本次未返回可核验的公开视频")
    return list(posts.values())


def tiktok(brand, handle, uid=None):
    result = api("/v3/tiktok/profile/videos", handle=handle, region="KR", include_pinned="false")
    return tiktok_posts(rows(result, "aweme_list"), brand, handle, uid)


def mentions(brand):
    term = "제이에스티나"
    result = api("/v1/tiktok/search/keyword", query=term, region="KR", date_posted="this-month", sort_by="date-posted", trim="true")
    hits = rows(result, "search_item_list")
    videos = []
    for hit in hits:
        if not isinstance(hit, dict):
            continue
        item = hit.get("aweme_info") or hit.get("aweme") or hit
        if isinstance(item, dict) and item.get("aweme_id") and isinstance(item.get("desc"), str):
            videos.append(item)
    if hits and not videos:
        print("Search result shape:", sorted(hits[0])[:20] if isinstance(hits[0], dict) else type(hits[0]).__name__)
        raise SourceError("检索结果结构变动，无法核查视频文案")
    return tiktok_posts(videos, brand, mention=term), len(videos)


class ProfileLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        href = dict(attrs).get("href")
        if tag == "a" and href:
            self.urls.append(href)


def discover_tiktok(ig, website):
    links = ProfileLinks()
    with urlopen(website, timeout=15) as page:
        if urlparse(page.geturl()).hostname.removeprefix("www.") != urlparse(website).hostname.removeprefix("www."):
            raise SourceError("品牌官网跳转，待复核")
        links.feed(page.read(2000000).decode("utf-8"))
    profile = api("/v1/instagram/profile", handle=ig, region="KR")
    owner = (profile.get("data") or {}).get("user") or {}
    if not matches(owner.get("username"), ig):
        raise SourceError("返回的关联账号来源不符")
    declared = [v.get("url") for v in owner.get("bio_links", []) if isinstance(v, dict)]
    declared.append(owner.get("external_url"))
    handles = set()
    for link in links.urls + declared:
        if not isinstance(link, str):
            continue
        u = urlparse(link)
        m = re.fullmatch(r"/@([a-zA-Z0-9._]+)/?", u.path)
        if u.scheme == "https" and u.hostname in ("www.tiktok.com", "tiktok.com") and m:
            handles.add(m[1].casefold())
    directory = api("/v1/tiktok/search/users", query="제이에스티나", trim="true")
    hits = rows(directory, "users")
    candidates = {}
    for hit in hits:
        if not isinstance(hit, dict):
            continue
        user = hit.get("user_info") or hit.get("user") or hit
        handle = str(user.get("unique_id") or user.get("uniqueId") or "").casefold()
        if handle:
            candidates[handle] = str(user.get("nickname") or "")
    if hits and not candidates:
        raise SourceError("账号搜索结构变化，候选账号无法核实")
    plausible = [h for h, name in candidates.items()
                 if re.search(r"j[._ -]?estina|제이에스티나", h + " " + name, re.I)]
    plausible.sort(key=lambda h: (not bool(re.search(r"official|korea|공식|제이에스티나", h + candidates[h], re.I)),
                                   candidates[h].casefold() not in ("j.estina", "제이에스티나")))
    targets = sorted(handles) if handles else plausible[:3]
    eligible = {}
    for handle in targets:
        profile = api("/v1/tiktok/profile", handle=handle).get("user") or {}
        number = str(profile.get("id") or "")
        if not matches(profile.get("uniqueId"), handle) or not number.isdigit():
            continue
        bio = str(profile.get("signature") or "") + " " + str(profile.get("nickname") or "")
        if re.search(r"vietnam|việt nam|thailand|indonesia|japan|베트남|일본|[._](vn|tw|jp|th|id)$", bio + " " + handle, re.I):
            continue
        site = urlparse((profile.get("bioLink") or {}).get("link") or "")
        kr_domain = any(site.hostname == d or (site.hostname or "").endswith("." + d) for d in ("jestina.co.kr", "jestina.com"))
        korea_profile = profile.get("verified") is True and kr_domain and "제이에스티나" in bio
        if handle in handles or korea_profile:
            eligible[handle] = number
    print(f"J.ESTINA Korea: directory={len(candidates)}, profiles reviewed={len(targets)}, verified={len(eligible)}", flush=True)
    if len(eligible) == 1:
        handle, uid = next(iter(eligible.items()))
        return handle, uid, len(candidates), len(targets)
    return None, None, len(candidates), len(targets)


def find_advertiser(brand, ig):
    queries = [brand, ig, "피카소"] if brand == "PICCASSO BRUSH" else [brand, ig]
    candidates = {}
    for query in queries:
        result = api("/v1/facebook/adLibrary/search/companies", query=query)
        hits = [r for r in rows(result, "searchResults") if str(r.get("page_id", "")).isdigit() and not r.get("page_is_deleted")]
        ids = {str(c["page_id"]) for c in hits if matches(c.get("ig_username"), ig)}
        if len(ids) == 1:
            return ids.pop()
        for c in hits:
            if any(t in str(c.get("name", "")).casefold() for t in ("piccasso", "피카소")):
                candidates[str(c["page_id"])] = c.get("name", "")
    if brand == "PICCASSO BRUSH":
        verified = set()
        for candidate in list(candidates)[:3]:
            profile = api("/v1/facebook/profile", url="https://www.facebook.com/" + candidate)
            site = (urlparse(profile.get("website") or "").hostname or "").removeprefix("www.")
            ad_id = str((profile.get("adLibrary") or {}).get("pageId") or "")
            if site in {"piccasso.co.kr", "piccasso.com", "piccassobrush.com"} and candidate == ad_id:
                verified.add(candidate)
        if len(verified) == 1:
            return verified.pop()
        print("Advertiser identity candidates:", list(candidates.items())[:5], flush=True)
    raise SourceError("尚未核实关联品牌官方账号或官网的唯一广告主主页")


def meta(brand, page_id):
    method = "广告主主页首批素材"
    try:
        result = api("/v1/facebook/adLibrary/company/ads", pageId=page_id, country="KR", status="ACTIVE")
        items = rows(result, "results")
    except SourceError as exc:
        if "HTTP 5" not in str(exc) and "暂时" not in str(exc):
            raise
        query = {"GENTLE MONSTER": "젠틀몬스터", "J.ESTINA": "제이에스티나", "PICCASSO BRUSH": "피카소"}.get(brand, brand)
        result = api("/v1/facebook/adLibrary/search/ads", query=query, country="KR", status="ACTIVE", ad_type="all")
        items = [a for a in rows(result, "searchResults") if str(a.get("page_id")) == page_id]
        if not items:
            raise SourceError("主页查询失败，韩国搜索结果也未返回可核实的该主页素材")
        method = "韩国广告搜索首批结果，按已核实的主页 ID 筛选"
    ads = {}
    for item in items:
        ad_id = str(item.get("ad_archive_id") or "")
        if str(item.get("page_id")) != page_id or not ad_id.isdigit() or item.get("is_active") is not True:
            raise SourceError("广告归属或在投状态校验失败")
        creative = item.get("snapshot") or {}
        body = creative.get("body") or {}
        text = body.get("text", "") if isinstance(body, dict) else str(body)
        ads[ad_id] = dict(id=ad_id, page_id=page_id, account=brand, text=text or "",
                          url="https://www.facebook.com/ads/library/?id=" + ad_id, status="active",
                          start=unixtime(item["start_date"])[:10] if item.get("start_date") else "",
                          kind=creative.get("display_format") or "广告")
    query = "https://www.facebook.com/ads/library/?" + urlencode(dict(active_status="active", ad_type="all", country="KR", view_all_page_id=page_id))
    # A first page (even one without a cursor) contains no independently reported account total.
    return list(ads.values()), [dict(account=brand, page_id=page_id, count=None, url=query)], method


def run():
    previous = json.loads(STATUS.read_text())["checks"] if STATUS.exists() else []
    checks = []
    for entry in BRANDS:
        brand, ig = entry["name"], entry["instagram"]
        tt, uid, meta_id = entry.get("tiktok"), entry.get("tiktok_id"), entry.get("facebook_page")
        for platform in PLATFORMS:
            if platform == "TikTok" and not (tt or entry.get("track_mentions")):
                continue
            prior = next((r for r in previous if (r["brand"], r["platform"]) == (brand, platform)), {})
            day = datetime.now(timezone(timedelta(hours=9))).date()
            checked_sample = "品牌提及" not in prior.get("method", "") or "examined" in prior
            same_day = prior.get("state") == "ok" and datetime.fromisoformat(prior["last_success"].replace("Z", "+00:00")).astimezone(timezone(timedelta(hours=9))).date() == day
            extended_review = platform == "TikTok" and entry.get("track_mentions") and "profiles_reviewed" not in prior
            if checked_sample and same_day and not extended_review:
                checks.append(prior)
                continue
            check = dict(brand=brand, platform=platform, attempted_at=now(),
                         last_success=prior.get("last_success"), identity=prior.get("identity"), identity_checked_at=prior.get("identity_checked_at"))
            for key in ("directory_candidates", "profiles_reviewed", "identity_uid"):
                if key in prior:
                    check[key] = prior[key]
            try:
                posts, ads, counts = [], [], []
                identity = check["identity"]
                source = platform + " · " + brand
                method = "品牌官方账号首批内容"
                if platform == "Instagram":
                    identity = ig
                    posts = instagram(brand, identity)
                elif platform == "TikTok":
                    identity = tt or identity
                    if not identity:
                        checked = check.get("identity_checked_at")
                        due = extended_review or not checked or datetime.now(timezone.utc) - datetime.fromisoformat(checked.replace("Z", "+00:00")) >= timedelta(days=7)
                        if due:
                            try:
                                identity, found_uid, check["directory_candidates"], check["profiles_reviewed"] = discover_tiktok(ig, entry["website"])
                                if identity:
                                    check["identity_uid"] = found_uid
                                check["identity_checked_at"] = now()
                            except (OSError, ValueError, TypeError) as exc:
                                print("Official directory check unavailable:", type(exc).__name__, flush=True)
                                check["identity_note"] = "自动复核来源暂时不可用"
                    if identity:
                        posts = tiktok(brand, identity, uid or check.get("identity_uid"))
                    else:
                        if same_day and checked_sample:
                            checks.append({**prior, **check})
                            continue
                        posts, check["examined"] = mentions(brand)
                        method = "韩国品牌提及 · 官方账号待核实"
                        source = "TikTok 品牌提及 · " + brand
                else:
                    identity = meta_id or identity or find_advertiser(brand, ig)
                    check["identity"] = identity
                    ads, counts, method = meta(brand, identity)
                    source = "Meta 广告库 · " + identity
                stamp = now()
                snapshot = dict(version=1, region="韩国", source=source, observed_at=stamp,
                                provider="ScrapeCreators", method=method, posts=posts, ads=ads, ad_checks=counts, topics=[])
                if platform == "TikTok" and not identity:
                    snapshot["tracked_brand"] = brand
                    snapshot["examined"] = check["examined"]
                write_snapshot(snapshot, ARCHIVE, {"Instagram": "ig", "TikTok": "tt", "Meta 广告": "fb"}[platform] + "-" + ig)
                check.update(state="ok", identity=identity, last_success=stamp, samples=len(ads or posts), method=method)
            except (ValueError, KeyError, TypeError, AttributeError, OSError) as exc:
                reason = str(exc) if isinstance(exc, SourceError) else "来源结构或快照校验异常"
                check.update(state="unverified" if reason.startswith("尚未核实") or reason.startswith("尚未从品牌") else "failed", reason=reason)
            checks.append(check)
            print(f'{brand} / {platform}: {check.get("reason", str(check.get("samples")) + " samples")}', flush=True)
    tmp = STATUS.with_suffix(".tmp")
    tmp.write_text(json.dumps(dict(at=now(), checks=checks), ensure_ascii=False, indent=2) + "\n")
    tmp.replace(STATUS)
    return 1 if any(c["state"] == "failed" for c in checks) else 0


if __name__ == "__main__":
    sys.exit(run())
