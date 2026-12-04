"""Daily Korean-market samples, obtained through the configured provider's public-data API."""
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from collect_public import keywords, write_snapshot

ROOT = Path(__file__).resolve().parents[1]
BRANDS = [
    ("GENTLE MONSTER", "gentlemonster", "gentlemonster_official", "6826277474369750017", "290015664371811"),
    ("J.ESTINA", "j.estina_official", None, None, "454648791264759"),
    ("STAND OIL", "standoil", "standoil", "7385058217133442056", None),
    ("PICCASSO BRUSH", "piccasso_official", "piccasso_official", "7030698325930329089", None),
]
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


def tiktok(brand, handle, uid=None):
    result = api("/v3/tiktok/profile/videos", handle=handle, region="KR", include_pinned="false")
    posts = {}
    for item in rows(result, "aweme_list"):
        author = item.get("author") or {}
        if not matches(author.get("unique_id"), handle) or (uid and str(author.get("uid")) != uid):
            raise SourceError("返回的 TikTok 作者与观测配置不符")
        video = str(item.get("aweme_id") or "")
        if not video.isdigit():
            raise SourceError("缺少有效 TikTok 视频编号")
        caption = item.get("desc") or ""
        stats = item.get("statistics") or {}
        posts[video] = dict(id="tt:" + video, platform="TikTok", account=brand,
                            url=f"https://www.tiktok.com/@{handle}/video/{video}", text=caption,
                            published_at=unixtime(item.get("create_time")), keywords=keywords(caption), kind="视频",
                            views=integer(stats, "play_count"), likes=integer(stats, "digg_count"),
                            comments=integer(stats, "comment_count"), shares=integer(stats, "share_count"),
                            saves=integer(stats, "collect_count"))
    if not posts:
        raise SourceError("本次未返回可核验的公开视频")
    return list(posts.values())


def discover_tiktok(ig):
    result = api("/v1/find-social-profiles", platform="instagram", handle=ig)
    if not matches((result.get("source") or {}).get("handle"), ig):
        raise SourceError("返回的关联账号来源不符")
    handles = set()
    for link in rows(result, "source_linked_profile_urls"):
        if not isinstance(link, str):
            continue
        u = urlparse(link)
        m = re.fullmatch(r"/@([a-zA-Z0-9._]+)/?", u.path)
        if u.hostname in ("www.tiktok.com", "tiktok.com") and m:
            handles.add(m[1])
    if len(handles) != 1:
        raise SourceError("尚未从品牌官方 Instagram 核实唯一 TikTok 账号")
    return handles.pop()


def find_advertiser(brand, ig):
    result = api("/v1/facebook/adLibrary/search/companies", query=brand)
    ids = {str(c["page_id"]) for c in rows(result, "searchResults")
           if c.get("page_id") and str(c["page_id"]).isdigit() and not c.get("page_is_deleted")
           and matches(c.get("ig_username"), ig)}
    if len(ids) != 1:
        raise SourceError("尚未核实关联品牌 Instagram 的唯一广告主主页")
    return ids.pop()


def meta(brand, page_id):
    result = api("/v1/facebook/adLibrary/company/ads", pageId=page_id, country="KR", status="ACTIVE")
    ads = {}
    for item in rows(result, "results"):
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
    return list(ads.values()), [dict(account=brand, page_id=page_id, count=None, url=query)]


def run():
    previous = json.loads(STATUS.read_text())["checks"] if STATUS.exists() else []
    checks = []
    for brand, ig, tt, uid, meta_id in BRANDS:
        for platform in PLATFORMS:
            prior = next((r for r in previous if (r["brand"], r["platform"]) == (brand, platform)), {})
            check = dict(brand=brand, platform=platform, attempted_at=now(),
                         last_success=prior.get("last_success"), identity=prior.get("identity"))
            try:
                posts, ads, counts = [], [], []
                identity = check["identity"]
                source = platform + " · " + brand
                if platform == "Instagram":
                    identity = ig
                    posts = instagram(brand, identity)
                elif platform == "TikTok":
                    identity = tt or identity or discover_tiktok(ig)
                    posts = tiktok(brand, identity, uid)
                else:
                    identity = meta_id or identity or find_advertiser(brand, ig)
                    ads, counts = meta(brand, identity)
                    source = "Meta 广告库 · " + identity
                stamp = now()
                snapshot = dict(version=1, region="韩国", source=source, observed_at=stamp,
                                provider="ScrapeCreators", posts=posts, ads=ads, ad_checks=counts, topics=[])
                write_snapshot(snapshot, ARCHIVE, {"Instagram": "ig", "TikTok": "tt", "Meta 广告": "fb"}[platform] + "-" + ig)
                check.update(state="ok", identity=identity, last_success=stamp, samples=len(ads or posts))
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
