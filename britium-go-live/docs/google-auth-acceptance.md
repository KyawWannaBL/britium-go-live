# Google authentication acceptance and rollout gates

## Scope
Enterprise and Rider browser OAuth are staged behind branch-specific preview flags. Merchant retains its existing integration. Do not promote these previews or enable production flags before the gates below pass. Native Android is not covered.

## Configuration
Use the already approved Google Auth Platform project and existing Supabase Google provider. Do not rotate credentials or change existing redirect entries. The Google authorized redirect URI is the project's Supabase /auth/v1/callback; Supabase itself must allow exact application return URLs.

Protected preview return URLs (use the stable branch alias, not arbitrary wildcard domains):
- https://britium-go-live-git-fix-enterpr-49bc29-britium-ventures-website.vercel.app/enterprise-portal?oauth=google
- https://rider-app-git-fix-rider-google-0e1b43-britium-ventures-website.vercel.app/

Production return URLs, after acceptance:
- https://www.britiumexpress.com/enterprise-portal?oauth=google
- https://www.britiumexpress.app/
- https://www.britiumexpress.com/merchant

Confirm the preview deployment's actual backend project before using an approved test identity. Preview protection is not database isolation. Never use customer data or an unapproved identity for a test.

## Required acceptance tests
1. Existing password login, password-change flow, logout and password recovery continue working.
2. Approved Google identity returns to the initiating app, maps to the same authorized account UUID, and does not create a duplicate operational profile.
3. Unknown, inactive and wrong-role users are denied operational access; no role or territory is granted by Google claims.
4. For Enterprise privileged roles, direct navigation to a protected route in an AAL1 session returns to login/MFA. The UI must not mount protected content until the current session passes AAL2. Test token refresh, reload, and cancelled OAuth.
5. Verify backend enforcement separately: AAL1 must be denied sensitive REST, RPC, Storage, and Realtime paths even when directly called, while approved AAL2 and normal nonprivileged flows remain available. UI guards alone are not sufficient.
6. Rider admin access needs its own MFA design and direct API tests before enablement; native Android requires external-browser PKCE and verified deep-link handling.
7. Use existing authorized test accounts only. Record pass/fail and the tested commit; do not record tokens, secrets or passwords.

## Read-only production audit
Observed 616 public policies, zero explicitly referencing AAL, and zero inspected public/private function bodies explicitly referencing aal2. Observed 1,149 authenticated-callable public security-definer functions. A text scan is not proof of complete authorization coverage. All existing development database branches reported MIGRATIONS_FAILED. Do not merge them or perform bulk RLS rewrites.

Design backend MFA around trusted role/permission predicates and the signed JWT assurance claim, accounting for security-definer RPCs, Storage and Realtime. Keep MFA enrollment/profile lookup accessible to an authorized AAL1 session, but deny privileged business operations. Test on an isolated database with synthetic identities, review migration history and rollback, then deploy in a separate approved release.

Production remains disabled until all gates pass. Do not infer successful OAuth solely from a READY build or branding approval.
