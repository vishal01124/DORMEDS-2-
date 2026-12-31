# DORMEDS Google sign-in (no SMS required)

Do not merge main until the customer, staff and Super Admin tests are successful. Do not paste secrets into GitHub or chat. The owner has manually applied migrations 001–004 in a development-data database; review and apply 005 separately before activating the new app.

1. Google Cloud Console > Google Auth Platform > Branding: name DORMEDS, support and developer contact email. Audience: External; use Test users during development. Configure only openid, email, profile scopes. For public availability, publish and complete any required Google verification.
2. Clients > Create client > Web application. Authorized JavaScript origin: `https://vishal01124.github.io`. Authorized redirect URI: copy the exact callback URL shown by Supabase's Google provider (for current project `https://qnykfkkppeolnmahwtfz.supabase.co/auth/v1/callback`).
3. Supabase Authentication > Sign In / Providers > Google. Enable Google and paste the client ID and secret from Google Cloud in the dashboard; save. Never store the secret in frontend or GitHub.
4. Supabase Authentication > URL Configuration: add exact redirect URL `https://vishal01124.github.io/DORMEDS-2-/` and configure the site URL appropriately. If testing on a separate frontend, add that exact test URL too.
5. Apply migration `202612200005_google_auth.sql` after taking a backup and reviewing current RLS; manually deploy the updated `admin-provision-user` Edge Function. Google login itself uses Supabase OAuth and PKCE, no SMS. The app uses the current page origin/path for redirect.
6. New Google users are customers. They can edit their own contact number via Profile; it is not an SMS-verified number. Staff use a separate Google account, sign in once as a customer, then the verified Super Admin approves that existing Google email through Access Control. Sign out and back in to route to the approved dashboard. Existing phone-only staff accounts are not automatically migrated. Owner email/password login remains at `#/super-admin`.
7. Test distinct accounts: new customer, wrong portal, approved staff, disabled staff, centre isolation and existing owner. Verify Google callback and session across refresh/logout. Test each booking with separate customer and centre.
8. Free-tier usage limits, database availability and manual backups still apply. Real patient data must wait for security testing and review. No fixed OTP or paid SMS provider is necessary for this Google sign-in flow.

Sources: https://supabase.com/docs/guides/auth/social-login/auth-google and https://supabase.com/docs/guides/auth/redirect-urls.
