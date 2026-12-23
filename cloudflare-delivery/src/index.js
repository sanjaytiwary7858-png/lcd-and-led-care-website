/**
 * Lcd and Led Care — verified Razorpay Payment Link eBook delivery.
 * Secrets are configured in Cloudflare, never committed to Git.
 */
const encoder = new TextEncoder();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}
function hex(bytes) {
  return [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, "0")).join("");
}
async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}
async function sha256Hex(message) {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(message)));
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function sendEmail(env, to, link) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [to],
      subject: "Your Lcd and Led Care eBook is ready",
      html: `<p>Thank you for purchasing <strong>Lcd and Led Care</strong>.</p><p>Your secure eBook download link:</p><p><a href="${link}">Download your eBook</a></p><p>This link expires in 7 days. Please keep it private.</p>`
    })
  });
  if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
}
async function handleWebhook(request, env) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature") || "";
  const expected = await hmacHex(env.RAZORPAY_WEBHOOK_SECRET, rawBody);
  if (!safeEqual(signature, expected)) return json({ error: "Invalid webhook signature" }, 401);

  let event;
  try { event = JSON.parse(rawBody); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (event.event !== "payment_link.paid") return json({ received: true, ignored: true });
  const pl = event.payload?.payment_link?.entity;
  const payment = event.payload?.payment?.entity;
  if (!pl || pl.status !== "paid") return json({ error: "Payment link is not paid" }, 400);

  const expectedAmount = Number(env.PRICE_PAISE || "49900");
  if (pl.currency !== "INR" || Number(pl.amount) !== expectedAmount || Number(pl.amount_paid) < expectedAmount) {
    return json({ error: "Payment amount or currency does not match the eBook price" }, 400);
  }
  if (payment && payment.status !== "captured") return json({ error: "Payment is not captured" }, 400);

  const eventId = request.headers.get("x-razorpay-event-id");
  const orderId = pl.id;
  const paymentId = payment?.id;
  const email = pl.customer?.email || payment?.email;
  if (!eventId || !orderId || !paymentId || !email) {
    return json({ error: "Webhook is missing event ID, payment ID, or customer email" }, 400);
  }

  const token = await hmacHex(env.DOWNLOAD_TOKEN_SECRET, orderId);
  const tokenHash = await sha256Hex(token);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + 7 * 24 * 60 * 60;

  await env.DB.prepare(
    "INSERT OR IGNORE INTO deliveries (order_id, payment_id, event_id, email, token_hash, expires_at, delivery_status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)"
  ).bind(orderId, paymentId, eventId, email, tokenHash, expiresAt, now).run();

  const row = await env.DB.prepare("SELECT * FROM deliveries WHERE order_id = ?").bind(orderId).first();
  if (!row) return json({ error: "Could not save delivery record" }, 500);
  if (row.delivery_status === "sent") return json({ received: true, duplicate: true });
  if (row.delivery_status === "sending") return json({ received: true, processing: true });

  const claim = await env.DB.prepare(
    "UPDATE deliveries SET delivery_status = 'sending' WHERE order_id = ? AND delivery_status = 'pending'"
  ).bind(orderId).run();
  if (!claim.meta?.changes) return json({ received: true, processing: true });

  const origin = env.DOWNLOAD_ORIGIN.replace(/\/$/, "");
  const link = `${origin}/download?token=${encodeURIComponent(token)}`;
  try {
    await sendEmail(env, email, link);
    await env.DB.prepare("UPDATE deliveries SET delivery_status = 'sent', email_sent = 1 WHERE order_id = ?").bind(orderId).run();
    return json({ received: true, delivered: true });
  } catch (error) {
    await env.DB.prepare("UPDATE deliveries SET delivery_status = 'pending' WHERE order_id = ? AND delivery_status = 'sending'").bind(orderId).run();
    return json({ error: "Email delivery failed; Razorpay may retry this webhook" }, 502);
  }
}
async function handleDownload(request, env) {
  const token = new URL(request.url).searchParams.get("token") || "";
  if (!token) return new Response("Download link is missing.", { status: 400 });
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    "SELECT email, expires_at FROM deliveries WHERE token_hash = ? AND delivery_status = 'sent'"
  ).bind(tokenHash).first();
  if (!row || row.expires_at < Math.floor(Date.now() / 1000)) {
    return new Response("This download link is invalid or has expired.", { status: 403 });
  }
  const object = await env.BOOKS.get(env.BOOK_OBJECT_KEY || "ebook.pdf");
  if (!object) return new Response("The eBook file is not available yet.", { status: 503 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("content-type", "application/pdf");
  headers.set("content-disposition", 'attachment; filename="Lcd-and-Led-Care-eBook.pdf"');
  headers.set("cache-control", "private, no-store");
  return new Response(object.body, { headers });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/razorpay/webhook") {
      try { return await handleWebhook(request, env); }
      catch { return json({ error: "Webhook processing failed" }, 500); }
    }
    if (request.method === "GET" && url.pathname === "/download") {
      try { return await handleDownload(request, env); }
      catch { return new Response("Download service temporarily unavailable.", { status: 503 }); }
    }
    if (request.method === "GET" && url.pathname === "/") {
      return json({ service: "Lcd and Led Care eBook delivery", status: "ready for configuration" });
    }
    return json({ error: "Not found" }, 404);
  }
};
