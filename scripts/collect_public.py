"""Observe Korean accessories and beauty-tool brands through their public YouTube feeds."""

import argparse
import json
import os
import re
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from xml.etree import ElementTree


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CHANNELS = (
    {"name": "GENTLE MONSTER", "id": "UCzsa6G23UA7EzsZJWiucwBw",
     "website": "https://www.gentlemonster.com/kr/ko/", "category": "眼镜",
     "verification_url": "https://www.youtube.com/@gentlemonsterofficial"},
    {"name": "J.ESTINA", "id": "UC7e-MHte0nu3HkFxJfsTGZQ",
     "website": "https://www.jestina.co.kr/", "category": "珠宝饰品",
     "verification_url": "https://www.jestina.co.kr/"},
    {"name": "STAND OIL", "id": "UCAkLbLYYdIbW49uw5bmVUlg",
     "website": "https://standoil.kr/", "category": "包袋",
     "verification_url": "https://standoil.kr/"},
    {"name": "PICCASSO BRUSH", "id": "UC4_-vbeZN3B3W5EfTzz-9sA",
     "website": "https://www.piccasso.co.kr/", "category": "美妆工具",
     "verification_url": "https://www.piccasso.co.kr/"},
)
NS = {"atom": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015",
      "media": "http://search.yahoo.com/mrss/"}
TOPIC_TERMS = {
    "眼镜": r"\b(?:eyewear|sunglasses|glasses)\b|아이웨어|선글라스|안경",
    "珠宝": r"\bjewell?ery\b|주얼리|쥬얼리",
    "包袋": r"\b(?:bags?|handbags?)\b|가방|핸드백",
    "化妆刷": r"\bbrush(?:es)?\b|브러쉬|브러시",
    "美妆海绵": r"\bsponges?\b|스펀지",
    "粉扑": r"\bpuffs?\b|퍼프",
    "化妆包": r"\b(?:makeup bag|pouch)(?:es|s)?\b|파우치",
    "冬季": r"\bwinter\b|겨울",
    "节日": r"\b(?:holiday|christmas)\b|홀리데이|크리스마스",
    "快闪店": r"\bpop[\s-]?up\b|팝업",
    "系列": r"\bcollection\b|컬렉션",
    "合作": r"\b(?:collaboration|partnership)\b|협업|콜라보",
    "穿搭": r"\b(?:outfit|styling)\b|스타일링|코디",
    "幕后": r"\b(?:behind[ -]the[ -]scenes|bts)\b|비하인드",
}


def utc_timestamp(value):
    timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if timestamp.tzinfo is None:
        raise ValueError("Expected a timezone on the publication date")
    return timestamp.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def request_feed(channel_id):
    feed_url = "https://www.youtube.com/feeds/videos.xml?channel_id=" + channel_id
    request = Request(feed_url, headers={"User-Agent": "operation-dashboard-public-observer/1",
                                        "Accept": "application/atom+xml, application/xml"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=25) as response:
                feed = ElementTree.parse(response).getroot()
            if feed.tag != f"{{{NS['atom']}}}feed":
                raise ValueError(f"{channel_id}: response was not an Atom feed")
            return feed, feed_url
        except (HTTPError, URLError, TimeoutError) as exc:
            if isinstance(exc, HTTPError) and exc.code not in (408, 429, 500, 502, 503, 504):
                raise
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def keywords(caption):
    tags = {t.casefold() for t in re.findall(r"(?<![\w/])#(\w+)", caption)}
    tags.update(topic for topic, expression in TOPIC_TERMS.items()
                if re.search(expression, caption, flags=re.IGNORECASE))
    return sorted(tags)


def video(entry, channel):
    video_id = entry.findtext("yt:videoId", namespaces=NS) or ""
    if (not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id)
            or entry.findtext("yt:channelId", namespaces=NS) != channel["id"]):
        raise ValueError(f"Unexpected video or owner for {channel['name']}")
    title = entry.findtext("atom:title", namespaces=NS)
    date = entry.findtext("atom:published", namespaces=NS)
    if not title or not date:
        raise ValueError(f"{video_id}: missing official title or publication date")
    description = entry.findtext("media:group/media:description", "", namespaces=NS)
    stats = entry.find("media:group/media:community/media:statistics", NS)
    raw_views = stats.get("views") if stats is not None else None
    if raw_views is not None and not raw_views.isdecimal():
        raise ValueError(f"{video_id}: invalid view counter")
    thumbnail = entry.find("media:group/media:thumbnail", NS)
    return {
        "id": "yt:video:" + video_id, "platform": "YouTube", "account": channel["name"],
        "url": f"https://www.youtube.com/watch?v={video_id}", "published_at": utc_timestamp(date),
        "text": title, "keywords": keywords(title + "\n" + description),
        "views": int(raw_views) if raw_views is not None else None,
        "likes": None, "comments": None, "shares": None,
        "thumbnail": thumbnail.get("url") if thumbnail is not None else None,
    }


def collect(channels, region):
    accounts, posts = [], {}
    channel_ids = [c["id"] for c in channels]
    if not channel_ids or len(set(channel_ids)) != len(channel_ids):
        raise ValueError("Provide a nonempty list of unique channels")
    for channel in channels:
        channel_id = channel["id"]
        if not re.fullmatch(r"UC[A-Za-z0-9_-]{22}", channel_id):
            raise ValueError(f"Invalid YouTube channel ID: {channel_id}")
        feed, url = request_feed(channel_id)
        profile_url = "https://www.youtube.com/channel/" + channel_id
        if feed.findtext("atom:author/atom:uri", namespaces=NS) != profile_url:
            raise ValueError(f"{channel_id}: feed did not match verified channel")
        entries = feed.findall("atom:entry", NS)
        if not entries:
            raise ValueError(f"{channel_id}: empty feed, unable to confirm current coverage")
        for entry in entries:
            row = video(entry, channel)
            posts[row["id"]] = row
        accounts.append({**channel, "handle": channel["name"], "source_url": url,
                         "profile_url": profile_url, "sample_count": len(entries)})
    observed_at = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    return {
        "version": 1, "observed_at": observed_at, "source": "YouTube", "region": region,
        "source_url": "https://developers.google.com/youtube/data/guides/push_notifications",
        "coverage": f"{region}是目标观察市场。数据为各品牌官方频道订阅源所列视频；播放量为全球累计，未按观众所在地筛选。",
        "keyword_method": "提取原视频标题和简介中的 hashtag，以及匹配中、英、韩主题词表的词。词频为样本视频数。",
        "terms": list(TOPIC_TERMS), "accounts": accounts,
        "posts": sorted(posts.values(), key=lambda p: p["published_at"], reverse=True), "ads": [], "topics": [],
    }


def write_snapshot(data, directory, prefix="youtube"):
    directory.mkdir(parents=True, exist_ok=True)
    stamp = data["observed_at"].replace(":", "").replace("-", "")
    target = directory / f"{prefix}-{stamp}.json"
    # Link the completed file atomically without replacing an existing observation.
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=directory, suffix=".tmp") as tmp:
        json.dump(data, tmp, ensure_ascii=False, indent=2, allow_nan=False)
        tmp.write("\n")
        tmp.flush()
        os.fsync(tmp.fileno())
        os.link(tmp.name, target)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channels", type=Path, help="JSON list of channel objects with id, name, and website")
    parser.add_argument("--region", default="韩国", help="Observation market, not audience geography")
    parser.add_argument("--output", type=Path, default=ROOT / "data" / "public", help="Snapshot directory")
    args = parser.parse_args()
    try:
        channels = json.loads(args.channels.read_text(encoding="utf-8")) if args.channels else DEFAULT_CHANNELS
        snapshot = collect(channels, args.region)
        path = write_snapshot(snapshot, args.output)
    except (OSError, ValueError, KeyError, TypeError, ElementTree.ParseError) as exc:
        sys.exit(f"Collection failed; existing snapshots were preserved. {exc}")
    print(f"{path.name}: {len(snapshot['posts'])} videos from {len(channels)} official channels.")


if __name__ == "__main__":
    main()
