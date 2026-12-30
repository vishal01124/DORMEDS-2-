# Delivery dispatch review – do not deploy without explicit approval

This is an additive review build for the existing checkout and approved staff roles. Customer repository owns the one shared migration and Edge Function; staff repository uses that same database. No production deployment or mutation is part of this PR.

## Setup after approval, on staging first
1. Confirm migration 026 is present. Apply 027 once to an isolated Supabase project; check existing auth and RLS, database advisors and real pgcrypto functions. Do not apply twice across portals.
2. Review third-party routing privacy/terms before sending real residential coordinates. Configure the server-only ORS_DIRECTIONS_URL (compatible ORS JSON directions endpoint), ORS_API_KEY and ORS_APPROVED_FOR_CUSTOMER_COORDINATES=true only for an approved provider. Hosted ORS current endpoint: https://api.heigit.org/openrouteservice/v2/directions/driving-car/json ; self-hosted ORS is another option. Never enter keys into JavaScript. Free-tier caps are not an unlimited service; the DB reserves at most 30 requests/minute and 1800/day across riders. Test on synthetic coordinates. Deploy delivery-routing Edge Function with JWT verification and verify Supabase Auth token validation.
3. Verify staff and customer preview portals against staging only. Validate real Google Maps direction URLs on Android/iOS/desktop. Both portals must be released together after schema and routing are ready.
4. No paid payment gateway, SMS, WhatsApp or Google Maps API is added. COD collected is a rider attestation, not a verified bank payment. COD amount = confirmed medicine subtotal; rider payouts are separate. Owner payout action records a payment already made outside the app, not a transfer.
5. Initial 4 km straight-line eligibility expands 4 km every minute up to owner-configured radius; earnings and ETA use server-derived road segments, not aerial distance. Route offers are refreshed while the online rider portal is open (30s); this is not background push on a closed web page. Current location is shown as a link to a recent GPS pin, not a continuous embedded map; ETA is the original route estimate.
6. Customers confirm GPS or manually enter coordinates of their address. No automatic address geocoder. Existing accepted orders can add a pin before dispatch. Saved coordinates are copied into an immutable dispatch snapshot on Ready.
7. Owner can renew expired/locked OTP (delivery-only after pickup), reassign before pickup, record cancellation/failure, or record payout. Post-pickup package recovery, refund, inventory reconciliation and COD remittance require operational review; no automatic stock restock or rider reassignment after pickup. Registration suspension is managed in existing partner management. Counselling team receives an in-app notice; does not grant clinical data access.
8. Staging tests required: real pgcrypto and race with two simultaneous authenticated connections, RLS and API privileges; OTP lock/renew and expiry; full actual browser roles, mobile GPS and session isolation; actual road provider, service quota and network failure, GPS stale/offline, and regression across booking/inventory/customer checkout. No deployment if any fail.

## Local checks
Run node --check delivery-dispatch.js and node --check medicine-orders.js. Run the isolated fixture in customer repo:
```
npm install --prefix /tmp/dispatch-test --save-exact @electric-sql/pglite@0.6.4
NODE_PATH=/tmp/dispatch-test/node_modules MIGRATION="$PWD/supabase/migrations/202612300027_delivery_dispatch.sql" node tests/delivery-dispatch-db.cjs
```
Fixture uses synthetic actors/orders and test crypto doubles only; it verifies SQL state/control flow, not production cryptography or actual simultaneous connections. Real provider and browser tests remain pending.
