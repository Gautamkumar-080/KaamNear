require("dotenv").config();
const path = require("path");
const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const Razorpay = require("razorpay");

const app = express();
app.use(cors());
app.use(express.json());

function getRazorpayClient() {
  const key_id = process.env.RAZORPAY_KEY_ID;
  const key_secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key_id || !key_secret) return null;
  return new Razorpay({ key_id, key_secret });
}

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    service: "KaamNear Server",
    razorpayConfigured: Boolean(
      process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
    )
  });
});

app.post("/api/create-order", async (req, res) => {
  try {
    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return res.status(503).json({
        error: "Razorpay env keys not configured on server yet."
      });
    }

    const amountRupees = Number(req.body.amount);
    if (!amountRupees || amountRupees <= 0) {
      return res.status(400).json({ error: "Invalid amount" });
    }

    const order = await razorpay.orders.create({
      amount: Math.round(amountRupees * 100),
      currency: req.body.currency || "INR",
      receipt: `kn_${Date.now()}`,
      notes: req.body.notes || {}
    });

    res.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: process.env.RAZORPAY_KEY_ID
    });
  } catch (err) {
    console.error("Create order error:", err);
    res.status(500).json({ error: "Order creation failed" });
  }
});

app.post("/api/verify-payment", (req, res) => {
  try {
    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      return res.status(503).json({ verified: false, error: "Secret missing" });
    }

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature
    } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ verified: false, error: "Missing fields" });
    }

    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    res.json({ verified: expectedSignature === razorpay_signature });
  } catch (err) {
    console.error("Verify payment error:", err);
    res.status(500).json({ verified: false, error: "Verification error" });
  }
});

// KAAMNEAR_ADMIN_NOTIFY_START
let nodemailer = null;
try { nodemailer = require("nodemailer"); } catch {}

// KAAMNEAR_RESEND_HTTPS_MAIL_START
async function sendEmailViaResend({ to, subject, html, text }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return { sent: false, reason: "RESEND_API_KEY missing" };
  }
  const fromAddr = process.env.RESEND_FROM || "KaamNear <onboarding@resend.dev>";
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: fromAddr,
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      text
    })
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) { throw new Error(data?.message || `Resend HTTP ${resp.status}`); }
  return { sent: true, id: data.id };
}
// KAAMNEAR_RESEND_HTTPS_MAIL_END

app.post("/api/notify-admin-provider", async (req, res) => {
  try {
    const p = req.body || {};
    if (!p.name || !p.category) {
      return res.status(400).json({ ok: false, error: "Missing provider details" });
    }

    const adminPhone = (process.env.ADMIN_WHATSAPP_NUMBER || "").replace(/\D/g, "");
    const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_USER || "";
    const results = { emailSent: false, whatsappSent: false };

    const plainMsg =
      `🔔 KaamNear New Partner Application!\n` +
      `Name: ${p.name}\n` +
      `Service: ${p.category}\n` +
      `Mobile: ${p.phone || "N/A"}\n` +
      `Email: ${p.email || "N/A"}\n` +
      `Location: ${p.city || ""}, ${p.state || ""} (${p.pincode || ""})\n` +
      `Starting Charge: ₹${p.price || 0}\n` +
      `About: ${p.description || "-"}\n` +
      `Admin Panel mein jakar Approve karein.`;

    // A) Auto Email Alert via Gmail SMTP
    if (nodemailer && process.env.SMTP_USER && process.env.SMTP_PASS && adminEmail) {
      try {
        const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,
  family: 4,
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 15000,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});
        await sendEmailViaResend({
          from: `"KaamNear Alerts" <${process.env.SMTP_USER}>`,
          to: adminEmail,
          subject: `🆕 New Partner Request: ${p.name} (${p.category})`,
          text: plainMsg,
          html: `
            <div style="font-family:Arial,sans-serif;max-width:560px;padding:20px;border:1px solid #e2e8f0;border-radius:12px">
              <h2 style="color:#2563eb;margin-top:0">🆕 New KaamNear Partner Application</h2>
              <table style="width:100%;border-collapse:collapse;font-size:14px">
                <tr><td style="padding:6px 0;color:#64748b">Name</td><td><strong>${p.name}</strong></td></tr>
                <tr><td style="padding:6px 0;color:#64748b">Service</td><td><strong>${p.category}</strong></td></tr>
                <tr><td style="padding:6px 0;color:#64748b">Mobile</td><td><a href="tel:+91${p.phone || ""}">${p.phone || "N/A"}</a></td></tr>
                <tr><td style="padding:6px 0;color:#64748b">Email</td><td>${p.email || "N/A"}</td></tr>
                <tr><td style="padding:6px 0;color:#64748b">Location</td><td>${p.city || ""}, ${p.state || ""} (${p.pincode || ""})</td></tr>
                <tr><td style="padding:6px 0;color:#64748b">UPI ID</td><td>${p.upiId || "N/A"}</td></tr>
                <tr><td style="padding:6px 0;color:#64748b">Charge</td><td>₹${p.price || 0}</td></tr>
                <tr><td style="padding:6px 0;color:#64748b">About</td><td>${p.description || "-"}</td></tr>
              </table>
              <p style="margin-top:16px">KaamNear Admin Panel kholkar is partner ko review aur approve karein.</p>
            </div>`
        });
        results.emailSent = true;
      } catch (e) {
        console.error("Admin Email alert error:", e.message);
      }
    }

    // B) Auto WhatsApp Alert to Private Admin Number (Meta Cloud API OR CallMeBot)
    if (adminPhone && process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
      try {
        const waRes = await fetch(
          `https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              messaging_product: "whatsapp",
              to: adminPhone,
              type: "text",
              text: { body: plainMsg }
            })
          }
        );
        results.whatsappSent = waRes.ok;
      } catch (e) {
        console.error("WhatsApp Cloud API alert error:", e.message);
      }
    } else if (adminPhone && process.env.CALLMEBOT_API_KEY) {
      try {
        const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(adminPhone)}&text=${encodeURIComponent(plainMsg)}&apikey=${encodeURIComponent(process.env.CALLMEBOT_API_KEY)}`;
        const cbRes = await fetch(url);
        results.whatsappSent = cbRes.ok;
      } catch (e) {
        console.error("CallMeBot WhatsApp alert error:", e.message);
      }
    }

    res.json({ ok: true, ...results });
  } catch (err) {
    console.error("Notify admin error:", err);
    res.status(500).json({ ok: false, error: "Notification failed" });
  }
});
// KAAMNEAR_ADMIN_NOTIFY_END

// KAAMNEAR_INSTANT_PAYOUT_START
app.post("/api/instant-payout", async (req, res) => {
  try {
    const {
      amount,
      mode = "upi",
      upiId = "",
      accountNumber = "",
      ifsc = "",
      beneficiaryName = "KaamNear User",
      purpose = "payout"
    } = req.body || {};

    const amtRupees = Number(amount);
    if (!amtRupees || amtRupees <= 0) {
      return res.status(400).json({ ok: false, error: "Sahi amount daalein." });
    }

    const rzxKey = process.env.RAZORPAYX_KEY_ID || process.env.RAZORPAY_KEY_ID;
    const rzxSecret = process.env.RAZORPAYX_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET;
    const accountNum = process.env.RAZORPAYX_ACCOUNT_NUMBER;

    if (!rzxKey || !rzxSecret || !accountNum) {
      return res.status(503).json({
        ok: false,
        error: "Instant payout ke liye Render Environment mein RAZORPAYX_KEY_ID, RAZORPAYX_KEY_SECRET aur RAZORPAYX_ACCOUNT_NUMBER set karein."
      });
    }

    const fundAccount = mode === "bank"
      ? {
          account_type: "bank_account",
          bank_account: {
            name: beneficiaryName,
            ifsc: String(ifsc || "").trim().toUpperCase(),
            account_number: String(accountNumber || "").trim()
          }
        }
      : {
          account_type: "vpa",
          vpa: {
            address: String(upiId || "").trim()
          }
        };

    const authHeader = "Basic " + Buffer.from(`${rzxKey}:${rzxSecret}`).toString("base64");
    const response = await fetch("https://api.razorpay.com/v1/payouts", {
      method: "POST",
      headers: {
        "Authorization": authHeader,
        "Content-Type": "application/json",
        "X-Payout-Idempotency": `kn_po_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      },
      body: JSON.stringify({
        account_number: accountNum,
        amount: Math.round(amtRupees * 100),
        currency: "INR",
        mode: mode === "bank" ? "IMPS" : "UPI",
        purpose: purpose,
        queue_if_low_balance: false,
        reference_id: `kn_${Date.now()}`,
        narration: "KaamNear Instant Payout",
        fund_account: {
          contact: {
            name: beneficiaryName,
            type: "customer"
          },
          ...fundAccount
        }
      })
    });

    const data = await response.json();
    if (!response.ok || data.error) {
      return res.status(400).json({
        ok: false,
        error: data?.error?.description || "RazorpayX payout failed."
      });
    }

    return res.json({
      ok: true,
      payoutId: data.id,
      utr: data.utr || data.id,
      status: data.status || "processed",
      amount: amtRupees
    });
  } catch (err) {
    console.error("Instant payout error:", err);
    return res.status(500).json({ ok: false, error: "Server payout error." });
  }
});
// KAAMNEAR_INSTANT_PAYOUT_END

// KAAMNEAR_FAST_PAYMENT_NOTIFY_START
app.get("/api/health", (req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

app.post("/api/payment-success-alert", async (req, res) => {
  try {
    const {
      amount = 0,
      customerName = "Customer",
      serviceName = "Service",
      paymentMethod = "Razorpay",
      paymentId = "",
      bookingId = ""
    } = req.body || {};

    const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_USER;
    if (!adminEmail) {
      return res.json({ ok: true, emailSent: false });
    }

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:500px;margin:auto;border:1px solid #bbf7d0;border-radius:12px;padding:18px;background:#f0fdf4">
        <h2 style="margin:0 0 8px;color:#15803d">💰 इंस्टेंट पेमेंट प्राप्त हुआ — ₹${amount}</h2>
        <div style="background:#ffffff;padding:12px;border-radius:8px;font-size:14px;line-height:1.6">
          <b>Customer:</b> ${customerName}<br>
          <b>Service:</b> ${serviceName}<br>
          <b>Amount:</b> <strong style="color:#15803d">₹${amount}</strong><br>
          <b>Method:</b> ${paymentMethod}<br>
          <b>Payment / UTR ID:</b> <code>${paymentId || "N/A"}</code><br>
          <b>Booking ID:</b> ${bookingId || "N/A"}
        </div>
      </div>
    `;

    const result = await sendEmailViaResend({
      to: adminEmail,
      subject: `💰 Payment Received: ₹${amount} (${paymentMethod}) - ${customerName}`,
      html,
      text: `Payment Received: ₹${amount} from ${customerName} for ${serviceName} via ${paymentMethod}. Ref: ${paymentId}`
    });

    return res.json({ ok: true, emailSent: Boolean(result && result.sent) });
  } catch (err) {
    console.error("Payment alert error:", err);
    return res.status(500).json({ ok: false, error: err?.message || "Alert error" });
  }
});
// KAAMNEAR_FAST_PAYMENT_NOTIFY_END

// KAAMNEAR_SMART_UPI_PAGE_START
app.get("/pay-upi", (req, res) => {
  const upi = String(req.query.upi || "").trim();
  const name = String(req.query.name || "KaamNear Partner").trim();
  const amt = String(req.query.amt || "0").trim();
  const ref = String(req.query.ref || "KaamNear Payout").trim();

  if (!upi) {
    return res.status(400).send("<h2>Invalid UPI link</h2>");
  }

  const params = `pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(name)}&am=${encodeURIComponent(amt)}&cu=INR&tn=${encodeURIComponent(ref)}`;
  const upiUri = `upi://pay?${params}`;
  const gpayUri = `tez://upi/pay?${params}`;
  const phonepeUri = `phonepe://pay?${params}`;
  const paytmUri = `paytmmp://pay?${params}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=6&data=${encodeURIComponent(upiUri)}`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Pay ₹${amt} - KaamNear</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#f1f5f9;margin:0;padding:20px;display:flex;justify-content:center;align-items:center;min-height:100vh;box-sizing:border-box}
    .card{background:#fff;max-width:400px;width:100%;border-radius:16px;padding:22px;box-shadow:0 12px 30px rgba(15,23,42,.12);text-align:center}
    .amt{font-size:32px;font-weight:800;color:#15803d;margin:6px 0}
    .meta{color:#475569;font-size:14px;margin-bottom:14px}
    .qr{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px;display:inline-block;margin-bottom:12px}
    .upi-box{background:#f8fafc;border:1px dashed #cbd5e1;border-radius:10px;padding:10px;font-size:14px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;gap:8px}
    .btn{display:block;width:100%;padding:12px;border-radius:10px;text-decoration:none;font-weight:700;margin-bottom:8px;box-sizing:border-box;font-size:15px}
    .gpay{background:#1a73e8;color:#fff}
    .phonepe{background:#5f259f;color:#fff}
    .paytm{background:#00baf2;color:#fff}
    .any{background:#16a34a;color:#fff}
    .copy{background:#e2e8f0;color:#0f172a;padding:6px 10px;border-radius:8px;border:none;font-weight:600;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <div style="font-size:12px;font-weight:700;color:#2563eb;text-transform:uppercase">KaamNear Instant Payout</div>
    <div class="amt">₹${amt}</div>
    <div class="meta">Pay to <b>${name}</b><br><small>Ref: ${ref}</small></div>
    <div class="qr"><img src="${qrUrl}" width="200" height="200" alt="UPI QR" /></div>
    <div class="upi-box">
      <code>${upi}</code>
      <button class="copy" onclick="navigator.clipboard.writeText('${upi}');this.textContent='Copied!'">Copy</button>
    </div>
    <a class="btn gpay" href="${gpayUri}">Open in Google Pay</a>
    <a class="btn phonepe" href="${phonepeUri}">Open in PhonePe</a>
    <a class="btn paytm" href="${paytmUri}">Open in Paytm</a>
    <a class="btn any" href="${upiUri}">Open Any UPI App</a>
    <div style="font-size:12px;color:#64748b;margin-top:8px">लैपटॉप पर हैं तो फोन से ऊपर वाला QR कोड स्कैन करें।</div>
  </div>
</body>
</html>`);
});
// KAAMNEAR_SMART_UPI_PAGE_END

// KAAMNEAR_ADMIN_WITHDRAW_EMAIL_START
app.post("/api/request-withdraw-email", async (req, res) => {
  try {
    const {
      requestId = `WD_${Date.now().toString().slice(-6)}`,
      partnerName = "KaamNear Partner",
      partnerPhone = "",
      partnerEmail = "",
      amount = 0,
      mode = "upi",
      upiId = "",
      accountNumber = "",
      ifsc = ""
    } = req.body || {};

    const amt = Number(amount);
    if (!amt || amt <= 0) {
      return res.status(400).json({ ok: false, error: "सही रकम (₹) डालें।" });
    }

    const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_USER;
    if (!adminEmail) {
      return res.status(500).json({ ok: false, error: "ADMIN_EMAIL सेट नहीं है।" });
    }

    const cleanPhone = String(partnerPhone || "").replace(/\D/g, "").slice(-10);
    const payPageUrl = mode === "upi" && upiId
      ? `https://kaamnear.onrender.com/pay-upi?upi=${encodeURIComponent(upiId)}&name=${encodeURIComponent(partnerName)}&amt=${encodeURIComponent(amt)}&ref=${encodeURIComponent("KaamNear Payout " + requestId)}`
      : "";

    const rawUpi = mode === "upi" && upiId
      ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(partnerName)}&am=${encodeURIComponent(amt)}&cu=INR&tn=${encodeURIComponent("KaamNear Payout " + requestId)}`
      : "";
    const qrImgUrl = rawUpi
      ? `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=6&data=${encodeURIComponent(rawUpi)}`
      : "";

    const waMsg = `नमस्ते ${partnerName}, आपका KaamNear पेआउट ₹${amt} (Ref: ${requestId}) आपके खाते में भेज दिया गया है। धन्यवाद!`;
    const waConfirmLink = cleanPhone
      ? `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(waMsg)}`
      : "";

    const destHtml = mode === "bank"
      ? `<b>Bank Account:</b> ${accountNumber}<br><b>IFSC:</b> ${ifsc}`
      : `<b>UPI ID:</b> ${upiId}`;

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;padding:20px">
        <h2 style="margin:0 0 8px;color:#1d4ed8">💸 नई Withdrawal Request — ₹${amt}</h2>
        <p style="margin:0 0 14px;color:#475569;font-size:13px">Request ID: <b>${requestId}</b></p>
        <div style="background:#f8fafc;padding:12px;border-radius:8px;font-size:14px;line-height:1.6">
          <b>Partner:</b> ${partnerName}<br>
          <b>Phone:</b> ${partnerPhone || "N/A"}<br>
          <b>Email:</b> ${partnerEmail || "N/A"}<br>
          <b>Amount:</b> <span style="font-size:16px;color:#15803d;font-weight:bold">₹${amt}</span><br>
          ${destHtml}
        </div>
        ${qrImgUrl ? `<div style="margin-top:14px;text-align:center;background:#fff;padding:12px;border:1px solid #e2e8f0;border-radius:10px"><img src="${qrImgUrl}" width="180" height="180" alt="UPI QR" style="display:block;margin:0 auto 6px" /><div style="font-size:12px;color:#475569">लैपटॉप से सीधे PhonePe / GPay / Paytm से स्कैन करें</div></div>` : ""}
        <div style="margin-top:16px">
          ${payPageUrl ? `<a href="${payPageUrl}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:bold;margin-right:8px">⚡ Open Pay Page (₹${amt})</a>` : ""}
          ${waConfirmLink ? `<a href="${waConfirmLink}" style="display:inline-block;background:#16a34a;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:bold">💬 WhatsApp Partner (Paid)</a>` : ""}
        </div>
      </div>
    `;

    const result = await sendEmailViaResend({
      to: adminEmail,
      subject: `💸 Withdraw Request: ₹${amt} - ${partnerName} (${requestId})`,
      html,
      text: `Withdraw Request ${requestId}: ${partnerName} requested ₹${amt}. Pay here: ${payPageUrl}`
    });

    if (!result || result.sent === false) {
      return res.status(500).json({ ok: false, error: result?.reason || "Email send failed" });
    }

    return res.json({ ok: true, requestId, emailSent: true, payPageUrl });
  } catch (err) {
    console.error("Withdraw email alert error:", err);
    return res.status(500).json({ ok: false, error: err?.message || "Server email error" });
  }
});
// KAAMNEAR_ADMIN_WITHDRAW_EMAIL_END

// KAAMNEAR_CUSTOMER_WALLET_WITHDRAW_START
app.post("/api/customer-wallet-withdraw", async (req, res) => {
  try {
    const {
      requestId = `CW_${Date.now().toString().slice(-6)}`,
      customerName = "KaamNear Customer",
      customerEmail = "",
      customerPhone = "",
      amount = 0,
      upiId = ""
    } = req.body || {};

    const amt = Number(amount);
    if (!amt || amt < 10) {
      return res.status(400).json({ ok: false, error: "Kam se kam Rs 10 withdraw kar sakte hain." });
    }
    if (!upiId || !String(upiId).includes("@")) {
      return res.status(400).json({ ok: false, error: "Sahi UPI ID dalein." });
    }

    const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));

    const cleanPhone = String(customerPhone || "").replace(/\D/g, "").slice(-10);
    const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_USER;
    const payPageUrl = `https://kaamnear.onrender.com/pay-upi?upi=${encodeURIComponent(upiId)}&name=${encodeURIComponent(customerName)}&amt=${encodeURIComponent(amt)}&ref=${encodeURIComponent("Wallet Refund " + requestId)}`;
    const rawUpi = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(customerName)}&am=${encodeURIComponent(amt)}&cu=INR&tn=${encodeURIComponent("Wallet Refund " + requestId)}`;
    const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=6&data=${encodeURIComponent(rawUpi)}`;

    const waMsg = [
      "*KaamNear - Paid Refund Receipt*",
      `Namaste ${customerName},`,
      `Aapka KaamNear Wallet refund Rs ${amt} aapke UPI (${upiId}) par bhej diya gaya hai.`,
      `Ref ID: ${requestId}`,
      "Status: Paid",
      "Dhanyavaad - Team KaamNear"
    ].join("\n");

    const waConfirmLink = cleanPhone.length === 10
      ? `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(waMsg)}`
      : `https://wa.me/?text=${encodeURIComponent(waMsg)}`;
    const waLabel = cleanPhone.length === 10
      ? "WhatsApp Customer (Paid)"
      : "WhatsApp Receipt (Contact Chunein)";

    let emailSent = false;
    if (adminEmail && typeof sendEmailViaResend === "function") {
      const html = `
        <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;border:1px solid #fed7aa;border-radius:12px;padding:18px;background:#fff7ed">
          <h2 style="margin:0 0 8px;color:#c2410c">Customer Wallet Withdraw - Rs ${esc(amt)}</h2>
          <p style="margin:0 0 10px;font-size:13px;color:#475569">Ref ID: <b>${esc(requestId)}</b></p>
          <div style="background:#fff;padding:12px;border-radius:8px;font-size:14px;line-height:1.6">
            <b>Customer:</b> ${esc(customerName)}<br>
            <b>Phone:</b> ${esc(cleanPhone || "N/A")}<br>
            <b>Email:</b> ${esc(customerEmail || "N/A")}<br>
            <b>Refund Amount:</b> <strong style="color:#c2410c">Rs ${esc(amt)}</strong><br>
            <b>Customer UPI:</b> <code>${esc(upiId)}</code>
          </div>
          <div style="margin-top:12px;text-align:center;background:#fff;padding:12px;border-radius:10px;border:1px solid #e2e8f0">
            <img src="${qrImgUrl}" width="170" height="170" alt="Refund QR" style="display:block;margin:0 auto 10px" />
            <a href="${payPageUrl}" style="display:inline-block;background:#ea580c;color:#fff;text-decoration:none;padding:9px 14px;border-radius:8px;font-weight:bold;margin:4px">Instant Refund Pay (Rs ${esc(amt)})</a>
            <a href="${waConfirmLink}" style="display:inline-block;background:#16a34a;color:#fff;text-decoration:none;padding:9px 14px;border-radius:8px;font-weight:bold;margin:4px">${esc(waLabel)}</a>
          </div>
        </div>
      `;
      const emailRes = await sendEmailViaResend({
        to: adminEmail,
        subject: `Wallet Refund: Rs ${amt} - ${customerName} (${requestId})`,
        html,
        text: `Customer ${customerName} (${cleanPhone || "No phone"}) requested wallet refund Rs ${amt} to ${upiId}. Pay: ${payPageUrl} | WhatsApp Receipt: ${waConfirmLink}`
      }).catch(() => null);
      emailSent = Boolean(emailRes && emailRes.sent);
    }

    return res.json({ ok: true, requestId, status: "initiated", mode: "instant_upi_refund", emailSent, waConfirmLink });
  } catch (err) {
    console.error("Customer wallet withdraw error:", err);
    return res.status(500).json({ ok: false, error: err?.message || "Server error" });
  }
});
// KAAMNEAR_CUSTOMER_WALLET_WITHDRAW_END

// KAAMNEAR_BOOKING_ALERT_START
app.post("/api/new-booking-alert", async (req, res) => {
  try {
    const {
      bookingId = `BK_${Date.now().toString().slice(-6)}`,
      partnerId = "",
      partnerName = "KaamNear Partner",
      category = "Service",
      city = "",
      price = 0,
      customerName = "Customer",
      customerPhone = "",
      customerAddress = "",
      preferredTime = "As soon as possible",
      notes = ""
    } = req.body || {};

    const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));

    const cleanCustPhone = String(customerPhone || "").replace(/\D/g, "").slice(-10);
    const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_USER;
    const adminWaNumber = String(process.env.ADMIN_WHATSAPP || "918999268120").replace(/\D/g, "");

    const waToCustomerMsg = [
      `Namaste ${customerName},`,
      `Aapki KaamNear booking (${bookingId}) confirm ho gayi hai!`,
      `Service: ${category} (${partnerName})`,
      `Estimate: Rs ${price}`,
      `Hamari team jald hi aapse sampark karegi. Dhanyavaad!`
    ].join("\n");

    const waCustomerLink = cleanCustPhone.length === 10
      ? `https://wa.me/91${cleanCustPhone}?text=${encodeURIComponent(waToCustomerMsg)}`
      : "";

    const waToAdminMsg = [
      "*New KaamNear Booking*",
      `Booking ID: ${bookingId}`,
      `Service: ${category}`,
      `Partner: ${partnerName} (${partnerId || "Direct"})`,
      `City: ${city || "N/A"}`,
      `Estimate: Rs ${price}`,
      `Customer: ${customerName}`,
      `Phone: ${cleanCustPhone || customerPhone || "N/A"}`,
      `Address: ${customerAddress || "N/A"}`,
      `Time: ${preferredTime}`,
      notes ? `Note: ${notes}` : ""
    ].filter(Boolean).join("\n");

    const adminWaLink = `https://wa.me/${adminWaNumber}?text=${encodeURIComponent(waToAdminMsg)}`;

    let emailSent = false;
    if (adminEmail && typeof sendEmailViaResend === "function") {
      const html = `
        <div style="font-family:Arial,sans-serif;max-width:540px;margin:auto;border:1px solid #bfdbfe;border-radius:12px;padding:18px;background:#eff6ff">
          <h2 style="margin:0 0 6px;color:#1d4ed8">New Service Booking - ${esc(category)} (Rs ${esc(price)})</h2>
          <p style="margin:0 0 12px;font-size:13px;color:#475569">Booking ID: <b>${esc(bookingId)}</b> | Partner ID: <b>${esc(partnerId || "N/A")}</b></p>
          <div style="background:#ffffff;padding:14px;border-radius:10px;font-size:14px;line-height:1.65">
            <b>Partner Selected:</b> ${esc(partnerName)} (${esc(category)})<br>
            <b>City / Area:</b> ${esc(city || "N/A")}<br>
            <b>Starting Estimate:</b> <strong style="color:#15803d">Rs ${esc(price)}</strong><br>
            <hr style="border:none;border-top:1px solid #e2e8f0;margin:8px 0" />
            <b>Customer Name:</b> ${esc(customerName)}<br>
            <b>Customer Phone:</b> <b>${esc(cleanCustPhone || customerPhone || "N/A")}</b><br>
            <b>Address:</b> ${esc(customerAddress || "N/A")}<br>
            <b>Preferred Time:</b> ${esc(preferredTime)}<br>
            ${notes ? `<b>Notes:</b> ${esc(notes)}<br>` : ""}
          </div>
          <div style="margin-top:14px;text-align:center">
            ${cleanCustPhone.length === 10 ? `<a href="tel:+91${cleanCustPhone}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:9px 15px;border-radius:8px;font-weight:bold;margin:4px">Call Customer</a>` : ""}
            ${waCustomerLink ? `<a href="${waCustomerLink}" style="display:inline-block;background:#16a34a;color:#fff;text-decoration:none;padding:9px 15px;border-radius:8px;font-weight:bold;margin:4px">WhatsApp Customer (Confirm)</a>` : ""}
          </div>
        </div>
      `;

      const mailRes = await sendEmailViaResend({
        to: adminEmail,
        subject: `New Booking: ${category} (${city || "Local"}) - ${customerName} (${bookingId})`,
        html,
        text: waToAdminMsg
      }).catch(() => null);
      emailSent = Boolean(mailRes && mailRes.sent);
    }

    return res.json({ ok: true, bookingId, emailSent, adminWaLink, waCustomerLink });
  } catch (err) {
    console.error("New booking alert error:", err);
    return res.status(500).json({ ok: false, error: err?.message || "Server error" });
  }
});
// KAAMNEAR_BOOKING_ALERT_END

// Serve frontend from public/
const publicDir = path.join(__dirname, "public");
app.use(express.static(publicDir));

app.get("*", (req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`KaamNear running on port ${PORT}`);
});