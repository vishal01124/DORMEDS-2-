# Customer and staff web entry points
Customer: https://vishal01124.github.io/DORMEDS-2-/
Staff: https://vishal01124.github.io/DORMEDS-2-/staff.html
Both are hosted under the existing Pages deployment and use the same Supabase project. Old staff hashes on the customer page redirect to the staff entry. Keep the existing Supabase Site URL; add the exact staff URL to Auth > URL Configuration > Redirect URLs for Google OAuth. Also keep/add customer index.html and password-reset redirect URLs when using those links. No migration is needed beyond 007. Roles and existing RLS stay in force; a separate page is not an authorization boundary.
Guest access uses the original responsive customer view shell with demo catalogue, live partner search, service tiles and cart. Guest cart is in-memory only and can be carried to a same-page email/password login. Private records and checkout require login. Existing demo checkout is not real order fulfilment.
