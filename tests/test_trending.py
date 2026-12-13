import json
import re
import shutil
import subprocess
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

import requests
import yaml

from src.trending import FETCHERS, FetchError, Http, Item, load_sources, normalize
from src.trending.core import CST, USER_AGENT, clean, extract_json_after, parse_feed, parse_relative_date, to_iso
from src.trending.finance import parse_jin10

ROOT = Path(__file__).resolve().parents[1]


class FakeResponse:
    def __init__(self, body, status=200, url="https://example.com/"):
        self.content = body.encode() if isinstance(body, str) else json.dumps(body).encode()
        self.status_code = status
        self.url = url
        self.text = self.content.decode()
        self.apparent_encoding = "utf-8"

    def json(self):
        return json.loads(self.content)


class FakeHttp:
    """按 URL 前缀返回预置内容，不发真实请求。"""

    def __init__(self, routes):
        self.routes = routes

    def _match(self, url):
        for prefix, body in self.routes.items():
            if url.startswith(prefix):
                return body
        raise AssertionError(f"unexpected url {url}")

    def get(self, url, **kwargs):
        return FakeResponse(self._match(url), url=url)

    def text(self, url, **kwargs):
        return self.get(url).text

    def json(self, url, **kwargs):
        return self.get(url).json()


class SourceConfigTest(unittest.TestCase):
    def test_every_source_has_a_fetcher_and_vice_versa(self):
        ids = {s.id for s in load_sources()}
        self.assertEqual(ids, set(FETCHERS))
        self.assertGreaterEqual(len(ids), 40)

    def test_fetchers_send_plain_public_requests_only(self):
        # 不伪造 cookie / 来源页 / 签名，不处理反爬验证，UA 如实标明身份
        self.assertIn("mtxrym-trending", USER_AGENT)
        for path in (ROOT / "src" / "trending").glob("*.py"):
            text = path.read_text(encoding="utf-8")
            for banned in ('"Cookie"', '"Referer"', '"Origin"', "access_review", "X-App-Token", "Mozilla/5.0"):
                self.assertNotIn(banned, text, f"{path.name} 含有 {banned}")


class ParseHelpersTest(unittest.TestCase):
    NOW = datetime(2026, 10, 28, 12, 0, tzinfo=CST)

    def test_relative_dates(self):
        cases = {
            "刚刚": "2026-10-28T04:00:00Z",
            "5分钟前": "2026-10-28T03:55:00Z",
            "2小时前": "2026-10-28T02:00:00Z",
            "今天 09:30": "2026-10-28T01:30:00Z",
            "昨天 23:10": "2026-10-27T15:10:00Z",
            "10:15": "2026-10-28T02:15:00Z",
            "23:50": "2026-10-27T15:50:00Z",  # 晚于现在 → 昨天
            "10-02 17:06": "2026-10-02T09:06:00Z",
            "2025-12-31 08:00": "2025-12-31T00:00:00Z",
            "不是时间": "",
        }
        for text, expected in cases.items():
            self.assertEqual(parse_relative_date(text, now=self.NOW), expected, text)

    def test_to_iso(self):
        self.assertEqual(to_iso(1761624000), "2025-10-28T04:00:00Z")
        self.assertEqual(to_iso(1761624000000), "2025-10-28T04:00:00Z")
        self.assertEqual(to_iso("2026-10-28T03:00:00Z"), "2026-10-28T03:00:00Z")
        self.assertEqual(to_iso("2026-10-28 11:00:00"), "2026-10-28T03:00:00Z")  # 无时区按北京时间
        self.assertEqual(to_iso(None), "")
        self.assertEqual(to_iso(0), "")

    def test_extract_json_after_is_not_fooled_by_braces_in_strings(self):
        page = 'var allData = {"a": "x};y", "b": [1, 2]}; var other = 1;'
        self.assertEqual(extract_json_after(page, r"var\s+allData\s*=\s*"), {"a": "x};y", "b": [1, 2]})
        with self.assertRaises(FetchError):
            extract_json_after("<html></html>", r"var\s+allData\s*=\s*")

    def test_normalize_cleans_dedupes_and_caps(self):
        items = [
            Item(id="1", title="  <b>标题</b>&amp;一 ", url="https://a/1"),
            Item(id="1", title="重复", url="https://a/1"),
            Item(id="", title="没有 id 用 url", url="https://a/2"),
            Item(id="3", title="", url="https://a/3"),
            Item(id="4", title="没有链接", url=""),
        ] + [Item(id=f"x{i}", title=f"t{i}", url=f"https://b/{i}") for i in range(80)]
        result = normalize(items)
        self.assertEqual(result[0].title, "标题 &一")
        self.assertEqual(result[1].id, "https://a/2")
        self.assertEqual(len(result), 50)

    def test_parse_feed(self):
        rss = b"""<?xml version="1.0"?><rss version="2.0"><channel>
          <item><title>Hello</title><link>https://s/1</link><pubDate>Tue, 27 Oct 2026 10:00:00 GMT</pubDate></item>
        </channel></rss>"""
        [item] = parse_feed(rss, "https://s/feed")
        self.assertEqual((item.title, item.url, item.time), ("Hello", "https://s/1", "2026-10-27T10:00:00Z"))
        with self.assertRaises(FetchError):
            parse_feed(b"<html>challenge</html>", "https://s/feed")

    def test_parse_jin10(self):
        raw = 'var newest = [{"id":"1","time":"2026-10-28 11:00:00","important":1,"channel":[1],' \
              '"data":{"content":"<b>【标题】</b>正文"}},{"id":"2","time":"2026-10-28 10:00:00","channel":[5],' \
              '"data":{"content":"VIP"}},{"id":"3","time":"2026-10-28 09:00:00","data":{"content":"没有括号"}}];'
        items = parse_jin10(raw)
        self.assertEqual([i.id for i in items], ["1", "3"])
        self.assertEqual((items[0].title, items[0].hover, items[0].info), ("标题", "正文", "重要"))
        self.assertEqual(items[0].time, "2026-10-28T03:00:00Z")

    def test_clean_strips_tags_before_unescaping(self):
        self.assertEqual(clean("std::vector&lt;T&gt; optimization"), "std::vector<T> optimization")
        self.assertEqual(clean("Latency &lt;50ms and &gt;99%"), "Latency <50ms and >99%")
        self.assertEqual(clean("<b>C++</b> <code>Vec&lt;int&gt;</code>"), "C++ Vec<int>")

    def test_normalize_validates_http_urls_and_mobile_url(self):
        items = [
            Item(id="1", title="合法", url="  https://a.example/1  ", mobile_url="  https://m.example/1  "),
            Item(id="2", title="坏移动链接", url="http://a.example/2", mobile_url="javascript:alert(1)"),
            Item(id="3", title="相对移动链接", url="https://a.example/3", mobile_url="/m/3"),
            Item(id="4", title="XSS", url="javascript:alert(1)"),
            Item(id="5", title="Data", url="data:text/html,hi"),
            Item(id="6", title="相对路径", url="/relative/path"),
            Item(id="7", title="无主机", url="https://"),
        ]
        result = normalize(items)
        self.assertEqual([i.id for i in result], ["1", "2", "3"])
        self.assertEqual(result[0].url, "https://a.example/1")
        self.assertEqual(result[0].mobile_url, "https://m.example/1")
        self.assertEqual(result[1].mobile_url, "")
        self.assertNotIn("mobile_url", result[1].to_dict())
        self.assertEqual(result[2].mobile_url, "")

    def test_relative_dates_guard_invalid_hours_and_minutes(self):
        for bad in ("今天 25:00", "昨天 12:99", "25:00", "12:60", "12:00:60", "999999999999天前"):
            self.assertEqual(parse_relative_date(bad, now=self.NOW), "", bad)


class HttpTest(unittest.TestCase):
    def test_request_exception_includes_concise_detail(self):
        with Http(timeout=1, retries=0) as http:
            with mock.patch.object(http.session, "request", side_effect=requests.ConnectionError("DNS lookup failed")):
                with self.assertRaises(FetchError) as ctx:
                    http.get("https://example.com/api")
        self.assertIn("ConnectionError: DNS lookup failed", str(ctx.exception))
        self.assertIn("example.com", str(ctx.exception))

    def test_context_manager_closes_session(self):
        http = Http(timeout=1, retries=0)
        with mock.patch.object(http.session, "close") as close_mock:
            with http:
                pass
        close_mock.assert_called_once()


class FetcherParsingTest(unittest.TestCase):
    def test_zhihu(self):
        http = FakeHttp({"https://www.zhihu.com/": {"data": [{"target": {
            "title_area": {"text": "问题"}, "excerpt_area": {"text": "摘要"}, "metrics_area": {"text": "100 万热度"},
            "link": {"url": "https://www.zhihu.com/question/123"}}}]}})
        [item] = FETCHERS["zhihu"](http)
        self.assertEqual((item.id, item.title, item.info), ("123", "问题", "100 万热度"))

    def test_baidu_skips_pinned(self):
        data = {"data": {"cards": [{"content": [
            {"word": "置顶", "rawUrl": "https://b/0", "isTop": True},
            {"word": "热点", "rawUrl": "https://b/1", "hotScore": "7809000", "desc": "说明"},
        ]}]}}
        http = FakeHttp({"https://top.baidu.com/": f"<html><!--s-data:{json.dumps(data)}--></html>"})
        [item] = FETCHERS["baidu"](http)
        self.assertEqual((item.title, item.info, item.hover), ("热点", "780.9万", "说明"))

    def test_hackernews_html(self):
        page = """<table><tr class="athing" id="42"><td><span class="titleline"><a href="https://x">Show HN</a></span></td></tr>
                  <tr><td><span class="score" id="score_42">99 points</span></td></tr></table>"""
        [item] = FETCHERS["hackernews"](FakeHttp({"https://news.ycombinator.com": page}))
        self.assertEqual((item.id, item.title, item.url, item.info), ("42", "Show HN", "https://news.ycombinator.com/item?id=42", "99 points"))

    def test_github_trending_html(self):
        page = """<main><article class="Box-row"><h2><a href="/owner/repo"> owner /
                  repo </a></h2><p> A tool </p><a href="/owner/repo/stargazers"> 1,234 </a>
                  <span class="d-inline-block float-sm-right">56 stars today</span></article></main>"""
        [item] = FETCHERS["github-trending-today"](FakeHttp({"https://github.com/trending": page}))
        self.assertEqual((item.title, item.url, item.info, item.hover), ("owner/repo", "https://github.com/owner/repo", "★ 1,234 · 56 今日", " A tool "))

    def test_hupu_regex(self):
        page = '<li class="bbs-sl-web-post-body"><div><a href="/123.html" class="p-title">热帖标题</a></div></li>'
        [item] = FETCHERS["hupu"](FakeHttp({"https://bbs.hupu.com/": page}))
        self.assertEqual((item.title, item.url), ("热帖标题", "https://bbs.hupu.com/123.html"))

    def test_douban_public_endpoint(self):
        http = FakeHttp({"https://movie.douban.com/j/search_subjects": {"subjects": [
            {"id": "1", "title": "电影", "rate": "7.5", "url": "https://movie.douban.com/subject/1/", "is_new": True},
            {"id": "2", "title": "无评分", "rate": "", "url": "https://movie.douban.com/subject/2/"},
        ]}})
        items = FETCHERS["douban"](http)
        self.assertEqual([(i.title, i.info) for i in items], [("电影", "7.5分 · 新片"), ("无评分", "")])

    def test_weibo_uses_public_json_and_skips_ads(self):
        http = FakeHttp({"https://weibo.com/ajax/side/hotSearch": {"data": {"realtime": [
            {"word": "话题", "num": 1234567, "label_name": "热"},
            {"word": "广告", "is_ad": 1},
        ]}}})
        [item] = FETCHERS["weibo"](http)
        self.assertEqual((item.title, item.info), ("话题", "123.5万 热"))
        self.assertTrue(item.url.startswith("https://s.weibo.com/weibo?q=%23"))

    def test_weibo_falls_back_to_html_page(self):
        page = """<div id="pl_top_realtimehot"><table><tbody><tr><td>表头</td></tr>
                  <tr><td class="td-02"><a href="/weibo?q=x">榜单话题</a><span>99999</span></td><td class="td-03">新</td></tr>
                  </tbody></table></div>"""
        http = FakeHttp({"https://weibo.com/ajax/side/hotSearch": {"ok": -100}, "https://s.weibo.com/": page})
        [item] = FETCHERS["weibo"](http)
        self.assertEqual((item.title, item.url, item.info), ("榜单话题", "https://s.weibo.com/weibo?q=x", "99999 新"))

    def test_cls_rejection_is_reported_clearly(self):
        http = FakeHttp({"https://www.cls.cn/": {"errno": 50001, "msg": "sign error"}})
        with self.assertRaisesRegex(FetchError, "签名"):
            FETCHERS["cls-hot"](http)

    def test_wallstreetcn_uses_awtmt_host(self):
        http = FakeHttp({
            "https://api-one-wscn.awtmt.com/apiv1/content/lives": {
                "data": {"items": [{"id": 1, "title": "快讯", "uri": "https://wallstreetcn.com/livenews/1", "display_time": 1761624000}]}
            },
            "https://api-one-wscn.awtmt.com/apiv1/content/information-flow": {
                "data": {"items": [{"resource_type": "article", "resource": {
                    "id": 2, "title": "新闻", "uri": "https://wallstreetcn.com/articles/2", "display_time": 1761624000
                }}]}
            },
            "https://api-one-wscn.awtmt.com/apiv1/content/articles/hot": {
                "data": {"day_items": [{"id": 3, "title": "最热", "uri": "https://wallstreetcn.com/articles/3"}]}
            },
        })
        self.assertEqual(FETCHERS["wallstreetcn-quick"](http)[0].title, "快讯")
        self.assertEqual(FETCHERS["wallstreetcn-news"](http)[0].title, "新闻")
        self.assertEqual(FETCHERS["wallstreetcn-hot"](http)[0].title, "最热")

    def test_kr36_renqi_does_not_fallback_to_quick(self):
        http = FakeHttp({"https://36kr.com/hot-list/renqi/": "<html><body>empty</body></html>"})
        self.assertEqual(FETCHERS["36kr-renqi"](http), [])

        page = """<div class="article-item-info">
            <a class="article-item-title weight-bold" href="/p/12345">人气文章</a>
            <span class="kr-flow-bar-author">作者</span>
            <span class="kr-flow-bar-hot"><span>999</span></span>
            <a class="article-item-description">简介</a>
        </div>"""
        [item] = FETCHERS["36kr-renqi"](FakeHttp({"https://36kr.com/hot-list/renqi/": page}))
        self.assertEqual((item.title, item.url, item.info), ("人气文章", "https://36kr.com/p/12345", "作者 · 999"))

    def test_cankaoxiaoxi_uses_https(self):
        http = FakeHttp({
            "https://china.cankaoxiaoxi.com/json/channel/zhongguo/list.json": {
                "list": [{"data": {"id": "1", "title": "中国", "url": "https://china.cankaoxiaoxi.com/1.html", "publishTime": "2026-10-28 10:00:00"}}]
            },
            "https://china.cankaoxiaoxi.com/json/channel/guandian/list.json": {"list": []},
            "https://china.cankaoxiaoxi.com/json/channel/gj/list.json": {"list": []},
        })
        [item] = FETCHERS["cankaoxiaoxi"](http)
        self.assertEqual((item.id, item.title), ("1", "中国"))

    def test_fastbull_express_non_greedy_brackets_and_urljoin(self):
        page = """
        <div class="content-list news-list" data-date="1761624000000">
            <a class="title_name" data-href="/cn/fastshort/1">【美股收评】道指走高，【科技】苹果上涨</a>
        </div>
        <div class="content-list news-list" data-date="1761623000000">
            <a class="title_name" data-href="https://www.fastbull.com/cn/fastshort/2">【原油快讯】价格波动</a>
        </div>"""
        items = FETCHERS["fastbull-express"](FakeHttp({"https://www.fastbull.com/cn/express-news": page}))
        self.assertEqual(items[0].title, "美股收评")
        self.assertEqual(items[0].url, "https://www.fastbull.com/cn/fastshort/1")
        self.assertEqual(items[1].url, "https://www.fastbull.com/cn/fastshort/2")

    def test_xueqiu_hotstock_handles_none_percent(self):
        http = FakeHttp({"https://stock.xueqiu.com/": {"data": {"items": [
            {"code": "AAPL", "name": "苹果", "percent": None, "exchange": "US"},
            {"code": "00700", "name": "腾讯", "percent": 0, "exchange": "HK"},
            {"code": "SH600519", "name": "茅台", "percent": 2.5, "exchange": "SH"},
            {"code": "AD1", "name": "广告", "ad": 1},
        ]}}})
        items = FETCHERS["xueqiu-hotstock"](http)
        self.assertEqual([(i.id, i.info) for i in items], [
            ("AAPL", "US"),
            ("00700", "0% HK"),
            ("SH600519", "+2.5% SH"),
        ])

    def test_urljoin_for_relative_and_absolute_links(self):
        zaobao_html = """<div class="list-block">
            <a class="item" href="news/1"><span class="eps">相对</span><span class="pdt10">10-28 - 10:00</span></a>
            <a class="item" href="https://other.example/2"><span class="eps">绝对</span><span class="pdt10">10-28 - 09:00</span></a>
        </div>"""
        zaobao_items = FETCHERS["zaobao"](FakeHttp({"https://www.zaochenbao.com/": zaobao_html}))
        self.assertEqual([i.url for i in zaobao_items], ["https://www.zaochenbao.com/news/1", "https://other.example/2"])

        sputnik_html = '<div class="lenta__item"><a href="20261028/1.html"><span class="lenta__item-text">标题</span></a></div>'
        [sp] = FETCHERS["sputniknewscn"](FakeHttp({"https://sputniknews.cn/": sputnik_html}))
        self.assertEqual(sp.url, "https://sputniknews.cn/20261028/1.html")

        cbl_html = '<div class="bmw"><table><tr><td class="common"><a class="xst" href="https://www.chongbuluo.com/t-1.html">热帖</a></td></tr></table></div>'
        [cbl] = FETCHERS["chongbuluo-hot"](FakeHttp({"https://www.chongbuluo.com/": cbl_html}))
        self.assertEqual(cbl.url, "https://www.chongbuluo.com/t-1.html")


class AnnotateTest(unittest.TestCase):
    GEN = "2026-10-28T08:00:00Z"
    PREV = "2026-10-28T07:00:00Z"

    def result(self, status="ok", items=(), type_="hottest", sid="s"):
        return {"id": sid, "type": type_, "status": status, "items": [dict(i) for i in items], "updated_at": None}

    def test_new_items_rank_changes_and_carried_first_seen(self):
        from scripts.fetch_trending import annotate

        previous = {"generated_at": self.PREV, "sources": [{"id": "s", "items": [
            {"id": "a", "title": "A", "url": "u", "first_seen": "2026-10-28T05:00:00Z"},
            {"id": "b", "title": "B", "url": "u"},  # 旧数据没有 first_seen
        ]}]}
        results = [self.result(items=[{"id": "b"}, {"id": "c"}, {"id": "a"}])]
        annotate(results, previous, self.GEN)
        b, c, a = results[0]["items"]
        self.assertEqual(b, {"id": "b", "first_seen": self.PREV, "rank_delta": 1})
        self.assertEqual(c, {"id": "c", "first_seen": self.GEN})
        self.assertEqual(a, {"id": "a", "first_seen": "2026-10-28T05:00:00Z", "rank_delta": -2})

    def test_rank_delta_only_for_hottest(self):
        from scripts.fetch_trending import annotate

        previous = {"generated_at": self.PREV, "sources": [{"id": "s", "items": [{"id": "a"}, {"id": "b"}]}]}
        results = [self.result(type_="realtime", items=[{"id": "b"}, {"id": "a"}])]
        annotate(results, previous, self.GEN)
        self.assertNotIn("rank_delta", results[0]["items"][0])

    def test_failed_source_falls_back_to_previous_items(self):
        from scripts.fetch_trending import annotate

        previous = {"generated_at": self.PREV, "sources": [{"id": "s", "updated_at": self.PREV, "items": [
            {"id": "a", "title": "A", "url": "u", "first_seen": self.PREV, "rank_delta": 3}]}]}
        results = [self.result(status="error")]
        annotate(results, previous, self.GEN)
        self.assertEqual(results[0]["status"], "stale")
        self.assertEqual(results[0]["updated_at"], self.PREV)
        self.assertEqual(results[0]["items"], [{"id": "a", "title": "A", "url": "u", "first_seen": self.PREV}])

    def test_stale_ttl_drops_expired_or_missing_updated_at(self):
        from scripts.fetch_trending import annotate

        previous = {
            "generated_at": self.PREV,
            "sources": [
                {"id": "hot_old", "updated_at": "2026-10-26T07:59:59Z", "items": [{"id": "1"}]},     # >48h
                {"id": "hot_ok", "updated_at": "2026-10-26T08:00:00Z", "items": [{"id": "2"}]},      # ==48h
                {"id": "rt_old", "updated_at": "2026-10-27T19:59:59Z", "items": [{"id": "3"}]},      # >12h
                {"id": "rt_ok", "updated_at": "2026-10-27T20:00:00Z", "items": [{"id": "4"}]},       # ==12h
                {"id": "no_ts", "updated_at": None, "items": [{"id": "5"}]},                         # missing
            ],
        }
        results = [
            self.result(status="error", type_="hottest", sid="hot_old"),
            self.result(status="error", type_="hottest", sid="hot_ok"),
            self.result(status="error", type_="realtime", sid="rt_old"),
            self.result(status="error", type_="realtime", sid="rt_ok"),
            self.result(status="error", type_="hottest", sid="no_ts"),
        ]
        annotate(results, previous, self.GEN)
        by_id = {r["id"]: r for r in results}
        self.assertEqual((by_id["hot_old"]["status"], by_id["hot_old"]["items"]), ("error", []))
        self.assertEqual((by_id["hot_ok"]["status"], len(by_id["hot_ok"]["items"])), ("stale", 1))
        self.assertEqual((by_id["rt_old"]["status"], by_id["rt_old"]["items"]), ("error", []))
        self.assertEqual((by_id["rt_ok"]["status"], len(by_id["rt_ok"]["items"])), ("stale", 1))
        self.assertEqual((by_id["no_ts"]["status"], by_id["no_ts"]["items"]), ("error", []))

    def test_recovered_or_new_source_does_not_mark_all_items_new(self):
        from scripts.fetch_trending import annotate

        previous = {
            "generated_at": self.PREV,
            "sources": [
                {"id": "recovered", "status": "error", "items": []},
            ],
        }
        results = [
            self.result(sid="recovered", items=[{"id": "1"}, {"id": "2"}]),
            self.result(sid="brand_new", items=[{"id": "3"}]),
        ]
        annotate(results, previous, self.GEN)
        for r in results:
            for item in r["items"]:
                self.assertEqual(item["first_seen"], self.PREV)
                self.assertNotEqual(item["first_seen"], self.GEN)

    def test_without_previous_nothing_is_marked(self):
        from scripts.fetch_trending import annotate

        results = [self.result(items=[{"id": "a"}]), self.result(status="error", sid="t")]
        annotate(results, None, self.GEN)
        self.assertEqual(results[0]["items"], [{"id": "a"}])
        self.assertEqual(results[1]["status"], "error")


class FetchScriptTest(unittest.TestCase):
    def test_run_one_reports_ok_empty_and_parse_errors(self):
        from scripts.fetch_trending import run_one

        meta = load_sources()[0]
        fake = {
            "ok": lambda http: [Item(id="1", title="t", url="https://a")],
            "empty": lambda http: [],
            "broken": lambda http: {}["missing"],
        }
        results = {}
        for name, fn in fake.items():
            with mock.patch.dict(FETCHERS, {meta.id: fn}):
                results[name] = run_one(meta, timeout=1)
        self.assertEqual(results["ok"]["status"], "ok")
        self.assertEqual(results["ok"]["items"], [{"id": "1", "title": "t", "url": "https://a"}])
        self.assertEqual(results["empty"]["status"], "error")
        self.assertIn("没有解析到条目", results["empty"]["error"])
        self.assertTrue(re.match(r"解析失败：KeyError", results["broken"]["error"]))

    def test_run_one_closes_http_on_success_and_error(self):
        from scripts.fetch_trending import run_one

        meta = load_sources()[0]
        for fn in (
            lambda http: [Item(id="1", title="t", url="https://a")],
            lambda http: (_ for _ in ()).throw(FetchError("boom")),
        ):
            with mock.patch.dict(FETCHERS, {meta.id: fn}), mock.patch.object(Http, "close") as close_mock:
                run_one(meta, timeout=1)
            close_mock.assert_called_once()

    def test_load_previous_cache_busts_url(self):
        from scripts.fetch_trending import load_previous

        resp = mock.MagicMock(ok=True)
        resp.json.return_value = {"generated_at": "2026-10-28T07:00:00Z", "sources": []}
        with mock.patch("scripts.fetch_trending.requests.get", return_value=resp) as get_mock:
            data = load_previous("https://mtxrym.github.io/trending/data/all.json")
        self.assertEqual(data, {"generated_at": "2026-10-28T07:00:00Z", "sources": []})
        _, kwargs = get_mock.call_args
        self.assertEqual(kwargs["headers"], {"Cache-Control": "no-cache"})
        self.assertIsInstance(kwargs["params"]["t"], int)


class DeployWorkflowTest(unittest.TestCase):
    def test_deploy_pages_workflow_safety(self):
        workflow = yaml.safe_load((ROOT / ".github" / "workflows" / "deploy-pages.yml").read_text(encoding="utf-8"))
        self.assertIs(workflow["concurrency"]["cancel-in-progress"], False)
        self.assertIn("build", workflow["jobs"])
        self.assertIn("deploy", workflow["jobs"])
        self.assertEqual(workflow["jobs"]["deploy"]["needs"], "build")

        build_steps = workflow["jobs"]["build"]["steps"]
        upload = next(s for s in build_steps if str(s.get("uses", "")).startswith("actions/upload-pages-artifact"))
        self.assertEqual(upload["with"]["path"], "_site")
        step_runs = "\n".join(str(s.get("run", "")) for s in build_steps)
        self.assertIn("https://mtxrym.github.io/trending/data", step_runs)
        self.assertIn("all.json", step_runs)
        self.assertIn("index.json", step_runs)
        for forbidden in ("android", "llm_cache.json", "archive.json"):
            self.assertNotIn(forbidden, step_runs)


class TrendingJsTest(unittest.TestCase):
    @unittest.skipIf(shutil.which("node") is None, "node not installed")
    def test_trending_js_safe_url_import_and_unknown_favorites(self):
        script = r"""
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

class FakeNode {
  constructor(tag) {
    this.tagName = tag;
    this.className = '';
    this.textContent = '';
    this.children = [];
    this.attrs = {};
    this.listeners = {};
    this.style = { setProperty() {} };
    this.classList = {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      toggle(c, f) { if (f) this._set.add(c); else this._set.delete(c); }
    };
    this.dataset = {};
    this.hidden = false;
    this.disabled = false;
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  querySelector() { return new FakeNode('div'); }
  remove() {}
  click() {}
}

const byId = {};
for (const id of ['toast', 'grid', 'src-count', 'saved', 'item-count', 'meta', 'fav-count', 'notice', 'theme', 'query', 'to-top', 'export', 'import', 'import-file', 'tabs', 'unavailable']) {
  byId[id] = new FakeNode('div');
}

const storage = new Map();
const sandbox = {
  URL,
  Intl,
  Date,
  Math,
  Set,
  Map,
  JSON,
  Error,
  Array,
  Object,
  String,
  Number,
  Boolean,
  Promise,
  setTimeout: () => 1,
  clearTimeout: () => {},
  setInterval: () => 1,
  matchMedia: () => ({ matches: false }),
  fetch: () => new Promise(() => {}),
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v))
  },
  document: {
    body: { dataset: { page: 'favorites' }, append() {} },
    documentElement: { dataset: {} },
    visibilityState: 'visible',
    getElementById: (id) => byId[id] || (byId[id] = new FakeNode('div')),
    createElement: (tag) => new FakeNode(tag),
    createElementNS: (_ns, tag) => new FakeNode(tag),
    createDocumentFragment: () => new FakeNode('#frag'),
    addEventListener() {}
  },
  window: {
    scrollY: 0,
    scrollTo() {},
    addEventListener() {}
  }
};

const code = fs.readFileSync('trending/trending.js', 'utf8');
vm.runInNewContext(code + '\nthis.__exports = { safeUrl, sanitizeBookmark, importFavorites, moveFavorite, renderAll, state, getPrefs: () => prefs, setPrefs: (p) => { prefs = p; }, getBookmarks: () => bookmarks, setBookmarks: (b) => { bookmarks = b; }, MAX_BOOKMARKS };', sandbox);
const api = sandbox.__exports;

// 1. safeUrl trims whitespace and validates http(s)
assert.strictEqual(api.safeUrl('  https://example.com/a  '), 'https://example.com/a');
assert.strictEqual(api.safeUrl('http://example.com/b'), 'http://example.com/b');
assert.strictEqual(api.safeUrl('javascript:alert(1)'), '');
assert.strictEqual(api.safeUrl('  javascript:alert(1)'), '');
assert.strictEqual(api.safeUrl('https://'), '');
assert.strictEqual(api.safeUrl(null), '');

// 2. importFavorites: dedupe in-file, sanitize fields, trim URLs, accurate count under MAX_BOOKMARKS cap
(async () => {
  api.setPrefs({ tab: '', theme: '', favorites: ['zhihu'] });
  const existing = [];
  for (let i = 0; i < api.MAX_BOOKMARKS - 2; i += 1) {
    existing.push({ key: 'k|' + i, source: 's', label: 'S', color: 'blue', title: 'T' + i, url: 'https://e.com/' + i, info: '', saved_at: '' });
  }
  api.setBookmarks(existing);
  const payload = {
    type: 'mtxrym-trending-favorites',
    favorites: ['zhihu', 'baidu', '  baidu  ', '', '   ', 42, 'v2ex'],
    bookmarks: [
      { key: 'a|1', source: 'a', label: 123, color: 'bad', title: '  标题1  ', url: '  https://a.com/1  ', info: { x: 1 }, extra: 'drop', saved_at: '2026-10-28T08:00:00Z' },
      { key: 'a|1', source: 'a', label: 'dup', color: 'red', title: '重复', url: 'https://a.com/1' },
      { key: '   ', title: '空白key', url: 'https://a.com/bad' },
      { key: 'a|badurl', title: '坏链', url: 'javascript:alert(1)' },
      { key: 'a|2', source: 'a', label: 'A', color: 'red', title: '标题2', url: 'https://a.com/2', saved_at: '2026-10-28T08:00:00.500Z' },
      { key: 'a|3', source: 'a', label: 'A', color: 'red', title: '超上限被截断', url: 'https://a.com/3' }
    ]
  };
  await api.importFavorites({ text: async () => JSON.stringify(payload) });
  assert.deepStrictEqual(api.getPrefs().favorites, ['zhihu', 'baidu', 'v2ex']);
  assert.strictEqual(api.getBookmarks().length, api.MAX_BOOKMARKS);
  const imported1 = api.getBookmarks().find((b) => b.key === 'a|1');
  assert.strictEqual(imported1.label, '123');
  assert.strictEqual(imported1.color, 'gray');
  assert.strictEqual(imported1.title, '标题1');
  assert.strictEqual(imported1.url, 'https://a.com/1');
  assert.strictEqual(imported1.info, '');
  assert.strictEqual('extra' in imported1, false);
  assert.strictEqual(byId['toast'].textContent, '导入了 2 个源、2 条条目');

  // Searching bookmarks with sanitized non-string label does not throw
  api.state.query = '123';
  api.renderAll();
  api.state.query = '';

  // 3. Unknown/retired source IDs in prefs.favorites: accurate counts, single-click moveFavorite, clean empty message
  api.setBookmarks([]);
  api.state.data = {
    generated_at: '2026-10-28T08:00:00Z',
    previous_generated_at: '2026-10-28T07:00:00Z',
    sources: [
      { id: 'zhihu', name: '知乎', status: 'ok', items: [{ id: '1', title: 'T', url: 'https://zhihu.com/1' }] },
      { id: 'baidu', name: '百度', status: 'ok', items: [{ id: '2', title: 'T2', url: 'https://baidu.com/2' }] }
    ]
  };
  api.setPrefs({ tab: '', theme: '', favorites: ['zhihu', 'retired-1', 'retired-2', 'baidu'] });
  api.renderAll();
  assert.strictEqual(byId['src-count'].textContent, '（2）');
  assert.strictEqual(byId['fav-count'].textContent, '2');

  // One down click moves zhihu past baidu immediately (skipping invisible retired IDs)
  api.moveFavorite('zhihu', 1);
  const visibleOrder = api.getPrefs().favorites.filter((id) => id === 'zhihu' || id === 'baidu');
  assert.deepStrictEqual(visibleOrder, ['baidu', 'zhihu']);

  // Only retired sources favorited -> accurate empty count and helpful hint
  api.setPrefs({ tab: '', theme: '', favorites: ['retired-1'] });
  api.renderAll();
  assert.strictEqual(byId['src-count'].textContent, '');
  assert.strictEqual(byId['fav-count'].textContent, '');
  assert.ok(byId['grid'].children[0].textContent.includes('已下线'));
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
"""
        proc = subprocess.run(
            ["node", "-e", script],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stderr or proc.stdout)


if __name__ == "__main__":
    unittest.main()
