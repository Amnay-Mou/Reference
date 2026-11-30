# Phase 9 — Gmail SMTP & External Recurring Invoice Scheduling Guide

This document describes how to configure real email delivery via **Gmail SMTP (Nodemailer)** and schedule automatic recurring invoice processing via an **external cron** calling the secured HTTP endpoint.

---

## 1. Environment Variables Reference

Configure these server-only variables in `.env` (local) or your hosting provider's secret store (production). **Never** prefix secrets with `NEXT_PUBLIC_` and **never** commit `.env` to version control.

| Variable | Required | Description |
| :--- | :--- | :--- |
| `EMAIL_PROVIDER` | Yes | `"gmail"` for real Gmail SMTP delivery, or `"mock"` for in-memory simulation (`MOCK_SENT`). Missing or unsupported values fail explicitly. |
| `GMAIL_USER` | When `gmail` | Authenticated Gmail address (e.g. `billing@gmail.com` or Google Workspace address). |
| `GMAIL_APP_PASSWORD` | When `gmail` | 16-character **Google App Password** (never your normal Google account password). |
| `EMAIL_FROM` | Optional | Sender email address. Defaults to `GMAIL_USER` if omitted. Should normally match `GMAIL_USER` to satisfy Gmail SPF/DMARC checks. |
| `GMAIL_SMTP_PORT` | Optional | `465` (TLS, default) or `587` (STARTTLS). |
| `CRON_SECRET` | Yes (for cron) | High-entropy random secret used to authenticate `POST /api/recurring-invoices/process`. Generate with `openssl rand -hex 32`. |
| `APP_BASE_URL` | Optional | Public base URL of the deployed app (e.g. `https://billing.example.com` or `http://localhost:3000`). |

---

## 2. Google App Password Prerequisites & Setup

Gmail no longer permits standard account passwords for third-party SMTP clients.

1. Enable **2-Step Verification** on the Google Account used for sending.
   - Note: Some Google Workspace organizations disable App Passwords at the domain administrator level. If the App Passwords option is unavailable, ask your Workspace admin or use an eligible account.
2. Open **Google Account → Security → 2-Step Verification → App passwords**.
3. Create a new App Password (e.g., named `Refrens Invoicing`).
4. Copy the 16-character password into `GMAIL_APP_PASSWORD` in `.env` (no spaces required).
5. Restart the Next.js server so the updated `.env` is loaded.

---

## 3. Local Development Setup

1. Copy `.env.example` to `.env` (preserving your existing `DATABASE_URL`).
2. To test **without sending real emails**, set `EMAIL_PROVIDER=mock` (delivery records will be logged as `MOCK_SENT`).
3. To test **real Gmail SMTP**, set `EMAIL_PROVIDER=gmail`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `EMAIL_FROM`, and `CRON_SECRET`.
4. To trigger scheduled processing locally from a terminal:
   ```bash
   curl -X POST "http://localhost:3000/api/recurring-invoices/process" \
     -H "Authorization: Bearer $CRON_SECRET"
   ```
5. You can also click **Process Due Invoices** or **Generate Invoice Now** in `/invoices/recurring`.

---

## 4. External Cron Endpoint & Security

- **Endpoint:** `POST {APP_BASE_URL}/api/recurring-invoices/process`
- **Authentication:** `Authorization: Bearer {CRON_SECRET}` (validated in constant time via `crypto.timingSafeEqual`).
- **HTTP Methods:** Only `POST` triggers processing; `GET` returns `405 Method Not Allowed`.
- **Missing `CRON_SECRET`:** Returns `503 Service Unavailable`.
- **Invalid/Missing Token:** Returns `401 Unauthorized`.
- **Recommended Interval:** Every **15 minutes** (`*/15 * * * *`). Because the engine uses per-profile lease locks and per-occurrence idempotency keys, repeated or concurrent invocations are safe.
- **Note on Single-Tenant UI Endpoints:** The manual UI buttons (**Process Due Invoices**, **Generate Invoice Now**) call `PUT /api/recurring-invoices`. Consistent with the rest of this standalone application (which defers multi-user login/RBAC to a future phase), protect the application behind network/reverse-proxy authentication if exposed on the public internet.

### Portable Scheduler Examples

#### A. Generic External Cron Service (cron-job.org, EasyCron, etc.)
- **URL:** `https://your-domain.com/api/recurring-invoices/process`
- **Method:** `POST`
- **Headers:** `Authorization: Bearer <YOUR_CRON_SECRET>`
- **Schedule:** `*/15 * * * *`

#### B. Linux `crontab` (Self-hosted VPS)
```cron
*/15 * * * * curl -fsS -X POST "https://your-domain.com/api/recurring-invoices/process" -H "Authorization: Bearer YOUR_CRON_SECRET" >/dev/null 2>&1
```

#### C. GitHub Actions Scheduled Workflow
```yaml
name: Process Due Recurring Invoices
on:
  schedule:
    - cron: "*/15 * * * *"
  workflow_dispatch:

jobs:
  trigger-recurring:
    runs-on: ubuntu-latest
    steps:
      - name: Call recurring invoices endpoint
        run: |
          curl -fsS -X POST "${{ secrets.APP_BASE_URL }}/api/recurring-invoices/process" \
            -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}"
```

#### D. Vercel Cron (`vercel.json` — only if hosted on Vercel)
```json
{
  "crons": [
    {
      "path": "/api/recurring-invoices/process",
      "schedule": "*/15 * * * *"
    }
  ]
}
```
*(Note: Vercel Cron sends `GET` by default on Hobby/Pro unless configured with `CRON_SECRET` header via a worker or GitHub Actions `POST`; this endpoint intentionally enforces `POST`.)*

---

## 5. Email Audit & Retry Behavior

- **Statuses:**
  - `PENDING`: Delivery attempt started.
  - `SENT`: Accepted by real Gmail SMTP server (`smtp.gmail.com`). Note that SMTP acceptance confirms handoff to Gmail, not final recipient inbox placement.
  - `MOCK_SENT`: Simulated in-memory delivery (`EMAIL_PROVIDER=mock`). Never represents real delivery.
  - `FAILED`: Configuration error, invalid/missing recipient, or SMTP rejection/timeout. Sanitized reason is stored in `errorMessage`.
- **Invoice Preservation:** Email failures **never** roll back or prevent invoice creation.
- **Retry:** Clicking **Retry** in the Email Audit drawer (or `POST /api/email` with `{ action: "retry", deliveryId }`) updates the **original** `EmailDeliveryRecord`, increments `attemptCount`, reuses the existing invoice and PDF attachment, and blocks retries on already `SENT` records.

---

## 6. Troubleshooting Common Gmail Errors

- **`Gmail SMTP authentication failed (535)`:** You used your normal Google password instead of a 16-character App Password, or 2-Step Verification is disabled.
- **`Gmail SMTP configuration incomplete`:** `EMAIL_PROVIDER=gmail` is set, but `GMAIL_USER` or `GMAIL_APP_PASSWORD` is missing. Check `.env` and restart the server.
- **`Recipient address rejected (550)`:** The client's email address does not exist or is malformed. Update the recipient on the client/profile and click **Retry**.
- **`SMTP connection dropped during transmission`:** Ambiguous network interruption after sending data. Check the sender's Gmail Sent folder before retrying to avoid sending a duplicate email.
