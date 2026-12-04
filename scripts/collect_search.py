"""Archive the two distinct Korean portal rankings shown on their public pages."""
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from html import unescape
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse
from urllib.request import Request, urlopen

DATA = Path(__file__).resolve().parents[1] / "data"
SEOUL = timezone(timedelta(hours=9))
NAVER = "https://datalab.naver.com/"
DAUM = "https://m.daum.net/"


def fetch(url, headers=None):
    with urlopen(Request(url, headers=headers or {}), timeout=25) as response:
        return response.read(5000000).decode("utf-8")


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


def write_json(path, obj):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def main():
    archive = DATA / "search"
    archive.mkdir(exist_ok=True)
    checks = {}
    for key, collect in (("naver", naver), ("daum", daum)):
        observed = datetime.now(timezone.utc)
        day = observed.astimezone(SEOUL).date().isoformat()
        path = archive / f"{key}-{day}.json"
        try:
            record = collect()
            record["observed_at"] = observed.isoformat(timespec="seconds")
            write_json(path, record)
            checks[key] = dict(at=record["observed_at"], ok=True)
            print(key, record["period"], len(record["entries"]), "verified ranks")
        except (OSError, ValueError) as exc:
            checks[key] = dict(at=observed.isoformat(timespec="seconds"), ok=False, reason=str(exc)[:160])
            print(key, "source unavailable:", exc, file=sys.stderr)
    write_json(DATA / "search-status.json", checks)
    return 0 if all(r["ok"] for r in checks.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
