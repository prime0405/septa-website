# Septa backend Phase 1

## Implementation inventory

The production branch serves the static Septa site from `public/`. The approved baseline is commit `8f4377424794b185824439ef80f412bb9d8f99b5`. Contact and Careers previously shared a preview-only handler. Request a Service had a separate preview-only handler and saved full drafts indefinitely in local storage. There were no API routes, database migrations, or configured submission workflows in the repository. The backend branch keeps the HTML registry, hash router, assets, and approved design.

The vanilla frontend talks to nine same-origin Node.js 24 Vercel Functions. Strict TypeScript and Zod validate the current HTML form fields and options. PostgreSQL transactions persist submissions, temporary security state, opaque receipt references and notification events. Supabase Storage receives CVs from the server into a fixed private quarantine bucket. Public APIs do not return submission details, internal statuses or storage paths. Supplier credentials stay on the functions.

The numbered migrations create the three submission tables, RLS and grants, status constraints, quarantine metadata, outbox and operational tables. Form-specific answers are stored in JSONB with generated columns for email plus service or role. Consent is recorded with the configured notice version and a database timestamp. Public submissions enqueue events and never invoke email delivery. The Phase 2 worker records provider acceptance and retry metadata without persisting rendered messages. See [notification operations](notifications.md) and the [legacy compatibility inventory](legacy-infrastructure.md).

## Local development

1. Run `npm ci` with Node.js 24.
2. Run `npm run check`, `npm test`, and `npm run test:e2e`. The browser suite defaults to installed Chrome and uses synthetic fixtures. `SEPTA_CHROMIUM_CHANNEL` can select another installed Chromium channel.
3. For intake integration testing, run a local Supabase stack or use an approved isolated company test project. Apply all numbered SQL migrations using that project's migration workflow. Configure the example variables in a local ignored file. Use Cloudflare's documented test pair only outside production and gather fresh tokens with the expected action.
4. Use `vercel dev` or a protected Vercel preview. Set exact allowed origins. Open [OpenAPI](api/openapi.json) and import the [Postman collection](api/postman.json) for synthetic workflow tests. Generate these from the schemas with `npm run docs:api`.

PGlite tests run the actual migrations and SQL in a local PostgreSQL engine. Test HTTP adapters simulate PostgREST, Storage and Turnstile responses. They cannot establish hosted RLS behavior, Storage limits, Cloudflare token validation, or production email delivery by themselves.

## Launch requirements

- Use a company-authorized Supabase project, with approved hosting region and data processing arrangements. Apply all numbered migrations and check anonymous database and Storage access with the public key. Verify that the quarantine bucket is private with a 4 MiB size limit. Keep the Supabase server key and security secret out of public and browser environments.
- Configure Turnstile for the exact approved preview and production hosts. Test correct actions and hostnames, expired tokens and token reuse. Vercel production rejects Cloudflare's official test keys. Set the enabled flag only where synthetic testing or public collection is approved.
- Obtain company approval for the privacy notice, consent wording and version, lawful handling of submissions, processor arrangements, retention schedules and employee access. The existing notice refers to saving draft typing and contains unfinished policy details. Refresh the approved notice to reflect the new behavior and the future collection policy before enabling public submission. The backend needs both `SEPTA_SUBMISSIONS_ENABLED=true` and `SEPTA_PRODUCTION_APPROVED=true` on the Vercel production environment.
- Request a Service stores only service, budget, timing, stage and engagement choices in session storage for up to 30 minutes. Text and contact details remain in the current form. The previous local-storage draft is removed on page load. The reset control clears the saved choices, and successful submission clears the draft.
- Rate limiting uses a keyed hash of the Vercel-forwarded address and endpoint. Cloudflare receives the challenge token but the application does not forward the address in its Siteverify request. The database temporarily stores keyed challenge hashes and rate buckets. Run cleanup regularly. Provider and application logs should remain limited to operational information, with no request body logging.
- CVs accept at most 4 MiB of raw bytes through the function, keeping uploads below Vercel's default 4.5 MB request limit without changing project limits or encoding files as base64. Upload authorization expiry is configurable. A short-lived token ties the file to a submission key. Storage writes are non-overwriting. Signature checks and metadata validation reject common mismatches. Quarantine remains closed to employee downloads until an approved malware scanner, handling process, and role-based access are in place.
- Approve company-owned recipient addresses, one outbound provider and its verified sender before enabling the [notification worker](notifications.md). Supabase Auth employee roles and admin workflows are deferred. The existing website privacy notice is not a finalized policy.

## Restricted maintenance

Run `node --env-file=.env.local server/maintenance.ts cleanup` in a trusted account. It removes up to 100 expired unassociated CV objects and matching records and prunes expired rate and challenge data. Schedule it in company-controlled infrastructure before accepting public CVs.

For an authorized deletion, use `node --env-file=.env.local server/maintenance.ts delete careers/applications SEP-APP-...` with the full verified receipt. Use the applicable workflow name. Deletion removes the submission and related receipt/outbox entries. The next cleanup pass removes any released CV after a short grace period. Authorized operators handle access or corrections directly in controlled company tooling; there is no public admin endpoint.

For an approved retention batch, run `node --env-file=.env.local server/maintenance.ts retention contact <UTC-ISO-8601-cutoff>`. The default is a dry run. Append `--apply` to delete the eligible batch after approval. Repeat for each workflow using its approved cutoff. The system supplies no corporate retention default. Configure a separate policy for provider backups and logs.

## Provider references

- [Vercel Node.js runtime](https://vercel.com/docs/functions/runtimes/node-js) and [function limits](https://vercel.com/docs/functions/limitations)
- [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control) and [upload authorization behavior](https://supabase.com/docs/guides/storage/uploads/faq)
- [Turnstile token verification](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
- [Resend idempotency keys](https://resend.com/changelog/idempotency-keys)
