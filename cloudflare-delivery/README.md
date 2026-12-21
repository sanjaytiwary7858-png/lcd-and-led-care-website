# Lcd and Led Care — Cloudflare delivery setup

This is a **deployment scaffold**, not a live payment system yet. The public website is unchanged. This branch is separate from `main`.

## What it is designed to do
- Accept only Razorpay `payment_link.paid` webhooks.
- Verify `X-Razorpay-Signature` using the webhook secret and raw request body.
- Record each payment-link order once in D1.
- Keep the PDF in a private R2 bucket.
- Email a seven-day download link through Resend.
- Serve the PDF only after checking the token against D1.

## Important status / limitations
- No secrets, customer records, or PDF are stored in this repository.
- No Worker has been deployed and no Razorpay webhook has been configured.
- Email delivery needs a verified sending domain and Resend API key.
- WhatsApp auto-delivery is deliberately **not enabled yet**. We must add an explicit WhatsApp opt-in and an approved Meta template before sending promotional/utility messages.
- The current Razorpay checkout must be tested to confirm that its paid webhook payload includes the customer email. The Worker fails closed if email is missing.
- This first version uses a seven-day token and should be security-reviewed and tested with Razorpay test events before live payments.

## Cloudflare resources to create
1. Worker named `lcd-led-care-delivery`.
2. D1 database named `lcd-led-care-orders`; apply `schema.sql`.
3. Private R2 bucket named `lcd-led-care-private-books`; upload the final PDF as `ebook.pdf`.
4. Bind D1 as `DB`, R2 as `BOOKS`.
5. Add Worker secrets `RAZORPAY_WEBHOOK_SECRET`, `DOWNLOAD_TOKEN_SECRET` (a long random value), and `RESEND_API_KEY`.
6. Add variables `BOOK_OBJECT_KEY=ebook.pdf`, `DOWNLOAD_ORIGIN=https://YOUR-WORKER-DOMAIN`, and `EMAIL_FROM=Your verified sender <sales@YOUR-DOMAIN>`.
7. Add Razorpay webhook URL `https://YOUR-WORKER-DOMAIN/razorpay/webhook` and subscribe to `payment_link.paid`.

Do not put secrets in GitHub, website HTML, chat, or screenshots.

## Files
- `src/index.js`: Worker implementation.
- `schema.sql`: D1 schema.
- `wrangler.toml.example`: binding/config example.
