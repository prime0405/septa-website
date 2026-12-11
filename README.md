# Septa

Serve the static Version 2 site from `public/`. Run `python -m http.server 8000 --directory public` for a quick local preview at http://localhost:8000/. Inner pages use hash URLs such as http://localhost:8000/#!/about. Use the existing Vercel deployment to verify HTTP range delivery for the films.

The reference page and image registries remain in `public/index.html`. Images, film posters, and MP4s are stored in `public/media/` at their original decoded quality. `qa/version2-assets.json` records each asset's MIME type, byte size, and SHA-256. The film player requests video as needed. Public submission collection on the backend feature branch is disabled until the approved environment is configured.

Run `python qa/inventory.py` to verify the deployed source inventory. To compare the route payloads, keyframes, and asset hashes with the latest reference export, pass its HTML path to the same command. See [verification](qa/verification.md) for the changes and checks.

For the backend feature branch, see [Phase 1 setup, verification and launch requirements](docs/backend-phase-1.md), [OpenAPI](docs/api/openapi.json), and the [Postman collection](docs/api/postman.json).
