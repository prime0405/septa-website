# Septa

Run `python -m http.server 8000 --directory public` from the project root and open http://localhost:8000/. Inner pages use URLs such as http://localhost:8000/#!/about. The site serves the approved HTML export directly. Two source fixes guard an invalid selector on the hash homepage and restore the homepage when browser history returns to its URL without a hash.

Vercel serves `public/` as a static site. Google Fonts are requested by the original HTML. The forms provide the original local preview feedback and do not send submissions to a server.

Run `python qa/inventory.py` to check the embedded inventories. Pass the original HTML path as its optional argument to verify that source differences are limited to the navigation fixes and the cursor, hero cue, Advantage cards and footer updates. See [verification](qa/verification.md) for results.
