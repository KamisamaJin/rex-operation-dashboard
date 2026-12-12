import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError
from xml.etree import ElementTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import collect_public
import collect_search
import collect_social
import public_http
import refresh


CHANNELS = [
    {"id": "UC" + "A" * 22, "name": "A", "website": "https://example.com"},
    {"id": "UC" + "B" * 22, "name": "B", "website": "https://example.com"},
]


def feed(channel):
    return ElementTree.fromstring(f"""
      <feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
        <author><uri>https://www.youtube.com/channel/{channel['id']}</uri></author>
        <entry><yt:videoId>abcdefghijk</yt:videoId><yt:channelId>{channel['id']}</yt:channelId>
          <title>Example</title><published>2025-01-01T00:00:00+00:00</published>
        </entry>
      </feed>
    """)


def channel_response(channel_id):
    if channel_id == CHANNELS[1]["id"]:
        raise HTTPError("https://www.youtube.com/", 503, "Unavailable", {}, None)
    return feed(CHANNELS[0]), "https://www.youtube.com/feeds/videos.xml"


class PublicRetries(unittest.TestCase):
    def test_retries_transient_error_but_not_forbidden(self):
        response = MagicMock()
        response.__enter__.return_value.read.return_value = b"verified"
        unavailable = HTTPError("https://example.com/", 503, "Unavailable", {}, None)
        forbidden = HTTPError("https://example.com/", 403, "Forbidden", {}, None)
        with patch.object(public_http, "urlopen", side_effect=[unavailable, response]) as opened, \
             patch.object(public_http.time, "sleep") as sleep:
            self.assertEqual(public_http.read_public("https://example.com/"), b"verified")
            self.assertEqual(opened.call_count, 2)
            self.assertEqual(sleep.call_count, 1)
        with patch.object(public_http, "urlopen", side_effect=forbidden) as opened, \
             patch.object(public_http.time, "sleep") as sleep:
            with self.assertRaises(HTTPError):
                public_http.read_public("https://example.com/")
            self.assertEqual(opened.call_count, 1)
            sleep.assert_not_called()

    def test_respects_long_retry_after_without_looping(self):
        limited = HTTPError("https://example.com/", 429, "Busy", {"Retry-After": "60"}, None)
        with patch.object(public_http, "urlopen", side_effect=limited) as opened, \
             patch.object(public_http.time, "sleep") as sleep:
            with self.assertRaises(HTTPError):
                public_http.read_public("https://example.com/")
            self.assertEqual(opened.call_count, 1)
            sleep.assert_not_called()

    def test_exhausts_a_bounded_number_of_attempts(self):
        with patch.object(public_http, "urlopen", side_effect=TimeoutError("timed out")) as opened, \
             patch.object(public_http.time, "sleep") as sleep:
            with self.assertRaises(TimeoutError):
                public_http.read_public("https://example.com/")
            self.assertEqual(opened.call_count, 3)
            self.assertEqual(sleep.call_count, 2)


class YouTubeCollection(unittest.TestCase):
    def test_one_bad_channel_keeps_other_channel_and_original_strict_call(self):
        checks = []
        with patch.object(collect_public, "request_feed", side_effect=channel_response):
            snapshot = collect_public.collect(CHANNELS, "韩国", checks=checks)
        self.assertEqual([a["name"] for a in snapshot["accounts"]], ["A"])
        self.assertEqual([p["account"] for p in snapshot["posts"]], ["A"])
        self.assertEqual([c["ok"] for c in checks], [True, False])
        self.assertIn("503", checks[1]["reason"])
        with patch.object(collect_public, "request_feed", side_effect=channel_response):
            with self.assertRaises(HTTPError):
                collect_public.collect(CHANNELS, "韩国")

    def test_partial_refresh_preserves_failed_channel_freshness(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            archive = root / "data" / "public"
            archive.mkdir(parents=True)
            previous_at = "2025-01-01T00:00:00.000Z"
            (archive / "youtube-20250101.json").write_text(json.dumps({
                "observed_at": previous_at, "accounts": [CHANNELS[1]]
            }))
            with patch.object(refresh, "ROOT", root), \
                 patch.object(refresh, "DEFAULT_CHANNELS", CHANNELS), \
                 patch.object(collect_public, "request_feed", side_effect=channel_response):
                self.assertEqual(refresh.main(), 1)
            status = json.loads((root / "data" / "collection-status.json").read_text())
            saved = [p for p in archive.glob("youtube-*.json") if p.name != "youtube-20250101.json"]
            self.assertEqual(len(saved), 1)
            snapshot = json.loads(saved[0].read_text())
            self.assertEqual([a["name"] for a in snapshot["accounts"]], ["A"])
            self.assertEqual(status["checks"][0]["last_success"], snapshot["observed_at"])
            self.assertEqual(status["checks"][1]["last_success"], previous_at)
            self.assertIn("1 / 2", status["error"])

    def test_all_failed_channels_do_not_create_an_empty_snapshot(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "data" / "public").mkdir(parents=True)
            with patch.object(refresh, "ROOT", root), \
                 patch.object(refresh, "DEFAULT_CHANNELS", CHANNELS), \
                 patch.object(collect_public, "request_feed", side_effect=TimeoutError("timed out")):
                self.assertEqual(refresh.main(), 1)
            status = json.loads((root / "data" / "collection-status.json").read_text())
            self.assertEqual(len(status["checks"]), 2)
            self.assertTrue(all(not c["ok"] for c in status["checks"]))
            self.assertEqual(list((root / "data" / "public").glob("youtube-*.json")), [])


class BrunchCollection(unittest.TestCase):
    def test_unavailable_topic_and_article_yield_labeled_partial_sample(self):
        def topic_results(topic):
            if topic == "안경":
                raise TimeoutError("timed out")
            if topic not in ("가방", "주얼리"):
                return []
            return [
                dict(url=topic + str(n), title="example", published_at=f"2025-01-0{n}T00:00:00+09:00")
                for n in (1, 2)
            ]

        def article_result(article):
            if article["url"] == "가방2":
                raise TimeoutError("timed out")
            return dict(**article, tags=[article["topics"][0], "tag"])

        with patch.object(collect_search, "brunch_topic", side_effect=topic_results), \
             patch.object(collect_search, "brunch_article", side_effect=article_result):
            record = collect_search.brunch()
        self.assertEqual(len(record["articles"]), 3)
        self.assertEqual(record["attempted"], 4)
        self.assertEqual(record["article_failures"], 1)
        self.assertEqual(record["topic_failures"][0]["topic"], "안경")
        self.assertEqual(record["entries"][0]["count"], 3)

        with tempfile.TemporaryDirectory() as directory:
            with patch.object(collect_search, "DATA", Path(directory)), \
                 patch.object(collect_search, "naver", return_value={"period": "2025-01-01", "entries": []}), \
                 patch.object(collect_search, "daum", return_value={"period": "2025-01-01", "entries": []}), \
                 patch.object(collect_search, "wconcept", return_value={"period": "2025-01-01", "entries": []}), \
                 patch.object(collect_search, "zigzag", return_value={"period": "2025-01-01", "entries": []}), \
                 patch.object(collect_search, "brunch", return_value=record):
                self.assertEqual(collect_search.main(), 1)
            checks = json.loads((Path(directory) / "search-status.json").read_text())
            self.assertTrue(checks["brunch"]["partial"])
            self.assertFalse(checks["brunch"]["ok"])
            self.assertEqual(len(list((Path(directory) / "search").glob("brunch-*.json"))), 1)


class TikTokMentions(unittest.TestCase):
    def test_unverifiable_match_is_not_counted_as_zero_and_reports_reason(self):
        item = {"desc": "제이에스티나", "aweme_id": "123", "create_time": 1700000000, "author": {}}
        diagnostics = {}
        with self.assertRaisesRegex(collect_social.UnverifiedMention, "缺少有效作者 1"):
            collect_social.tiktok_posts([item], "J.ESTINA", mention="제이에스티나", diagnostics=diagnostics)
        self.assertEqual(diagnostics["matched"], 1)
        self.assertEqual(diagnostics["rejected"], {"缺少有效作者": 1})
        self.assertEqual(collect_social.tiktok_posts(
            [{**item, "desc": "unrelated"}], "J.ESTINA", mention="제이에스티나"), [])

    def test_verified_matches_survive_other_bad_rows(self):
        item = {"desc": "제이에스티나", "aweme_id": "123", "create_time": 1700000000, "author": {}}
        valid = {**item, "aweme_id": "456", "author": {"unique_id": "creator"}}
        diagnostics = {}
        posts = collect_social.tiktok_posts([item, valid], "J.ESTINA", mention="제이에스티나", diagnostics=diagnostics)
        self.assertEqual([p["url"] for p in posts], ["https://www.tiktok.com/@creator/video/456"])
        self.assertEqual(diagnostics["matched"], 2)
        self.assertEqual(diagnostics["rejected"], {"缺少有效作者": 1})

    def test_exhausted_credits_are_reported_unless_free_mode_is_selected(self):
        brand = {"name": "A", "instagram": "a", "facebook_page": "123"}
        for free_mode, expected in ((False, 1), (True, 0)):
            with self.subTest(free=free_mode), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                with patch.object(collect_social, "BRANDS", [brand]), \
                     patch.object(collect_social, "STATUS", root / "status.json"), \
                     patch.object(collect_social, "ARCHIVE", root / "public"), \
                     patch.object(collect_social, "FREE_ONLY", free_mode), \
                     patch.object(collect_social, "CHECK_PUBLIC", False), \
                     patch.object(collect_social, "instagram_embed", return_value=[]), \
                     patch.object(collect_social, "meta", side_effect=collect_social.PaidUnavailable("额度不可用")):
                    self.assertEqual(collect_social.run(), expected)
                status = json.loads((root / "status.json").read_text())
                self.assertEqual(status["checks"][1]["state"], "paused")

    def test_unverified_mentions_preserve_previous_success_and_raise_health_alert(self):
        brand = {"name": "A", "instagram": "a", "facebook_page": "123", "website": "https://example.com", "track_mentions": True}
        previous_at = "2025-01-01T00:00:00Z"
        item = {"desc": "제이에스티나", "aweme_id": "123", "create_time": 1700000000, "author": {}}

        def unverifiable(_brand, diagnostics):
            return collect_social.tiktok_posts([item], "A", mention="제이에스티나", diagnostics=diagnostics), 1

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "status.json").write_text(json.dumps({"checks": [{
                "brand": "A", "platform": "TikTok", "state": "ok", "last_success": previous_at,
            }]}))
            with patch.object(collect_social, "BRANDS", [brand]), \
                 patch.object(collect_social, "STATUS", root / "status.json"), \
                 patch.object(collect_social, "ARCHIVE", root / "public"), \
                 patch.object(collect_social, "FREE_ONLY", False), \
                 patch.object(collect_social, "CHECK_PUBLIC", False), \
                 patch.object(collect_social, "instagram_embed", return_value=[]), \
                 patch.object(collect_social, "discover_tiktok", return_value=(None, None, 0, 0)), \
                 patch.object(collect_social, "mentions", side_effect=unverifiable), \
                 patch.object(collect_social, "meta", return_value=([], [], "sample")):
                self.assertEqual(collect_social.run(), 1)
            status = json.loads((root / "status.json").read_text())
            mention = next(c for c in status["checks"] if c["platform"] == "TikTok")
            self.assertEqual(mention["state"], "unverified")
            self.assertEqual(mention["last_success"], previous_at)
            self.assertEqual(mention["diagnostics"]["rejected"], {"缺少有效作者": 1})
            self.assertEqual(list((root / "public").glob("tt-*.json")), [])


if __name__ == "__main__":
    unittest.main()
