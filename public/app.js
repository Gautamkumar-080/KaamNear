import { initializeApp } from
  "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==================================
// 1. FIREBASE & RAZORPAY CONFIG
// ==================================

const firebaseConfig = {
  apiKey: "AIzaSyCvXo7lf3189i8gaQjjxpuxBcBRdI0DtW0",
  authDomain: "kamnear.firebaseapp.com",
  projectId: "kamnear",
  storageBucket: "kamnear.firebasestorage.app",
  messagingSenderId: "117944605474",
  appId: "1:117944605474:web:96be6ee24221c8050ea37b",
  measurementId: "G-S77BLB13SN"
};

// Public Razorpay Key ID (Secret Key ONLY stays on payment-server/.env)
const RAZORPAY_KEY_ID = "rzp_live_UHMSkG3FpvDbsN";

// Local backend on localhost, Render backend when live
const PAYMENT_API_BASE =
  location.hostname === "localhost" || location.hostname === "127.0.0.1"
    ? "http://localhost:5000"
    : "https://api-bot-o1by.onrender.com";

const ready = Object.values(firebaseConfig).every(
  value => value && !String(value).startsWith("YOUR_")
);

let auth = null;
let db = null;
let currentUser = null;
let isAdmin = false;
let registerMode = false;
let selectedProvider = null;
let searchResults = [];
let currentPage = "home";
let nextPage = "home";

const $ = id => document.getElementById(id);

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function notify(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove("show"), 4000);
}

function handleError(error) {
  console.error(error);

  if (error?.code === "permission-denied") {
    notify("Permission denied. Firebase Security Rules check karo.");
  } else if (error?.code === "failed-precondition") {
    notify("Firestore query index banana zaroori hai.");
  } else {
    notify(error?.message || "Something went wrong.");
  }
}

function checkFirebase() {
  if (!ready) {
    notify("Pehle Firebase Config connect karna hoga.");
    return false;
  }
  return true;
}

function showPage(page) {
  if (!checkFirebase() && page !== "home" && page !== "auth") {
    return;
  }

  if (page === "admin" && !isAdmin) {
    if (!currentUser) {
      nextPage = "admin";
      page = "auth";
    } else {
      notify("Admin permission required.");
      return;
    }
  }

  if (["provider", "orders"].includes(page) && !currentUser) {
    nextPage = page;
    page = "auth";
  }

  currentPage = page;

  document.querySelectorAll(".page").forEach(section => {
    section.classList.add("hidden");
  });

  const section = $(page + "Page");
  if (section) section.classList.remove("hidden");

  if (page === "provider" && currentUser) loadProviderProfile();
  if (page === "orders" && currentUser) loadMyBookings();
  if (page === "admin" && isAdmin) loadAdminDashboard();

  window.scrollTo(0, 0);
}

function updateHeader() {
  $("loginBtn").classList.toggle("hidden", !!currentUser);
  $("logoutBtn").classList.toggle("hidden", !currentUser);
  $("adminNav").classList.toggle("hidden", !isAdmin);

  $("userLabel").textContent = currentUser
    ? (currentUser.displayName || currentUser.email || "")
    : "";
}

// ==================================
// 2. RAZORPAY PAYMENT HELPER
// ==================================

async function payWithRazorpay({
  amountInRupees,
  providerName,
  service,
  customerName,
  customerEmail,
  phone
}) {
  if (!window.Razorpay) {
    throw new Error("Razorpay checkout script load nahi hui. Internet check karo.");
  }

  const amountNum = Number(amountInRupees);
  if (!amountNum || amountNum <= 0) {
    throw new Error("Valid payment amount required.");
  }

  let orderData = null;

  // Try creating verified order via backend server
  try {
    const res = await fetch(`${PAYMENT_API_BASE}/api/create-order`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: amountNum,
        currency: "INR",
        notes: {
          service: String(service || ""),
          providerName: String(providerName || "")
        }
      })
    });

    if (res.ok) {
      orderData = await res.json();
    }
  } catch (err) {
    console.warn("Payment backend unreachable, using direct Razorpay checkout:", err);
  }

  return new Promise((resolve, reject) => {
    const options = {
      key: orderData?.keyId || RAZORPAY_KEY_ID,
      amount: orderData?.amount || Math.round(amountNum * 100),
      currency: orderData?.currency || "INR",
      name: "KaamNear",
      description: `${service} - ${providerName}`,
      prefill: {
        name: customerName || "",
        email: customerEmail || "",
        contact: phone || ""
      },
      theme: {
        color: "#2563eb"
      },
      handler: async response => {
        try {
          let verified = false;

          if (orderData?.orderId && response.razorpay_signature) {
            const verifyRes = await fetch(`${PAYMENT_API_BASE}/api/verify-payment`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature
              })
            });

            const verifyJson = await verifyRes.json();
            if (!verifyRes.ok || !verifyJson.verified) {
              reject(new Error("Payment verification failed."));
              return;
            }
            verified = true;
          }

          resolve({
            paymentId: response.razorpay_payment_id,
            orderId: response.razorpay_order_id || "",
            verified
          });
        } catch (err) {
          reject(err);
        }
      },
      modal: {
        ondismiss: () => reject(new Error("Payment cancel kar diya gaya."))
      }
    };

    if (orderData?.orderId) {
      options.order_id = orderData.orderId;
    }

    const rzp = new window.Razorpay(options);
    rzp.on("payment.failed", resp => {
      reject(new Error(resp?.error?.description || "Payment failed."));
    });
    rzp.open();
  });
}

// ==================================
// 3. INITIALIZE FIREBASE
// ==================================

if (ready) {
  const app = initializeApp(firebaseConfig);

  auth = getAuth(app);
  db = getFirestore(app);

  onAuthStateChanged(auth, async user => {
    currentUser = user;
    isAdmin = false;

    if (user) {
      try {
        const adminDoc = await getDoc(doc(db, "admins", user.uid));
        isAdmin = adminDoc.exists() && adminDoc.data().active === true;
      } catch (error) {
        console.error("Admin authorization check:", error);
      }
    }

    updateHeader();

    if (user && nextPage !== "home") {
      const target = nextPage;
      nextPage = "home";
      showPage(target);
    } else if (user && currentPage === "auth") {
      showPage("home");
    } else if (!user && ["admin", "orders", "provider"].includes(currentPage)) {
      showPage("auth");
    }
  });

  searchProviders();
} else {
  $("searchInfo").textContent =
    "Firebase connection pending. Setup ke baad real providers dikhne lagenge.";
}

// ==================================
// 4. NAVIGATION
// ==================================

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", event => {
    event.preventDefault();
    showPage(button.dataset.page);
  });
});

$("loginBtn").addEventListener("click", () => showPage("auth"));

$("logoutBtn").addEventListener("click", async () => {
  if (!checkFirebase()) return;

  try {
    nextPage = "home";
    await signOut(auth);
    currentUser = null;
    isAdmin = false;
    updateHeader();
    showPage("home");
    notify("Logout successful.");
  } catch (error) {
    handleError(error);
  }
});

// ==================================
// 5. LOGIN AND REGISTRATION
// ==================================

function setAuthMode(createAccount) {
  registerMode = createAccount;
  $("nameField").classList.toggle("hidden", !registerMode);

  $("authTitle").textContent = registerMode
    ? "Create Your Account"
    : "Welcome Back";

  $("authSubmit").textContent = registerMode
    ? "Create Account"
    : "Login";

  $("authToggle").textContent = registerMode
    ? "Already have an account? Login"
    : "Create a new account";

  $("authName").required = registerMode;
}

$("authToggle").addEventListener("click", () => {
  setAuthMode(!registerMode);
});

$("authForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!checkFirebase()) return;

  const email = $("authEmail").value.trim();
  const password = $("authPassword").value;
  const name = $("authName").value.trim();
  const button = $("authSubmit");

  button.disabled = true;

  try {
    if (registerMode) {
      const credential = await createUserWithEmailAndPassword(
        auth, email, password
      );

      await updateProfile(credential.user, { displayName: name });
      currentUser = credential.user;
      updateHeader();

      notify("Account created successfully.");
    } else {
      await signInWithEmailAndPassword(auth, email, password);
      notify("Login successful.");
    }

    $("authForm").reset();
  } catch (error) {
    handleError(error);
  } finally {
    button.disabled = false;
  }
});

// ==================================
// 6. ALL INDIA PROVIDER SEARCH
// ==================================

$("searchForm").addEventListener("submit", event => {
  event.preventDefault();
  searchProviders();
});

document.querySelectorAll("[data-service]").forEach(button => {
  button.addEventListener("click", () => {
    $("categorySearch").value = button.dataset.service;
    searchProviders();
  });
});

async function searchProviders() {
  if (!checkFirebase()) return;

  const location = $("locationSearch").value.trim();
  const category = $("categorySearch").value;

  $("providerGrid").textContent = "Searching...";
  $("searchInfo").textContent = "Searching available professionals...";

  try {
    const filters = [where("status", "==", "approved")];

    if (location) {
      if (/^[0-9]{6}$/.test(location)) {
        filters.push(where("pincode", "==", location));
      } else {
        filters.push(where("cityKey", "==", location.toLowerCase()));
      }
    }

    if (category) {
      filters.push(where("category", "==", category));
    }

    const providerQuery = query(
      collection(db, "providers"),
      ...filters,
      limit(30)
    );

    const snapshot = await getDocs(providerQuery);

    searchResults = snapshot.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

    renderProviders();
  } catch (error) {
    $("providerGrid").textContent = "Could not load providers.";
    handleError(error);
  }
}

function renderProviders() {
  $("searchInfo").textContent =
    `${searchResults.length} matching professionals shown (maximum 30).`;

  if (!searchResults.length) {
    $("providerGrid").innerHTML = `
      <div class="card">
        <h3>No verified provider found</h3>
        <p>Try another location, or invite a professional to register.</p>
      </div>`;
    return;
  }

  $("providerGrid").innerHTML = searchResults.map(p => `
    <article class="card">
      <h3>${escapeHTML(p.name)}</h3>
      <p class="muted">${escapeHTML(p.category)}</p>
      <p>📍 ${escapeHTML(p.city)}, ${escapeHTML(p.state)}</p>
      <p>PIN: ${escapeHTML(p.pincode)}</p>
      <p>${escapeHTML(p.description)}</p>
      <p class="price">From ₹${escapeHTML(p.price)}</p>
      <p class="muted">💳 Online Payment &amp; UPI Available</p>

      <button class="btn full" data-book="${escapeHTML(p.id)}">
        Book Now
      </button>
    </article>
  `).join("");
}

// ==================================
// 7. PROVIDER REGISTRATION
// ==================================

$("providerForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) {
    nextPage = "provider";
    showPage("auth");
    return;
  }

  const form = new FormData(event.target);
  const city = String(form.get("city")).trim();

  const provider = {
    ownerId: currentUser.uid,
    name: String(form.get("name")).trim(),
    category: String(form.get("category")),
    city,
    cityKey: city.toLowerCase(),
    state: String(form.get("state")).trim(),
    pincode: String(form.get("pincode")).trim(),
    phone: String(form.get("phone")).trim(),
    upiId: String(form.get("upiId") || "").trim(),
    price: Number(form.get("price")),
    description: String(form.get("description")).trim(),
    status: "pending",
    createdAt: serverTimestamp()
  };

  const button = event.submitter;
  button.disabled = true;

  try {
    const profileRef = doc(db, "providers", currentUser.uid);
    const existing = await getDoc(profileRef);

    if (existing.exists()) {
      notify("Your provider profile already exists.");
      return;
    }

    await setDoc(profileRef, provider);
    event.target.reset();

    notify("Registration submitted for admin verification.");
    await loadProviderProfile();
  } catch (error) {
    handleError(error);
  } finally {
    button.disabled = false;
  }
});

async function loadProviderProfile() {
  if (!currentUser) return;

  try {
    const snapshot = await getDoc(
      doc(db, "providers", currentUser.uid)
    );

    if (!snapshot.exists()) {
      $("providerForm").classList.remove("hidden");
      $("providerStatus").textContent = "Register to become a provider.";
      $("providerJobs").textContent = "No jobs yet.";
      return;
    }

    const profile = snapshot.data();
    $("providerForm").classList.add("hidden");

    $("providerStatus").textContent =
      `Your provider registration status: ${profile.status}` +
      (profile.upiId ? ` | UPI ID: ${profile.upiId}` : "");

    if (profile.status === "approved") {
      await loadProviderJobs();
    } else {
      $("providerJobs").textContent =
        "Jobs will appear after admin approval.";
    }
  } catch (error) {
    handleError(error);
  }
}

async function loadProviderJobs() {
  const snapshot = await getDocs(query(
    collection(db, "bookings"),
    where("providerId", "==", currentUser.uid),
    limit(40)
  ));

  const jobs = snapshot.docs.map(item => ({
    id: item.id,
    ...item.data()
  }));

  $("providerJobs").innerHTML = jobs.length
    ? jobs.map(job => bookingCard(job, true)).join("")
    : "<p>No booking requests received yet.</p>";
}

// ==================================
// 8. CUSTOMER BOOKING & PAYMENT
// ==================================

function openBooking(providerId) {
  selectedProvider = searchResults.find(p => p.id === providerId);

  if (!selectedProvider) return;

  if (!currentUser) {
    notify("Please login before booking.");
    nextPage = "home";
    showPage("auth");
    return;
  }

  $("bookingProvider").textContent =
    `${selectedProvider.name} - ${selectedProvider.category}`;

  $("bookingAmount").textContent =
    `Service Charge: ₹${selectedProvider.price}`;

  $("bookingForm").reset();
  $("bookingForm").elements.customerName.value =
    currentUser.displayName || "";

  const now = new Date();
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")
  ].join("-");

  $("bookingDate").min = today;
  $("bookingDialog").showModal();
}

$("closeBooking").addEventListener("click", () => {
  $("bookingDialog").close();
});

$("bookingForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser || !selectedProvider) return;

  const form = new FormData(event.target);
  const button = event.submitter;
  button.disabled = true;

  const customerName = String(form.get("customerName")).trim();
  const phone = String(form.get("phone")).trim();
  const paymentMode = String(form.get("paymentMode") || "online");
  const priceEstimate = Number(selectedProvider.price) || 0;

  let paymentStatus = "pending";
  let paymentId = "";
  let orderId = "";
  let paymentVerified = false;

  try {
    if (paymentMode === "online" && priceEstimate > 0) {
      $("bookingDialog").close();
      const payResult = await payWithRazorpay({
        amountInRupees: priceEstimate,
        providerName: selectedProvider.name,
        service: selectedProvider.category,
        customerName,
        customerEmail: currentUser.email,
        phone
      });

      paymentStatus = "paid";
      paymentId = payResult.paymentId;
      orderId = payResult.orderId;
      paymentVerified = payResult.verified;
    }

    const booking = {
      customerId: currentUser.uid,
      customerEmail: currentUser.email,
      customerName,
      phone,
      address: String(form.get("address")).trim(),
      date: String(form.get("date")),
      note: String(form.get("note")).trim(),
      providerId: selectedProvider.id,
      providerName: selectedProvider.name,
      providerUpiId: selectedProvider.upiId || "",
      service: selectedProvider.category,
      priceEstimate,
      paymentMode,
      paymentStatus,
      paymentId,
      orderId,
      paymentVerified,
      status: "requested",
      createdAt: serverTimestamp()
    };

    await addDoc(collection(db, "bookings"), booking);
    if ($("bookingDialog").open) $("bookingDialog").close();

    notify(
      paymentStatus === "paid"
        ? "Payment successful & booking confirmed!"
        : "Booking request sent successfully."
    );
    showPage("orders");
  } catch (error) {
    handleError(error);
  } finally {
    button.disabled = false;
  }
});

function bookingCard(job, forProvider = false, forAdmin = false) {
  const status = escapeHTML(job.status);
  const payStatus = job.paymentStatus === "paid" ? "paid" : "pending";
  const amount = Number(job.priceEstimate) || 0;
  let actions = "";

  if ((forProvider || forAdmin) && job.status === "requested") {
    actions += `
      <button class="btn small"
        data-booking-action="${escapeHTML(job.id)}"
        data-next-status="accepted">Accept</button>`;
  }

  if ((forProvider || forAdmin) && job.status === "accepted") {
    actions += `
      <button class="btn small"
        data-booking-action="${escapeHTML(job.id)}"
        data-next-status="completed">Mark Completed</button>`;
  }

  if (forAdmin && ["requested", "accepted"].includes(job.status)) {
    actions += `
      <button class="btn small outline"
        data-booking-action="${escapeHTML(job.id)}"
        data-next-status="cancelled">Cancel</button>`;
  }

  // Customer online payment actions on unpaid bookings
  if (!forProvider && !forAdmin && payStatus !== "paid" && job.status !== "cancelled" && amount > 0) {
    actions += `
      <button class="btn small"
        data-pay-booking="${escapeHTML(job.id)}">Pay ₹${escapeHTML(amount)} (Razorpay)</button>`;

    if (job.providerUpiId) {
      const upiHref =
        `upi://pay?pa=${encodeURIComponent(job.providerUpiId)}` +
        `&pn=${encodeURIComponent(job.providerName || "KaamNear Partner")}` +
        `&am=${encodeURIComponent(amount)}` +
        `&cu=INR` +
        `&tn=${encodeURIComponent("KaamNear - " + (job.service || "Service"))}`;

      actions += `
        <a class="btn small outline linkBtn" href="${upiHref}">Direct UPI Pay</a>`;
    }
  }

  return `
    <article class="card">
      <h3>${escapeHTML(job.service)}</h3>
      <p>Provider: ${escapeHTML(job.providerName)}</p>
      <p>Customer: ${escapeHTML(job.customerName)}</p>
      <p>Date: ${escapeHTML(job.date)}</p>
      <p>Address: ${escapeHTML(job.address)}</p>
      <p>Phone: ${escapeHTML(job.phone)}</p>
      <p>Problem: ${escapeHTML(job.note)}</p>
      <p>Amount: <strong>₹${escapeHTML(amount)}</strong></p>
      <p>
        Payment:
        <span class="payBadge ${payStatus}">
          ${payStatus === "paid" ? "PAID" : "PENDING"}
        </span>
      </p>
      ${job.paymentId ? `<p class="muted">Txn ID: ${escapeHTML(job.paymentId)}</p>` : ""}
      ${job.providerUpiId && (forAdmin || !forProvider) ? `<p class="muted">Partner UPI: ${escapeHTML(job.providerUpiId)}</p>` : ""}
      <p><strong>Status: ${status}</strong></p>
      <div class="cardActions">${actions}</div>
    </article>`;
}

async function loadMyBookings() {
  if (!currentUser) return;

  $("myBookings").textContent = "Loading...";

  try {
    const snapshot = await getDocs(query(
      collection(db, "bookings"),
      where("customerId", "==", currentUser.uid),
      limit(40)
    ));

    const bookings = snapshot.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

    bookings.sort((a, b) =>
      (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)
    );

    $("myBookings").innerHTML = bookings.length
      ? bookings.map(job => bookingCard(job)).join("")
      : "<p>You have no bookings yet.</p>";
  } catch (error) {
    handleError(error);
  }
}

// ==================================
// 9. PRIVATE ADMIN DASHBOARD
// ==================================

async function loadAdminDashboard() {
  if (!currentUser || !isAdmin) return;

  $("pendingProviders").textContent = "Loading approvals...";
  $("adminBookings").textContent = "Loading bookings...";

  try {
    const [providerSnap, bookingSnap] = await Promise.all([
      getDocs(query(
        collection(db, "providers"),
        where("status", "==", "pending"),
        limit(100)
      )),
      getDocs(query(
        collection(db, "bookings"),
        orderBy("createdAt", "desc"),
        limit(100)
      ))
    ]);

    const providers = providerSnap.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

    const bookings = bookingSnap.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

    $("adminStats").innerHTML = `
      <div class="stat">
        <strong>${providers.length}</strong>
        Pending Approvals (up to 100)
      </div>
      <div class="stat">
        <strong>${bookings.length}</strong>
        Recent Bookings (up to 100)
      </div>`;

    $("pendingProviders").innerHTML = providers.length
      ? providers.map(p => `
        <article class="card">
          <h3>${escapeHTML(p.name)}</h3>
          <p>${escapeHTML(p.category)}</p>
          <p>${escapeHTML(p.city)}, ${escapeHTML(p.state)}</p>
          <p>Pincode: ${escapeHTML(p.pincode)}</p>
          <p>Phone: ${escapeHTML(p.phone)}</p>
          ${p.upiId ? `<p>UPI: ${escapeHTML(p.upiId)}</p>` : ""}
          <p>${escapeHTML(p.description)}</p>

          <div class="cardActions">
            <button class="btn small"
              data-provider-action="${escapeHTML(p.id)}"
              data-provider-status="approved">Approve</button>

            <button class="btn small outline"
              data-provider-action="${escapeHTML(p.id)}"
              data-provider-status="rejected">Reject</button>
          </div>
        </article>
      `).join("")
      : "<p>No pending providers.</p>";

    $("adminBookings").innerHTML = bookings.length
      ? bookings.map(job => bookingCard(job, false, true)).join("")
      : "<p>No bookings yet.</p>";

  } catch (error) {
    handleError(error);
  }
}

// ==================================
// 10. ADMIN APPROVALS & JOB/PAY ACTIONS
// ==================================

document.addEventListener("click", async event => {
  const bookButton = event.target.closest("[data-book]");

  if (bookButton) {
    openBooking(bookButton.dataset.book);
    return;
  }

  const payButton = event.target.closest("[data-pay-booking]");

  if (payButton) {
    if (!currentUser) {
      notify("Please login first.");
      return;
    }

    const bookingId = payButton.dataset.payBooking;
    payButton.disabled = true;

    try {
      const bookingRef = doc(db, "bookings", bookingId);
      const bookingSnap = await getDoc(bookingRef);

      if (!bookingSnap.exists()) throw new Error("Booking not found.");

      const job = bookingSnap.data();
      if (job.customerId !== currentUser.uid) {
        throw new Error("You can only pay for your own booking.");
      }

      const payResult = await payWithRazorpay({
        amountInRupees: Number(job.priceEstimate) || 0,
        providerName: job.providerName,
        service: job.service,
        customerName: job.customerName,
        customerEmail: currentUser.email,
        phone: job.phone
      });

      await updateDoc(bookingRef, {
        paymentStatus: "paid",
        paymentMode: "online",
        paymentId: payResult.paymentId,
        orderId: payResult.orderId,
        paymentVerified: payResult.verified,
        paidAt: serverTimestamp()
      });

      notify("Payment successful!");
      await loadMyBookings();
    } catch (error) {
      handleError(error);
    } finally {
      payButton.disabled = false;
    }
    return;
  }

  const approvalButton = event.target.closest("[data-provider-action]");

  if (approvalButton) {
    if (!currentUser || !isAdmin) {
      notify("Admin access required.");
      return;
    }

    const id = approvalButton.dataset.providerAction;
    const status = approvalButton.dataset.providerStatus;

    approvalButton.disabled = true;

    try {
      await updateDoc(doc(db, "providers", id), {
        status,
        reviewedAt: serverTimestamp(),
        reviewedBy: currentUser.uid
      });

      notify(`Provider ${status}.`);
      await loadAdminDashboard();
    } catch (error) {
      handleError(error);
    } finally {
      approvalButton.disabled = false;
    }

    return;
  }

  const jobButton = event.target.closest("[data-booking-action]");

  if (jobButton) {
    if (!currentUser) return;

    const bookingId = jobButton.dataset.bookingAction;
    const nextStatus = jobButton.dataset.nextStatus;

    if (!["accepted", "completed", "cancelled"].includes(nextStatus)) {
      return;
    }

    jobButton.disabled = true;

    try {
      const bookingRef = doc(db, "bookings", bookingId);
      const bookingSnap = await getDoc(bookingRef);

      if (!bookingSnap.exists()) throw new Error("Booking not found.");

      const booking = bookingSnap.data();
      const assignedProvider = booking.providerId === currentUser.uid;

      if (!isAdmin && !assignedProvider) {
        throw new Error("You cannot update this booking.");
      }

      if (!isAdmin && nextStatus === "cancelled") {
        throw new Error("Only admin can cancel.");
      }

      const allowed = {
        requested: ["accepted", "cancelled"],
        accepted: ["completed", "cancelled"]
      };

      if (!allowed[booking.status]?.includes(nextStatus)) {
        throw new Error("Invalid booking status change.");
      }

      await updateDoc(bookingRef, {
        status: nextStatus,
        updatedAt: serverTimestamp()
      });

      notify(`Booking updated: ${nextStatus}`);

      if (isAdmin && currentPage === "admin") {
        await loadAdminDashboard();
      } else {
        await loadProviderJobs();
      }
    } catch (error) {
      handleError(error);
    } finally {
      jobButton.disabled = false;
    }
  }
});