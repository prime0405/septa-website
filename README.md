# Septa

Run `python -m http.server 8000 --directory public` from the project root and open http://localhost:8000/. Inner pages use URLs such as http://localhost:8000/#!/about. The site serves the approved HTML export directly. Its only source edit guards an invalid selector on the hash homepage so the remaining interaction handlers can initialize.

Vercel serves `public/` as a static site. Google Fonts are requested by the original HTML. The forms provide the original local preview feedback and do not send submissions to a server.

Run `python qa/inventory.py` to check the embedded inventories. Pass the original HTML path as its optional argument to verify that the selector guard is the only byte-level difference. See [verification](qa/verification.md) for results.
