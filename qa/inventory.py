from base64 import b64decode
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys


class Markup(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.sections = []
        self.anchors = []
        self.links = []
        self.forms = []
        self.interactions = set()
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            self.anchors.append(attrs["id"])
        if tag == "section":
            self.sections.append(attrs)
        if tag == "a" and "href" in attrs:
            self.links.append(attrs["href"])
        if tag in {"form", "input", "textarea", "select", "button"}:
            self.forms.append({"element": tag, **attrs})
        self.interactions.update(key for key in attrs if key.startswith("data-"))


site = Path(__file__).resolve().parents[1] / "public" / "index.html"
source = site.read_bytes()
if len(sys.argv) > 1:
    reference = Path(sys.argv[1]).read_bytes()
    old = rb"  if (location.hash) { const t = $(location.hash.replace(/[^#\w-]/g, '')); t && t.classList.contains('role') && t.classList.add('open'); }"
    new = rb"  const roleAnchor = location.hash.replace(/[^#\w-]/g, '');"
    new += (b"\r\n" if b"\r\n" in reference else b"\n")
    new += b"  if (roleAnchor.length > 1) { const t = $(roleAnchor); t && t.classList.contains('role') && t.classList.add('open'); }"
    old_router = b"  addEventListener('hashchange', () => { if (location.hash.startsWith('#!/')) location.reload(); });"
    new_router = b"  addEventListener('hashchange', () => { if (location.hash.startsWith('#!/') || (!location.hash && cur !== '/')) location.reload(); });"
    assert reference.count(old) == reference.count(old_router) == 1
    assert source == reference.replace(old, new).replace(old_router, new_router), "Unexpected reference differences"

html = source.decode("utf-8")
pages, images = (
    json.loads(re.search(r'<script[^>]+id="' + name + r'"[^>]*>(.*?)</script>', html, re.S)[1])
    for name in ("pages", "imgs")
)
keyframes = re.findall(r"@keyframes\s+([\w-]+)", html)
assert (len(pages), len(images), len(set(keyframes))) == (27, 52, 19)
asset_hashes = {}
for name, uri in images.items():
    prefix, encoded = uri.split(",", 1)
    assert prefix.startswith("data:image/") and prefix.endswith(";base64"), name
    asset_hashes[name] = sha256(b64decode(encoded, validate=True)).hexdigest()

shell = re.sub(r"<script\b[^>]*>.*?</script>", "", html, flags=re.S)
routes = {route: Markup(page["h"]) for route, page in pages.items()}
unknown = []
for origin, markup in [("shared", Markup(shell)), *routes.items()]:
    for link in markup.links:
        if link.startswith("#!/"):
            route, _, anchor = link[2:].partition("::")
            if route not in routes or (anchor and anchor not in routes[route].anchors):
                unknown.append({"origin": origin, "destination": link})

print(json.dumps({
    "sha256": sha256(source).hexdigest(),
    "routes": {name: {"sections": markup.sections, "anchors": markup.anchors, "links": markup.links, "controls": markup.forms, "interactions": sorted(markup.interactions)}
               for name, markup in routes.items()},
    "image_sha256": asset_hashes,
    "keyframes": keyframes,
    "unresolved_hash_links": unknown,
}, ensure_ascii=True, indent=2))
