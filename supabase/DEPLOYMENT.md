# DORMEDS Supabase deployment

This branch adds Supabase-backed phone OTP authentication, staff provisioning, and the physiotherapy booking workflow.

## Deploy to the existing Supabase project

The frontend already uses project ref `qnykfkkppeolnmahwtfz` and its publishable key. Do not add a service-role key to `index.html` or any browser JavaScript.

1. Install the Supabase CLI and authenticate:
   ```sh
   supabase login
   supabase link --project-ref qnykfkkppeolnmahwtfz
   ```
2. Review and apply the migration:
   ```sh
   supabase db push
   ```
   Migration: `supabase/migrations/202612200001_secure_auth_and_physio_booking.sql`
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
