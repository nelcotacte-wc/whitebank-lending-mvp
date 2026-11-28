# ADR-002: Staff sign-in and sessions

Status: Accepted (2026-11-28; proposed 2026-11-27)

## Context
Capability 1 needs test sign-in for seeded staff, with roles enforced on the backend
and no user able to open or call anything outside their role. AGENTS.md puts every
permission check in the API. There are two staff-facing consoles: the staff console
(backoffice) and the admin console. Both are Next.js apps that run beside the NestJS
API on one host. SSO and MFA are out of scope (mvp-definition §2). The product owner
chose a JWT signed with `@nestjs/jwt`, `bcryptjs` for password hashes and no passport.
The full reasoning is in `openspec/changes/aim-1-walking-skeleton/design.md`, D1–D5.

## Decision
- R1: The API is the only identity authority.
  - Passwords are stored only as bcrypt hashes (cost 12).
  - Sign-in input is validated, or refused with 422 `VALIDATION_FAILED`:
    - an email address of at most 254 characters;
    - a password that is not empty and at most 72 bytes, since bcrypt reads no further;
    - a known console;
    - no unknown fields.
  - An unknown email is compared against a fixed dummy hash, so it takes as long as a wrong password.
  - A wrong password, an unknown email and an inactive user all get the same 401 `INVALID_CREDENTIALS`.
- R2: A session is an HS256 JWT.
  - Claims: `sub` (user id), `tid` (tenant id), `role`, `aud` (`whitebank-backoffice` or `whitebank-admin`), `iss` (`whitebank-lending-api`), `iat` and `exp`. No name, email or other personal data.
  - Lifetime is `SESSION_TTL_MINUTES`: 1 to 60 minutes, default 30.
  - Verification pins the algorithm, the issuer and the two audiences.
  - The secret comes from `JWT_SECRET`, at least 32 characters.
  - Outside production, an unset secret means a random key generated for that process, so no published value can ever sign a session. Sessions then end when the API restarts.
  - Production refuses to start without a secret, and the example value this repository once published is refused in every mode.
  - Verification also requires a numeric `exp` no more than 60 minutes after `iat`.
- R3: The browser never holds a readable token.
  - The console's server stores the JWT in an httpOnly, SameSite=Lax cookie on the console's own origin. Each console has its own cookie name (`wb_backoffice_session`, `wb_admin_session`), and the cookie's `Secure` flag follows `COOKIE_SECURE`.
  - The console's server sends the token to the API as `Authorization: Bearer`.
  - The API reads bearer headers only, sets no cookies and enables no CORS, so a browser can't make it act on a session automatically.
  - Every write on a console is a Server Action, and Next.js refuses a Server Action whose `Origin` doesn't match the host. That check is the CSRF protection. The one exception is the sign-out cleanup at GET `/session/end` (see Consequences).
  - SameSite=Lax alone is not enough here: the two consoles are on one host with different ports, which browsers treat as the same site.
- R4: Every request is checked in two steps.
  - Verify the token:
    - no `Authorization` header → 401 `AUTHENTICATION_REQUIRED`;
    - an expired token → 401 `SESSION_EXPIRED`;
    - any other verification failure (malformed header or token, bad signature, wrong algorithm or issuer, unknown audience, unknown role) → 401 `SESSION_INVALID`.
  - Re-read the user by `sub` and `tid`. If the user is missing or inactive, their stored role differs from the token's, or their role may not use the token's console → 401 `SESSION_INVALID`.
- R5: Every endpoint declares either `@Public()` or `@Access({ console, roles })`.
  - The access guard runs after authentication and denies by default with 403 `ROLE_NOT_ALLOWED`.
  - A route audit refuses to start the API if any handler has no rule, or names roles outside its console. A test runs the same audit.
  - The public endpoints are sign-in and health, plus the API docs (`/api/docs`) outside production. The docs are mounted outside Nest's handlers, so they are a stated exception that the audit can't see. In production `/api/docs` returns 404.
- R6: A sign-in is for one console.
  - Only after the credentials check passes: a user whose role doesn't belong to the requested console gets 403 `CONSOLE_NOT_ALLOWED`, pointing to the right console. A failed credentials check never reveals the account's console.
  - Staff roles use the staff console; the tenant administrator uses the admin console.
- R7: Sign-in is rate limited per normalised email: 5 attempts per 60 seconds, then 429 `TOO_MANY_SIGN_IN_ATTEMPTS` with `Retry-After`.
  - The key is the email, not the IP, because every sign-in reaches the API from a console's server.
  - A request with no usable email falls back to the IP; it fails validation with 422 anyway.
  - A second limit allows 60 attempts per 60 seconds from one network address across all emails, so trying many emails cannot exhaust the API. Behind a console this is one shared ceiling for that console.

## Consequences
Roles are checked in one place, the API, for every request, and the consoles only
mirror the result. Changing a user's role or deactivating them takes effect on their
next request.

Known limitations, also stated in the README:
- A token cannot be revoked before it expires, so sign-out deletes the cookie only. The token never reaches page scripts, and R4 limits what a stale token can still do.
- Someone who knows an account's email can lock it out of sign-in for up to 60 seconds.
- The throttle state is in memory, which is correct for one API instance only.
- Every sign-in reaches the API from a console's server, so the per-address ceiling (R7) is one shared limit per console. A flood of attempts can block sign-in for every user of that console for up to 60 seconds. Before any exposure beyond this machine, the ceiling should key on a trusted client address passed on by the console.
- `/session/end` is a GET that deletes the cookie, so another site can sign a user out. The worst case is a sign-in prompt.
- The local Compose run serves the consoles over plain HTTP with `COOKIE_SECURE=false`, on ports bound to this machine only. Anything beyond a local demo needs HTTPS and `COOKIE_SECURE=true`.
- With no `JWT_SECRET` set, every API restart ends all sessions.
- The immutability trigger on product versions and rule sets (design D7) doesn't fire on `TRUNCATE`, so the database owner can still empty those tables. The API connects with a separate login that owns nothing and has no TRUNCATE privilege (design D13); only migrations, the seed and the tests use the owner.

Adding SSO, refresh tokens or several API instances would mean revisiting R2, R3 and R7.
