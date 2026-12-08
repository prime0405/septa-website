# Fidelity verification

- [x] Parsed the original registry and checked all 27 route definitions, 52 original image payloads and 18 remaining keyframes after removal of the hero scroll cue animation.
- [x] Checked all route and fragment targets using the exported markup.
- [x] Verified the two source changes. A selector guard fixes the hash homepage exception, and the router restores the homepage when browser history clears the hash after an inner page.
- [x] Preserved local-only form behavior and the original route syntax.
- [x] Compared Chromium page metadata, layout width, typography loading, and selected interaction traces on both the source and implementation.

The original attachment is retained locally as `qa/results/reference.html`. Use the original export to recreate that input. The inventory includes the route structure, anchors, links, controls, interaction attributes, and image digests.

## Reproduce the browser checks

Copy the unchanged export to `qa/results/reference.html`, then serve the project root on port 19358 with `python -m http.server 19358 --bind 127.0.0.1`. Start a dedicated Chromium browser with remote debugging on port 19357 and a separate user data directory. Use Node.js 24 and Python with Pillow.

- `python qa/inventory.py qa/results/reference.html` generates the source inventory and checks that changes stay within the expected source regions.
- `node qa/browser.mjs` captures initial-view screenshots across the desktop, tablet and mobile test matrix and runs interaction checks with motion enabled.
- Set `SEPTA_FULL_ONLY=1` before running the browser check to capture full desktop pages separately.
- `python qa/pixels.py` calculates pixel equality per viewport and route. Supply `qa/results/local-full` to process the full-page captures.
- Pass the production URL, including its trailing slash, to `node qa/browser.mjs` to compare against production.

The screenshot runs use the site's own reduced-motion mode. The separate interaction run allows normal animation. Generated reports and images are under `qa/results/`.
