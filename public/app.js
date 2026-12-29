import { initializeApp } from
  "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  sendPasswordResetEmail,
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
  increment,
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

const RAZORPAY_KEY_ID = "rzp_live_UHMSkG3FpvDbsN";

const PAYMENT_API_BASES = (
  location.hostname === "localhost" || location.hostname === "127.0.0.1"
)
  ? [location.origin, "http://localhost:5000"]
  : location.hostname.endsWith(".onrender.com")
    ? [location.origin]
    : ["https://kaamnear.onrender.com", "https://api-bot-o1by.onrender.com"];

const ready = Object.values(firebaseConfig).every(
  value => value && !String(value).startsWith("YOUR_")
);

let auth = null;
let db = null;
let googleProvider = null;
let currentUser = null;
let userProfile = null;
let isAdmin = false;
let isPartner = false;
let registerMode = false;
let selectedProvider = null;
let searchResults = [];
let bookingsCache = {};
let savedOnlyMode = false;
let currentPage = "home";
let nextPage = "home";

const SAVED_KEY = "kaamnear_saved_providers";
const THEME_KEY = "kaamnear_theme";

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

function getProfileCacheKey(uid) {
  return `kaamnear_profile_${uid}`;
}

function readLocalProfile(uid) {
  try {
    return JSON.parse(localStorage.getItem(getProfileCacheKey(uid)) || "null");
  } catch {
    return null;
  }
}

function writeLocalProfile(uid, data) {
  try {
    localStorage.setItem(getProfileCacheKey(uid), JSON.stringify(data));
  } catch (err) {
    console.warn("Local profile cache failed:", err);
  }
}

function getSavedIds() {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
  } catch {
    return [];
  }
}

function setSavedIds(ids) {
  localStorage.setItem(SAVED_KEY, JSON.stringify([...new Set(ids)]));
  updateSavedButton();
}

function updateSavedButton() {
  const count = getSavedIds().length;
  const btn = $("savedFilterBtn");
  if (!btn) return;
  btn.textContent = `${savedOnlyMode ? "❤️" : "🤍"} Saved (${count})`;
  btn.classList.toggle("activeFilter", savedOnlyMode);
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  const dark = saved === "dark";
  document.body.classList.toggle("dark", dark);
  if ($("themeToggle")) $("themeToggle").textContent = dark ? "☀️" : "🌙";
}

initTheme();
updateSavedButton();

$("themeToggle")?.addEventListener("click", () => {
  const dark = !document.body.classList.contains("dark");
  document.body.classList.toggle("dark", dark);
  localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
  $("themeToggle").textContent = dark ? "☀️" : "🌙";
});

function cleanIndianPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

function getAvgRating(provider) {
  const count = Number(provider.ratingCount || 0);
  const sum = Number(provider.ratingSum || 0);
  return count > 0 ? sum / count : 0;
}

function getEffectiveName() {
  return (
    userProfile?.name ||
    currentUser?.displayName ||
    currentUser?.email ||
    "User"
  );
}

function getEffectivePhoto() {
  if (userProfile && userProfile.photoRemoved) return "";
  return userProfile?.photoData || currentUser?.photoURL || "";
}

function notify(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove("show"), 4200);
}

function handleError(error) {
  console.error(error);

  if (error?.code === "permission-denied") {
    notify("Permission denied. Firebase Security Rules check karo.");
  } else if (error?.code === "failed-precondition") {
    notify("Firestore query index banana zaroori hai.");
  } else if (error?.code === "auth/popup-closed-by-user") {
    notify("Google Sign-In popup band kar diya gaya.");
  } else if (error?.code === "auth/unauthorized-domain") {
    notify("Firebase Auth mein ye domain Authorized Domains mein add karo.");
  } else if (error?.code === "auth/operation-not-allowed") {
    notify("Firebase Console -> Authentication mein Google Sign-In Enable karo.");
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

  if (["provider", "orders", "profile"].includes(page) && !currentUser) {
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
  if (page === "profile" && currentUser) renderProfilePage();
  if (page === "admin" && isAdmin) loadAdminDashboard();

  window.scrollTo(0, 0);
}

function updateHeader() {
  $("loginBtn").classList.toggle("hidden", !!currentUser);
  $("logoutBtn").classList.toggle("hidden", !currentUser);
  $("adminNav").classList.toggle("hidden", !isAdmin);
  $("userChip").classList.toggle("hidden", !currentUser);

  if (currentUser) {
    const label = getEffectiveName();
    const photo = getEffectivePhoto();
    $("userLabel").textContent = label;

    if (photo) {
      $("userAvatar").src = photo;
      $("userAvatar").classList.remove("hidden");
      $("userInitial").classList.add("hidden");
    } else {
      $("userAvatar").classList.add("hidden");
      $("userInitial").classList.remove("hidden");
      $("userInitial").textContent = label.trim().charAt(0).toUpperCase() || "U";
    }
  } else {
    $("userLabel").textContent = "";
  }
}

// ==================================
// 2. USER PROFILE & PHOTO COMPRESSION
// ==================================

function compressImageToDataUrl(file, size = 240, quality = 0.78) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      reject(new Error("Please select a valid image file (JPG/PNG/WebP)."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Photo read nahi ho payi."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");

        // Center square crop
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;

        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function loadUserProfileData(user) {
  const localData = readLocalProfile(user.uid) || {};
  let remoteData = {};

  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (snap.exists()) {
      remoteData = snap.data();
    }
  } catch (err) {
    console.warn("Firestore users profile read fallback to local:", err);
  }

  userProfile = {
    name: remoteData.name || localData.name || user.displayName || "",
    phone: remoteData.phone || localData.phone || "",
    city: remoteData.city || localData.city || "",
    pincode: remoteData.pincode || localData.pincode || "",
    address: remoteData.address || localData.address || "",
    bio: remoteData.bio || localData.bio || "",
    photoData: remoteData.photoData || localData.photoData || "",
    photoRemoved: Boolean(remoteData.photoRemoved ?? localData.photoRemoved ?? false)
  };

  writeLocalProfile(user.uid, userProfile);
}

async function persistUserProfile(updates) {
  if (!currentUser) return false;

  userProfile = { ...(userProfile || {}), ...updates };
  writeLocalProfile(currentUser.uid, userProfile);

  let syncedToCloud = false;
  try {
    await setDoc(
      doc(db, "users", currentUser.uid),
      {
        ...userProfile,
        email: currentUser.email || "",
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    syncedToCloud = true;
  } catch (err) {
    console.warn("Firestore users write skipped (check rules):", err);
  }

  // Sync photo to provider card if user is also a partner
  if (isPartner && ("photoData" in updates || "photoRemoved" in updates)) {
    try {
      await updateDoc(doc(db, "providers", currentUser.uid), {
        photoData: getEffectivePhoto()
      });
    } catch (err) {
      console.warn("Provider photo sync skipped:", err);
    }
  }

  updateHeader();
  return syncedToCloud;
}

async function renderProfilePage() {
  if (!currentUser) return;

  const name = getEffectiveName();
  const photo = getEffectivePhoto();

  $("profileDisplayName").textContent = name;
  $("profileEmailText").textContent = currentUser.email || "";

  const roleText = isAdmin
    ? "Admin"
    : isPartner
      ? "Verified Partner"
      : "Customer";
  $("profileRoleBadge").textContent = roleText;

  if (photo) {
    $("profilePhotoPreview").src = photo;
    $("profilePhotoPreview").classList.remove("hidden");
    $("profileBigInitial").classList.add("hidden");
    $("removePhotoBtn").classList.remove("hidden");
  } else {
    $("profilePhotoPreview").classList.add("hidden");
    $("profileBigInitial").classList.remove("hidden");
    $("profileBigInitial").textContent = name.trim().charAt(0).toUpperCase() || "U";
    $("removePhotoBtn").classList.add("hidden");
  }

  $("profName").value = userProfile?.name || currentUser.displayName || "";
  $("profPhone").value = userProfile?.phone || "";
  $("profCity").value = userProfile?.city || "";
  $("profPincode").value = userProfile?.pincode || "";
  $("profAddress").value = userProfile?.address || "";
  $("profBio").value = userProfile?.bio || "";

  $("statSaved").textContent = String(getSavedIds().length);

  // Load quick booking stats
  try {
    const snap = await getDocs(query(
      collection(db, "bookings"),
      where("customerId", "==", currentUser.uid),
      limit(50)
    ));
    const list = snap.docs.map(d => d.data());
    $("statBookings").textContent = String(list.length);
    $("statPaid").textContent = String(list.filter(b => b.paymentStatus === "paid").length);
  } catch (err) {
    console.warn("Profile stats load skipped:", err);
  }
}

$("photoInput")?.addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file || !currentUser) return;

  try {
    notify("Photo upload ho rahi hai...");
    const photoData = await compressImageToDataUrl(file);
    const cloudSaved = await persistUserProfile({
      photoData,
      photoRemoved: false
    });
    await renderProfilePage();
    notify(
      cloudSaved
        ? "Profile photo update ho gayi!"
        : "Profile photo save ho gayi (local device par)!"
    );
  } catch (error) {
    handleError(error);
  } finally {
    event.target.value = "";
  }
});

$("removePhotoBtn")?.addEventListener("click", async () => {
  if (!currentUser) return;
  await persistUserProfile({ photoData: "", photoRemoved: true });
  await renderProfilePage();
  notify("Profile photo hata di gayi.");
});

$("copyUidBtn")?.addEventListener("click", async () => {
  if (!currentUser) return;
  try {
    await navigator.clipboard.writeText(currentUser.uid);
    notify("User ID copy ho gayi!");
  } catch {
    notify(`Your UID: ${currentUser.uid}`);
  }
});

$("profileResetPwdBtn")?.addEventListener("click", async () => {
  if (!currentUser?.email) return;
  try {
    await sendPasswordResetEmail(auth, currentUser.email);
    notify("Password reset link aapke email par bhej diya gaya hai.");
  } catch (error) {
    handleError(error);
  }
});

$("profileForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser) return;

  const btn = $("saveProfileBtn");
  btn.disabled = true;

  const name = $("profName").value.trim();
  const phone = $("profPhone").value.trim();
  const city = $("profCity").value.trim();
  const pincode = $("profPincode").value.trim();
  const address = $("profAddress").value.trim();
  const bio = $("profBio").value.trim();

  try {
    if (name && name !== currentUser.displayName) {
      await updateProfile(currentUser, { displayName: name });
    }

    const cloudSaved = await persistUserProfile({
      name,
      phone,
      city,
      pincode,
      address,
      bio
    });

    await renderProfilePage();
    notify(
      cloudSaved
        ? "Profile successfully save ho gayi!"
        : "Profile device par save ho gayi!"
    );
  } catch (error) {
    handleError(error);
  } finally {
    btn.disabled = false;
  }
});

// ==================================
// 3. RAZORPAY PAYMENT HELPER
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
  let activeBase = "";

  for (const base of PAYMENT_API_BASES) {
    try {
      const res = await fetch(`${base}/api/create-order`, {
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
        activeBase = base;
        break;
      }
    } catch (err) {
      console.warn(`Payment API (${base}) unreachable:`, err);
    }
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

          if (orderData?.orderId && response.razorpay_signature && activeBase) {
            const verifyRes = await fetch(`${activeBase}/api/verify-payment`, {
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
// 4. PRINTABLE PAYMENT RECEIPT
// ==================================

function printReceipt(job) {
  const win = window.open("", "_blank", "width=620,height=720");
  if (!win) {
    notify("Popup blocked. Receipt ke liye popup allow karo.");
    return;
  }

  win.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>KaamNear Receipt - ${escapeHTML(job.id)}</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 30px; color: #0f172a; }
        .box { border: 1px solid #cbd5e1; border-radius: 12px; padding: 24px; max-width: 520px; margin: auto; }
        h1 { margin: 0 0 4px; color: #2563eb; }
        .muted { color: #64748b; font-size: 13px; margin: 0 0 18px; }
        table { width: 100%; border-collapse: collapse; margin-top: 16px; }
        td { padding: 8px 0; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
        td:last-child { text-align: right; font-weight: bold; }
        .total td { font-size: 18px; color: #166534; border-bottom: 0; padding-top: 14px; }
      </style>
    </head>
    <body>
      <div class="box">
        <h1>KaamNear</h1>
        <p class="muted">Official Online Service Payment Receipt</p>
        <table>
          <tr><td>Booking ID</td><td>${escapeHTML(job.id)}</td></tr>
          <tr><td>Service</td><td>${escapeHTML(job.service)}</td></tr>
          <tr><td>Provider</td><td>${escapeHTML(job.providerName)}</td></tr>
          <tr><td>Customer</td><td>${escapeHTML(job.customerName)}</td></tr>
          <tr><td>Service Date</td><td>${escapeHTML(job.date)}</td></tr>
          <tr><td>Payment Status</td><td>PAID</td></tr>
          <tr><td>Transaction ID</td><td>${escapeHTML(job.paymentId || "N/A")}</td></tr>
          <tr class="total"><td>Total Paid</td><td>₹${escapeHTML(job.priceEstimate || 0)}</td></tr>
        </table>
      </div>
      <script>window.onload = () => window.print();</script>
    </body>
    </html>
  `);
  win.document.close();
}

// ==================================
// 5. INITIALIZE FIREBASE
// ==================================

if (ready) {
  const app = initializeApp(firebaseConfig);

  auth = getAuth(app);
  db = getFirestore(app);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: "select_account" });

  onAuthStateChanged(auth, async user => {
    currentUser = user;
    userProfile = null;
    isAdmin = false;
    isPartner = false;

    if (user) {
      await loadUserProfileData(user);

      try {
        const [adminDoc, partnerDoc] = await Promise.all([
          getDoc(doc(db, "admins", user.uid)),
          getDoc(doc(db, "providers", user.uid))
        ]);
        isAdmin = adminDoc.exists() && adminDoc.data().active === true;
        isPartner = partnerDoc.exists() && partnerDoc.data().status === "approved";
      } catch (error) {
        console.error("Role check error:", error);
      }
    }

    updateHeader();

    if (user && nextPage !== "home") {
      const target = nextPage;
      nextPage = "home";
      showPage(target);
    } else if (user && currentPage === "auth") {
      showPage("home");
    } else if (!user && ["admin", "orders", "provider", "profile"].includes(currentPage)) {
      showPage("auth");
    } else if (user && currentPage === "profile") {
      renderProfilePage();
    }
  });

  searchProviders();
} else {
  $("searchInfo").textContent =
    "Firebase connection pending. Setup ke baad real providers dikhne lagenge.";
}

// ==================================
// 6. NAVIGATION & PRO AUTH
// ==================================

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", event => {
    event.preventDefault();
    showPage(button.dataset.page);
  });
});

$("loginBtn").addEventListener("click", () => {
  setAuthMode(false);
  showPage("auth");
});

$("logoutBtn").addEventListener("click", async () => {
  if (!checkFirebase()) return;

  try {
    nextPage = "home";
    await signOut(auth);
    currentUser = null;
    userProfile = null;
    isAdmin = false;
    isPartner = false;
    updateHeader();
    showPage("home");
    notify("Logout successful.");
  } catch (error) {
    handleError(error);
  }
});

function setAuthMode(createAccount) {
  registerMode = createAccount;
  $("nameField").classList.toggle("hidden", !registerMode);
  $("forgotRow").classList.toggle("hidden", registerMode);

  $("tabLogin").classList.toggle("active", !registerMode);
  $("tabRegister").classList.toggle("active", registerMode);

  $("authTitle").textContent = registerMode
    ? "Create Your Account"
    : "Welcome Back";

  $("authSubtitle").textContent = registerMode
    ? "Sirf 30 second mein naya KaamNear account banayein."
    : "Apne account mein sign in karke aage badhein.";

  $("authSubmit").textContent = registerMode
    ? "Create Account"
    : "Login";

  $("authName").required = registerMode;
}

$("tabLogin").addEventListener("click", () => setAuthMode(false));
$("tabRegister").addEventListener("click", () => setAuthMode(true));

$("togglePwd").addEventListener("click", () => {
  const input = $("authPassword");
  const showing = input.type === "text";
  input.type = showing ? "password" : "text";
  $("togglePwd").textContent = showing ? "👁️" : "🙈";
});

$("googleLoginBtn").addEventListener("click", async () => {
  if (!checkFirebase() || !googleProvider) return;
  const btn = $("googleLoginBtn");
  btn.disabled = true;

  try {
    await signInWithPopup(auth, googleProvider);
    notify("Google se login ho gaya!");
  } catch (error) {
    handleError(error);
  } finally {
    btn.disabled = false;
  }
});

$("forgotPwdBtn").addEventListener("click", async () => {
  if (!checkFirebase()) return;
  const email = $("authEmail").value.trim();
  if (!email) {
    notify("Pehle upar apna Email Address likho, phir Forgot Password dabao.");
    $("authEmail").focus();
    return;
  }

  try {
    await sendPasswordResetEmail(auth, email);
    notify("Password reset link aapke email par bhej diya gaya hai.");
  } catch (error) {
    handleError(error);
  }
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
      await persistUserProfile({ name });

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
// 7. NEAR ME GPS + SEARCH + QUICK FILTER
// ==================================

$("detectLocBtn")?.addEventListener("click", () => {
  if (!navigator.geolocation) {
    notify("Aapke browser mein GPS location support nahi hai.");
    return;
  }

  const btn = $("detectLocBtn");
  btn.disabled = true;
  btn.textContent = "Locating...";

  navigator.geolocation.getCurrentPosition(
    async pos => {
      try {
        const { latitude, longitude } = pos.coords;
        const res = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`
        );
        const data = await res.json();
        const addr = data.address || {};
        const detected = addr.postcode || addr.city || addr.town || addr.village || addr.county || "";

        if (detected) {
          $("locationSearch").value = detected;
          notify(`Location detected: ${detected}`);
          searchProviders();
        } else {
          notify("City/Pincode detect nahi ho paya, manually likhein.");
        }
      } catch {
        notify("Location fetch karne mein error aaya.");
      } finally {
        btn.disabled = false;
        btn.textContent = "📍 Near Me";
      }
    },
    () => {
      notify("Location permission allow karein.");
      btn.disabled = false;
      btn.textContent = "📍 Near Me";
    },
    { timeout: 10000 }
  );
});

$("savedFilterBtn")?.addEventListener("click", () => {
  savedOnlyMode = !savedOnlyMode;
  updateSavedButton();
  renderProviders();
});

$("quickKeyword")?.addEventListener("input", () => {
  renderProviders();
});

$("searchForm").addEventListener("submit", event => {
  event.preventDefault();
  searchProviders();
});

$("sortProviders").addEventListener("change", () => {
  renderProviders();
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
  const sortMode = $("sortProviders")?.value || "default";
  const keyword = ($("quickKeyword")?.value || "").trim().toLowerCase();
  const savedIds = getSavedIds();
  let list = [...searchResults];

  if (savedOnlyMode) {
    list = list.filter(p => savedIds.includes(p.id));
  }

  if (keyword) {
    list = list.filter(p => {
      const hay = `${p.name} ${p.category} ${p.city} ${p.description}`.toLowerCase();
      return hay.includes(keyword);
    });
  }

  if (sortMode === "priceAsc") {
    list.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
  } else if (sortMode === "priceDesc") {
    list.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
  } else if (sortMode === "ratingDesc") {
    list.sort((a, b) => getAvgRating(b) - getAvgRating(a));
  }

  $("searchInfo").textContent =
    `${list.length} matching professionals shown${savedOnlyMode ? " (Saved Only)" : " (maximum 30)"}.`;

  if (!list.length) {
    $("providerGrid").innerHTML = `
      <div class="card">
        <h3>${savedOnlyMode ? "No saved professionals yet" : "No verified provider found"}</h3>
        <p>${savedOnlyMode ? "Kisi bhi card par ❤️ dabakar save karein." : "Try another location, or invite a professional to register."}</p>
      </div>`;
    return;
  }

  $("providerGrid").innerHTML = list.map(p => {
    const phone10 = cleanIndianPhone(p.phone);
    const isSaved = savedIds.includes(p.id);
    const avg = getAvgRating(p);
    const ratingText = avg > 0
      ? `⭐ ${avg.toFixed(1)} (${p.ratingCount})`
      : "🆕 Verified";

    const waMsg = encodeURIComponent(
      `Namaste ${p.name}, mujhe KaamNear par ${p.category} service chahiye.`
    );

    const avatarHtml = p.photoData
      ? `<img class="providerThumb" src="${p.photoData}" alt="${escapeHTML(p.name)}">`
      : `<span class="providerThumbFallback">${escapeHTML((p.name || "P").charAt(0).toUpperCase())}</span>`;

    const contactRow = phone10 ? `
      <div class="cardActions">
        <a class="btn small outline linkBtn" href="tel:+91${phone10}">📞 Call</a>
        <a class="btn small whatsappBtn linkBtn" target="_blank" rel="noopener"
           href="https://wa.me/91${phone10}?text=${waMsg}">💬 WhatsApp</a>
        <button class="btn small outline" type="button" data-share="${escapeHTML(p.id)}">🔗 Share</button>
      </div>` : "";

    return `
      <article class="card">
        <div class="cardTop">
          <div class="providerIdentity">
            ${avatarHtml}
            <div>
              <h3>${escapeHTML(p.name)}</h3>
              <p class="muted" style="margin:0">${escapeHTML(p.category)}</p>
            </div>
          </div>
          <div class="topRight">
            <span class="ratingPill">${ratingText}</span>
            <button class="favBtn" type="button" data-fav="${escapeHTML(p.id)}" title="Save Partner">
              ${isSaved ? "❤️" : "🤍"}
            </button>
          </div>
        </div>
        <p>📍 ${escapeHTML(p.city)}, ${escapeHTML(p.state)} (${escapeHTML(p.pincode)})</p>
        <p>${escapeHTML(p.description)}</p>
        <p class="price">From ₹${escapeHTML(p.price)}</p>
        <p class="muted">💳 Online Payment &amp; UPI Available</p>

        <button class="btn full" data-book="${escapeHTML(p.id)}">
          Book Now
        </button>
        ${contactRow}
      </article>
    `;
  }).join("");
}

// ==================================
// 8. PROVIDER REGISTRATION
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
    photoData: getEffectivePhoto(),
    ratingSum: 0,
    ratingCount: 0,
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

      // Auto-fill from user profile if available
      const pf = $("providerForm").elements;
      if (!pf.name.value && userProfile?.name) pf.name.value = userProfile.name;
      if (!pf.city.value && userProfile?.city) pf.city.value = userProfile.city;
      if (!pf.pincode.value && userProfile?.pincode) pf.pincode.value = userProfile.pincode;
      if (!pf.phone.value && userProfile?.phone) pf.phone.value = userProfile.phone;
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

  jobs.forEach(j => { bookingsCache[j.id] = j; });

  $("providerJobs").innerHTML = jobs.length
    ? jobs.map(job => bookingCard(job, true)).join("")
    : "<p>No booking requests received yet.</p>";
}

// ==================================
// 9. CUSTOMER BOOKING & PAYMENT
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
  const bf = $("bookingForm").elements;
  bf.customerName.value = getEffectiveName();
  if (userProfile?.phone) bf.phone.value = userProfile.phone;
  if (userProfile?.address) bf.address.value = userProfile.address;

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
      providerPhone: selectedProvider.phone || "",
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

function renderStatusStepper(status) {
  if (status === "cancelled") {
    return `<div class="statusStepper cancelled">❌ Booking Cancelled</div>`;
  }
  const s1 = ["requested", "accepted", "completed"].includes(status) ? "done" : "";
  const s2 = ["accepted", "completed"].includes(status) ? "done" : "";
  const s3 = status === "completed" ? "done" : "";

  return `
    <div class="statusStepper">
      <span class="step ${s1}">1. Requested</span>
      <span class="stepLine ${s2}"></span>
      <span class="step ${s2}">2. Accepted</span>
      <span class="stepLine ${s3}"></span>
      <span class="step ${s3}">3. Completed</span>
    </div>`;
}

function bookingCard(job, forProvider = false, forAdmin = false) {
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

  if (payStatus === "paid") {
    actions += `
      <button class="btn small outline"
        data-receipt="${escapeHTML(job.id)}">🧾 Receipt</button>`;
  }

  const contactPhone = cleanIndianPhone(forProvider ? job.phone : job.providerPhone);
  if (contactPhone) {
    const waText = encodeURIComponent(
      `KaamNear Booking (${job.service}) - Date: ${job.date}`
    );
    actions += `
      <a class="btn small whatsappBtn linkBtn" target="_blank" rel="noopener"
         href="https://wa.me/91${contactPhone}?text=${waText}">💬 WhatsApp</a>`;
  }

  let ratingBox = "";
  if (!forProvider && !forAdmin && job.status === "completed") {
    if (job.rating) {
      ratingBox = `<p class="muted">Your Rating: ${"⭐".repeat(Number(job.rating))}</p>`;
    } else {
      ratingBox = `
        <div class="rateBox">
          <select id="rate-${escapeHTML(job.id)}" class="rateSelect">
            <option value="5">⭐⭐⭐⭐⭐ (5 - Excellent)</option>
            <option value="4">⭐⭐⭐⭐ (4 - Good)</option>
            <option value="3">⭐⭐⭐ (3 - Average)</option>
            <option value="2">⭐⭐ (2 - Poor)</option>
            <option value="1">⭐ (1 - Bad)</option>
          </select>
          <button class="btn small" data-submit-rating="${escapeHTML(job.id)}">Rate</button>
        </div>`;
    }
  }

  return `
    <article class="card">
      <h3>${escapeHTML(job.service)}</h3>
      ${renderStatusStepper(job.status)}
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
      ${ratingBox}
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

    bookings.forEach(j => { bookingsCache[j.id] = j; });

    $("myBookings").innerHTML = bookings.length
      ? bookings.map(job => bookingCard(job)).join("")
      : "<p>You have no bookings yet.</p>";
  } catch (error) {
    handleError(error);
  }
}

// ==================================
// 10. PRIVATE ADMIN DASHBOARD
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

    bookings.forEach(j => { bookingsCache[j.id] = j; });

    const paidBookings = bookings.filter(b => b.paymentStatus === "paid");
    const totalRevenue = paidBookings.reduce(
      (sum, b) => sum + Number(b.priceEstimate || 0), 0
    );

    $("adminStats").innerHTML = `
      <div class="stat">
        <strong>${providers.length}</strong>
        Pending Approvals
      </div>
      <div class="stat">
        <strong>${bookings.length}</strong>
        Recent Bookings
      </div>
      <div class="stat">
        <strong>${paidBookings.length}</strong>
        Paid Orders
      </div>
      <div class="stat">
        <strong>₹${totalRevenue.toLocaleString("en-IN")}</strong>
        Online Revenue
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
// 11. GLOBAL CLICK HANDLERS
// ==================================

document.addEventListener("click", async event => {
  const favBtn = event.target.closest("[data-fav]");
  if (favBtn) {
    const id = favBtn.dataset.fav;
    const current = getSavedIds();
    if (current.includes(id)) {
      setSavedIds(current.filter(x => x !== id));
      notify("Saved list se hataya gaya.");
    } else {
      setSavedIds([...current, id]);
      notify("Saved list mein add ho gaya ❤️");
    }
    renderProviders();
    return;
  }

  const shareBtn = event.target.closest("[data-share]");
  if (shareBtn) {
    const p = searchResults.find(x => x.id === shareBtn.dataset.share);
    if (!p) return;
    const shareText = `${p.name} (${p.category}) - ${p.city} | From ₹${p.price} on KaamNear: ${location.origin}`;
    if (navigator.share) {
      navigator.share({ title: `KaamNear - ${p.name}`, text: shareText, url: location.origin }).catch(() => {});
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(shareText);
      notify("Partner details copy ho gayi! Ab kahin bhi paste karo.");
    }
    return;
  }

  const bookButton = event.target.closest("[data-book]");
  if (bookButton) {
    openBooking(bookButton.dataset.book);
    return;
  }

  const receiptButton = event.target.closest("[data-receipt]");
  if (receiptButton) {
    const job = bookingsCache[receiptButton.dataset.receipt];
    if (job) printReceipt(job);
    return;
  }

  const rateButton = event.target.closest("[data-submit-rating]");
  if (rateButton) {
    if (!currentUser) return;
    const bookingId = rateButton.dataset.submitRating;
    const ratingVal = Number($(`rate-${bookingId}`)?.value || 5);
    const job = bookingsCache[bookingId];
    if (!job) return;

    rateButton.disabled = true;
    try {
      await updateDoc(doc(db, "bookings", bookingId), {
        rating: ratingVal,
        ratedAt: serverTimestamp()
      });

      if (job.providerId) {
        try {
          await updateDoc(doc(db, "providers", job.providerId), {
            ratingSum: increment(ratingVal),
            ratingCount: increment(1)
          });
        } catch (err) {
          console.warn("Provider rating aggregate update skipped:", err);
        }
      }

      notify("Thank you for rating!");
      await loadMyBookings();
    } catch (error) {
      handleError(error);
    } finally {
      rateButton.disabled = false;
    }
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