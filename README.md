# Gratilo (`gratilo.co.ke`)

A centrally managed, mobile-first multi-creator tipping and appreciation platform. Each creator gets an individual public page (`https://gratilo.co.ke/<slug>`) optimized for Android Chrome and Telegram link sharing, while all payments are processed centrally through the platform owner's approved merchant account with server-side verification, role-based staff access, and PostgreSQL persistence.

## Architecture Overview

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4 (`Fraunces` display + `Plus Jakarta Sans` body + `JetBrains Mono` tabular figures).
- **Backend**: Express + TypeScript (`server.ts`) providing REST APIs, Paystack server-side initialization/verification, HMAC-SHA512 webhook handling, multipart creator image uploads (max 5 photos/creator), and dynamic server-side Open Graph / Telegram preview meta injection on `/:slug`.
- **Database**: PostgreSQL (Cloud SQL via Drizzle ORM in AI Studio; portable SQL migration with Row-Level Security included in `supabase/migrations/001_initial_schema.sql` for Supabase deployments).
- **Authentication & RBAC**: Firebase Auth (Google Sign-In) with server-verified ID tokens, distinguishing `OWNER / SUPER ADMIN` from `STAFF / CREATOR MANAGER` with granular configurable permissions.

## Database Schema (14 Normalized Tables)

1. `profiles` — Authenticated user profiles linked to Auth UID
2. `roles` — `owner` and `staff` role definitions
3. `permissions` — Canonical permission catalog
4. `admin_users` — Primary platform owner / super admin records
5. `staff_users` — Delegated staff with granular `permissions_json`
6. `creator_profiles` — Creator pages, unique slugs, status (`active`, `inactive`, `archived`), soft delete
7. `creator_images` — Strictly creator-scoped photos (max 5 enforced server-side & client-side)
8. `appreciation_categories` — Configurable warm appreciation gestures
9. `payment_providers` — Public Paystack & PayPal settings and health status (no secret keys stored in DB)
10. `supported_currencies` — Dynamic ISO 4217 capabilities per provider with min/max bounds
11. `tip_transactions` — Creator-attributed financial records (`ON DELETE RESTRICT` prevents cascade deletion)
12. `payment_events` — Idempotent webhook & verification audit trail (`provider_event_id` unique constraint)
13. `platform_settings` — Centralized brand identity (`siteName`, `domain`, `tagline`, `contactEmail`, `primaryColor`)
14. `audit_logs` — Immutable administrative and staff action log

## Required Environment Variables

See `.env.example` (never commit real secrets):

| Variable | Required | Purpose |
| --- | --- | --- |
| `APP_URL` | Recommended | Public base URL (`https://gratilo.co.ke`) used for callbacks & canonical Open Graph tags |
| `OWNER_EMAIL` | Recommended | Primary Google account email granted `OWNER / SUPER ADMIN` access |
| `PAYSTACK_SECRET_KEY` | For live/test checkout | Paystack server secret key (`sk_test_...` or `sk_live_...`). Never expose to frontend. |
| `PAYSTACK_PUBLIC_KEY` | Optional | Paystack public key (`pk_test_...` or `pk_live_...`) |
| `PAYSTACK_WEBHOOK_SECRET` | Optional | Defaults to `PAYSTACK_SECRET_KEY` for HMAC-SHA512 `x-paystack-signature` checks |
| `PAYPAL_CLIENT_ID` | For PayPal Checkout | PayPal Developer Dashboard Live REST App Client ID (`basic_Gradilo`). Kept server-side. |
| `PAYPAL_CLIENT_SECRET` | For PayPal Checkout | PayPal Developer Dashboard Live REST App Client Secret. NEVER expose to frontend. |
| `PAYPAL_WEBHOOK_ID` | For PayPal Webhooks | REST Webhook ID generated AFTER registering `/api/webhooks/paypal` in PayPal Developer Dashboard (NOT NVP/SOAP credentials or Client ID/Secret). |
| `PAYPAL_MODE` | Required (`live`) | `live` (`api-m.paypal.com`) or `sandbox` (`api-m.sandbox.paypal.com`) |

## Payment Configuration Instructions

1. **Paystack (Primary Kenyan Merchant Processor)**
   - Add `PAYSTACK_SECRET_KEY` (start with `sk_test_...` during staging) in your server secrets.
   - Sign in to `/admin` as the Owner and open **Payments**.
   - Copy the **Paystack Webhook URL** (`https://gratilo.co.ke/api/webhooks/paystack`) and paste it into your Paystack Dashboard under **Settings → API Keys & Webhooks**.
   - Click **Test Paystack Connection** to verify connectivity before enabling live mode.
   - Enable only the currencies genuinely activated on your Paystack merchant account in the **Supported Currencies** matrix.
2. **PayPal Business Checkout (Official REST Orders API v2 — App: `basic_Gradilo`)**
   - Add `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, and `PAYPAL_MODE=live` in server environment secrets.
   - Open PayPal Developer Dashboard → **Live** → **Apps & Credentials** → `basic_Gradilo` → **Live Webhooks** → **Add Webhook**.
   - Register the exact public HTTPS webhook URL (`https://<your-domain>/api/webhooks/paypal`) and subscribe to: `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED`, `PAYMENT.CAPTURE.REFUNDED`, and `CHECKOUT.ORDER.APPROVED`.
   - Copy the generated **Webhook ID** from PayPal and store it in `PAYPAL_WEBHOOK_ID` on the server.
   - Click **Test PayPal API Connection** in **Admin → Payments** to verify OAuth2 connectivity and webhook readiness.

## Admin & Staff Setup

1. Open `/admin` and click **Continue with Google** using the owner account (`OWNER_EMAIL`).
2. Use **ADD NEW CREATOR** to create individual pages (e.g., `/sarah`, `/sierra`), upload up to 5 photos per creator, and copy their shareable Telegram link.
3. Under **Staff & Roles**, add trusted team members by Google email and select only the permissions they need. Staff can never access payment secrets, staff management, audit logs, or delete financial records.

## Running Automated Tests

```bash
npx --yes tsx --test tests/unit/gratilo.test.ts
```

## Backup & Recovery

- Financial records in `tip_transactions` use `ON DELETE RESTRICT` against `creator_profiles` so deleting a creator with transaction history safely soft-archives the profile instead of deleting financial history.
- Use **Admin → Transactions → Download CSV** for periodic accounting exports alongside automated PostgreSQL point-in-time backups.
- For Supabase deployments, apply `supabase/migrations/001_initial_schema.sql` via `supabase db push` or the Supabase SQL Editor.
