# Centre Admin email/password authentication

Apply migration 010 manually after 001–009 and review in a test project. The migration retains existing role assignments, centre UUIDs and booking history. Google OAuth remains available for other staff. New centre owners sign up using a dedicated email, verify it, then submit a registration request or claim an owner invitation. Centre approval remains owner-only.

Configure Supabase Authentication → URL Configuration redirect URLs:
- https://vishal01124.github.io/DORMEDS-2-/staff.html
- https://vishal01124.github.io/DORMEDS-2-/staff.html#/centre-register
- https://vishal01124.github.io/DORMEDS-2-/staff.html#/centre-password-reset

Enable the Email provider and keep email confirmation enabled. Use a custom SMTP provider for external recipients: the built-in service is restricted to team email addresses and intended for testing. Never expose SMTP credentials in the repository. See https://supabase.com/docs/guides/auth/auth-smtp.

Existing Google-created centre accounts should set a password using the same email (Forgot password / Set password for existing email). If already authenticated, use the Set / change password screen. Do not create a second account or change centre UUID. The PKCE email link must be opened in the browser that initiated the request.

Approval and public listing activation remain separate: an approved active account can see its own assigned centre even while its listing is inactive, but existing booking/service permissions remain gated. Disabled staff cannot access the centre.

No automatic migration application or main merge.
