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
          service: "gmail",
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        });
        await transporter.sendMail({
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