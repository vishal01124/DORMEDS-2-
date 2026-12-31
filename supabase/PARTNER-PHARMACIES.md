# Partner pharmacy discovery – manual setup and review

1. Review migration `202612200006_partner_pharmacy_discovery.sql`; apply manually in your test Supabase project after 001–005. No automatic production migrations.
2. In Super Admin > Access, approve a verified pharmacy staff Google account. Under Approved partner pharmacies, select that account and enter the real pharmacy name, public address, phone, latitude and longitude. Activate only after verifying the pharmacy's licence and contact information.
3. Pharmacy staff sign in to their own account, mark their pharmacy open (12-hour expiry) or closed, and enter exact medicine name, strength, dosage form, and current quantity. Update stock frequently; reports older than 24 hours are not treated as in stock.
4. Customer sign-in requires browser geolocation permission. GPS is held only in page memory; it is refreshed after 15 minutes on next navigation/search. No staff location requirement.
5. Test customer near partners within 4 km; close all of them and test expansion to 8/12/20 km. Search an exact medicine not available nearby but reported in stock further away; check expansion. Confirm no match returns an honest message and no demo pharmacy. Distance is straight-line, not delivery ETA.
6. Test denied location, timed-out location, sign-out, desktop/mobile, suspended staff/pharmacy, and direct database attempts by a customer/other pharmacy to read or modify partner tables. Test stock expiry and audience-specific roles.
7. Existing checkout, medicine catalogue prices, and local order/inventory screens remain demo-only; no actual orders are routed to live partners. Live stock is pharmacy-reported, not a payment or delivery commitment.

No paid external service or live map API is required. Only verified and onboarded DORMEDS partners are searchable; it is not a directory of all unaffiliated local pharmacies.
