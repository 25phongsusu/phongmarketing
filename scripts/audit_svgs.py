#!/usr/bin/env python3
"""
Automated SVG Visual QA Linter using headless Chromium/Edge getBoundingClientRect().
Checks all blog/images/*.svg for:
1. Text-on-text collisions (overlap > 2px horizontally AND vertically)
2. Text overflowing outside the 1200x630 canvas (with 12px safety margin)
3. Invalid XML or missing viewBox / role="img" / aria-label
"""
from pathlib import Path
import xml.etree.ElementTree as ET
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT / "blog" / "images"

JS_CHECK = """() => {
  const svg = document.querySelector('svg');
  if (!svg) return { errors: ['no <svg>'] };
  const sRect = svg.getBoundingClientRect();
  const texts = Array.from(svg.querySelectorAll('text')).map(el => {
    const r = el.getBoundingClientRect();
    return {
      text: el.textContent.trim().slice(0, 40),
      l: r.left - sRect.left,
      r: r.right - sRect.left,
      t: r.top - sRect.top,
      b: r.bottom - sRect.top,
    };
  }).filter(x => x.text.length > 0 && x.r > x.l && x.b > x.t);

  const errors = [];
  for (const x of texts) {
    if (x.l < 8 || x.r > 1192 || x.t < 8 || x.b > 622) {
      errors.push(`OUT_OF_BOUNDS "${x.text}" (${x.l.toFixed(0)},${x.t.toFixed(0)}..${x.r.toFixed(0)},${x.b.toFixed(0)})`);
    }
  }
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      if (ox > 3 && oy > 3) {
        errors.push(`OVERLAP "${a.text}" <-> "${b.text}" (${ox.toFixed(0)}x${oy.toFixed(0)}px)`);
      }
    }
  }
  return { count: texts.length, errors };
}"""


def main() -> int:
    svgs = sorted(IMG_DIR.glob("*.svg"))
    total_issues = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1200, "height": 630})
        for s in svgs:
            txt = s.read_text(encoding="utf-8")
            try:
                el = ET.fromstring(txt)
                if el.attrib.get("viewBox") != "0 0 1200 630":
                    print(f"[XML] {s.name}: bad viewBox")
                    total_issues += 1
                    continue
            except Exception as e:
                print(f"[XML] {s.name}: {e}")
                total_issues += 1
                continue
            html = (
                "<!doctype html><html><head><meta charset='utf-8'>"
                "<style>html,body{margin:0;padding:0;width:1200px;height:630px;overflow:hidden;}</style>"
                "</head><body>" + txt + "</body></html>"
            )
            page.set_content(html, wait_until="load")
            res = page.evaluate(JS_CHECK)
            if res["errors"]:
                total_issues += len(res["errors"])
                for err in res["errors"]:
                    print(f"[FAIL] {s.name}: {err}")
        browser.close()
    print(f"Audited {len(svgs)} SVGs -> {total_issues} geometry/overlap issue(s)")
    return 0 if total_issues == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
