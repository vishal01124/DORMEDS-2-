# DORMEDS real medicine requests — review checklist

This additive feature targets the existing customer and staff feature branches. Keep both portals separate. Do not deploy either branch or apply migration 021 to production until approved.

## Scope
- Search an approved partner's live stock, select multiple exact pack/medicine names from one pharmacy, or send a private PDF/JPG/PNG prescription for a pharmacy quote.
- Server validates the assigned active pharmacy, fresh stock, pack price, quantity and session. A customer confirms the displayed quote before pharmacy acceptance; acceptance locks/decrements stock transactionally. Payment stays pending. No new delivery, payment, loyalty, or completion logic is activated.
- Pharmacy verifies prescription requirements and uploaded prescription before accepting. No AI-generated clinical instructions. Local TextDetector is optional and browser-dependent; handwritten/PDF OCR is not promised. Send the original for pharmacist review if unavailable.
- Private bucket guards reads by the same order ownership RLS. No public URLs or overwrite/delete from clients. Unattached uploads may remain on interrupted requests; arrange restricted retention/cleanup before production.
- Existing sample catalogue and legacy dashboard are not real orders; no demo records migrated. Labs, physiotherapy, existing partner authentication and approval are unchanged.

## Before enabling
1. Review SQL migration on customer branch. Apply in an isolated Supabase test project first (not production). No service-role key in either frontend.
2. Deploy customer/staff feature preview against that database only. Use synthetic users and a dummy prescription. Verify two approved pharmacies and two customers, quote/confirm/accept/reject/cancel, price changed, inventory decremented once, other users denied the order and private document, suspended pharmacy denied, and actual storage upload/download.
3. Review storage quotas, retention, prescription verification procedures and clinical reviewer credentials. Real regulated dispensing, actual payment, delivery assignment/tracking, physical prescription checks, handover and counselling remain separate integration work. Do not use this as a finished production dispensing flow.
4. After explicit review approval, apply migration 021 and deploy both feature branches consistently; do not merge main automatically. Rollback frontend by restoring previous branch/deployment; do not delete medical records.

## Automated tests
`node tests/medicine-requests-smoke.cjs` and `NODE_PATH=<pglite installation> node tests/medicine-requests-db.cjs`. PGlite runs an isolated PostgreSQL-compatible fixture of the relevant tables, auth roles and storage object policies; it cannot verify real Supabase Storage HTTP behavior or real user sessions.
