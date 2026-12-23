# Lcd and Led Care — Cloudflare eBook delivery

This branch contains the Worker source and D1 schema for payment-verified eBook delivery. It is not live until Cloudflare resources, secrets, and the Razorpay webhook are configured and tested.

## Worker
- Worker name: `lcd-led-care-delivery`
- Project root: `cloudflare-delivery`
- Entry point: `src/index.js`
- Routes: `POST /razorpay/webhook`, `GET /download`
- Razorpay event: `payment_link.paid`
- Expected price: INR 499 (49900 paise)

## Required Cloudflare resources
1. Create D1 database `lcd-led-care-orders` and execute `schema.sql`.
2. Create a private R2 bucket `lcd-led-care-private-books`; upload the final PDF as `ebook.pdf`.
3. Bind D1 as `DB` and R2 as `BOOKS` in Worker settings.
4. Add Worker secrets:
   - `RAZORPAY_WEBHOOK_SECRET`
   - `DOWNLOAD_TOKEN_SECRET` (long random secret)
   - `RESEND_API_KEY`
5. Add Worker variables:
   - `DOWNLOAD_ORIGIN` = the deployed Worker origin (https://...workers.dev)
   - `EMAIL_FROM` = sender address verified in Resend
   - `PRICE_PAISE` = `49900` (already in wrangler.toml)
   - `BOOK_OBJECT_KEY` = `ebook.pdf` (already in wrangler.toml)
6. In Razorpay Dashboard configure webhook URL:
   `https://YOUR-WORKER-DOMAIN/razorpay/webhook`
   Subscribe to `payment_link.paid` and use the same webhook secret in Cloudflare.

## Important
- Never put API keys, webhook secrets, customer data, or the PDF in GitHub or chat.
- The Worker verifies the raw request body using `X-Razorpay-Signature`.
- It checks the payment-link amount and currency, uses D1 to prevent repeat delivery, and issues a seven-day download token.
- The Razorpay Payment Link checkout must collect the customer's email. If the webhook payload has no email, delivery fails safely rather than sending the book to an unknown address.
- Run test-mode webhook tests before switching to live payments.
- WhatsApp auto-delivery is not configured.
