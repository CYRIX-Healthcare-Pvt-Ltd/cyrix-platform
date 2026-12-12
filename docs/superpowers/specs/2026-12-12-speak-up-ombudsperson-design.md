# Speak Up: confidential ombudsperson channel — design

Date: 12 Dec 2026 · Status: design approved by Adrian in principle; waiting on core group sign-off before build.
Plain-language proposal for the core group: https://claude.ai/artifact/U5KJJprV6WdsSFokfHE9Sp

## Intent

Cyrix has an ombudsperson reached at the mailbox `ombudsperson@cyrix.in`. Who holds that mailbox is known to
one person and must never be written down in this repo, the database, logs or docs. Staff need a way inside Cyra
(app.cyrix.in) to raise a concern with the ombudsperson, either named or anonymously, and to hold a two-way
conversation about it.

Why it has to be built carefully: concerns may be about management or IT themselves. A channel the IT team can
read, or that quietly records who used it, will not be trusted and will not be used.

## Goals

- Any signed-in staff member can send a concern, named or anonymous, from a visible **Speak Up** menu entry.
- Only the ombudsperson can read content. The IT team (database owners, SW_ADMIN, Supabase dashboard users)
  sees scrambled bytes only.
- Anonymous means anonymous to everyone, including the ombudsperson and the IT team: no employee id, no IP, no
  activity or error record ties a person to a case.
- Named concerns carry a server-verified identity, so nobody can send in someone else's name.
- Two-way follow-up for both kinds through a case number and a secret key.
- The ombudsperson role is the mailbox, not an employee account. Handover = mailbox handover.

## Non-goals (v1)

- Attachments (core group decides; ~2 extra days if wanted, sealed the same way).
- Phone/IVR line, multiple ombudspersons, a second recipient for concerns about the ombudsperson (core group
  decides who; would be a second key pair later).
- Analytics or reporting on cases beyond counts.

## Anti-goals (a failure even if it works)

- The ombudsperson's employee code appears anywhere: a module grant, an `employee_modules` row, an `audit_log`
  row, a notification, a role, a comment, a commit.
- Any server-side record links an anonymous case to an employee, a session, or an IP.
- Content readable by anyone with database or Supabase dashboard access.
- A "forgot key" reset path. Any reset IT can perform is a way for IT to read.

## Approaches considered

| | What | Trade-off |
|---|---|---|
| A. Database rules only | Plain text in Postgres, RLS limits reads to the ombuds account | ~3–4 days. Anyone with owner access (SQL editor, service key) can read every case. |
| **B. Sealed in the browser (chosen)** | Every message encrypted client-side to the ombudsperson's public key; DB stores ciphertext | ~6–7 days. Nobody else can read, not even IT or Supabase. Lose passphrase and recovery key = cases unreadable forever. |
| C. Outside hotline SaaS | NAVEX / EQS / Whispli etc. | Fully independent, but paid, separate login, not inside Cyra. |

Adrian chose B on 12 Dec 2026: "even IT can't read" has to be true, not promised.

The ombudsperson signs in through a separate account for the mailbox, not via an SW_ADMIN module grant on their
employee code. Reason: SW_ADMIN is a shared login, a grant writes `employee_modules` and `audit_log` rows, and
`module_granted_notify` pushes a "New module" notification to the grantee. Each one would expose the identity.

## Design

### Where it lives

- UI and the one server function: **cyrix-platform** (the portal).
  - `/speak-up` — send a concern, or check a case.
  - `/ombuds` — the ombudsperson inbox.
- Schema migration: **Cyrix-KPI** `supabase/migrations/` next number (the shared Mumbai DB's migrations live there).
  Applied after office hours with Adrian's OK, with `lock_timeout`.

### Crypto (libsodium, `libsodium-wrappers-sumo`)

- **Ombudsperson key pair** (X25519), generated in the ombudsperson's browser at first setup.
  - Public key stored in `ombuds.config`.
  - Private key stored twice, each wrapped with `crypto_secretbox` under a key from `crypto_pwhash` (Argon2id,
    moderate limits, random salt): once under the passphrase, once under a random recovery code shown once and
    printed. Neither the passphrase nor the recovery code ever leaves the browser.
- **Reporter → ombudsperson**: `crypto_box_seal(message, ombuds_public_key)`.
- **Case number and case secret**: at submission the browser generates both (the secret about 16 characters from an
  unambiguous alphabet; both shown once). The server only checks the case number is unused and answers 409 so the
  browser can pick another. From the secret, via Argon2id with the case number as salt context, it derives:
  - a **reporter key pair**, public half stored on the case, so replies are sealed to the reporter and IT cannot read
    them either;
  - an **access token**, stored only as a hash (`pin_hash`), used to fetch the case's messages.
  A generated high-entropy secret, not a 6-digit PIN: the DB holds material an insider could brute-force offline.
- **Ombudsperson → reporter**: `crypto_box_seal(reply, reporter_public_key)`. The ombudsperson can still re-read
  their own replies: store a second copy sealed to the ombudsperson key.

### Sending

All sends go through one Vercel function, `api/speak-up.js`. It holds no service key (the portal deliberately holds none for the shared DB); it calls narrow definer RPCs with the anon key plus a relay secret (`SPEAKUP_RELAY_KEY`, also in Supabase Vault) that the RPCs check, so they can't be called from anywhere else. Not a direct browser→Supabase
call, because Supabase's API logs record the client IP; through the function Supabase only sees Vercel's IP.

- **Anonymous**: the browser sends no `Authorization` header. Body = sealed message + reporter public key +
  access-token hash. The function inserts and returns the case number.
- **Named**: the browser sends its session token. The function verifies it with GoTrue, looks up the employee's
  name and code, seals a stamp `Verified sender: <name> (<code>)` to the ombudsperson public key itself (public key
  is public, so the server can seal), stores the stamp alongside the message, and forgets the identity. No
  employee id column exists on any ombuds table.
- The function logs nothing about the request (no `console.log` of body, headers, token or IP) and returns generic
  errors.
- Abuse: a Vercel firewall rate-limit rule on `/api/speak-up` (e.g. 10 per hour per IP), configured in the
  dashboard, so the function itself never sees or stores IPs.

### Reading as a reporter

`/speak-up` → Check my case → case number + secret. Browser derives the access token and key pair, calls the same
function (no `Authorization`), which compares the hash and returns ciphertexts. Browser decrypts replies locally.
Reporter can send a follow-up the same way.

### The ombudsperson

- A Supabase Auth user `ombudsperson@cyrix.in`, created once by Adrian. Not in `employees`, no
  `employee_modules`, no tile. Its auth uid goes into `ombuds.config.ombuds_uid`.
- Sign-in by email OTP (`signInWithOtp`, `shouldCreateUser: false`), using the same SMTP the portal's
  `password-otp` path already uses.
- `/ombuds` uses its **own Supabase client with a separate `storageKey`** (e.g. `cyrix.ombuds`), so it never
  replaces or reads the employee session in the same browser.
- Idle sign-out after 15 minutes; decrypted content held in memory only, never in `localStorage` or IndexedDB.
- Inbox: case list (case number, day received, status, unread), thread view, reply, ask a question, close.
- New-case notice: email to the mailbox with no content, only "A new case is waiting" and the `/ombuds` link.
  Sent by the function after insert (or a DB trigger + existing mail edge function; builder's call).
- Guide for the ombudsperson (one page): use the inbox from a phone on mobile data rather than the office Wi-Fi,
  so Supabase auth logs never show the ombuds account and their employee account on the same IP.

### Data model (schema `ombuds`)

- `ombuds.config` — single row: `ombuds_uid uuid`, `notify_to text` (the mailbox; a test address during preview), `public_key bytea`, `wrapped_key_pass bytea`, `salt_pass`,
  `wrapped_key_recovery bytea`, `salt_recovery`, `updated_at`.
- `ombuds.cases` — `id uuid`, `case_no text unique` (short, unguessable, e.g. `SU-7K4Q-92XM`), `kind`
  (`named`|`anonymous`), `reporter_public_key bytea`, `pin_hash text`, `status` (`new`|`open`|`waiting`|`closed`),
  `received_on date` (day only; a timestamp could be lined up against other activity), `closed_on date`.
- `ombuds.messages` — `id`, `case_id`, `author` (`reporter`|`ombuds`), `sealed bytea`, `sealed_for_ombuds bytea`
  (ombuds copy of its own replies), `sent_on date`, `seq int` for ordering.
- RLS on, **no policies for anon or authenticated** on cases/messages, and the `ombuds` schema is not exposed to
  the API: only relay-checked RPCs and `security definer` functions that check `auth.uid() = ombuds.config.ombuds_uid` can touch them. The ombudsperson
  reads via those definer functions; config's public key is readable by anyone (needed to seal).
- No triggers that write to `audit_log` or notifications from this schema.

### Keeping the rest of the portal quiet

- No module, tile or `employee_modules` row for Speak Up; it is a menu entry for everyone.
- Both routes skip error reporting (`reportErrors`), push registration, and anything that feeds Ops
  "People online" or usage stats. Builder to confirm exactly how People online is derived and prove the routes add
  nothing to it.
- Opening `/speak-up` makes no authenticated request at all until the person chooses Send with my name.

### Who can send

The page sits behind the portal sign-in like every other page, but an anonymous send cannot prove its sender is
staff without identifying them. Accepted (my call): the anonymous endpoint is open, protected by the rate limit,
and the ombudsperson can close junk cases.

## Decided, as decided

- Approach B, sealed messages (Adrian, 12 Dec).
- Separate ombuds login via the mailbox, not a grant on an employee account (Adrian, 12 Dec).
- Two profiles are not a burden: employee life unchanged; ombuds sign-in only from the email link, by OTP.

## Left to the builder

- Exact Argon2id limits (tune so derivation is ~1 s on a mid-range Android phone).
- Case number format and alphabet.
- Whether the new-case email is sent from the function or a trigger, reusing the existing mail path.
- Menu placement and copy, following the nav kit.
- Tests: crypto round trips (seal/open, wrap/unwrap with passphrase and recovery code, reporter key derivation is
  deterministic), function rejects named sends with an invalid token, anonymous path never reads `Authorization`.

## Waiting on the core group

Lost-key acceptance and who holds a sealed copy of the recovery key; recipient for concerns about the
ombudsperson; response times; no-retaliation policy; retention period; attachments yes/no.
