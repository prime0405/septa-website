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
html = source.decode("utf-8")


def registry(document, name):
    return json.loads(re.search(r'<script[^>]+id="' + name + r'"[^>]*>(.*?)</script>', document, re.S)[1])


pages, images = (registry(html, name) for name in ("pages", "imgs"))
keyframes = re.findall(r"@keyframes\s+([\w-]+)", html)
assert (len(pages), len(images), len(set(keyframes))) == (27, 70, 36)
manifest = json.loads(site.parent.parent.joinpath("qa", "version2-assets.json").read_text(encoding="utf-8"))
assert len(manifest) == 72
assert set(manifest) - set(images) == {"film-2.mp4", "film-2-poster.jpg"}
for name, entry in manifest.items():
    content = (site.parent / entry["path"]).read_bytes()
    assert len(content) == entry["bytes"] and sha256(content).hexdigest() == entry["sha256"], name
    if name in images:
        assert images[name] == entry["path"], name
asset_hashes = {name: manifest[name]["sha256"] for name in images}

if len(sys.argv) > 1:
    reference = Path(sys.argv[1]).read_text(encoding="utf-8")
    original_images = registry(reference, "imgs")
    assert original_images.keys() == images.keys()
    for name, uri in original_images.items():
        mime, encoded = uri.removeprefix("data:").split(";base64,")
        assert mime == manifest[name]["mime"]
        assert sha256(b64decode(encoded, validate=True)).hexdigest() == asset_hashes[name], name
    films = re.findall(r'<script[^>]+id="film-src-\d+" data-poster="data:image/jpeg;base64,([^"]+)">(.*?)</script>', reference, re.S)
    deployed = re.findall(r'<script[^>]+id="film-src-\d+" data-poster="([^"]+)" data-src="([^"]+)"', html)
    entries = {entry["path"]:entry for entry in manifest.values()}
    assert len(films) == len(deployed)
    for original, current in zip(films, deployed):
        for blob, path in zip(original, current):
            assert sha256(b64decode(blob.strip(), validate=True)).hexdigest() == entries[path]["sha256"], path
    assert set(keyframes) == set(re.findall(r"@keyframes\s+([\w-]+)", reference)) - {"drip"}
    reference_pages = registry(reference, "pages")
    assert reference_pages.keys() == pages.keys()
    home = pages["/"]["h"]
    home = re.sub(r'<div class="adv-press"( data-reveal[^>]*)><article class="spot">(.*?)</article></div>',
                  r'<article class="spot"\1>\2</article>', home)
    expected_home = reference_pages["/"]["h"].replace('<span class="scroll-cue">Scroll <i></i></span><span></span>', '')
    expected_home = expected_home.replace('<video muted playsinline preload="auto"', '<video muted playsinline preload="none"')
    assert home == expected_home
    # Phase 1 updates the service request's draft notice without changing the reference layout.
    reference_pages["/request"]["h"] = reference_pages["/request"]["h"].replace(
        "Your answers are saved on this device as a draft until you send the request (stored under <code>septa.request-draft</code>).",
        "Service and project choices are saved in this tab for up to 30 minutes. Written answers and contact details stay on the current page.",
    )
    assert all(page == reference_pages[route] for route, page in pages.items() if route != "/")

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
