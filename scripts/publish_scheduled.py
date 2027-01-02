"""Auto-publish scheduled blog posts from _scheduled/ into blog/ when due."""

from datetime import datetime, timezone, timedelta
from pathlib import Path
import html
import re
import shutil

ROOT = Path(__file__).resolve().parent.parent
SCHEDULED_DIR = ROOT / "_scheduled"
BLOG_DIR = ROOT / "blog"
BLOG_INDEX = BLOG_DIR / "index.html"
SITEMAP = ROOT / "sitemap.xml"
LLMS_TXT = ROOT / "llms.txt"
BASE_URL = "https://phongpham-marketing.online"

VN_TZ = timezone(timedelta(hours=7))


def extract_meta(text: str, name: str, default: str = "") -> str:
    pattern = rf'<meta\s+name=["\']{re.escape(name)}["\']\s+content=["\']([^"\']*)["\']'
    match = re.search(pattern, text, re.IGNORECASE)
    return match.group(1).strip() if match else default


def strip_scheduled_meta(text: str) -> str:
    """Remove internal scheduling meta tags before publishing to blog/."""
    return re.sub(
        r'\r?\n?[ \t]*<meta\s+name=["\'](?:publish-date|blog-title|blog-pillar|blog-pillar-label|blog-audience|blog-excerpt)["\'][^>]*>',
        "",
        text,
        flags=re.IGNORECASE,
    )


def build_card(slug: str, title: str, pillar: str, pillar_label: str, audience: str, excerpt: str, pub_date: str) -> str:
    svg_name = slug.replace(".html", ".svg")
    webp_name = slug.replace(".html", ".webp")
    if (BLOG_DIR / "images" / svg_name).exists():
        img_name = svg_name
    elif (BLOG_DIR / "images" / webp_name).exists():
        img_name = webp_name
    else:
        img_name = svg_name
    return (
        f'      <article class="blog-card" data-pillar="{html.escape(pillar)}">\n'
        f'        <div>\n'
        f'          <a class="card-thumb" href="{slug}">\n'
        f'            <img src="images/{img_name}" width="1200" height="630" alt="{html.escape(title)}" loading="lazy">\n'
        f'          </a>\n'
        f'          <div class="card-meta">\n'
        f'            <span class="pillar-tag">{pillar_label}</span>\n'
        f'            <span class="audience-tag">{html.escape(audience)}</span>\n'
        f'          </div>\n'
        f'          <h2><a href="{slug}">{html.escape(title)}</a></h2>\n'
        f'          <p>{html.escape(excerpt)}</p>\n'
        f'        </div>\n'
        f'        <div class="card-footer">\n'
        f'          <span>{html.escape(pub_date)}</span>\n'
        f'          <a class="read-more" href="{slug}">Đọc bài &rarr;</a>\n'
        f'        </div>\n'
        f'      </article>'
    )


def publish_due_posts(today_str: str) -> list[str]:
    if not SCHEDULED_DIR.exists():
        return []

    published = []
    for src in sorted(SCHEDULED_DIR.glob("*.html")):
        match = re.match(r"^(\d{4}-\d{2}-\d{2})_(.+\.html)$", src.name)
        if not match:
            continue

        file_date, slug = match.group(1), match.group(2)
        raw = src.read_text(encoding="utf-8")
        pub_date = extract_meta(raw, "publish-date", file_date)
        if pub_date > today_str:
            continue

        title = extract_meta(raw, "blog-title", slug.replace(".html", "").replace("-", " "))
        pillar = extract_meta(raw, "blog-pillar", "nen-tang")
        pillar_label = extract_meta(raw, "blog-pillar-label", "Marketing")
        audience = extract_meta(raw, "blog-audience", "Marketing")
        excerpt = extract_meta(raw, "blog-excerpt", "")

        dest = BLOG_DIR / slug
        cleaned_html = strip_scheduled_meta(raw)
        dest.write_text(cleaned_html, encoding="utf-8")
        src.unlink()

        # Update blog/index.html
        if BLOG_INDEX.exists():
            idx_html = BLOG_INDEX.read_text(encoding="utf-8")
            marker = "<!-- BLOG_CARDS_START -->"
            if slug not in idx_html and marker in idx_html:
                card = build_card(slug, title, pillar, pillar_label, audience, excerpt, pub_date)
                idx_html = idx_html.replace(marker, f"{marker}\n{card}", 1)
                BLOG_INDEX.write_text(idx_html, encoding="utf-8")

        # Update sitemap.xml
        url = f"{BASE_URL}/blog/{slug}"
        if SITEMAP.exists():
            sm = SITEMAP.read_text(encoding="utf-8")
            if url not in sm and "</urlset>" in sm:
                entry = (
                    f"  <url>\n"
                    f"    <loc>{url}</loc>\n"
                    f"    <lastmod>{pub_date}</lastmod>\n"
                    f"    <changefreq>monthly</changefreq>\n"
                    f"    <priority>0.7</priority>\n"
                    f"  </url>\n"
                )
                sm = sm.replace("</urlset>", f"{entry}</urlset>", 1)
                SITEMAP.write_text(sm, encoding="utf-8")

        # Update llms.txt
        if LLMS_TXT.exists():
            llms = LLMS_TXT.read_text(encoding="utf-8")
            if url not in llms:
                line = f"- [{title}]({url})\n"
                if "## Blog & Chia sẻ kiến thức (Kênh chính)" in llms:
                    llms = llms.replace(
                        "## Blog & Chia sẻ kiến thức (Kênh chính)\n",
                        f"## Blog & Chia sẻ kiến thức (Kênh chính)\n{line}",
                        1,
                    )
                else:
                    llms = llms.rstrip() + f"\n\n## Blog & Chia sẻ kiến thức (Kênh chính)\n{line}"
                LLMS_TXT.write_text(llms, encoding="utf-8")

        published.append(slug)

    return published


if __name__ == "__main__":
    today = datetime.now(VN_TZ).strftime("%Y-%m-%d")
    results = publish_due_posts(today)
    print(f"[{today}] Published {len(results)} post(s):", results)
