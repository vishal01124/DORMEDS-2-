# DORMEDS Customer UI 2.0 — review branch
Base: feature/secure-auth-booking-flow at 56c373cf3afecc2912aff801424720f72de6488e.
This is a customer-only presentation upgrade, not a deployment or a database change.
The original route handlers, session checks, location gate, stock queries, order/booking mutations,
payment, report storage, dispatch and OTP implementation are unchanged. The home rearrangement preserves
the original DOM, including the live pharmacy finder; the older sample catalogue and extra features
remain expandable. Existing theme preference is respected; new visitors default to Cloud White.
The redesigned status progress is derived only from an existing authorized dispatch response.
Exact mockup data (prices, discounts, ratings, ETA, pickup OTP and route map) is not copied into live UI.
The existing recent rider location link is retained rather than simulating a continuous map.
The three editorial images are original generated illustrations, not actual partner or clinician photos.
All new image assets are local; no external asset requests or added API costs.
## Verification
Run the existing smoke suite and isolated responsive Chromium journeys via
.github/workflows/customer-v2-browser.yml. Browser test uses synthetic data only and blocks all
external requests except the intercepted mock Supabase module. No final booking or order submission.
Screenshots are published as private workflow artifacts, not GitHub Pages.
The legacy tests/live-partner-cart-smoke.cjs assertion expects "Live checkout is not enabled yet";
the existing branch already has live checkout, and this assertion fails unchanged on the base.
Current checkout-smoke.cjs and medicine-comparison-smoke.cjs pass.
