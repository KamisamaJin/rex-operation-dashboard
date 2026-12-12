"""Archive search rankings, published keyword growth and sampled author tags in Korea."""
import json
import re
import subprocess
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, quote, unquote, urlparse
from urllib.request import Request
from public_http import read_public

DATA = Path(__file__).resolve().parents[1] / "data"
SEOUL = timezone(timedelta(hours=9))
NAVER = "https://datalab.naver.com/"
DAUM = "https://m.daum.net/"
WCONCEPT = "https://display.wconcept.co.kr/rn/women"
KAKAOSTYLE = "https://partnerlounge.kakaostyle.com"
BRUNCH = "https://brunch.co.kr"
BRUNCH_TOPICS = ("가방", "주얼리", "안경", "헤어스타일")


def fetch(url, headers=None):
    return read_public(Request(url, headers=headers or {})).decode("utf-8")


def text(raw):
    return unescape(re.sub(r"<[^>]+>", "", raw)).strip()


def validate(entries):
    if [e["rank"] for e in entries] != list(range(1, 11)) or len({e["term"] for e in entries if e["term"]}) != 10:
        raise ValueError("来源未返回可核实的连续十名")
    return entries


def naver():
    # This preference is the selected category in Naver's public DataLab menu.
    doc = fetch(NAVER, {"Cookie": "_datalab_cid=50000001"})
    selected = re.findall(r'class="select_btn">([^<]+)', doc)
    if selected[:2] != ["패션잡화", "일간"]:
        raise ValueError("来源未确认时尚配饰日榜")
    groups = re.findall(r'class="title_cell">\s*(\d{4}\.\d{2}\.\d{2})\.\([^<]*</span>.*?<ul class="rank_list">(.*?)</ul>', doc, re.S)
    if not groups:
        raise ValueError("来源缺少榜单日期")
    day, block = max(groups, key=lambda row: row[0])
    board_date = date.fromisoformat(day.replace(".", "-"))
    if board_date > datetime.now(SEOUL).date():
        raise ValueError("来源榜单日期异常")
    entries = []
    pattern = r'<a href="([^"]+)" class="list_area">\s*<em class="num">(\d+)</em>\s*<span class="title">(.*?)</span>'
    for href, rank, value in re.findall(pattern, block, re.S):
        term = text(value)
        parsed = urlparse(unescape(href))
        if parsed.path != "/shoppingInsight/sKeyword.naver" or parse_qs(parsed.query).get("keyword") != [term]:
            raise ValueError("排行与原始关键词链接不符")
        entries.append(dict(rank=int(rank), term=term, url="https://search.naver.com/search.naver?query=" + quote(term)))
    return dict(source="Naver DataLab", url=NAVER, period=board_date.isoformat(), entries=validate(entries))


def daum():
    doc = fetch(DAUM)
    board = re.search(r'<ol class="list_trendrank">(.*?)</ol>', doc, re.S)
    as_of = re.search(r'<p class="info_trendrank">([^<]+)</p>', doc)
    if not (board and as_of):
        raise ValueError("来源缺少实时榜或更新时间")
    entries = []
    for item in re.findall(r"<li\b[^>]*>(.*?)</li>", board[1], re.S):
        match = re.search(r'<a href="([^"]+)"', item)
        number = re.search(r'<em class="num_rank">(\d+)<', item)
        title = re.search(r'<strong class="tit_item">(.*?)</strong>', item, re.S)
        if not (match and number and title):
            raise ValueError("来源榜单行不完整")
        href, term = unescape(match[1]), text(title[1])
        parsed = urlparse(href)
        if parsed.scheme != "https" or parsed.hostname != "m.search.daum.net" or parse_qs(parsed.query).get("q") != [term]:
            raise ValueError("排行与 Daum 词条不符")
        entries.append(dict(rank=int(number[1]), term=term, url=href))
    return dict(source="Daum", url=DAUM, period=text(as_of[1]), entries=validate(entries))


def wconcept():
    script = Path(__file__).with_name("wconcept.mjs")
    result = subprocess.run(["node", str(script), WCONCEPT], capture_output=True, text=True, timeout=65)
    if result.returncode:
        detail = result.stderr.strip().splitlines()
        raise ValueError("W Concept 公开榜暂不可读 · " + (detail[-1][:130] if detail else "浏览器未完成查询"))
    entries = validate(json.loads(result.stdout))
    return dict(source="W Concept", url=WCONCEPT, period=datetime.now(SEOUL).date().isoformat(), entries=entries)


def zigzag():
    index = fetch(KAKAOSTYLE + "/top-searched")
    cards = re.findall(r'<a\b[^>]*href="(/top-searched/weeklytrend-[\w-]+)"[^>]*>(.*?)</a>', index, re.S)
    reports = []
    for path, card in cards:
        published = re.search(r"<time\b[^>]*>(\d{4}-\d{2}-\d{2})</time>", card)
        if published:
            reports.append((date.fromisoformat(published[1]), path))
    if not reports:
        raise ValueError("ZIGZAG 未列出有日期的搜索周报")
    day, path = max(reports)
    url = KAKAOSTYLE + path
    doc = fetch(url)
    if day > datetime.now(SEOUL).date() or f"<time>{day}</time>" not in doc:
        raise ValueError("ZIGZAG 周报发布日期与目录不符")
    pattern = r'<code class="notion-inline-code">((?:(?!</code>).)+)</code>\s*(?:<b>)?\s*\(\s*([▲▼+-])\s*([\d,]+(?:\.\d+)?)\s*%\s*\)'
    entries = {}
    for term_html, direction, number in re.findall(pattern, doc, re.S):
        term = text(term_html)
        growth_pct = float(number.replace(",", "")) * (-1 if direction in "▼-" else 1)
        if term:
            entries[term] = dict(term=term, growth_pct=growth_pct, url=url)
    if not entries:
        raise ValueError("最新 ZIGZAG 周报正文未识别到带搜索变化百分比的词")
    return dict(source="ZIGZAG", period=day.isoformat(), url=url, entries=list(entries.values()))


class BrunchTags(HTMLParser):
    """Read the platform's article-footer tag links, ignoring navigation and body text."""

    def __init__(self):
        super().__init__()
        self.in_tags = False
        self.tags = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = (attrs.get("class") or "").split()
        if tag == "ul" and "list_keyword" in classes:
            self.in_tags = True
        href = attrs.get("href") or ""
        if self.in_tags and tag == "a" and "link_keyword" in classes and href.startswith("/keyword/"):
            self.tags.append(unquote(href[len("/keyword/"):]).strip())

    def handle_endtag(self, tag):
        if tag == "ul":
            self.in_tags = False


def brunch_topic(topic):
    doc = fetch(BRUNCH + "/keyword/" + quote(topic))
    marker = re.search(r"\bvar articleList\s*=\s*", doc)
    if not marker:
        raise ValueError("BrunchStory 话题未提供文章列表")
    rows, _ = json.JSONDecoder().raw_decode(doc[marker.end():])
    articles = []
    for row in rows:
        post = row.get("article") or {}
        slug, num, published = post.get("profileId"), post.get("no"), post.get("publishTime")
        if post.get("status") == "publish" and slug and isinstance(num, int) and isinstance(published, int):
            url = f"{BRUNCH}/@{quote(slug, safe='')}/{num}"
            articles.append(dict(url=url, title=post["title"], published_at=datetime.fromtimestamp(published / 1000, SEOUL).isoformat()))
    return sorted(articles, key=lambda a: a["published_at"], reverse=True)[:3]


def brunch_article(article):
    try:
        doc = fetch(article["url"])
    except HTTPError as exc:
        if exc.code in (404, 410):
            return None
        raise
    tags = BrunchTags()
    tags.feed(doc)
    if not set(tags.tags).intersection(article["topics"]):
        return None
    return dict(**article, tags=sorted(set(filter(None, tags.tags))))


def brunch_topic_attempt(topic):
    try:
        return topic, brunch_topic(topic), None
    except (OSError, ValueError, KeyError, TypeError) as exc:
        return topic, [], (type(exc).__name__ + ": " + str(exc))[:120]


def brunch_article_attempt(article):
    try:
        return brunch_article(article), None
    except (OSError, ValueError, KeyError, TypeError) as exc:
        return None, (type(exc).__name__ + ": " + str(exc))[:120]


def brunch():
    candidates = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        topic_failures = []
        for topic, articles, error in pool.map(brunch_topic_attempt, BRUNCH_TOPICS):
            if error:
                topic_failures.append(dict(topic=topic, reason=error))
            for article in articles:
                candidates.setdefault(article["url"], dict(**article, topics=[]))["topics"].append(topic)
        results = list(pool.map(brunch_article_attempt, candidates.values()))
    article_failures = sum(error is not None for _, error in results)
    articles = sorted((article for article, _ in results if article), key=lambda a: a["published_at"], reverse=True)
    covered = {topic for a in articles for topic in a["topics"] if topic in a["tags"]}
    if len(covered) < 2 or len(articles) < 3:
        raise ValueError(f"BrunchStory 仅核实 {len(articles)} 篇、{len(covered)} 个话题，话题请求失败 {len(topic_failures)} 次，文章请求失败 {article_failures} 次")
    matches = defaultdict(list)
    for article in articles:
        for tag in article["tags"]:
            if tag not in BRUNCH_TOPICS:
                matches[tag].append(article)
    entries = [dict(term=tag, count=len(posts), url=posts[0]["url"]) for tag, posts in matches.items()]
    entries.sort(key=lambda item: -item["count"])
    return dict(source="BrunchStory", url=BRUNCH + "/keyword/" + quote("주얼리"),
                period=articles[-1]["published_at"][:10] + " 至 " + articles[0]["published_at"][:10],
                topics=BRUNCH_TOPICS, attempted=len(candidates), articles=articles, entries=entries,
                topic_failures=topic_failures, article_failures=article_failures)


def write_json(path, obj):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def main():
    archive = DATA / "search"
    archive.mkdir(exist_ok=True)
    checks = {}
    for key, collect in (("naver", naver), ("daum", daum), ("wconcept", wconcept), ("zigzag", zigzag), ("brunch", brunch)):
        observed = datetime.now(timezone.utc)
        day = observed.astimezone(SEOUL).date().isoformat()
        path = archive / f"{key}-{day}.json"
        try:
            record = collect()
            record["observed_at"] = observed.isoformat(timespec="seconds")
            write_json(path, record)
            topic_failures = len(record.get("topic_failures", []))
            article_failures = record.get("article_failures", 0)
            partial = bool(topic_failures or article_failures)
            checks[key] = dict(at=record["observed_at"], ok=not partial)
            if partial:
                checks[key].update(partial=True, reason=f"话题请求失败 {topic_failures} 次，文章请求失败 {article_failures} 次")
                print(key, "partial:", checks[key]["reason"], file=sys.stderr)
            print(key, record["period"], len(record["entries"]), "verified terms")
        except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
            checks[key] = dict(at=observed.isoformat(timespec="seconds"), ok=False, reason=str(exc)[:160])
            print(key, "source unavailable:", exc, file=sys.stderr)
    write_json(DATA / "search-status.json", checks)
    return 0 if all(r["ok"] for r in checks.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
