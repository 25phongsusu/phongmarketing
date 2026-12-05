import json
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

HOST = "phongpham-marketing.online"
INDEXNOW_KEY = "4130a629002c457b87e06bc5ab506037"
KEY_LOCATION = f"https://{HOST}/{INDEXNOW_KEY}.txt"
ENDPOINT = "https://api.indexnow.org/indexnow"


def load_sitemap_urls(sitemap_path: Path) -> list[str]:
    tree = ET.parse(sitemap_path)
    root = tree.getroot()
    ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
    urls = []
    for url_el in root.findall(f"{ns}url"):
        loc = url_el.find(f"{ns}loc")
        if loc is not None and loc.text:
            urls.append(loc.text.strip())
    return urls


def submit_indexnow(urls: list[str]) -> int:
    payload = {
        "host": HOST,
        "key": INDEXNOW_KEY,
        "keyLocation": KEY_LOCATION,
        "urlList": urls,
    }
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        ENDPOINT,
        data=data,
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            body = resp.read().decode("utf-8", errors="ignore")
            print(f"IndexNow HTTP {resp.status} | Submitted {len(urls)} URLs | {body}")
            return resp.status
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="ignore")
        print(f"IndexNow HTTP Error {e.code}: {err_body}", file=sys.stderr)
        return e.code


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent
    sitemap_path = repo_root / "sitemap.xml"
    urls = sys.argv[1:] if len(sys.argv) > 1 else load_sitemap_urls(sitemap_path)
    if not urls:
        print("No URLs found to submit.")
        return 1
    status = submit_indexnow(urls)
    return 0 if status in (200, 202) else 1


if __name__ == "__main__":
    raise SystemExit(main())
