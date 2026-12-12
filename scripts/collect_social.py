"""Daily Korean-market samples, obtained through the configured provider's public-data API."""
import json
import os
import re
import sys
from collections import Counter
from functools import lru_cache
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
FREE_ONLY = os.environ.get("SOCIAL_MODE", "").lower() == "free"
CHECK_PUBLIC = "--check-public" in sys.argv
paid_exhausted = False


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class SourceError(ValueError):
    pass


class PaidUnavailable(SourceError):
    pass


class UnverifiedMention(SourceError):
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
    global paid_exhausted
    if FREE_ONLY or CHECK_PUBLIC:
        raise PaidUnavailable("仅免费来源 · 第三方采集已关闭")
    if paid_exhausted:
        raise PaidUnavailable("ScrapeCreators 额度已用尽，本轮第三方请求已停止")
    key = os.environ.get("SCRAPECREATORS_API_KEY")
    if not key:
        raise SourceError("仓库尚未提供 SCRAPECREATORS_API_KEY")
    request = Request("https://api.scrapecreators.com" + path + "?" + urlencode(params),
                      headers={"x-api-key": key, "Accept": "application/json"})
    try:
        with build_opener(NoRedirect()).open(request, timeout=45) as response:
            result = json.load(response)
    except HTTPError as exc:
        if exc.code == 402:
            paid_exhausted = True
            raise PaidUnavailable("ScrapeCreators 额度已用尽，本轮第三方请求已停止") from None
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


def public_page(url):
    with urlopen(url, timeout=15) as response:
        if urlparse(response.geturl()).netloc != urlparse(url).netloc:
            raise SourceError("公开主页跳转至不同站点")
        return response.read(3000000).decode("utf-8")


def instagram_embed(brand, handle):
    doc = public_page(f"https://www.instagram.com/{handle}/embed/")
    marker = re.search(r'"contextJSON"\s*:\s*', doc)
    if not marker:
        raise SourceError("Instagram 公开嵌入页未返回主页内容")
    encoded, _ = json.JSONDecoder().raw_decode(doc[marker.end():])
    profile = json.loads(encoded)["context"]
    if not matches(profile["username"], handle) or not str(profile["owner_id"]).isdigit():
        raise SourceError("Instagram 公开主页身份不符")
    posts = {}
    for wrapper in profile["graphql_media"]:
        media = wrapper["shortcode_media"]
        owner = media["owner"]
        if not matches(owner.get("username"), handle) or str(owner.get("id")) != str(profile["owner_id"]):
            continue
        code = media["shortcode"]
        if not re.fullmatch(r"[\w-]+", code, re.ASCII):
            raise SourceError("Instagram 公开主页原帖链接无效")
        caption = "\n".join(edge["node"]["text"] for edge in media["edge_media_to_caption"]["edges"])
        visible_counts = media.get("like_and_view_counts_disabled") is False
        posts[code] = dict(id="ig:" + code, platform="Instagram", account=brand,
                           url=f"https://www.instagram.com/p/{code}/", text=caption, keywords=keywords(caption),
                           kind="视频" if media["is_video"] else "图文", published_at=unixtime(media["taken_at_timestamp"]),
                           views=integer(media, "video_view_count") if visible_counts else None,
                           likes=integer(media.get("edge_liked_by", {}), "count") if visible_counts else None,
                           comments=integer(media.get("edge_media_to_comment", {}), "count"))
    if not posts:
        raise SourceError("Instagram 公开主页未返回可归属的帖子")
    return list(posts.values())


@lru_cache(maxsize=1)
def archived_tiktok_dates():
    dates = {}
    for path in sorted(ARCHIVE.glob("tt-*.json")):
        snapshot = json.loads(path.read_text())
        if snapshot.get("tracked_brand"):
            continue
        for post in snapshot["posts"]:
            dates[(post["account"], post["url"])] = post["published_at"]
    return dates


def tiktok_embed(brand, handle, uid):
    route = "/embed/@" + handle
    doc = public_page("https://www.tiktok.com" + route)
    marker = re.search(r'<script[^>]*id="__FRONTITY_CONNECT_STATE__"[^>]*>(.*?)</script>', doc, re.S)
    if not marker:
        raise SourceError("TikTok 公开嵌入页未返回主页内容")
    profile = json.loads(marker[1])["source"]["data"][route]
    owner = profile["userInfo"]
    if not uid or not matches(owner.get("uniqueId"), handle) or str(owner.get("id")) != uid or owner.get("privateAccount"):
        raise SourceError("TikTok 公开主页身份不符")
    dated, undated = {}, {}
    for item in profile["videoList"][:10]:
        video = str(item["id"])
        if item.get("privateItem") or not matches(item.get("authorUniqueId"), handle) or not video.isdigit():
            continue
        url = f"https://www.tiktok.com/@{handle}/video/{video}"
        caption = item.get("desc") or ""
        if not isinstance(caption, str):
            raise SourceError("平台返回无效的视频文案")
        views = integer(item, "playCount")
        published = unixtime(item["createTime"]) if item.get("createTime") else archived_tiktok_dates().get((brand, url))
        if published:
            dated[video] = dict(id="tt:" + video, platform="TikTok", account=brand, url=url, text=caption,
                                keywords=keywords(caption), kind="视频", views=views, published_at=published)
        else:
            undated[video] = dict(url=url, text=caption, views=views)
    if not (dated or undated):
        raise SourceError("TikTok 公开主页未返回可核实的视频")
    return list(dated.values()), list(undated.values())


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


def tiktok_posts(items, brand, handle=None, uid=None, mention=None, diagnostics=None):
    posts = {}
    matching = 0
    rejected = Counter()
    for item in items:
        if not isinstance(item, dict):
            if mention:
                continue
            raise SourceError("平台未返回有效的视频记录")
        caption = item.get("desc") or ""
        if not isinstance(caption, str):
            if mention:
                rejected["文案结构无效"] += 1
                continue
            raise SourceError("平台返回无效的视频文案")
        if mention and not any(term in caption.casefold() for term in (mention, "j.estina", "jestina")):
            continue
        matching += 1
        author = item.get("author") or {}
        if not isinstance(author, dict):
            if mention:
                rejected["缺少有效作者"] += 1
                continue
            raise SourceError("平台返回无效的视频作者")
        owner = str(author.get("unique_id") or "")
        video = str(item.get("aweme_id") or "")
        if mention:
            # The keyword endpoint may include creator cards and removed videos.
            raw_url = item.get("url")
            if raw_url:
                if not isinstance(raw_url, str):
                    rejected["链接不符"] += 1
                    continue
                u = urlparse(raw_url)
                path = re.fullmatch(r"/@([\w.]+)/video/(\d+)/?", unquote(u.path))
                if u.hostname not in ("www.tiktok.com", "tiktok.com") or not path or video != path[2]:
                    rejected["链接不符"] += 1
                    continue
                if owner and not matches(owner, path[1]):
                    rejected["作者不符"] += 1
                    continue
                owner = path[1]
            if not re.fullmatch(r"[\w.]+", owner):
                rejected["缺少有效作者"] += 1
                continue
            if not video.isdigit():
                rejected["视频编号无效"] += 1
                continue
            if not item.get("create_time"):
                rejected["缺少发布时间"] += 1
                continue
        elif not matches(owner, handle) or (uid and str(author.get("uid")) != uid):
            raise SourceError("返回的 TikTok 作者与观测配置不符")
        if not video.isdigit():
            raise SourceError("缺少有效 TikTok 视频编号")
        stats = item.get("statistics") or {}
        if not isinstance(stats, dict):
            if mention:
                rejected["指标结构无效"] += 1
                continue
            raise SourceError("平台返回无效的视频指标")
        try:
            posts[video] = dict(id="tt:" + video, platform="TikTok", account=("@" + owner if mention else brand),
                                url=f"https://www.tiktok.com/@{owner}/video/{video}", text=caption,
                                published_at=unixtime(item.get("create_time")), keywords=keywords(caption), kind="视频",
                                views=integer(stats, "play_count"), likes=integer(stats, "digg_count"),
                                comments=integer(stats, "comment_count"), shares=integer(stats, "share_count"),
                                saves=integer(stats, "collect_count"))
        except SourceError:
            if not mention:
                raise
            rejected["时间或指标无效"] += 1
    if diagnostics is not None:
        diagnostics.update(matched=matching, rejected=dict(rejected))
    if not posts and (not mention or matching):
        detail = "，".join(f"{reason} {count}" for reason, count in rejected.items())
        error = UnverifiedMention if mention else SourceError
        raise error("本次未返回可核验的公开视频" + (" · " + detail if detail else ""))
    return list(posts.values())


def tiktok(brand, handle, uid=None):
    result = api("/v3/tiktok/profile/videos", handle=handle, region="KR", include_pinned="false")
    return tiktok_posts(rows(result, "aweme_list"), brand, handle, uid)


def mentions(brand, diagnostics=None):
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
    if diagnostics is not None:
        diagnostics.update(search_results=len(hits), videos=len(videos))
    if hits and not videos:
        print("Search results did not contain videos with the expected ID and caption fields.")
        raise SourceError("检索结果结构变动，无法核查视频文案")
    return tiktok_posts(videos, brand, mention=term, diagnostics=diagnostics), len(videos)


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
            public_profile = platform == "Instagram" or (platform == "TikTok" and (tt or prior.get("identity")))
            if CHECK_PUBLIC and not public_profile and prior and not FREE_ONLY:
                checks.append(prior)
                continue
            refresh_profile = CHECK_PUBLIC and public_profile and not prior.get("provider", "").endswith("公开主页")
            if checked_sample and same_day and not extended_review and not refresh_profile:
                checks.append(prior)
                continue
            check = dict(brand=brand, platform=platform, attempted_at=now(),
                         last_success=prior.get("last_success"), identity=prior.get("identity"), identity_checked_at=prior.get("identity_checked_at"))
            for key in ("directory_candidates", "profiles_reviewed", "identity_uid"):
                if key in prior:
                    check[key] = prior[key]
            try:
                posts, ads, counts, undated = [], [], [], []
                identity = check["identity"]
                source = platform + " · " + brand
                method = "品牌官方账号首批内容"
                provider = "ScrapeCreators"
                if platform == "Instagram":
                    identity = ig
                    check["identity"] = identity
                    try:
                        posts = instagram_embed(brand, identity)
                        provider = "Instagram 公开主页"
                        method = "免费主页展示的原帖"
                    except (OSError, ValueError, KeyError, TypeError, AttributeError):
                        if FREE_ONLY or CHECK_PUBLIC:
                            raise SourceError("Instagram 公开主页暂不可读，已保留上次快照")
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
                        check["identity"] = identity
                        try:
                            posts, undated = tiktok_embed(brand, identity, uid or check.get("identity_uid"))
                            provider = "TikTok 公开主页"
                            method = "免费主页展示的视频"
                        except (OSError, ValueError, KeyError, TypeError, AttributeError):
                            if FREE_ONLY or CHECK_PUBLIC:
                                raise SourceError("TikTok 公开主页暂不可读，已保留上次快照")
                            posts = tiktok(brand, identity, uid or check.get("identity_uid"))
                        if undated and not (FREE_ONLY or CHECK_PUBLIC):
                            pending_urls = {item["url"] for item in undated}
                            checked_urls = set(prior.get("date_lookup_urls", []))
                            if pending_urls - checked_urls:
                                try:
                                    more = tiktok(brand, identity, uid or check.get("identity_uid"))
                                    confirmed = [p for p in more if p["url"] in pending_urls]
                                    posts.extend(confirmed)
                                    found = {p["url"] for p in confirmed}
                                    undated = [v for v in undated if v["url"] not in found]
                                    checked_urls = pending_urls - found
                                    if confirmed:
                                        provider = "TikTok 公开主页 + ScrapeCreators"
                                        method = "免费主页展示，第三方补核新视频"
                                except (ValueError, OSError, KeyError, TypeError):
                                    pass  # Keep the observed videos even if date verification is unavailable.
                            check["date_lookup_urls"] = sorted(checked_urls & pending_urls)
                    else:
                        if same_day and checked_sample:
                            checks.append({**prior, **check})
                            continue
                        check["diagnostics"] = {}
                        posts, check["examined"] = mentions(brand, diagnostics=check["diagnostics"])
                        method = "韩国品牌提及 · 官方账号待核实"
                        source = "TikTok 品牌提及 · " + brand
                else:
                    identity = meta_id or identity or find_advertiser(brand, ig)
                    check["identity"] = identity
                    ads, counts, method = meta(brand, identity)
                    source = "Meta 广告库 · " + identity
                stamp = now()
                snapshot = dict(version=1, region="韩国", source=source, observed_at=stamp,
                                provider=provider, method=method, posts=posts, ads=ads, ad_checks=counts, topics=[])
                if undated:
                    snapshot["undated_videos"] = undated
                    check["undated_count"] = len(undated)
                if platform == "TikTok" and not identity:
                    snapshot["tracked_brand"] = brand
                    snapshot["examined"] = check["examined"]
                write_snapshot(snapshot, ARCHIVE, {"Instagram": "ig", "TikTok": "tt", "Meta 广告": "fb"}[platform] + "-" + ig)
                check.update(state="ok", identity=identity, last_success=stamp, samples=len(ads or posts) + len(undated), method=method, provider=provider)
            except PaidUnavailable as exc:
                check.update(state="paused", reason=str(exc))
            except (ValueError, KeyError, TypeError, AttributeError, OSError) as exc:
                reason = str(exc) if isinstance(exc, SourceError) else "来源结构或快照校验异常"
                unverified = isinstance(exc, UnverifiedMention) or reason.startswith("尚未核实") or reason.startswith("尚未从品牌")
                check.update(state="unverified" if unverified else "failed", reason=reason)
            checks.append(check)
            print(f'{brand} / {platform}: {check.get("reason", str(check.get("samples")) + " samples")}', flush=True)
    tmp = STATUS.with_suffix(".tmp")
    tmp.write_text(json.dumps(dict(at=now(), mode="free" if FREE_ONLY else "free_first", checks=checks), ensure_ascii=False, indent=2) + "\n")
    tmp.replace(STATUS)
    incomplete = any(
        c["state"] == "failed"
        or (c["state"] == "unverified" and c.get("diagnostics", {}).get("matched", 0))
        or (c["state"] == "paused" and not (FREE_ONLY or CHECK_PUBLIC))
        for c in checks
    )
    return 1 if incomplete else 0


if __name__ == "__main__":
    sys.exit(run())
