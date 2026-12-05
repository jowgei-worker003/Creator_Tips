# Gratilo Production Deployment Runbook (`gratilo.co.ke`)

## 1. Existing HostAfrica DNS Snapshot (Preserved Baseline)

Recorded from HostAfrica (`dan1.host-ww.net` – `dan4.host-ww.net`) prior to Cloud Run domain cutover:

- `NS`: `dan1.host-ww.net`, `dan2.host-ww.net`, `dan3.host-ww.net`, `dan4.host-ww.net` (TTL `3600`)
- `A`: `@`, `www`, `ftp`, `mail`, `pop`, `smtp` → `102.218.215.41` (TTL `3600`)
- `TXT` (`@`): `v=spf1 +a +mx +include:spf.host-ww.net +include:spf.antispamcloud.com ip4:169.255.59.142 ~all`

> **CRITICAL:** Never delete `mail`, `pop`, `smtp`, `ftp`, `NS`, or the `SPF` TXT record when updating web DNS records for `gratilo.co.ke` and `www.gratilo.co.ke`.

---

## 2. Database Migration Order (Existing Cloud SQL `starlit-citadel-9h7sp:europe-west2:ai-studio-6cba77e9`)

1. Take an on-demand Cloud SQL backup before applying changes:
   ```bash
   gcloud sql backups create --instance=ai-studio-6cba77e9 --project=starlit-citadel-9h7sp
   ```
2. Apply `supabase/migrations/003_acknowledgement_and_schema_sync.sql` (purely additive `ADD COLUMN IF NOT EXISTS` statements; preserves all historical creators, transactions, audit logs, and payment events).
3. Verify existing creators (`Sarah`, `Sierra`, `Amara`) and transaction counts match pre-migration counts before deploying new traffic.

---

## 3. Google Secret Manager & Environment Configuration

Store sensitive server credentials in Google Secret Manager (project `starlit-citadel-9h7sp`):

- `SQL_HOST` (`/cloudsql/starlit-citadel-9h7sp:europe-west2:ai-studio-6cba77e9`)
- `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`
- `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`
- `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`
- `CANCEL_TOKEN_SECRET` (random 32+ byte hex secret)

Non-secret Cloud Run env vars:
- `NODE_ENV=production`
- `APP_URL=https://gratilo.co.ke`
- `OWNER_EMAIL=gmuraguri75@gmail.com`
- `PAYPAL_MODE=live`
- `PAYPAL_TEMPORARILY_PAUSED=true` (while PayPal verification is pending)
- `SUPABASE_STORAGE_BUCKET=creator-images`
- `TELEGRAM_BOT_USERNAME=<your_bot_username>`

---

## 4. Build & Deploy to Google Cloud Run (`europe-west2`)

```bash
gcloud config set account gmuraguri75@gmail.com
gcloud config set project starlit-citadel-9h7sp

gcloud run deploy gratilo \
  --source . \
  --region europe-west2 \
  --platform managed \
  --allow-unauthenticated \
  --add-cloudsql-instances starlit-citadel-9h7sp:europe-west2:ai-studio-6cba77e9 \
  --set-env-vars="NODE_ENV=production,APP_URL=https://gratilo.co.ke,OWNER_EMAIL=gmuraguri75@gmail.com,PAYPAL_MODE=live,SUPABASE_STORAGE_BUCKET=creator-images"
```

*(Bind secrets via `--set-secrets=...` referencing Secret Manager entries above.)*

---

## 5. Custom Domain, HTTPS, Auth & Webhooks

1. **Google Cloud Run Domain Mapping:**
   - Map `gratilo.co.ke` and `www.gratilo.co.ke` in Cloud Run (`europe-west2`), verify ownership via Google Search Console `TXT` record in HostAfrica DNS, and apply **only** the exact `A` / `AAAA` / `CNAME` records returned by Cloud Run for `@` and `www`.
   - Wait for managed TLS certificate provisioning to report `Active` for both `gratilo.co.ke` and `www.gratilo.co.ke`.
2. **Firebase Authentication:**
   - In Firebase Console (`starlit-citadel-9h7sp`) → **Authentication → Settings → Authorized domains**, add `gratilo.co.ke` and `www.gratilo.co.ke`.
3. **Paystack Production Webhook:**
   - In Paystack Dashboard → **Settings → API Keys & Webhooks**, set Webhook URL to `https://gratilo.co.ke/api/webhooks/paystack`.
4. **Telegram Discovery Bot Webhook:**
   - Once `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, and `TELEGRAM_WEBHOOK_SECRET` are attached to Cloud Run, open **Admin → Payments → Register Telegram Webhook** (or call `POST /api/admin/telegram/webhook`).
