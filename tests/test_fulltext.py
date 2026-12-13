import http.client
import io
import unittest
from unittest import mock

from src.fulltext import abstract_from_abs_page, fetch_paper_text, html_to_text, truncate_paper

PAGE = """<html><head><style>.x{}</style><script>var a=1;</script></head><body>
<nav class="ltx_page_navbar">菜单</nav>
<article class="ltx_document ltx_authors_1line">
  <h1 class="ltx_title">CodeFoo: A Title</h1>
  <div class="ltx_authors"><span class="ltx_personname">Alice</span></div>
  <div class="ltx_abstract"><h6>Abstract</h6><p>We study coding agents.</p></div>
  <nav class="ltx_TOC"><ol class="ltx_toclist"><li>TOC-ENTRY</li></ol></nav>
  <section class="ltx_section"><h2>1 Introduction</h2>
    <p>Agents score <math alttext="42\\%"><mi>42</mi><mo>%</mo></math> on SWE-bench.<br>Next line.</p>
    <figure><img src="x.png"><figcaption>Figure 1: Overview.</figcaption></figure>
  </section>
  <section class="ltx_bibliography"><h2>References</h2><ul><li>Smith et al. 2020</li></ul></section>
</article></body></html>"""


class FullTextTest(unittest.TestCase):
    def test_html_to_text_keeps_body_and_drops_noise(self):
        text = html_to_text(PAGE)
        self.assertIn("## CodeFoo: A Title", text)
        self.assertIn("We study coding agents.", text)
        self.assertIn("$42\\%$", text)  # 公式保留 LaTeX 源码
        self.assertIn("Figure 1: Overview.", text)
        for noise in ("菜单", "Alice", "TOC-ENTRY", "Smith et al.", "var a", ".x{}"):
            self.assertNotIn(noise, text)

    def test_truncate_keeps_conclusion(self):
        for heading in ("## 6 Conclusion", "## 6. Conclusion", "## VI. Conclusion", "## IV. Discussion"):
            text = "## Abstract\n" + "a" * 5000 + f"\n{heading}\nWe conclude X works.\n"
            out = truncate_paper(text, 2000)
            self.assertLessEqual(len(out), 2100)
            self.assertIn("We conclude X works.", out)
            self.assertIn("中间省略", out)
        self.assertEqual(truncate_paper("short", 2000), "short")

    def test_abstract_from_abs_page(self):
        page = '<blockquote class="abstract mathjax"><span class="descriptor">Abstract:</span>COBOL &amp; LLMs\n  remain.</blockquote>'
        self.assertEqual(abstract_from_abs_page(page), "COBOL & LLMs remain.")
        self.assertEqual(abstract_from_abs_page("<html></html>"), "")

    def test_fetch_paper_text_falls_back_to_abs_on_incomplete_read(self):
        abs_html = b'<blockquote class="abstract">Abstract: Fallback abstract text.</blockquote>'

        class FakeResp(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=30):
            if "/html/" in req.full_url:
                raise http.client.IncompleteRead(b"partial")
            return FakeResp(abs_html)

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            paper = fetch_paper_text("2609.00001", max_chars=2000, retries=0)
        self.assertIsNotNone(paper)
        self.assertEqual(paper.source, "abstract")
        self.assertEqual(paper.text, "Fallback abstract text.")


if __name__ == "__main__":
    unittest.main()
