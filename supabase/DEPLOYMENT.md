# DORMEDS Supabase deployment

This branch adds Supabase-backed phone OTP authentication, staff provisioning, nearby physiotherapy discovery, laboratory bookings, centre reviews, and clinician-led recovery plans.

## Deploy to the existing Supabase project

The frontend already uses project ref `qnykfkkppeolnmahwtfz` and its publishable key. Do not add a service-role key to `index.html` or any browser JavaScript.

1. Install the Supabase CLI and authenticate:
   ```sh
   supabase login
   supabase link --project-ref qnykfkkppeolnmahwtfz
   ```
2. Review and apply both migrations:
   ```sh
   supabase db push
   ```
   Migrations: 202612200001_secure_auth_and_physio_booking.sql and 202612200002_care_marketplace.sql.
3. Deploy the owner-only provisioning function:
   ```sh
   supabase functions deploy admin-provision-user
   ```
   The function requires the caller's valid Supabase session and checks `app_admins.role = 'owner'`. The Supabase Edge Function runtime supplies `SUPABASE_SERVICE_ROLE_KEY`; keep it in the Edge Function environment only.
4. In Supabase Authentication, enable Phone authentication and configure a working SMS provider and OTP template. Customer registration/login and staff login both depend on SMS delivery.
5. Confirm the existing Super Admin Auth user still has an `app_admins` row with `role = 'owner'`. The existing email/password Super Admin login is intentionally retained.
6. In the Super Admin portal, open **Access Control** to provision pharmacy, delivery, admin, and service-centre accounts. For a service-centre account, first create the centre under **Service Centres**, then use its UUID in Access Control.
7. Each service centre signs in at `#/login/service-centre`, then publishes services, charges, and available appointment slots in its centre dashboard.

## Physiotherapy booking behavior

- Customers choose Home Visit or Clinic Visit, a subscribed centre, and a listed therapy.
- Slots are read from `service_centre_slots`; `get_available_physio_slots` filters fully booked slots.
- `create_physio_booking` validates the customer, centre, therapy, visit details, date, slot capacity, and duplicate requests in one database transaction.
- Every new request starts as `pending_confirmation` with payment `pending`.
- The assigned centre can accept/reject the request and mark in-person payment as paid after collection.
- Status notifications are written to `user_notifications` and the migration adds the notification and booking tables to Supabase Realtime.

## Important operational setup

- The service-centre table uses UUID IDs, as expected by the existing Supabase service-centre integration.
- Centres must have `category = 'physio'`, an active subscription, a current `subscription_end`, and active service records before patients can book.
- No online payment gateway is assumed or required. Online payment remains disabled until a gateway and verified webhook are integrated.
- The existing medicine catalogue/order/demo dashboards are not migrated by this change; their local demo datasets should not be treated as production customer records. A separate database migration is required before those workflows are production-ready.


## Care marketplace operations

- Customers can search subscribed physiotherapy centres and diagnostic laboratories around their GPS location. Centre cards show the centre address, embedded map, Google Maps directions, and an OSRM road-route distance/time estimate. The ETA is an estimate, not live traffic-aware navigation; Google Maps provides the final navigation route.
- Ratings are sourced only from DORMEDS reviews tied to completed bookings. A new centre with no completed DORMEDS reviews is labelled Not rated; external review counts are not fabricated or imported.
- Centre staff publish each therapy/test name and its price under Services & charges. Physiotherapy centres can enter a separate home-visit surcharge; laboratories can enter a separate home-collection fee. A missing fee is shown as Price to be confirmed, not treated as free.
- Laboratory booking uses centre-published service names, centre-published available time slots, and the new lab_bookings table. Home collection requires a complete address. Requests remain pending_confirmation until the assigned lab accepts them.
- Assigned centres receive new lab requests in their centre dashboard, can accept/reject them, mark accepted visits completed, and mark in-person payment received after collection.
- After a physiotherapy assessment, an assigned centre can publish a clinician-led recovery plan (duration up to 52 weeks, sessions per week, fee per session, estimated total and reassessment date). The monthly figure is an estimate. Recovery is not predicted or guaranteed by software; the clinician must reassess and revise the plan until the patient reaches their agreed goals.
- Centre ratings become available after the centre marks a booking completed and the patient submits a rating from My Physiotherapy Bookings.

## Data and integration prerequisites

- The migration does not invent centre listings, ratings, prices, coordinates or appointment slots. Super Admin must have active subscribed centres with valid latitude/longitude. Each centre must publish its actual service/test catalogue, fees and slots before it can be booked.
- The existing lab_tests catalogue is still the app's existing catalogue. Partner prices are read from service_centre_services; a lab must list a matching test name for it to be bookable.
- OSRM's public routing endpoint and Google Maps embed/directions are external services. Road ETA may be unavailable if routing service is down or the route cannot be resolved.
- Apply migrations to the Supabase project before using these new screens. Repository changes alone do not apply database changes to the live project.

## Automated deployment through GitHub Actions

The repository includes .github/workflows/deploy-supabase-migrations.yml. It runs for migration/workflow changes pushed to feature/secure-auth-booking-flow. Manual dispatch is also available once the workflow exists on the repository's default branch.

Before a deployment run:

1. In GitHub, open Settings -> Secrets and variables -> Actions -> New repository secret.
2. Add SUPABASE_ACCESS_TOKEN using a Supabase Personal Access Token.
3. Add SUPABASE_DB_PASSWORD using the database password for project qnykfkkppeolnmahwtfz.
4. In Settings -> Environments, create supabase-production. Configure required reviewers if you want an explicit approval gate before production migrations run.
5. Review the GitHub Actions run. It performs a migration dry-run first and only then runs supabase db push.

Never paste either secret into chat, source files, or frontend environment variables. If the workflow fails at its secret preflight, configure the two secrets and re-run the workflow. A successful GitHub workflow run confirms that Supabase CLI applied the pending migrations.
