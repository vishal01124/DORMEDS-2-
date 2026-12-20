# Feature branch review (no production deployment)
The existing live application and main branch are untouched. Apply migrations 001, 002, 003 and 004 in order to a separate test Supabase project after backing up and verifying the existing service_centres and app_admins schema and policies. Inspect pre-existing policies: permissive policies from before these migrations can defeat RLS. Never use production credentials in the test application. Deploy admin-provision-user manually, configure the real SMS provider and enable phone Auth. Owner should create a physio and lab centre, provision each through Access Control, publish prices and future slots.
 
Manual acceptance:
- Verify OTP customer registration and login, wrong portal and suspended staff denial, owner email/password still works.
- On desktop/mobile, book all four visit types using centre-specific services and slots. Check patient summary, reference, price, payment Pending, notification, correct centre, acceptance/rejection/completion and patient history.
- Test two simultaneous booking requests for a capacity-one slot; exactly one can succeed.
- Test cancelling an upcoming unpaid booking and ensure the slot becomes available. Change a published price after patient review; confirm must reject the old price. Try direct REST access from a different customer/centre and disabled staff, try changing own user_profiles role/status, attempt booking with invalid service or past slot. Expect denial.
- Verify no patient data in anonymous responses, no service-role keys in frontend. Confirm payment only after receipt. No online payment, SMS or WhatsApp booking notifications are configured by this branch.
- Verify legacy medicines, prescriptions, pharmacy, delivery, subscriptions and Super Admin separately; legacy browser-local data is not production-safe until migrated and access policies audited.
- Do not merge main or run production migrations before explicit approval and passing the real test above.
