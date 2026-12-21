/**
 * Lcd and Led Care — payment-verified eBook delivery
 * Deploy as a Cloudflare Worker. Never put secrets in this file or GitHub.
 *
 * Required bindings:
 *   D1 database: DB
 *   R2 bucket: BOOKS
 *   Secrets: RAZORPAY_WEBHOOK_SECRET, RESEND_API_KEY
 *   Variables: BOOK_OBJECT_KEY, DOWNLOAD_ORIGIN, EMAIL_FROM
 *
 * Webhook event: payment_link.paid
 */
const enc = new TextEncoder();

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(value));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function sendEmail(env, to, link) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [to],
      subject: "Your Lcd and Led Care eBook is ready",
      html: `<p>Thank you for purchasing <strong>Lcd and Led Care</strong>.</p><p>Your secure eBook download link:</p><p><a href="${link}">Download your eBook</a></p><p>This link expires in 7 days. Please keep it private.</p>`
    })
  });
  if (!response.ok) throw new Error("Email provider rejected the delivery");
}
async function deliverPayment(env, payload) {
  const pl = payload?.payload?.payment_link?.entity;
  const payment = payload?.payload?.payment?.entity;
  if (!pl || pl.status !== "paid") throw new Error("Missing paid payment link details");
  const paymentId = payment?.id || pl?.id;
  const orderId = pl.id;
  const email = pl.customer_details?.email || payment?.email;
  if (!paymentId || !orderId || !email) throw new Error("Payment payload is missing a payment ID, link ID, or customer email");

  const existing = await env.DB.prepare("SELECT * FROM deliveries WHERE order_id = ?").bind(orderId).first();
  let token = existing?.token_plain;
  let tokenHash = existing?.token_hash;
  let expiresAt = existing?.expires_at;
  if (!existing) {
    token = randomToken();
    tokenHash = await sha256Hex(token);
    expiresAt = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
    await env.DB.prepare(
      "INSERT OR IGNORE INTO deliveries (order_id, payment_id, email, token_hash, token_plain, expires_at, email_sent, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)"
    ).bind(orderId, paymentId, email, tokenHash, token, expiresAt, Math.floor(Date.now() / 1000)).run();
  }
  const row = await env.DB.prepare("SELECT * FROM deliveries WHERE order_id = ?").bind(orderId).first();
  if (!row) throw new Error("Could not save delivery record");
  const downloadLink = `${env.DOWNLOAD_ORIGIN.replace(/\/$/, "")}/download?token=${encodeURIComponent(row.token_plain)}`;
  if (!row.email_sent) {
    await sendEmail(env, row.email, downloadLink);
    await env.DB.prepare("UPDATE deliveries SET email_sent = 1 WHERE order_id = ?").bind(orderId).run();
  }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json({ ok: true, service: "lcd-led-care-delivery" });
    if (request.method === "GET" && url.pathname === "/download") {
      const token = url.searchParams.get("token") || "";
      if (!/^[a-f0-9]{64}$/.test(token)) return new Response("Invalid or expired link", { status: 404 });
      const tokenHash = await sha256Hex(token);
      const row = await env.DB.prepare("SELECT expires_at FROM deliveries WHERE token_hash = ?").bind(tokenHash).first();
      if (!row || row.expires_at < Math.floor(Date.now() / 1000)) return new Response("This download link has expired. Please contact support.", { status: 410 });
      const object = await env.BOOKS.get(env.BOOK_OBJECT_KEY || "ebook.pdf");
      if (!object) return new Response("eBook file is not available yet.", { status: 503 });
      return new Response(object.body, {
        headers: {
          "content-type": "application/pdf",
          "content-disposition": 'attachment; filename="Lcd-and-Led-Care-eBook.pdf"',
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff"
        }
      });
    }
    if (request.method === "POST" && url.pathname === "/razorpay/webhook") {
      const raw = await request.text();
      const signature = request.headers.get("x-razorpay-signature") || "";
      const expected = await hmacHex(env.RAZORPAY_WEBHOOK_SECRET, raw);
      if (!timingSafeEqual(signature, expected)) return json({ error: "Invalid webhook signature" }, 401);
      let event;
      try { event = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
      if (event.event !== "payment_link.paid") return json({ received: true, ignored: true });
      try {
        await deliverPayment(env, event);
        return json({ received: true, delivered: true });
      } catch (error) {
        return json({ received: true, delivered: false, error: error.message }, 500);
      }
    }
    return json({ error: "Not found" }, 404);
  }
};