import json
from pathlib import Path
import sys

from PIL import Image, ImageChops

location = Path(sys.argv[1] if len(sys.argv) > 1 else "qa/results/local")
report = json.loads((location / "browser.json").read_text(encoding="utf-8"))
for result in report["results"]:
    with Image.open(result["files"][0]) as original, Image.open(result["files"][1]) as site:
        diff = ImageChops.difference(original.convert("RGB"), site.convert("RGB"))
        red, green, blue = diff.split()
        changed = site.width * site.height - ImageChops.lighter(ImageChops.lighter(red, green), blue).histogram()[0]
        result["changed_pixels"] = changed
        result["similarity_percent"] = 100 * (1 - changed / (site.width * site.height))
        if changed:
            diff.save(Path(result["files"][1]).with_suffix(".diff.png"))
(location / "pixels.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
matches = sum(result["changed_pixels"] == 0 for result in report["results"])
print(f"{matches}/{len(report['results'])} screenshot pairs are pixel-identical.")
print(f"{len(report['issues'])} browser issues recorded.")
