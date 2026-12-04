# Combined SEO & GEO Standard (claude-seo + aaron-seo-geo)

Whenever the user asks to audit, write, refresh, or optimize SEO/GEO content, pages, or this portfolio site, **automatically combine both installed skillsets** without needing a separate reminder:

1. **Scoring & Deliverables (`claude-seo` — `seo`, `seo-audit`, `seo-geo`):**
   - Compute the weighted SEO Health Score (Technical 22%, Content Quality 23%, On-Page 20%, Schema 10%, Performance 10%, AI Search/GEO 10%, Images 5%) and GEO Readiness heuristic (Citability 25%, Structural Readability 20%, Multi-Modal 15%, Authority & Brand 20%, Technical Accessibility 20%).
   - Enforce `INP` (never `FID`), `FAQPage` retired rich-result caveat, and explicit `Verify/Falsify` action items.

2. **Rigor, Evidence & Technical Gate (`aaron-seo-geo` — `CORE-EEAT`, `CITE`, `connectors/`):**
   - Run the zero-dependency connectors in `C:\Users\phong\.gemini\config\skills\aaron-seo-geo\scripts\connectors\` (`robots.py --check-ai-bots`, `sitemap.py`, `crawl.py | linkgraph.py`, `onpage.py`, `schema_lint.py`, `psi.py`, `kg.py`, `wayback.py`).
   - Strictly separate **Measured** vs **Estimated** vs **`unknown`** — never fabricate unmeasured PSI/CrUX/GSC/backlink scores; mark missing external data as `unknown` / `NOT_SCORED` on CORE-EEAT & CITE gates.
   - Check vetoes (`CORE-EEAT-C01`, `R10`, `T04`; `CITE-T03`, `T05`, `T09`).

3. **Standard for Every New or Updated Blog Article (`blog/*.html` & `_scheduled/*.html`):**
   - Natural Vietnamese prose (`blader/humanizer`), **>= 650–800 words** in `<article>`, with concrete VND/real-world examples.
   - `<title>` <= 70 chars, `<meta name="description">` 110–158 chars, `canonical`, `og:image`, `twitter:image`, WebP `1200x630` cover (`width`/`height`), `BlogPosting` + `publisher` + `BreadcrumbList` JSON-LD.
   - Front-loaded `<aside class="tldr-box">`, `<time datetime="YYYY-MM-DD">`, Table of Contents (`.toc-box`) jumping to `H2` IDs, `<table>` comparison/checklist, `<p class="source-note">` primary-source reference, `<section class="related-posts">` (3 valid internal links), and `.author-box` bio.
   - Keep `blog/index.html`, `sitemap.xml`, `llms.txt`, and `scripts/publish_scheduled.py` in sync; never include date prefixes in public `blog/<slug>.html` URLs.
