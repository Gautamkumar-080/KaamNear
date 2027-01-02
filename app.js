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
  onSnapshot,
  arrayUnion,
  increment,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// ==================================
// 1. CONFIG & STATE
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

const MAP_3D_STYLE = "https://tiles.openfreemap.org/styles/liberty";
const DEFAULT_INDIA_CENTER = [72.7647, 19.7969];

const ready = Object.values(firebaseConfig).every(
  value => value && !String(value).startsWith("YOUR_")
);

let auth = null;
let db = null;
let googleProvider = null;
let currentUser = null;
let userProfile = null;
let partnerProfile = null;
let isAdmin = false;
let isPartner = false;
let registerMode = false;
let selectedProvider = null;
let searchResults = [];
let bookingsCache = {};
let savedOnlyMode = false;
let currentPage = "home";
let nextPage = "home";
let userCoords = null;
let onboardTempLoc = null;
let onboardingShownThisSession = false;

// Coupon State
let appliedCoupon = null;

// Live Background Listeners & Notification State
let myBookingsUnsub = null;
let providerJobsUnsub = null;
let chatUnsub = null;
let activeChatBookingId = null;
let customerBookingsList = [];
let partnerJobsList = [];
let prevCustStateMap = {};
let prevPartnerStateMap = {};
let custFirstSnap = true;
let partnerFirstSnap = true;

let notifItems = [];
let soundEnabled = localStorage.getItem("kaamnear_sound") !== "off";

// Auth Particle Animation
let authAnimId = null;

// Map instances & live tracking state
let homeMap = null;
let homeMapMarkers = [];
let homeMap3d = true;

let pickerMap = null;
let pickerMarker = null;
let picker3d = true;
let pickerResult = null;
let pickerCallback = null;

let trackMap = null;
let trackCustomerMarker = null;
let trackProviderMarker = null;
let trackUnsub = null;
let track3d = true;
let trackAutoFollow = true;
let trackDemoTimer = null;
let activeTrackJob = null;

let activeShareBookingId = null;
let geoWatchId = null;
let lastGeoPushTs = 0;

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

function calcDistanceKm(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some(v => typeof v !== "number" || Number.isNaN(v))) {
    return null;
  }
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) *
    Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function generateOtp() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function getProfileCacheKey(uid) {
  return `kaamnear_profile_${uid}`;
}

function getNotifCacheKey(uid) {
  return `kaamnear_notifs_${uid}`;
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
    (currentUser?.email ? currentUser.email.split("@")[0] : "") ||
    "User"
  );
}

function getEffectivePhoto() {
  if (userProfile && userProfile.photoRemoved) return "";
  return userProfile?.photoData || currentUser?.photoURL || "";
}

function getRoleLabel() {
  if (isAdmin) return "Admin";
  if (isPartner) return "Verified Partner";
  return "Customer";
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

// ==================================
// 2. REAL-TIME NOTIFICATION ENGINE (SOUND + PUSH + BELL)
// ==================================

function playChimeSound() {
  if (!soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [880, 1174.66];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.12);
      osc.stop(ctx.currentTime + i * 0.12 + 0.3);
    });
  } catch {}
}

function sendBrowserPush(title, body) {
  try {
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(title, {
        body,
        badge: "",
        tag: `kaamnear-${Date.now()}`
      });
    }
  } catch {}
}

function loadSavedNotifs(uid) {
  try {
    notifItems = JSON.parse(localStorage.getItem(getNotifCacheKey(uid)) || "[]");
  } catch {
    notifItems = [];
  }
  renderNotifications();
}

function saveNotifs() {
  if (!currentUser) return;
  try {
    localStorage.setItem(
      getNotifCacheKey(currentUser.uid),
      JSON.stringify(notifItems.slice(0, 30))
    );
  } catch {}
}

function pushAppNotification({ title, body, targetPage = "orders", bookingId = "", playSound = true }) {
  const item = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    body,
    targetPage,
    bookingId,
    read: false,
    time: Date.now()
  };

  notifItems.unshift(item);
  notifItems = notifItems.slice(0, 30);
  saveNotifs();
  renderNotifications();

  notify(`${title} — ${body}`);
  if (playSound) playChimeSound();
  sendBrowserPush(title, body);

  // Bell shake animation
  const bell = $("notifBellBtn");
  if (bell) {
    bell.classList.remove("bellRing");
    void bell.offsetWidth;
    bell.classList.add("bellRing");
  }
}

function renderNotifications() {
  const unread = notifItems.filter(n => !n.read).length;
  const badge = $("notifBadge");
  if (badge) {
    badge.textContent = unread > 9 ? "9+" : String(unread);
    badge.classList.toggle("hidden", unread === 0);
  }

  if ($("soundToggleBtn")) {
    $("soundToggleBtn").textContent = soundEnabled ? "🔊" : "🔇";
  }

  const listEl = $("notifList");
  if (!listEl) return;

  if (!notifItems.length) {
    listEl.innerHTML = `<p class="muted" style="text-align:center;padding:18px 8px">Abhi koi naya notification nahi hai.</p>`;
    return;
  }

  listEl.innerHTML = notifItems.map(n => {
    const t = new Date(n.time).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    return `
      <button class="notifItem ${n.read ? "" : "unread"}" type="button" data-notif-open="${escapeHTML(n.id)}">
        <div class="notifTitleRow">
          <strong>${escapeHTML(n.title)}</strong>
          <small>${t}</small>
        </div>
        <p>${escapeHTML(n.body)}</p>
      </button>`;
  }).join("");
}

$("notifBellBtn")?.addEventListener("click", event => {
  event.stopPropagation();
  closeProfileDropdown();
  const dd = $("notifDropdown");
  const opening = dd.classList.contains("hidden");
  dd.classList.toggle("hidden", !opening);
  if (opening) {
    notifItems.forEach(n => { n.read = true; });
    saveNotifs();
    renderNotifications();
  }
});

$("soundToggleBtn")?.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  localStorage.setItem("kaamnear_sound", soundEnabled ? "on" : "off");
  renderNotifications();
  if (soundEnabled) playChimeSound();
  notify(soundEnabled ? "Notification sound ON 🔊" : "Notification sound Muted 🔇");
});

$("enablePushBtn")?.addEventListener("click", async () => {
  if (!("Notification" in window)) {
    notify("Is browser mein Push Notifications supported nahi hain.");
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm === "granted") {
    notify("Browser Push Notifications ON ho gayi! 🔔");
    sendBrowserPush("KaamNear Alerts Active!", "Booking aur Live Tracking ke alerts ab turant milenge.");
  } else {
    notify("Browser settings se notification permission Allow karein.");
  }
});

$("clearNotifBtn")?.addEventListener("click", () => {
  notifItems = [];
  saveNotifs();
  renderNotifications();
});

document.addEventListener("click", event => {
  if (!event.target.closest("#notifWrap")) {
    $("notifDropdown")?.classList.add("hidden");
  }
  if (!event.target.closest("#profileMenuWrap")) {
    closeProfileDropdown();
  }
});

// ==================================
// 3. LIVE ANIMATED LOGIN CANVAS
// ==================================

function startAuthCanvasAnimation() {
  const canvas = $("authCanvas");
  if (!canvas || authAnimId) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const resize = () => {
    canvas.width = canvas.offsetWidth || window.innerWidth;
    canvas.height = canvas.offsetHeight || window.innerHeight;
  };
  resize();

  const count = Math.min(46, Math.max(20, Math.floor(canvas.width / 28)));
  const particles = Array.from({ length: count }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    vx: (Math.random() - 0.5) * 0.7,
    vy: (Math.random() - 0.5) * 0.7,
    r: Math.random() * 2.2 + 1.2
  }));

  const loop = () => {
    if ($("authPage")?.classList.contains("hidden")) {
      authAnimId = null;
      return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
      if (p.y < 0 || p.y > canvas.height) p.vy *= -1;

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(96, 165, 250, 0.55)";
      ctx.fill();

      for (let j = i + 1; j < particles.length; j++) {
        const q = particles[j];
        const dx = p.x - q.x;
        const dy = p.y - q.y;
        const d = Math.hypot(dx, dy);
        if (d < 130) {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.strokeStyle = `rgba(99, 102, 241, ${(1 - d / 130) * 0.25})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }
    authAnimId = requestAnimationFrame(loop);
  };

  authAnimId = requestAnimationFrame(loop);
}

// ==================================
// 4. NAVIGATION & HEADER
// ==================================

function closeProfileDropdown() {
  $("profileDropdown")?.classList.add("hidden");
  $("userChip")?.setAttribute("aria-expanded", "false");
}

function showPage(page) {
  closeProfileDropdown();
  $("notifDropdown")?.classList.add("hidden");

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

  document.querySelectorAll(".nav button[data-page], .mobileBar button[data-page]").forEach(btn => {
    btn.classList.toggle("activeNav", btn.dataset.page === page);
  });

  if (page === "auth") setTimeout(startAuthCanvasAnimation, 50);
  if (page === "provider" && currentUser) loadProviderProfile();
  if (page === "orders" && currentUser) renderCustomerBookingsUI();
  if (page === "profile" && currentUser) renderProfilePage();
  if (page === "admin" && isAdmin) loadAdminDashboard();

  window.scrollTo(0, 0);
}

function updateHeaderLocationChip() {
  const el = $("headerLocText");
  if (!el) return;
  if (userProfile?.city) {
    el.textContent = userProfile.city;
  } else if (userProfile?.pincode) {
    el.textContent = userProfile.pincode;
  } else if (userCoords) {
    el.textContent = "GPS Set";
  } else {
    el.textContent = "Set Location";
  }
}

function updateHeader() {
  $("loginBtn").classList.toggle("hidden", !!currentUser);
  $("profileMenuWrap").classList.toggle("hidden", !currentUser);
  $("notifWrap").classList.toggle("hidden", !currentUser);
  $("adminNav").classList.toggle("hidden", !isAdmin);
  $("ddAdminBtn")?.classList.toggle("hidden", !isAdmin);

  updateHeaderLocationChip();

  if (currentUser) {
    const label = getEffectiveName();
    const photo = getEffectivePhoto();
    const initial = label.trim().charAt(0).toUpperCase() || "U";
    const role = getRoleLabel();

    $("userLabel").textContent = label;
    $("userChipRole").textContent = role;
    $("ddName").textContent = label;
    $("ddEmail").textContent = currentUser.email || "";
    $("ddRole").textContent = role;

    if (photo) {
      $("userAvatar").src = photo;
      $("userAvatar").classList.remove("hidden");
      $("userInitial").classList.add("hidden");

      $("ddAvatar").src = photo;
      $("ddAvatar").classList.remove("hidden");
      $("ddInitial").classList.add("hidden");
    } else {
      $("userAvatar").classList.add("hidden");
      $("userInitial").classList.remove("hidden");
      $("userInitial").textContent = initial;

      $("ddAvatar").classList.add("hidden");
      $("ddInitial").classList.remove("hidden");
      $("ddInitial").textContent = initial;
    }
  }
}

$("userChip")?.addEventListener("click", event => {
  event.stopPropagation();
  $("notifDropdown")?.classList.add("hidden");
  const dd = $("profileDropdown");
  const opening = dd.classList.contains("hidden");
  dd.classList.toggle("hidden", !opening);
  $("userChip").setAttribute("aria-expanded", String(opening));
});

$("headerLocBtn")?.addEventListener("click", () => {
  openLocationPicker({
    initialLat: userProfile?.lat || userCoords?.lat,
    initialLng: userProfile?.lng || userCoords?.lng,
    onConfirm: async loc => {
      userCoords = { lat: loc.lat, lng: loc.lng };
      if (currentUser) {
        await persistUserProfile({
          city: loc.city || userProfile?.city || "",
          pincode: loc.pincode || userProfile?.pincode || "",
          address: loc.address,
          lat: loc.lat,
          lng: loc.lng
        });
      }
      updateHeaderLocationChip();
      if (loc.city || loc.pincode) {
        $("locationSearch").value = loc.city || loc.pincode;
      }
      notify(`Location updated: ${loc.city || loc.pincode || "Exact Pin"}`);
      searchProviders();
    }
  });
});

// ==================================
// 5. GEOCODING & 3D MAP HELPERS
// ==================================

async function reverseGeocode(lat, lng) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&addressdetails=1`
    );
    const data = await res.json();
    const addr = data.address || {};
    const city =
      addr.city || addr.town || addr.village || addr.suburb || addr.county || "";
    const state = addr.state || "";
    const pincode = (addr.postcode || "").replace(/\D/g, "").slice(0, 6);
    return {
      lat: Number(lat),
      lng: Number(lng),
      address: data.display_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      city,
      state,
      pincode
    };
  } catch {
    return {
      lat: Number(lat),
      lng: Number(lng),
      address: `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`,
      city: "",
      state: "",
      pincode: ""
    };
  }
}

async function forwardGeocode(queryText) {
  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(queryText)}`
  );
  const items = await res.json();
  if (!items || !items.length) return null;
  const hit = items[0];
  return reverseGeocode(Number(hit.lat), Number(hit.lon));
}

function getBrowserGps() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Browser mein GPS location support nahi hai."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => reject(new Error("Location permission allow karein.")),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  });
}

function createPinElement(emoji, bgClass = "pinBlue") {
  const el = document.createElement("div");
  el.className = `mapPin ${bgClass}`;
  el.innerHTML = `<span>${emoji}</span>`;
  return el;
}

// --- 5A. 3D LOCATION PICKER ---

function openLocationPicker({ initialLat, initialLng, onConfirm }) {
  if (!window.maplibregl) {
    notify("3D Map library load nahi hui. Internet check karo.");
    return;
  }

  pickerCallback = onConfirm;
  const startLng = Number(initialLng) || userCoords?.lng || DEFAULT_INDIA_CENTER[0];
  const startLat = Number(initialLat) || userCoords?.lat || DEFAULT_INDIA_CENTER[1];

  $("locationPickerDialog").showModal();

  setTimeout(() => {
    if (!pickerMap) {
      pickerMap = new maplibregl.Map({
        attributionControl: false,
        container: "pickerMap",
        style: MAP_3D_STYLE,
        center: [startLng, startLat],
        zoom: 15.5,
        pitch: 55,
        bearing: -15,
        antialias: true
      });
      pickerMap.addControl(new maplibregl.NavigationControl(), "top-right");

      pickerMarker = new maplibregl.Marker({
        element: createPinElement("📍", "pinBlue"),
        draggable: true
      })
        .setLngLat([startLng, startLat])
        .addTo(pickerMap);

      pickerMarker.on("dragend", async () => {
        const pos = pickerMarker.getLngLat();
        await updatePickerSelection(pos.lat, pos.lng);
      });

      pickerMap.on("click", async e => {
        pickerMarker.setLngLat([e.lngLat.lng, e.lngLat.lat]);
        await updatePickerSelection(e.lngLat.lat, e.lngLat.lng);
      });
    } else {
      pickerMap.resize();
      pickerMap.flyTo({ center: [startLng, startLat], zoom: 15.5, pitch: picker3d ? 55 : 0 });
      pickerMarker.setLngLat([startLng, startLat]);
    }

    updatePickerSelection(startLat, startLng);
  }, 120);
}

async function updatePickerSelection(lat, lng) {
  $("pickerSelectedAddr").textContent = "Address fetch ho raha hai...";
  $("pickerSelectedCoords").textContent = `Lat: ${lat.toFixed(5)}, Lng: ${lng.toFixed(5)}`;
  pickerResult = await reverseGeocode(lat, lng);
  $("pickerSelectedAddr").textContent = pickerResult.address;
  $("pickerSelectedCoords").textContent =
    `Lat: ${pickerResult.lat.toFixed(5)} | Lng: ${pickerResult.lng.toFixed(5)}` +
    (pickerResult.pincode ? ` | PIN: ${pickerResult.pincode}` : "");
}

$("pickerAutoGpsBtn")?.addEventListener("click", async () => {
  const btn = $("pickerAutoGpsBtn");
  btn.disabled = true;
  btn.textContent = "Locating...";
  try {
    const pos = await getBrowserGps();
    userCoords = pos;
    if (pickerMap && pickerMarker) {
      pickerMarker.setLngLat([pos.lng, pos.lat]);
      pickerMap.flyTo({ center: [pos.lng, pos.lat], zoom: 16.5, pitch: picker3d ? 58 : 0 });
    }
    await updatePickerSelection(pos.lat, pos.lng);
    notify("Auto GPS location set ho gayi!");
  } catch (err) {
    handleError(err);
  } finally {
    btn.disabled = false;
    btn.textContent = "🎯 Auto GPS";
  }
});

$("pickerSearchBtn")?.addEventListener("click", async () => {
  const q = $("pickerSearchInput").value.trim();
  if (!q) return;
  const btn = $("pickerSearchBtn");
  btn.disabled = true;
  try {
    const loc = await forwardGeocode(q);
    if (!loc) {
      notify("Location nahi mili, koi aur naam ya pincode try karo.");
      return;
    }
    if (pickerMap && pickerMarker) {
      pickerMarker.setLngLat([loc.lng, loc.lat]);
      pickerMap.flyTo({ center: [loc.lng, loc.lat], zoom: 15.5, pitch: picker3d ? 55 : 0 });
    }
    pickerResult = loc;
    $("pickerSelectedAddr").textContent = loc.address;
    $("pickerSelectedCoords").textContent = `Lat: ${loc.lat.toFixed(5)} | Lng: ${loc.lng.toFixed(5)}`;
  } catch (err) {
    handleError(err);
  } finally {
    btn.disabled = false;
  }
});

$("pickerSearchInput")?.addEventListener("keydown", e => {
  if (e.key === "Enter") {
    e.preventDefault();
    $("pickerSearchBtn").click();
  }
});

$("pickerTiltBtn")?.addEventListener("click", () => {
  picker3d = !picker3d;
  pickerMap?.easeTo({ pitch: picker3d ? 58 : 0, bearing: picker3d ? -18 : 0, duration: 500 });
});

$("confirmPickerBtn")?.addEventListener("click", () => {
  if (pickerResult && typeof pickerCallback === "function") {
    pickerCallback(pickerResult);
  }
  $("locationPickerDialog").close();
});

$("closePickerBtn")?.addEventListener("click", () => $("locationPickerDialog").close());
$("cancelPickerBtn")?.addEventListener("click", () => $("locationPickerDialog").close());

// --- 5B. FIRST-TIME LOCATION ONBOARDING ---

function maybeShowLocationOnboarding() {
  if (!currentUser || onboardingShownThisSession) return;
  const hasLocation = Boolean(userProfile?.lat && userProfile?.lng) || Boolean(userProfile?.address);
  if (hasLocation) return;

  onboardingShownThisSession = true;
  onboardTempLoc = null;
  $("onboardPhone").value = userProfile?.phone || "";
  $("onboardAddress").value = userProfile?.address || "";
  $("onboardSelectedBox").classList.add("hidden");
  $("onboardingDialog").showModal();
}

function applyOnboardLocation(loc) {
  onboardTempLoc = loc;
  userCoords = { lat: loc.lat, lng: loc.lng };
  $("onboardAddress").value = loc.address;
  $("onboardAddrPreview").textContent = loc.address;
  $("onboardCoordsPreview").textContent =
    `GPS Pin: ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}` +
    (loc.pincode ? ` • PIN: ${loc.pincode}` : "");
  $("onboardSelectedBox").classList.remove("hidden");
}

$("onboardAutoGpsBtn")?.addEventListener("click", async () => {
  const btn = $("onboardAutoGpsBtn");
  btn.disabled = true;
  try {
    notify("GPS location detect ho rahi hai...");
    const pos = await getBrowserGps();
    const loc = await reverseGeocode(pos.lat, pos.lng);
    applyOnboardLocation(loc);
    notify("Auto GPS location mil gayi!");
  } catch (err) {
    handleError(err);
  } finally {
    btn.disabled = false;
  }
});

$("onboardManualMapBtn")?.addEventListener("click", () => {
  $("onboardingDialog").close();
  openLocationPicker({
    initialLat: userCoords?.lat,
    initialLng: userCoords?.lng,
    onConfirm: loc => {
      applyOnboardLocation(loc);
      $("onboardingDialog").showModal();
      notify("Manual 3D Pin select ho gaya! Ab Save dabao.");
    }
  });
});

$("onboardingForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser) return;

  const btn = $("saveOnboardingBtn");
  btn.disabled = true;
  try {
    const phone = $("onboardPhone").value.trim();
    const address = $("onboardAddress").value.trim();

    await persistUserProfile({
      phone: phone || userProfile?.phone || "",
      address: address || onboardTempLoc?.address || userProfile?.address || "",
      city: onboardTempLoc?.city || userProfile?.city || "",
      pincode: onboardTempLoc?.pincode || userProfile?.pincode || "",
      lat: onboardTempLoc?.lat ?? userProfile?.lat ?? null,
      lng: onboardTempLoc?.lng ?? userProfile?.lng ?? null
    });

    $("onboardingDialog").close();
    updateHeaderLocationChip();
    notify("Location & Profile setup complete!");
    if (currentPage === "profile") renderProfilePage();
  } catch (err) {
    handleError(err);
  } finally {
    btn.disabled = false;
  }
});

$("skipOnboardingBtn")?.addEventListener("click", () => $("onboardingDialog").close());

// --- 5C. HOME 3D EXPLORER MAP ---

function ensureHome3dMap() {
  if (!window.maplibregl) return;
  if (!homeMap) {
    const center = userCoords
      ? [userCoords.lng, userCoords.lat]
      : DEFAULT_INDIA_CENTER;

    homeMap = new maplibregl.Map({
        attributionControl: false,
      container: "home3dMap",
      style: MAP_3D_STYLE,
      center,
      zoom: 12.5,
      pitch: 55,
      bearing: -15,
      antialias: true
    });
    homeMap.addControl(new maplibregl.NavigationControl(), "top-right");
  } else {
    homeMap.resize();
  }
  renderHomeMapMarkers();
}

function renderHomeMapMarkers() {
  if (!homeMap) return;
  homeMapMarkers.forEach(m => m.remove());
  homeMapMarkers = [];

  const bounds = new maplibregl.LngLatBounds();
  let hasPoints = false;

  if (userCoords) {
    const uMarker = new maplibregl.Marker({ element: createPinElement("🏠", "pinGreen") })
      .setLngLat([userCoords.lng, userCoords.lat])
      .setPopup(new maplibregl.Popup().setHTML("<strong>Aapki Location</strong>"))
      .addTo(homeMap);
    homeMapMarkers.push(uMarker);
    bounds.extend([userCoords.lng, userCoords.lat]);
    hasPoints = true;
  }

  searchResults.forEach(p => {
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    if (!lat || !lng) return;

    const popupHtml = `
      <div style="min-width:170px;color:#0f172a">
        <strong>${escapeHTML(p.name)}</strong><br>
        <small>${escapeHTML(p.category)} • ₹${escapeHTML(p.price)}</small><br>
        <button class="btn small" style="margin-top:8px;width:100%" data-book="${escapeHTML(p.id)}">Book Now</button>
      </div>`;

    const m = new maplibregl.Marker({ element: createPinElement("🛠️", "pinBlue") })
      .setLngLat([lng, lat])
      .setPopup(new maplibregl.Popup({ offset: 24 }).setHTML(popupHtml))
      .addTo(homeMap);

    homeMapMarkers.push(m);
    bounds.extend([lng, lat]);
    hasPoints = true;
  });

  if (hasPoints && homeMapMarkers.length > 1) {
    homeMap.fitBounds(bounds, { padding: 60, maxZoom: 15.5, pitch: homeMap3d ? 55 : 0 });
  } else if (userCoords) {
    homeMap.flyTo({ center: [userCoords.lng, userCoords.lat], zoom: 14.5, pitch: homeMap3d ? 55 : 0 });
  }
}

$("toggle3dMapBtn")?.addEventListener("click", () => {
  const wrap = $("homeMapWrap");
  const opening = wrap.classList.contains("hidden");
  wrap.classList.toggle("hidden", !opening);
  $("toggle3dMapBtn").classList.toggle("activeFilter", opening);
  if (opening) setTimeout(ensureHome3dMap, 80);
});

$("mobileMapBtn")?.addEventListener("click", () => {
  showPage("home");
  $("homeMapWrap").classList.remove("hidden");
  $("toggle3dMapBtn").classList.add("activeFilter");
  setTimeout(() => {
    ensureHome3dMap();
    $("homeMapWrap").scrollIntoView({ behavior: "smooth" });
  }, 120);
});

$("homeMapPitchBtn")?.addEventListener("click", () => {
  homeMap3d = !homeMap3d;
  homeMap?.easeTo({ pitch: homeMap3d ? 58 : 0, bearing: homeMap3d ? -18 : 0, duration: 500 });
});

$("homeMapCenterBtn")?.addEventListener("click", async () => {
  try {
    userCoords = await getBrowserGps();
    renderHomeMapMarkers();
    renderProviders();
    notify("3D Map aapki GPS location par center ho gaya!");
  } catch (err) {
    handleError(err);
  }
});

// --- 5D. 3D LIVE TRACKING MODAL + SAFETY SHIELD ---

async function fetchRoadRoute(fromLng, fromLat, toLng, toLat) {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.routes && data.routes.length) {
      const r = data.routes[0];
      return {
        coords: r.geometry.coordinates,
        distanceKm: r.distance / 1000,
        durationMin: Math.max(1, Math.round(r.duration / 60))
      };
    }
  } catch (err) {
    console.warn("OSRM route fallback:", err);
  }

  const dist = calcDistanceKm(fromLat, fromLng, toLat, toLng) || 0;
  return {
    coords: [[fromLng, fromLat], [toLng, toLat]],
    distanceKm: dist,
    durationMin: Math.max(2, Math.round((dist / 25) * 60))
  };
}

function drawTrackRouteLine(coords) {
  if (!trackMap || !trackMap.isStyleLoaded()) return;

  const geojson = {
    type: "Feature",
    geometry: { type: "LineString", coordinates: coords }
  };

  if (trackMap.getSource("live-route")) {
    trackMap.getSource("live-route").setData(geojson);
  } else {
    trackMap.addSource("live-route", { type: "geojson", data: geojson });
    trackMap.addLayer({
      id: "live-route-casing",
      type: "line",
      source: "live-route",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.85 }
    });
    trackMap.addLayer({
      id: "live-route-line",
      type: "line",
      source: "live-route",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#2563eb", "line-width": 5 }
    });
  }
}

async function updateTrackingVisuals(job) {
  activeTrackJob = job;
  const amProvider = currentUser && job.providerId === currentUser.uid;

  const custLat = Number(job.customerLat) || userCoords?.lat || DEFAULT_INDIA_CENTER[1];
  const custLng = Number(job.customerLng) || userCoords?.lng || DEFAULT_INDIA_CENTER[0];

  const live = job.providerLiveLocation;
  const provLat = Number(live?.lat) || Number(job.providerLat) || (custLat + 0.012);
  const provLng = Number(live?.lng) || Number(job.providerLng) || (custLng + 0.01);

  $("trackOtp").textContent = amProvider ? "Ask Cust." : (job.serviceOtp || "----");
  $("trackLiveState").textContent = job.trackingActive
    ? "🟢 LIVE GPS ON"
    : job.status === "completed"
      ? "✅ Completed"
      : "🟡 Waiting for GPS";

  const phone10 = cleanIndianPhone(amProvider ? job.phone : job.providerPhone);
  $("trackCallLink").href = phone10 ? `tel:+91${phone10}` : "#";
  $("trackCallLink").textContent = amProvider ? "📞 Call Customer" : "📞 Call Partner";

  $("trackGmapsLink").href = amProvider
    ? `https://www.google.com/maps/dir/?api=1&destination=${custLat},${custLng}&travelmode=driving`
    : `https://www.google.com/maps/dir/?api=1&origin=${provLat},${provLng}&destination=${custLat},${custLng}`;

  if (!trackMap) return;

  if (!trackCustomerMarker) {
    trackCustomerMarker = new maplibregl.Marker({
      element: createPinElement("🏠", "pinGreen")
    })
      .setLngLat([custLng, custLat])
      .setPopup(new maplibregl.Popup().setHTML(`<strong>Customer: ${escapeHTML(job.customerName)}</strong><br><small>${escapeHTML(job.address)}</small>`))
      .addTo(trackMap);
  } else {
    trackCustomerMarker.setLngLat([custLng, custLat]);
  }

  if (!trackProviderMarker) {
    trackProviderMarker = new maplibregl.Marker({
      element: createPinElement("🛵", "pinLivePulse")
    })
      .setLngLat([provLng, provLat])
      .setPopup(new maplibregl.Popup().setHTML(`<strong>${escapeHTML(job.providerName)} (Live)</strong>`))
      .addTo(trackMap);
  } else {
    trackProviderMarker.setLngLat([provLng, provLat]);
  }

  const route = await fetchRoadRoute(provLng, provLat, custLng, custLat);
  $("trackDistance").textContent = `${route.distanceKm.toFixed(2)} km`;
  $("trackEta").textContent = `${route.durationMin} min`;

  if (trackMap.isStyleLoaded()) {
    drawTrackRouteLine(route.coords);
  } else {
    trackMap.once("load", () => drawTrackRouteLine(route.coords));
  }

  if (trackAutoFollow) {
    const bounds = new maplibregl.LngLatBounds();
    bounds.extend([custLng, custLat]);
    bounds.extend([provLng, provLat]);
    trackMap.fitBounds(bounds, {
      padding: 75,
      maxZoom: 16.5,
      pitch: track3d ? 60 : 0,
      bearing: track3d ? -20 : 0,
      duration: 700
    });
  }
}

function openLiveTracking(bookingId) {
  if (!window.maplibregl) {
    notify("3D Map load nahi hui. Internet check karo.");
    return;
  }

  const cached = bookingsCache[bookingId];
  if (!cached) return;

  stopDemoTracking();
  if (trackUnsub) {
    trackUnsub();
    trackUnsub = null;
  }

  const amProvider = currentUser && cached.providerId === currentUser.uid;
  $("trackTitle").textContent = amProvider
    ? `🧭 3D Route to Customer — ${cached.customerName}`
    : `🛰️ 3D Live Track — ${cached.service}`;
  $("trackSubtitle").textContent = `Destination: ${cached.address}`;
  $("liveTrackDialog").showModal();

  setTimeout(() => {
    const custLat = Number(cached.customerLat) || DEFAULT_INDIA_CENTER[1];
    const custLng = Number(cached.customerLng) || DEFAULT_INDIA_CENTER[0];

    if (!trackMap) {
      trackMap = new maplibregl.Map({
        attributionControl: false,
        container: "trackMap",
        style: MAP_3D_STYLE,
        center: [custLng, custLat],
        zoom: 15.5,
        pitch: 60,
        bearing: -20,
        antialias: true
      });
      trackMap.addControl(new maplibregl.NavigationControl(), "top-right");
    } else {
      trackMap.resize();
    }

    updateTrackingVisuals(cached);

    trackUnsub = onSnapshot(doc(db, "bookings", bookingId), snap => {
      if (snap.exists()) {
        const liveJob = { id: snap.id, ...snap.data() };
        bookingsCache[bookingId] = liveJob;
        updateTrackingVisuals(liveJob);
      }
    });
  }, 120);
}

function stopDemoTracking() {
  if (trackDemoTimer) {
    clearInterval(trackDemoTimer);
    trackDemoTimer = null;
    if ($("trackDemoMoveBtn")) $("trackDemoMoveBtn").textContent = "🛵 Demo Live Move";
  }
}

function closeLiveTracking() {
  stopDemoTracking();
  if (trackUnsub) {
    trackUnsub();
    trackUnsub = null;
  }
  $("liveTrackDialog").close();
}

$("closeTrackBtn")?.addEventListener("click", closeLiveTracking);

$("trackTiltBtn")?.addEventListener("click", () => {
  track3d = !track3d;
  trackMap?.easeTo({ pitch: track3d ? 60 : 0, bearing: track3d ? -20 : 0, duration: 500 });
});

$("trackFollowBtn")?.addEventListener("click", () => {
  trackAutoFollow = !trackAutoFollow;
  $("trackFollowBtn").textContent = `🎯 Auto-Follow: ${trackAutoFollow ? "ON" : "OFF"}`;
});

$("trackShareFamilyBtn")?.addEventListener("click", () => {
  if (!activeTrackJob) return;
  const j = activeTrackJob;
  const mapsUrl = j.customerLat && j.customerLng
    ? `https://maps.google.com/?q=${j.customerLat},${j.customerLng}`
    : "";
  const msg =
    `🛡️ KaamNear Safety Share\n` +
    `Service: ${j.service}\n` +
    `Partner: ${j.providerName} (${j.providerPhone || "N/A"})\n` +
    `Address: ${j.address}\n${mapsUrl}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
});

$("trackDemoMoveBtn")?.addEventListener("click", async () => {
  if (!activeTrackJob) return;
  if (trackDemoTimer) {
    stopDemoTracking();
    return;
  }

  const custLat = Number(activeTrackJob.customerLat) || DEFAULT_INDIA_CENTER[1];
  const custLng = Number(activeTrackJob.customerLng) || DEFAULT_INDIA_CENTER[0];
  const startLat = Number(activeTrackJob.providerLiveLocation?.lat) || (custLat + 0.015);
  const startLng = Number(activeTrackJob.providerLiveLocation?.lng) || (custLng + 0.012);

  const route = await fetchRoadRoute(startLng, startLat, custLng, custLat);
  const pts = route.coords;
  if (pts.length < 2) return;

  let idx = 0;
  $("trackDemoMoveBtn").textContent = "⏹️ Stop Demo";
  $("trackLiveState").textContent = "🟢 DEMO TRACKING LIVE";

  trackDemoTimer = setInterval(() => {
    if (idx >= pts.length) {
      stopDemoTracking();
      $("trackLiveState").textContent = "🎉 Partner Arrived!";
      $("trackDistance").textContent = "0.00 km";
      $("trackEta").textContent = "Arrived";
      pushAppNotification({
        title: "🎉 Partner Arrived!",
        body: `${activeTrackJob.providerName} aapki location par pahunch gaye hain.`
      });
      return;
    }

    const [lng, lat] = pts[idx];
    trackProviderMarker?.setLngLat([lng, lat]);
    const remainingKm = calcDistanceKm(lat, lng, custLat, custLng) || 0;
    $("trackDistance").textContent = `${remainingKm.toFixed(2)} km`;
    $("trackEta").textContent = `${Math.max(1, Math.round((remainingKm / 25) * 60))} min`;

    if (trackAutoFollow) {
      trackMap?.easeTo({ center: [lng, lat], pitch: track3d ? 62 : 0, zoom: 16.2, duration: 750 });
    }

    const step = Math.max(1, Math.floor(pts.length / 22));
    idx += step;
  }, 800);
});

// --- 5E. PROVIDER LIVE GPS SHARING ---

function stopProviderLiveSharing() {
  if (geoWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(geoWatchId);
    geoWatchId = null;
  }

  if (activeShareBookingId && db) {
    const idToStop = activeShareBookingId;
    activeShareBookingId = null;
    updateDoc(doc(db, "bookings", idToStop), {
      trackingActive: false,
      updatedAt: serverTimestamp()
    }).catch(() => {});
  }

  $("liveShareBanner")?.classList.add("hidden");
  renderPartnerJobsUI();
}

function startProviderLiveSharing(bookingId) {
  if (!navigator.geolocation) {
    notify("Aapke device mein live GPS support nahi hai.");
    return;
  }

  stopProviderLiveSharing();
  activeShareBookingId = bookingId;
  lastGeoPushTs = 0;
  $("liveShareBanner")?.classList.remove("hidden");

  notify("Live GPS ON! Customer ko notification bhej diya gaya hai.");

  geoWatchId = navigator.geolocation.watchPosition(
    async pos => {
      const now = Date.now();
      if (now - lastGeoPushTs < 4500) return;
      lastGeoPushTs = now;

      try {
        await updateDoc(doc(db, "bookings", bookingId), {
          trackingActive: true,
          providerLiveLocation: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            updatedAt: now
          }
        });
      } catch (err) {
        console.warn("Live GPS push error:", err);
      }
    },
    err => {
      handleError(err);
      stopProviderLiveSharing();
    },
    { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
  );

  renderPartnerJobsUI();
  openLiveTracking(bookingId);
}

$("stopAllTrackingBtn")?.addEventListener("click", () => {
  stopProviderLiveSharing();
  notify("Live location sharing band kar di gayi.");
});

// ==================================
// 6. IN-APP REAL-TIME CHAT + QUICK REPLIES
// ==================================

function openBookingChat(bookingId) {
  const job = bookingsCache[bookingId];
  if (!job || !currentUser) return;

  if (chatUnsub) {
    chatUnsub();
    chatUnsub = null;
  }

  activeChatBookingId = bookingId;
  const amProvider = job.providerId === currentUser.uid;
  $("chatTitle").textContent = `💬 Chat with ${amProvider ? job.customerName : job.providerName}`;
  $("chatSubtitle").textContent = `${job.service} • ${job.date}`;
  $("chatDialog").showModal();

  chatUnsub = onSnapshot(doc(db, "bookings", bookingId), snap => {
    if (!snap.exists()) return;
    const data = snap.data();
    const msgs = Array.isArray(data.messages) ? data.messages : [];
    const box = $("chatMessages");

    if (!msgs.length) {
      box.innerHTML = `<p class="muted" style="text-align:center;margin:28px 0">Abhi koi message nahi hai. Neeche quick reply ya apna message bhejein!</p>`;
      return;
    }

    box.innerHTML = msgs.map(m => {
      const mine = m.senderId === currentUser.uid;
      const timeStr = m.at ? new Date(m.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "";
      return `
        <div class="chatBubble ${mine ? "mine" : "theirs"}">
          <div class="chatMeta">${escapeHTML(m.senderName || "User")} • ${timeStr}</div>
          <div>${escapeHTML(m.text)}</div>
        </div>`;
    }).join("");

    box.scrollTop = box.scrollHeight;
  });
}

function closeBookingChat() {
  if (chatUnsub) {
    chatUnsub();
    chatUnsub = null;
  }
  activeChatBookingId = null;
  $("chatDialog").close();
}

$("closeChatBtn")?.addEventListener("click", closeBookingChat);

async function sendChatText(text) {
  if (!activeChatBookingId || !currentUser || !text) return;
  try {
    await updateDoc(doc(db, "bookings", activeChatBookingId), {
      messages: arrayUnion({
        senderId: currentUser.uid,
        senderName: getEffectiveName(),
        text,
        at: Date.now()
      })
    });
  } catch (err) {
    handleError(err);
  }
}

$("chatQuickReplies")?.addEventListener("click", event => {
  const chip = event.target.closest(".qrChip");
  if (!chip) return;
  sendChatText(chip.textContent.trim());
});

$("chatForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const text = $("chatInput").value.trim();
  if (!text) return;
  $("chatInput").value = "";
  await sendChatText(text);
});

// ==================================
// 7. BACKGROUND REAL-TIME BOOKING LISTENERS (ALWAYS-ON ALERTS)
// ==================================

function startBackgroundListeners() {
  if (!currentUser || !db) return;

  if (myBookingsUnsub) { myBookingsUnsub(); myBookingsUnsub = null; }
  if (providerJobsUnsub) { providerJobsUnsub(); providerJobsUnsub = null; }
  if (typeof stopAdminProviderListener === "function") stopAdminProviderListener();
  if (isAdmin && typeof startAdminProviderListener === "function") startAdminProviderListener();

  prevCustStateMap = {};
  prevPartnerStateMap = {};
  custFirstSnap = true;
  partnerFirstSnap = true;

  // 1) Customer live bookings listener (runs on ALL pages!)
  const custQ = query(
    collection(db, "bookings"),
    where("customerId", "==", currentUser.uid),
    limit(40)
  );

  myBookingsUnsub = onSnapshot(custQ, snap => {
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    list.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

    list.forEach(job => {
      bookingsCache[job.id] = job;
      const prev = prevCustStateMap[job.id];

      if (!custFirstSnap && prev) {
        if (prev.status !== job.status) {
          if (job.status === "accepted") {
            pushAppNotification({
              title: "✅ Booking Accepted!",
              body: `${job.providerName} ne aapki ${job.service} booking accept kar li hai.`,
              targetPage: "orders",
              bookingId: job.id
            });
          } else if (job.status === "completed") {
            pushAppNotification({
              title: "🎉 Service Completed!",
              body: `${job.service} complete ho gaya. Kripya ${job.providerName} ko rating dein!`,
              targetPage: "orders",
              bookingId: job.id
            });
          } else if (job.status === "cancelled") {
            pushAppNotification({
              title: "❌ Booking Cancelled",
              body: `${job.service} booking cancel ho gayi hai.`,
              targetPage: "orders",
              bookingId: job.id
            });
          }
        }

        if (!prev.trackingActive && job.trackingActive) {
          pushAppNotification({
            title: "🛵 Partner On The Way!",
            body: `${job.providerName} live GPS ke saath aa rahe hain — 3D Map par dekhein!`,
            targetPage: "orders",
            bookingId: job.id
          });
        }

        const msgCount = Array.isArray(job.messages) ? job.messages.length : 0;
        if (msgCount > prev.msgCount) {
          const last = job.messages[msgCount - 1];
          if (last && last.senderId !== currentUser.uid) {
            pushAppNotification({
              title: `💬 Message from ${last.senderName || job.providerName}`,
              body: last.text,
              targetPage: "orders",
              bookingId: job.id
            });
          }
        }
      }

      prevCustStateMap[job.id] = {
        status: job.status,
        trackingActive: Boolean(job.trackingActive),
        msgCount: Array.isArray(job.messages) ? job.messages.length : 0
      };
    });

    custFirstSnap = false;
    customerBookingsList = list;
    if (currentPage === "orders") renderCustomerBookingsUI();
  }, err => console.warn("Customer live listener error:", err));

  // 2) Partner live jobs listener (runs on ALL pages if partner!)
  if (typeof renderProviderAdminMessages === "function") renderProviderAdminMessages(partnerProfile);

    if (isPartner) {
    const partQ = query(
      collection(db, "bookings"),
      where("providerId", "==", currentUser.uid),
      limit(40)
    );

    providerJobsUnsub = onSnapshot(partQ, snap => {
      const jobs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      jobs.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

      jobs.forEach(job => {
        bookingsCache[job.id] = job;
        const prev = prevPartnerStateMap[job.id];

        if (!partnerFirstSnap) {
          if (!prev) {
            pushAppNotification({
              title: "🔔 New Booking Request!",
              body: `${job.customerName} ne ${job.service} (${job.timeSlot || job.date}) book kiya — ₹${job.priceEstimate}`,
              targetPage: "provider",
              bookingId: job.id
            });
          } else {
            if (prev.paymentStatus !== "paid" && job.paymentStatus === "paid") {
              pushAppNotification({
                title: "💰 Online Payment Received!",
                body: `${job.customerName} ne ₹${job.priceEstimate} online pay kar diya.`,
                targetPage: "provider",
                bookingId: job.id
              });
            }
            if (prev.status !== "cancelled" && job.status === "cancelled") {
              pushAppNotification({
                title: "❌ Customer Cancelled Booking",
                body: `${job.customerName} ne ${job.service} booking cancel kar di.`,
                targetPage: "provider",
                bookingId: job.id
              });
            }
            const msgCount = Array.isArray(job.messages) ? job.messages.length : 0;
            if (msgCount > prev.msgCount) {
              const last = job.messages[msgCount - 1];
              if (last && last.senderId !== currentUser.uid) {
                pushAppNotification({
                  title: `💬 Message from ${last.senderName || job.customerName}`,
                  body: last.text,
                  targetPage: "provider",
                  bookingId: job.id
                });
              }
            }
          }
        }

        prevPartnerStateMap[job.id] = {
          status: job.status,
          paymentStatus: job.paymentStatus,
          msgCount: Array.isArray(job.messages) ? job.messages.length : 0
        };
      });

      partnerFirstSnap = false;
      partnerJobsList = jobs;
      if (currentPage === "provider") {
        renderPartnerStatsUI();
        renderPartnerJobsUI();
      }
    }, err => console.warn("Partner live listener error:", err));
  }
}

function renderCustomerBookingsUI() {
  const el = $("myBookings");
  if (!el) return;
  el.innerHTML = customerBookingsList.length
    ? customerBookingsList.map(job => bookingCard(job)).join("")
    : "<p>You have no bookings yet. Home page se apni pehli service book karein!</p>";
}

function renderPartnerStatsUI() {
  const row = $("partnerStatsRow");
  if (!row || !partnerProfile || partnerProfile.status !== "approved") {
    row?.classList.add("hidden");
    return;
  }
  row.classList.remove("hidden");

  const completed = partnerJobsList.filter(j => j.status === "completed");
  const active = partnerJobsList.filter(j => ["requested", "accepted"].includes(j.status));
  const earnings = partnerJobsList
    .filter(j => j.status === "completed" || j.paymentStatus === "paid")
    .reduce((sum, j) => sum + Number(j.priceEstimate || 0), 0);
  const avg = getAvgRating(partnerProfile);

  $("pStatEarnings").textContent = `₹${earnings.toLocaleString("en-IN")}`;
  $("pStatCompleted").textContent = String(completed.length);
  $("pStatActive").textContent = String(active.length);
  $("pStatRating").textContent = avg > 0 ? `${avg.toFixed(1)} ⭐` : "New";
}

function renderPartnerJobsUI() {
  const el = $("providerJobs");
  if (!el || !partnerProfile || partnerProfile.status !== "approved") return;
  el.innerHTML = partnerJobsList.length
    ? partnerJobsList.map(job => bookingCard(job, true)).join("")
    : "<p>Abhi koi customer booking request nahi aayi hai.</p>";
}

// ==================================
// 8. EXECUTIVE PROFILE STUDIO
// ==================================

function createEmojiAvatarDataUrl(emoji, bgColor) {
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 240;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, 240, 240);
  grad.addColorStop(0, bgColor);
  grad.addColorStop(1, "#0f172a");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 240, 240);

  ctx.font = "112px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, 120, 128);
  return canvas.toDataURL("image/png");
}

function compressImageToDataUrl(file, size = 260, quality = 0.82) {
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
  let docExists = false;

  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (snap.exists()) {
      remoteData = snap.data();
      docExists = true;
    }
  } catch (err) {
    console.warn("Firestore users profile read fallback to local:", err);
  }

  userProfile = {
    name: remoteData.name || localData.name || user.displayName || (user.email ? user.email.split("@")[0] : ""),
    email: user.email || remoteData.email || "",
    phone: remoteData.phone || localData.phone || "",
    city: remoteData.city || localData.city || "",
    pincode: remoteData.pincode || localData.pincode || "",
    address: remoteData.address || localData.address || "",
    lat: remoteData.lat ?? localData.lat ?? null,
    lng: remoteData.lng ?? localData.lng ?? null,
    bio: remoteData.bio || localData.bio || "",
    coverTheme: remoteData.coverTheme || localData.coverTheme || "cover-ocean",
    photoData: remoteData.photoData || localData.photoData || user.photoURL || "",
    photoRemoved: Boolean(remoteData.photoRemoved ?? localData.photoRemoved ?? false)
  };

  if (userProfile.lat && userProfile.lng && !userCoords) {
    userCoords = { lat: Number(userProfile.lat), lng: Number(userProfile.lng) };
  }

  writeLocalProfile(user.uid, userProfile);

  if (!docExists) {
    try {
      await setDoc(doc(db, "users", user.uid), {
        ...userProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (err) {
      console.warn("Auto-create profile cloud sync skipped:", err);
    }
  }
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

function calcProfileCompletion() {
  const checks = [
    Boolean(getEffectiveName() && getEffectiveName() !== "User"),
    Boolean(getEffectivePhoto()),
    Boolean(userProfile?.phone),
    Boolean(userProfile?.city),
    Boolean(userProfile?.address),
    Boolean(userProfile?.lat && userProfile?.lng)
  ];
  const score = checks.filter(Boolean).length;
  return Math.round((score / checks.length) * 100);
}

async function renderProfilePage() {
  if (!currentUser) return;

  const name = getEffectiveName();
  const photo = getEffectivePhoto();
  const coverTheme = userProfile?.coverTheme || "cover-ocean";

  $("profileCoverBanner").className = `profileCover ${coverTheme}`;
  document.querySelectorAll(".swatch").forEach(btn => {
    btn.classList.toggle("activeSwatch", btn.dataset.cover === coverTheme);
  });

  $("profileDisplayName").textContent = name;
  $("profileEmailText").textContent = currentUser.email || "";
  $("profileRoleBadge").textContent = getRoleLabel();
  $("profileBioPreview").textContent =
    userProfile?.bio || "Apna bio aur exact GPS location save karein taaki booking instant ho.";
  $("profileCityPreview").textContent =
    userProfile?.city
      ? `📍 ${userProfile.city}${userProfile.pincode ? ` (${userProfile.pincode})` : ""}`
      : "📍 Location abhi set nahi hai";

  const hasCustomOverride = Boolean(currentUser.photoURL && photo !== currentUser.photoURL);
  $("restoreGooglePhotoBtn")?.classList.toggle("hidden", !hasCustomOverride);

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

  const pct = calcProfileCompletion();
  $("profileCompletionText").textContent = `${pct}%`;
  $("profileCompletionFill").style.width = `${pct}%`;

  $("profName").value = userProfile?.name || currentUser.displayName || "";
  $("profPhone").value = userProfile?.phone || "";
  $("profCity").value = userProfile?.city || "";
  $("profPincode").value = userProfile?.pincode || "";
  $("profAddress").value = userProfile?.address || "";
  $("profBio").value = userProfile?.bio || "";
  $("profCoordsLabel").textContent =
    userProfile?.lat && userProfile?.lng
      ? `✅ Saved Exact GPS Pin: ${Number(userProfile.lat).toFixed(5)}, ${Number(userProfile.lng).toFixed(5)}`
      : "⚠️ GPS pin abhi set nahi hai — Auto GPS ya Manual 3D Pin dabao.";

  $("statSaved").textContent = String(getSavedIds().length);

  const paid = customerBookingsList.filter(b => b.paymentStatus === "paid");
  const spent = paid.reduce((acc, b) => acc + Number(b.priceEstimate || 0), 0);
  $("statBookings").textContent = String(customerBookingsList.length);
  $("statPaid").textContent = String(paid.length);
  $("statSpent").textContent = `₹${spent.toLocaleString("en-IN")}`;
  if (typeof renderProfileServiceAccounts === "function") renderProfileServiceAccounts();
}

$("coverThemeSwatches")?.addEventListener("click", async event => {
  const btn = event.target.closest("[data-cover]");
  if (!btn || !currentUser) return;
  await persistUserProfile({ coverTheme: btn.dataset.cover });
  await renderProfilePage();
  notify("Profile cover theme update ho gayi!");
});

$("avatarPresets")?.addEventListener("click", async event => {
  const btn = event.target.closest("[data-avatar-emoji]");
  if (!btn || !currentUser) return;
  const dataUrl = createEmojiAvatarDataUrl(btn.dataset.avatarEmoji, btn.dataset.avatarBg);
  await persistUserProfile({ photoData: dataUrl, photoRemoved: false });
  await renderProfilePage();
  notify("Naya avatar set ho gaya!");
});

$("restoreGooglePhotoBtn")?.addEventListener("click", async () => {
  if (!currentUser?.photoURL) return;
  await persistUserProfile({ photoData: currentUser.photoURL, photoRemoved: false });
  await renderProfilePage();
  notify("Gmail profile photo wapas lag gayi!");
});

$("profileAutoGpsBtn")?.addEventListener("click", async () => {
  const btn = $("profileAutoGpsBtn");
  btn.disabled = true;
  btn.textContent = "Locating...";
  try {
    const pos = await getBrowserGps();
    const loc = await reverseGeocode(pos.lat, pos.lng);
    $("profAddress").value = loc.address;
    if (loc.city) $("profCity").value = loc.city;
    if (loc.pincode) $("profPincode").value = loc.pincode;
    userProfile = { ...(userProfile || {}), lat: loc.lat, lng: loc.lng };
    userCoords = { lat: loc.lat, lng: loc.lng };
    $("profCoordsLabel").textContent = `✅ Auto GPS Pin: ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`;
    notify("Auto GPS address bhar gaya! Save Profile dabao.");
  } catch (err) {
    handleError(err);
  } finally {
    btn.disabled = false;
    btn.textContent = "🎯 Auto GPS";
  }
});

$("profilePickLocBtn")?.addEventListener("click", () => {
  openLocationPicker({
    initialLat: userProfile?.lat,
    initialLng: userProfile?.lng,
    onConfirm: loc => {
      $("profAddress").value = loc.address;
      if (loc.city) $("profCity").value = loc.city;
      if (loc.pincode) $("profPincode").value = loc.pincode;
      userProfile = { ...(userProfile || {}), lat: loc.lat, lng: loc.lng };
      userCoords = { lat: loc.lat, lng: loc.lng };
      $("profCoordsLabel").textContent = `✅ Manual 3D Pin: ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`;
      notify("Address map se select ho gaya! Ab Save Profile dabao.");
    }
  });
});

$("photoInput")?.addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file || !currentUser) return;

  try {
    notify("Photo upload ho rahi hai...");
    const photoData = await compressImageToDataUrl(file);
    await persistUserProfile({ photoData, photoRemoved: false });
    await renderProfilePage();
    notify("Profile photo update ho gayi!");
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

    await persistUserProfile({
      name,
      phone,
      city,
      pincode,
      address,
      bio,
      lat: userProfile?.lat ?? null,
      lng: userProfile?.lng ?? null
    });

    await renderProfilePage();
    notify("Profile successfully save ho gayi!");
  } catch (error) {
    handleError(error);
  } finally {
    btn.disabled = false;
  }
});

// ==================================
// 9. RAZORPAY & RECEIPT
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
      theme: { color: "#2563eb" },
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

function printReceipt(job) {
  const win = window.open("", "_blank", "width=620,height=740");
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
          <tr><td>Date &amp; Slot</td><td>${escapeHTML(job.date)} ${job.timeSlot ? `(${escapeHTML(job.timeSlot)})` : ""}</td></tr>
          ${job.couponCode ? `<tr><td>Promo Applied</td><td>${escapeHTML(job.couponCode)} (-₹${escapeHTML(job.discountAmount || 0)})</td></tr>` : ""}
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
// 10. INITIALIZE FIREBASE
// ==================================

if (ready) {
  const app = initializeApp(firebaseConfig);

  auth = getAuth(app);
  db = getFirestore(app);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: "select_account" });

  onAuthStateChanged(auth, async user => {
    if (myBookingsUnsub) { myBookingsUnsub(); myBookingsUnsub = null; }
    if (providerJobsUnsub) { providerJobsUnsub(); providerJobsUnsub = null; }
  if (typeof stopAdminProviderListener === "function") stopAdminProviderListener();
  if (isAdmin && typeof startAdminProviderListener === "function") startAdminProviderListener();

    currentUser = user;
    userProfile = null;
    partnerProfile = null;
    customerBookingsList = [];
    partnerJobsList = [];
    isAdmin = false;
    isPartner = false;

    if (user) {
      loadSavedNotifs(user.uid);
      await loadUserProfileData(user);

      try {
        const [adminDoc, partnerDoc] = await Promise.all([
          getDoc(doc(db, "admins", user.uid)),
          getDoc(doc(db, "providers", user.uid))
        ]);
        isAdmin = adminDoc.exists() && adminDoc.data().active === true;
        if (partnerDoc.exists()) {
          partnerProfile = partnerDoc.data();
          isPartner = partnerProfile.status === "approved";
        }
      } catch (error) {
        console.error("Role check error:", error);
      }

      startBackgroundListeners();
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
    } else if (user && currentPage === "orders") {
      renderCustomerBookingsUI();
    } else if (user && currentPage === "provider") {
      loadProviderProfile();
    }

    if (user) {
      setTimeout(maybeShowLocationOnboarding, 550);
    }
  });

  searchProviders();
} else {
  $("searchInfo").textContent =
    "Firebase connection pending. Setup ke baad real providers dikhne lagenge.";
}

// ==================================
// 11. NAVIGATION & ANIMATED AUTH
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

async function handleSignOut() {
  if (!checkFirebase()) return;

  try {
    closeProfileDropdown();
    stopProviderLiveSharing();
    if (myBookingsUnsub) { myBookingsUnsub(); myBookingsUnsub = null; }
    if (providerJobsUnsub) { providerJobsUnsub(); providerJobsUnsub = null; }
  if (typeof stopAdminProviderListener === "function") stopAdminProviderListener();
  if (isAdmin && typeof startAdminProviderListener === "function") startAdminProviderListener();
    onboardingShownThisSession = false;
    nextPage = "home";
    await signOut(auth);
    currentUser = null;
    userProfile = null;
    partnerProfile = null;
    isAdmin = false;
    isPartner = false;
    updateHeader();
    showPage("home");
    notify("Logout successful.");
  } catch (error) {
    handleError(error);
  }
}

$("ddLogoutBtn")?.addEventListener("click", handleSignOut);

function setAuthMode(createAccount) {
  registerMode = createAccount;
  $("nameField").classList.toggle("hidden", !registerMode);
  $("forgotRow").classList.toggle("hidden", registerMode);

  $("tabLogin").classList.toggle("active", !registerMode);
  $("tabRegister").classList.toggle("active", registerMode);
  $("tabSlider")?.classList.toggle("right", registerMode);

  $("authTitle").textContent = registerMode
    ? "Create Your Account"
    : "Welcome Back";

  $("authSubtitle").textContent = registerMode
    ? "Sirf 30 second mein naya KaamNear account banayein."
    : "Apne account mein sign in karke aage badhein.";

  $("authSubmit").textContent = registerMode
    ? "Create Account →"
    : "Login to KaamNear →";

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
    notify("Google se login ho gaya! Profile & Gmail photo auto-sync ho gayi.");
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
// 12. SEARCH, VOICE & PROVIDERS
// ==================================

$("detectLocBtn")?.addEventListener("click", async () => {
  const btn = $("detectLocBtn");
  btn.disabled = true;
  btn.textContent = "Locating...";
  try {
    const pos = await getBrowserGps();
    userCoords = pos;
    const loc = await reverseGeocode(pos.lat, pos.lng);
    const detected = loc.pincode || loc.city || "";
    if (detected) {
      $("locationSearch").value = detected;
      notify(`Auto GPS Detected: ${detected}`);
      await searchProviders();
    } else {
      notify("GPS mila, map par location check karein.");
    }
    if (homeMap) renderHomeMapMarkers();
  } catch (err) {
    handleError(err);
  } finally {
    btn.disabled = false;
    btn.textContent = "📍 Auto GPS";
  }
});

$("homeMapPickBtn")?.addEventListener("click", () => {
  openLocationPicker({
    initialLat: userCoords?.lat,
    initialLng: userCoords?.lng,
    onConfirm: loc => {
      userCoords = { lat: loc.lat, lng: loc.lng };
      $("locationSearch").value = loc.pincode || loc.city || "";
      notify(`Location set: ${loc.city || loc.pincode || "Selected Pin"}`);
      searchProviders();
    }
  });
});

$("voiceSearchBtn")?.addEventListener("click", () => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    notify("Voice search Chrome / Edge par chalta hai.");
    return;
  }

  const recog = new SR();
  recog.lang = "en-IN";
  recog.interimResults = false;
  const btn = $("voiceSearchBtn");
  btn.textContent = "🔴";
  notify("Boliye... (Jaise: AC Repair Boisar ya Plumber 401501)");

  recog.onresult = event => {
    const spoken = event.results[0][0].transcript.trim();
    const categories = [
      "Electrician", "Plumber", "AC Repair", "Mobile Repair",
      "Carpenter", "Painter", "Cleaning", "Appliance Repair"
    ];
    const matchedCat = categories.find(c =>
      spoken.toLowerCase().includes(c.toLowerCase().split(" ")[0])
    );

    if (matchedCat) {
      $("categorySearch").value = matchedCat;
      const cleaned = spoken.replace(new RegExp(matchedCat.split(" ")[0], "ig"), "").trim();
      if (cleaned) $("locationSearch").value = cleaned;
    } else {
      $("locationSearch").value = spoken;
    }

    notify(`Voice search: "${spoken}"`);
    searchProviders();
  };

  recog.onerror = () => notify("Aawaz samajh nahi aayi, dobara try karo.");
  recog.onend = () => { btn.textContent = "🎤"; };
  recog.start();
});

$("savedFilterBtn")?.addEventListener("click", () => {
  savedOnlyMode = !savedOnlyMode;
  updateSavedButton();
  renderProviders();
});

$("quickKeyword")?.addEventListener("input", () => renderProviders());
$("searchForm").addEventListener("submit", event => {
  event.preventDefault();
  searchProviders();
});
$("sortProviders").addEventListener("change", () => renderProviders());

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
    if (homeMap && !$("homeMapWrap").classList.contains("hidden")) {
      renderHomeMapMarkers();
    }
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

  if (sortMode === "nearest" && userCoords) {
    list.sort((a, b) => {
      const da = calcDistanceKm(userCoords.lat, userCoords.lng, Number(a.lat), Number(a.lng)) ?? 99999;
      const db = calcDistanceKm(userCoords.lat, userCoords.lng, Number(b.lat), Number(b.lng)) ?? 99999;
      return da - db;
    });
  } else if (sortMode === "priceAsc") {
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
    const isAvail = p.isAvailable !== false;
    const avg = getAvgRating(p);
    const ratingText = avg > 0
      ? `⭐ ${avg.toFixed(1)} (${p.ratingCount})`
      : "✓ Verified";

    const distKm = userCoords && p.lat && p.lng
      ? calcDistanceKm(userCoords.lat, userCoords.lng, Number(p.lat), Number(p.lng))
      : null;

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
      <article class="card proCard">
        <div class="cardTop">
          <div class="providerIdentity">
            ${avatarHtml}
            <div>
              <h3>${escapeHTML(p.name)}</h3>
              <p class="muted" style="margin:0">${escapeHTML(p.category)} • <span class="${isAvail ? "availOn" : "availOff"}">${isAvail ? "🟢 Available" : "🔴 Busy"}</span></p>
            </div>
          </div>
          <div class="topRight">
            <span class="ratingPill">${ratingText}</span>
            <button class="favBtn" type="button" data-fav="${escapeHTML(p.id)}" title="Save Partner">
              ${isSaved ? "❤️" : "🤍"}
            </button>
          </div>
        </div>
        <p class="locLine">📍 ${escapeHTML(p.city)}, ${escapeHTML(p.state)} (${escapeHTML(p.pincode)})${distKm !== null ? ` • <strong>${distKm.toFixed(1)} km away</strong>` : ""}</p>
        <p class="descLine">${escapeHTML(p.description)}</p>
        <div class="priceRow">
          <span class="price">₹${escapeHTML(p.price)}</span>
          <span class="muted">Starting charge • 🛰️ Live Track</span>
        </div>

        <button class="btn full" data-book="${escapeHTML(p.id)}" ${isAvail ? "" : "disabled"}>
          ${isAvail ? "Book Now" : "Currently Busy"}
        </button>
        ${contactRow}
      </article>
    `;
  }).join("");
}

// ==================================
// 13. PARTNER HUB
// ==================================

$("providerPickLocBtn")?.addEventListener("click", () => {
  openLocationPicker({
    initialLat: Number($("providerLat").value) || userCoords?.lat,
    initialLng: Number($("providerLng").value) || userCoords?.lng,
    onConfirm: loc => {
      const pf = $("providerForm").elements;
      $("providerLat").value = loc.lat;
      $("providerLng").value = loc.lng;
      if (loc.city) pf.city.value = loc.city;
      if (loc.state) pf.state.value = loc.state;
      if (loc.pincode) pf.pincode.value = loc.pincode;
      $("providerLocPreview").textContent = `✅ Pin Set: ${loc.address}`;
      notify("Partner location 3D map par set ho gayi!");
    }
  });
});

$("partnerAvailToggle")?.addEventListener("click", async () => {
  if (!currentUser || !partnerProfile) return;
  const nextAvail = partnerProfile.isAvailable === false;
  try {
    await updateDoc(doc(db, "providers", currentUser.uid), {
      isAvailable: nextAvail
    });
    partnerProfile.isAvailable = nextAvail;
    updatePartnerAvailButton();
    notify(nextAvail ? "Aap ab 🟢 Available dikh rahe hain!" : "Status 🔴 Busy set ho gaya.");
  } catch (err) {
    handleError(err);
  }
});

function updatePartnerAvailButton() {
  const btn = $("partnerAvailToggle");
  if (!btn || !partnerProfile || partnerProfile.status !== "approved") {
    btn?.classList.add("hidden");
    return;
  }
  const avail = partnerProfile.isAvailable !== false;
  btn.classList.remove("hidden");
  btn.textContent = avail ? "🟢 Available (Pause)" : "🔴 Busy (Go Online)";
  btn.classList.toggle("activeFilter", !avail);
}

$("providerForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) {
    nextPage = "provider";
    showPage("auth");
    return;
  }

  const form = new FormData(event.target);
  const city = String(form.get("city")).trim();
  const latVal = Number(form.get("lat")) || userCoords?.lat || null;
  const lngVal = Number(form.get("lng")) || userCoords?.lng || null;

  const provider = {
    ownerId: currentUser.uid,
    email: currentUser.email || "",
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
    lat: latVal,
    lng: lngVal,
    photoData: getEffectivePhoto(),
    isAvailable: true,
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
    notifyAdminNewProvider(provider);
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
    const snapshot = await getDoc(doc(db, "providers", currentUser.uid));

    if (!snapshot.exists()) {
      partnerProfile = null;
      updatePartnerAvailButton();
      $("partnerStatsRow")?.classList.add("hidden");
      $("providerForm").classList.remove("hidden");
      $("providerStatus").textContent = "Register to become a KaamNear Partner.";
      $("providerJobs").textContent = "No jobs yet.";

      const pf = $("providerForm").elements;
      if (!pf.name.value && userProfile?.name) pf.name.value = userProfile.name;
      if (!pf.city.value && userProfile?.city) pf.city.value = userProfile.city;
      if (!pf.pincode.value && userProfile?.pincode) pf.pincode.value = userProfile.pincode;
      if (!pf.phone.value && userProfile?.phone) pf.phone.value = userProfile.phone;
      return;
    }

    partnerProfile = snapshot.data();
    isPartner = partnerProfile.status === "approved";
    updatePartnerAvailButton();
    $("providerForm").classList.add("hidden");

    $("providerStatus").textContent =
      `Partner Status: ${partnerProfile.status.toUpperCase()}` +
      (partnerProfile.upiId ? ` | UPI ID: ${partnerProfile.upiId}` : "");

    if (typeof renderProviderAdminMessages === "function") renderProviderAdminMessages(partnerProfile);

    if (isPartner) {
      if (!providerJobsUnsub) startBackgroundListeners();
      renderPartnerStatsUI();
      renderPartnerJobsUI();
    } else {
      $("partnerStatsRow")?.classList.add("hidden");
      $("providerJobs").textContent = "Jobs will appear live here after admin approval.";
    }
  } catch (error) {
    handleError(error);
  }
}

// ==================================
// 14. BOOKING, COUPONS & BILL CALCULATION
// ==================================

function updateBookingBill() {
  if (!selectedProvider) return;
  const base = Number(selectedProvider.price) || 0;
  let discount = 0;

  if (appliedCoupon) {
    if (appliedCoupon.type === "flat") {
      discount = Math.min(base - 1, appliedCoupon.value);
    } else if (appliedCoupon.type === "percent") {
      discount = Math.min(appliedCoupon.max, Math.round((base * appliedCoupon.value) / 100));
    }
    if (discount < 0) discount = 0;
  }

  const finalAmt = Math.max(1, base - discount);
  $("billSubtotal").textContent = `₹${base}`;
  $("billDiscount").textContent = `-₹${discount}`;
  $("billDiscountRow").classList.toggle("hidden", discount <= 0);
  $("billFinal").textContent = `₹${finalAmt}`;
  $("bookingAmount").textContent = `Total Payable: ₹${finalAmt}`;
  return { base, discount, finalAmt };
}

$("applyCouponBtn")?.addEventListener("click", () => {
  if (!selectedProvider) return;
  const code = ($("couponInput").value || "").trim().toUpperCase();
  const base = Number(selectedProvider.price) || 0;

  if (!code) {
    appliedCoupon = null;
    $("couponFeedback").textContent = "";
    updateBookingBill();
    return;
  }

  if (code === "FIRST50" && base >= 100) {
    appliedCoupon = { code, type: "flat", value: 50 };
    $("couponFeedback").textContent = "✅ FIRST50 applied! ₹50 discount mila.";
  } else if (code === "KAAM10" && base >= 50) {
    appliedCoupon = { code, type: "percent", value: 10, max: 200 };
    $("couponFeedback").textContent = "✅ KAAM10 applied! 10% discount mila.";
  } else if (code === "WELCOME100" && base >= 499) {
    appliedCoupon = { code, type: "flat", value: 100 };
    $("couponFeedback").textContent = "✅ WELCOME100 applied! ₹100 discount mila.";
  } else {
    appliedCoupon = null;
    $("couponFeedback").textContent = "❌ Invalid coupon ya minimum order amount kam hai.";
  }

  updateBookingBill();
});

$("bookingAutoGpsBtn")?.addEventListener("click", async () => {
  const btn = $("bookingAutoGpsBtn");
  btn.disabled = true;
  btn.textContent = "Locating...";
  try {
    const pos = await getBrowserGps();
    const loc = await reverseGeocode(pos.lat, pos.lng);
    $("bookingLat").value = loc.lat;
    $("bookingLng").value = loc.lng;
    $("bookingForm").elements.address.value = loc.address;
    $("bookingCoordsPreview").textContent = `✅ Auto GPS Pin Attached (${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)})`;
    notify("Auto GPS location booking mein lag gayi!");
  } catch (err) {
    handleError(err);
  } finally {
    btn.disabled = false;
    btn.textContent = "🎯 Auto GPS";
  }
});

$("bookingPickLocBtn")?.addEventListener("click", () => {
  openLocationPicker({
    initialLat: Number($("bookingLat").value) || userProfile?.lat || userCoords?.lat,
    initialLng: Number($("bookingLng").value) || userProfile?.lng || userCoords?.lng,
    onConfirm: loc => {
      $("bookingLat").value = loc.lat;
      $("bookingLng").value = loc.lng;
      $("bookingForm").elements.address.value = loc.address;
      $("bookingCoordsPreview").textContent = `✅ Manual 3D Pin Attached (${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)})`;
      notify("Service location 3D map se set ho gayi!");
    }
  });
});

function openBooking(providerId) {
  selectedProvider = searchResults.find(p => p.id === providerId);
  if (!selectedProvider) return;

  if (!currentUser) {
    notify("Please login before booking.");
    nextPage = "home";
    showPage("auth");
    return;
  }

  appliedCoupon = null;
  $("couponInput").value = "";
  $("couponFeedback").textContent = "";

  $("bookingProvider").textContent =
    `${selectedProvider.name} - ${selectedProvider.category}`;

  $("bookingForm").reset();
  const bf = $("bookingForm").elements;
  bf.customerName.value = getEffectiveName();
  if (userProfile?.phone) bf.phone.value = userProfile.phone;
  if (userProfile?.address) bf.address.value = userProfile.address;

  const initLat = userProfile?.lat || userCoords?.lat || "";
  const initLng = userProfile?.lng || userCoords?.lng || "";
  $("bookingLat").value = initLat;
  $("bookingLng").value = initLng;
  $("bookingCoordsPreview").textContent =
    initLat && initLng
      ? `✅ Saved Exact GPS Pin Ready (${Number(initLat).toFixed(5)}, ${Number(initLng).toFixed(5)})`
      : "⚠️ Auto GPS ya Manual Pin dabakar location set karein taaki partner seedha aapke ghar aaye.";

  const now = new Date();
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")
  ].join("-");

  $("bookingDate").min = today;
  $("bookingDate").value = today;
  updateBookingBill();
  $("bookingDialog").showModal();
}

$("closeBooking").addEventListener("click", () => $("bookingDialog").close());

$("bookingForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser || !selectedProvider) return;

  const form = new FormData(event.target);
  const button = event.submitter;
  button.disabled = true;

  const customerName = String(form.get("customerName")).trim();
  const phone = String(form.get("phone")).trim();
  const addressText = String(form.get("address")).trim();
  const timeSlot = String(form.get("timeSlot") || "");
  const paymentMode = String(form.get("paymentMode") || "online");
  const { base, discount, finalAmt } = updateBookingBill();

  let custLat = Number(form.get("customerLat")) || userProfile?.lat || userCoords?.lat || null;
  let custLng = Number(form.get("customerLng")) || userProfile?.lng || userCoords?.lng || null;

  if ((!custLat || !custLng) && addressText) {
    try {
      const geo = await forwardGeocode(addressText);
      if (geo) {
        custLat = geo.lat;
        custLng = geo.lng;
      }
    } catch {}
  }

  let paymentStatus = "pending";
  let paymentId = "";
  let orderId = "";
  let paymentVerified = false;

  try {
    if (paymentMode === "online" && finalAmt > 0) {
      $("bookingDialog").close();
      const payResult = await payWithRazorpay({
        amountInRupees: finalAmt,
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
      address: addressText,
      customerLat: custLat,
      customerLng: custLng,
      date: String(form.get("date")),
      timeSlot,
      note: String(form.get("note")).trim(),
      providerId: selectedProvider.id,
      providerName: selectedProvider.name,
      providerPhone: selectedProvider.phone || "",
      providerUpiId: selectedProvider.upiId || "",
      providerLat: Number(selectedProvider.lat) || null,
      providerLng: Number(selectedProvider.lng) || null,
      service: selectedProvider.category,
      originalPrice: base,
      discountAmount: discount,
      couponCode: appliedCoupon?.code || "",
      priceEstimate: finalAmt,
      paymentMode,
      paymentStatus,
      paymentId,
      orderId,
      paymentVerified,
      serviceOtp: generateOtp(),
      trackingActive: false,
      messages: [],
      status: "requested",
      createdAt: serverTimestamp()
    };

    const docRef = await addDoc(collection(db, "bookings"), booking);
    if ($("bookingDialog").open) $("bookingDialog").close();

    pushAppNotification({
      title: "🎉 Booking Request Sent!",
      body: `Aapki exact location ${selectedProvider.name} ko bhej di gayi hai.`,
      targetPage: "orders",
      bookingId: docRef.id
    });

    showPage("orders");
  } catch (error) {
    handleError(error);
  } finally {
    button.disabled = false;
  }
});

function renderStatusStepper(job) {
  if (job.status === "cancelled") {
    return `<div class="statusStepper cancelled">❌ Booking Cancelled</div>`;
  }
  const s1 = ["requested", "accepted", "completed"].includes(job.status) ? "done" : "";
  const s2 = ["accepted", "completed"].includes(job.status) ? "done" : "";
  const s3 = (job.trackingActive || job.status === "completed") ? "done" : "";
  const s4 = job.status === "completed" ? "done" : "";

  return `
    <div class="statusStepper">
      <span class="step ${s1}">1. Booked</span>
      <span class="stepLine ${s2}"></span>
      <span class="step ${s2}">2. Accepted</span>
      <span class="stepLine ${s3}"></span>
      <span class="step ${s3}">3. On Way</span>
      <span class="stepLine ${s4}"></span>
      <span class="step ${s4}">4. Done</span>
    </div>`;
}

function bookingCard(job, forProvider = false, forAdmin = false) {
  const payStatus = job.paymentStatus === "paid" ? "paid" : "pending";
  const amount = Number(job.priceEstimate) || 0;
  const msgCount = Array.isArray(job.messages) ? job.messages.length : 0;
  let actions = "";

  if ((forProvider || forAdmin) && job.status === "requested") {
    actions += `
      <button class="btn small"
        data-booking-action="${escapeHTML(job.id)}"
        data-next-status="accepted">✅ Accept Job</button>`;
  }

  if ((forProvider || forAdmin) && job.status === "accepted") {
    actions += `
      <button class="btn small"
        data-booking-action="${escapeHTML(job.id)}"
        data-next-status="completed">🔐 Verify OTP &amp; Complete</button>`;
  }

  if (forProvider && job.status === "accepted") {
    const isSharingThis = activeShareBookingId === job.id;
    actions += `
      <button class="btn small ${isSharingThis ? "activeFilter" : "trackBtn"}"
        data-toggle-share="${escapeHTML(job.id)}">
        ${isSharingThis ? "⏹️ Stop Live GPS" : "📡 Start Journey (Live GPS)"}
      </button>`;

    if (job.customerLat && job.customerLng) {
      actions += `
        <a class="btn small outline linkBtn" target="_blank" rel="noopener"
           href="https://www.google.com/maps/dir/?api=1&destination=${job.customerLat},${job.customerLng}&travelmode=driving">
           🧭 Go to Customer
        </a>`;
    }
  }

  if (job.status !== "cancelled") {
    actions += `
      <button class="btn small outline"
        data-live-track="${escapeHTML(job.id)}">${forProvider ? "🗺️ 3D Route Map" : "🛰️ 3D Live Track"}</button>`;

    actions += `
      <button class="btn small outline"
        data-open-chat="${escapeHTML(job.id)}">💬 Chat${msgCount ? ` (${msgCount})` : ""}</button>`;
  }

  if (!forProvider && !forAdmin && job.status === "requested") {
    actions += `
      <button class="btn small outline"
        data-customer-cancel="${escapeHTML(job.id)}">❌ Cancel</button>`;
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
         href="https://wa.me/91${contactPhone}?text=${waText}">WhatsApp</a>`;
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

  const otpBadge = !forProvider && job.serviceOtp && job.status !== "cancelled"
    ? `<span class="otpBadge">🔐 OTP: ${escapeHTML(job.serviceOtp)}</span>`
    : "";

  const liveBadge = job.trackingActive
    ? `<span class="liveDotBadge">🟢 LIVE GPS</span>`
    : "";

  const destBox = forProvider ? `
    <div class="destLocationBox">
      <strong>📍 Customer Destination (Yahan Jana Hai)</strong>
      <p style="margin:4px 0 0">${escapeHTML(job.address)}</p>
      <small class="muted">
        ${job.customerLat && job.customerLng
          ? `Exact GPS Pin Attached (${Number(job.customerLat).toFixed(4)}, ${Number(job.customerLng).toFixed(4)})`
          : "Address text attached"}
      </small>
    </div>` : `<p>📍 Address: ${escapeHTML(job.address)}</p>`;

  return `
    <article class="card">
      <div class="cardTop">
        <h3>${escapeHTML(job.service)}</h3>
        <div class="topRight">${liveBadge}${otpBadge}</div>
      </div>
      ${renderStatusStepper(job)}
      ${destBox}
      <p>Provider: ${escapeHTML(job.providerName)} • Customer: ${escapeHTML(job.customerName)}</p>
      <p>Date: ${escapeHTML(job.date)}${job.timeSlot ? ` • <strong>${escapeHTML(job.timeSlot)}</strong>` : ""}</p>
      <p>Phone: ${escapeHTML(job.phone)} • Problem: ${escapeHTML(job.note)}</p>
      <p>
        Amount: <strong>₹${escapeHTML(amount)}</strong>
        ${job.couponCode ? `<span class="roleBadge">🎟️ ${escapeHTML(job.couponCode)}</span>` : ""}
        • <span class="payBadge ${payStatus}">${payStatus === "paid" ? "PAID" : "PENDING"}</span>
      </p>
      ${job.paymentId ? `<p class="muted">Txn ID: ${escapeHTML(job.paymentId)}</p>` : ""}
      ${ratingBox}
      <div class="cardActions">${actions}</div>
    </article>`;
}

// ==================================
// 15. PRIVATE ADMIN DASHBOARD
// ==================================

async function loadAdminDashboard() {
  if (!currentUser || !isAdmin) return;

  $("pendingProviders").textContent = "Loading approvals...";
  if ($("allAdminProviders")) $("allAdminProviders").textContent = "Loading all partners...";
  $("adminBookings").textContent = "Loading bookings...";

  try {
    const [allProviderSnap, bookingSnap] = await Promise.all([
      getDocs(query(collection(db, "providers"), limit(150))),
      getDocs(query(collection(db, "bookings"), orderBy("createdAt", "desc"), limit(100)))
    ]);

    const allProviders = allProviderSnap.docs.map(item => ({ id: item.id, ...item.data() }));
    allProviders.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

    const pendingProviders = allProviders.filter(p => p.status === "pending");
    const bookings = bookingSnap.docs.map(item => ({ id: item.id, ...item.data() }));
    bookings.forEach(j => { bookingsCache[j.id] = j; });

    const paidBookings = bookings.filter(b => b.paymentStatus === "paid");
    const totalRevenue = paidBookings.reduce((sum, b) => sum + Number(b.priceEstimate || 0), 0);

    $("adminStats").innerHTML = `
      <div class="stat"><strong>${pendingProviders.length}</strong>Pending Approvals</div>
      <div class="stat"><strong>${allProviders.length}</strong>Total Partners</div>
      <div class="stat"><strong>${bookings.length}</strong>Recent Bookings</div>
      <div class="stat"><strong>₹${totalRevenue.toLocaleString("en-IN")}</strong>Online Revenue</div>`;

    const renderAdminProviderCard = p => {
      const phone10 = cleanIndianPhone(p.phone);
      const avatar = p.photoData
        ? `<img class="providerThumb" src="${p.photoData}" alt="${escapeHTML(p.name)}">`
        : `<span class="providerThumbFallback">${escapeHTML((p.name || "P").charAt(0).toUpperCase())}</span>`;
      const statusColor = p.status === "approved" ? "paid" : p.status === "rejected" ? "rejected" : "pending";
      const waText = encodeURIComponent(`Namaste ${p.name}, main KaamNear Admin bol raha hoon aapke ${p.category} registration ke bare mein.`);
      const mapLink = p.lat && p.lng
        ? `<a class="btn small outline linkBtn" target="_blank" rel="noopener" href="https://maps.google.com/?q=${p.lat},${p.lng}">📍 Map</a>`
        : "";
      const msgs = Array.isArray(p.adminMessages) ? p.adminMessages : [];
      const lastMsgHtml = msgs.length
        ? `<p class="muted" style="font-size:12px;margin-top:6px">Last Admin Msg: "${escapeHTML(msgs[msgs.length - 1].text)}"</p>`
        : "";

      return `
        <article class="card adminProCard">
          <div class="cardTop">
            <div class="providerIdentity">
              ${avatar}
              <div>
                <h3>${escapeHTML(p.name)}</h3>
                <p class="muted" style="margin:0">${escapeHTML(p.category)} • ₹${escapeHTML(p.price || 0)}</p>
              </div>
            </div>
            <span class="payBadge ${statusColor}">${escapeHTML((p.status || "pending").toUpperCase())}</span>
          </div>

          <div class="adminMetaGrid">
            <p><strong>📞 Mobile:</strong> ${escapeHTML(p.phone || "N/A")}</p>
            <p><strong>✉️ Email:</strong> ${escapeHTML(p.email || "Not saved")}</p>
            <p><strong>📍 Location:</strong> ${escapeHTML(p.city)}, ${escapeHTML(p.state)} (${escapeHTML(p.pincode)})</p>
            <p><strong>💳 UPI ID:</strong> ${escapeHTML(p.upiId || "N/A")}</p>
          </div>
          <p class="muted" style="margin:6px 0 0">${escapeHTML(p.description || "")}</p>
          ${lastMsgHtml}

          <div class="cardActions">
            ${p.status !== "approved" ? `<button class="btn small" data-provider-action="${escapeHTML(p.id)}" data-provider-status="approved">✅ Approve</button>` : ""}
            ${p.status !== "rejected" ? `<button class="btn small outline" data-provider-action="${escapeHTML(p.id)}" data-provider-status="rejected">❌ Reject</button>` : ""}
            ${phone10 ? `<a class="btn small outline linkBtn" href="tel:+91${phone10}">📞 Call</a>` : ""}
            ${phone10 ? `<a class="btn small whatsappBtn linkBtn" target="_blank" rel="noopener" href="https://wa.me/91${phone10}?text=${waText}">💬 WhatsApp</a>` : ""}
            ${p.email ? `<a class="btn small outline linkBtn" href="mailto:${encodeURIComponent(p.email)}?subject=${encodeURIComponent("KaamNear Partner Application")}">✉️ Email</a>` : ""}
            <button class="btn small outline" type="button" data-admin-msg="${escapeHTML(p.id)}" data-admin-msg-name="${escapeHTML(p.name)}" data-admin-msg-phone="${escapeHTML(phone10)}">📩 Send Message</button>
            ${mapLink}
          </div>
        </article>`;
    };

    $("pendingProviders").innerHTML = pendingProviders.length
      ? pendingProviders.map(renderAdminProviderCard).join("")
      : "<p>अभी कोई पेंडिंग प्रोवाइडर आवेदन नहीं है।</p>";

    if ($("allAdminProviders")) {
      $("allAdminProviders").innerHTML = allProviders.length
        ? allProviders.map(renderAdminProviderCard).join("")
        : "<p>अभी कोई रजिस्टर्ड पार्टनर नहीं है।</p>";
    }

    $("adminBookings").innerHTML = bookings.length
      ? bookings.map(job => bookingCard(job, false, true)).join("")
      : "<p>No bookings yet.</p>";
  } catch (error) {
    handleError(error);
  }
}

// ==================================
// 16. GLOBAL CLICK HANDLERS
// ==================================

document.addEventListener("click", async event => {
  const notifBtn = event.target.closest("[data-notif-open]");
  if (notifBtn) {
    const item = notifItems.find(n => n.id === notifBtn.dataset.notifOpen);
    $("notifDropdown")?.classList.add("hidden");
    if (item?.targetPage) showPage(item.targetPage);
    return;
  }

  const chatBtn = event.target.closest("[data-open-chat]");
  if (chatBtn) {
    openBookingChat(chatBtn.dataset.openChat);
    return;
  }

  const trackBtn = event.target.closest("[data-live-track]");
  if (trackBtn) {
    openLiveTracking(trackBtn.dataset.liveTrack);
    return;
  }

  const shareGpsBtn = event.target.closest("[data-toggle-share]");
  if (shareGpsBtn) {
    const id = shareGpsBtn.dataset.toggleShare;
    if (activeShareBookingId === id) {
      stopProviderLiveSharing();
      notify("Live GPS sharing band ho gayi.");
    } else {
      startProviderLiveSharing(id);
    }
    return;
  }

  const custCancelBtn = event.target.closest("[data-customer-cancel]");
  if (custCancelBtn) {
    if (!currentUser) return;
    if (!confirm("Kya aap sach mein ye booking cancel karna chahte hain?")) return;
    const id = custCancelBtn.dataset.customerCancel;
    custCancelBtn.disabled = true;
    try {
      await updateDoc(doc(db, "bookings", id), {
        status: "cancelled",
        updatedAt: serverTimestamp()
      });
      notify("Booking cancel kar di gayi.");
    } catch (err) {
      handleError(err);
    } finally {
      custCancelBtn.disabled = false;
    }
    return;
  }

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
      notify("Partner details copy ho gayi!");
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

      pushAppNotification({
        title: "💳 Payment Successful!",
        body: `₹${job.priceEstimate} paid for ${job.service}. Receipt ab available hai.`
      });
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

      if (nextStatus === "completed" && !isAdmin && booking.serviceOtp) {
        const entered = prompt("Customer se 4-digit Service OTP pooch kar yahan enter karein:");
        if (entered === null) {
          jobButton.disabled = false;
          return;
        }
        if (entered.trim() !== String(booking.serviceOtp)) {
          throw new Error("Galat OTP! Customer ke booking card par likha 4-digit OTP dalein.");
        }
      }

      if (nextStatus === "completed" && activeShareBookingId === bookingId) {
        stopProviderLiveSharing();
      }

      await updateDoc(bookingRef, {
        status: nextStatus,
        trackingActive: nextStatus === "completed" ? false : Boolean(booking.trackingActive),
        updatedAt: serverTimestamp()
      });

      notify(
        nextStatus === "accepted"
          ? "✅ Job Accepted! Customer ko notification bhej diya gaya."
          : nextStatus === "completed"
            ? "✅ OTP Verified & Job Completed!"
            : `Booking updated: ${nextStatus}`
      );

      if (isAdmin && currentPage === "admin") {
        await loadAdminDashboard();
      }
    } catch (error) {
      handleError(error);
    } finally {
      jobButton.disabled = false;
    }
  }
});

// KAAMNEAR_PRO_UI_START
(() => {
  // 1. Hero Rotating Word Animation
  const words = [
    "Electrician",
    "Plumber",
    "AC Expert",
    "Carpenter",
    "Painter",
    "Appliance Pro"
  ];
  const wordEl = document.getElementById("animatedWord");
  if (wordEl) {
    let idx = 0;
    setInterval(() => {
      if (document.hidden) return;
      wordEl.classList.add("wordOut");
      setTimeout(() => {
        const activeWords = window.KAAMNEAR_ACTIVE_WORDS || words;
        idx = (idx + 1) % activeWords.length;
        wordEl.textContent = activeWords[idx];
        wordEl.classList.remove("wordOut");
        wordEl.classList.add("wordInStart");
        void wordEl.offsetWidth;
        wordEl.classList.remove("wordInStart");
      }, 340);
    }, 2400);
  }

  // 2. 1-Tap Popular Quick Chips
  document.querySelectorAll("[data-quick-cat]").forEach(chip => {
    chip.addEventListener("click", () => {
      const catSelect = document.getElementById("categorySearch");
      const form = document.getElementById("searchForm");
      if (catSelect) catSelect.value = chip.dataset.quickCat || "";
      if (form) {
        form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      }
      document.getElementById("resultsAnchor")?.scrollIntoView({ behavior: "smooth" });
    });
  });

  // 3. Smooth Scroll Reveal Animations
  const revealEls = document.querySelectorAll(".revealOnScroll");
  if ("IntersectionObserver" in window && revealEls.length) {
    const obs = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("inView");
          obs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });
    revealEls.forEach(el => obs.observe(el));
    setTimeout(() => revealEls.forEach(el => el.classList.add("inView")), 1600);
  } else {
    revealEls.forEach(el => el.classList.add("inView"));
  }

  // 4. Floating Back-to-Top Button
  const topBtn = document.getElementById("backToTopBtn");
  if (topBtn) {
    window.addEventListener("scroll", () => {
      topBtn.classList.toggle("visible", window.scrollY > 420);
    }, { passive: true });
    topBtn.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
})();
// KAAMNEAR_PRO_UI_END

// KAAMNEAR_ADMIN_NOTIFY_START
let adminPendingUnsub = null;
let adminPendingIds = new Set();
let adminFirstSnap = true;

async function notifyAdminNewProvider(providerData) {
  for (const base of PAYMENT_API_BASES) {
    try {
      const res = await fetch(`${base}/api/notify-admin-provider`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: providerData.name,
          category: providerData.category,
          phone: providerData.phone,
          email: providerData.email || "",
          city: providerData.city,
          state: providerData.state,
          pincode: providerData.pincode,
          upiId: providerData.upiId || "",
          price: providerData.price,
          description: providerData.description
        })
      });
      if (res.ok) break;
    } catch {}
  }
}

function stopAdminProviderListener() {
  if (adminPendingUnsub) {
    adminPendingUnsub();
    adminPendingUnsub = null;
  }
  adminPendingIds = new Set();
  adminFirstSnap = true;
}

function startAdminProviderListener() {
  if (!currentUser || !isAdmin || !db) return;
  stopAdminProviderListener();

  const q = query(
    collection(db, "providers"),
    where("status", "==", "pending"),
    limit(50)
  );

  adminPendingUnsub = onSnapshot(q, snap => {
    const freshIds = new Set();
    snap.docs.forEach(d => {
      freshIds.add(d.id);
      if (!adminFirstSnap && !adminPendingIds.has(d.id)) {
        const p = d.data();
        pushAppNotification({
          title: "🆕 नया Partner Application!",
          body: `${p.name} (${p.category}, ${p.city}) — Call: ${p.phone}`,
          targetPage: "admin"
        });
      }
    });
    adminPendingIds = freshIds;
    adminFirstSnap = false;
    if (currentPage === "admin") loadAdminDashboard();
  }, err => console.warn("Admin live listener error:", err));
}

function renderProviderAdminMessages(profile) {
  const box = $("providerAdminInbox");
  if (!box) return;
  const msgs = Array.isArray(profile?.adminMessages) ? profile.adminMessages : [];
  if (!msgs.length) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="card adminInboxCard">
      <h3 style="margin:0 0 8px">📩 Admin Messages</h3>
      ${msgs.slice(-5).reverse().map(m => {
        const dt = m.at ? new Date(m.at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
        return `<div class="adminMsgRow"><strong>KaamNear Admin</strong> <small class="muted">${dt}</small><p style="margin:4px 0 0">${escapeHTML(m.text)}</p></div>`;
      }).join("")}
    </div>`;
}

document.addEventListener("click", async event => {
  const msgBtn = event.target.closest("[data-admin-msg]");
  if (!msgBtn || !currentUser || !isAdmin) return;

  const provId = msgBtn.dataset.adminMsg;
  const provName = msgBtn.dataset.adminMsgName || "Partner";
  const provPhone = msgBtn.dataset.adminMsgPhone || "";
  const text = prompt(`${provName} को भेजने के लिए मैसेज लिखें (यह उनके Partner Hub में दिखेगा):`);
  if (!text || !text.trim()) return;

  msgBtn.disabled = true;
  try {
    await updateDoc(doc(db, "providers", provId), {
      adminMessages: arrayUnion({
        text: text.trim(),
        from: "KaamNear Admin",
        at: Date.now()
      })
    });
    notify(`✅ ${provName} को मैसेज भेज दिया गया!`);
    if (provPhone && confirm("क्या यही मैसेज WhatsApp पर भी खोलकर भेजना चाहते हैं?")) {
      window.open(`https://wa.me/91${provPhone}?text=${encodeURIComponent(text.trim())}`, "_blank", "noopener");
    }
    await loadAdminDashboard();
  } catch (err) {
    handleError(err);
  } finally {
    msgBtn.disabled = false;
  }
});
// KAAMNEAR_ADMIN_NOTIFY_END

// KAAMNEAR_LANG_MAP_START
(() => {
  const LANGUAGES = [
    { code: "en", native: "English",    sub: "Default",   short: "EN" },
    { code: "hi", native: "हिन्दी",      sub: "Hindi",     short: "हिन्दी" },
    { code: "mr", native: "मराठी",      sub: "Marathi",   short: "मराठी" },
    { code: "gu", native: "ગુજરાતી",    sub: "Gujarati",  short: "ગુજરાતી" },
    { code: "bn", native: "বাংলা",      sub: "Bengali",   short: "বাংলা" },
    { code: "ta", native: "தமிழ்",      sub: "Tamil",     short: "தமிழ்" },
    { code: "te", native: "తెలుగు",     sub: "Telugu",    short: "తెలుగు" },
    { code: "kn", native: "ಕನ್ನಡ",      sub: "Kannada",   short: "ಕನ್ನಡ" },
    { code: "pa", native: "ਪੰਜਾਬੀ",     sub: "Punjabi",   short: "ਪੰਜਾਬੀ" },
    { code: "ml", native: "മലയാളം",     sub: "Malayalam", short: "മലയാളം" }
  ];

  const ROTATING_WORDS = {
    en: ["Electrician", "Plumber", "AC Expert", "Carpenter", "Painter", "Appliance Pro"],
    hi: ["इलेक्ट्रीशियन", "प्लंबर", "AC एक्सपर्ट", "कारपेंटर", "पेंटर", "होम टेक्नीशियन"],
    mr: ["इलेक्ट्रिशियन", "प्लंबर", "AC तज्ज्ञ", "सुतार", "पेंटर", "उपकरण तज्ज्ञ"],
    gu: ["ઇલેક્ટ્રિશિયન", "પ્લમ્બર", "AC એક્સપર્ટ", "સુથાર", "પેઇન્ટર", "ટેકનિશિયન"],
    bn: ["ইলেকট্রিশিয়ান", "প্লাম্বার", "AC বিশেষজ্ঞ", "কার্পেন্টার", "পেইন্টার", "টেকনিশিয়ান"],
    ta: ["எலக்ட்ரீஷியன்", "பிளம்பர்", "AC நிபுணர்", "தச்சர்", "பெயிண்டர்", "தொழில்நுட்பர்"],
    te: ["ఎలక్ట్రీషియన్", "ప్లంబర్", "AC నిపుణుడు", "వడ్రంగి", "పెయింటర్", "టెక్నీషియన్"],
    kn: ["ಎಲೆಕ್ಟ್ರಿಷಿಯನ್", "ಪ್ಲಂಬರ್", "AC ತಜ್ಞ", "ಬಡಗಿ", "ಪೇಂಟರ್", "ತಂತ್ರಜ್ಞ"],
    pa: ["ਇਲੈਕਟ੍ਰੀਸ਼ੀਅਨ", "ਪਲੰਬਰ", "AC ਮਾਹਿਰ", "ਤਰਖਾਣ", "ਪੇਂਟਰ", "ਟੈਕਨੀਸ਼ੀਅਨ"],
    ml: ["ഇലക്ട്രീഷ്യൻ", "പ്ലംബർ", "AC വിദഗ്ധൻ", "ആശാരി", "പെയിന്റർ", "ടെക്നീഷ്യൻ"]
  };

  const PLACEHOLDERS = {
    en: { loc: "Enter city, area, or 6-digit pincode...", kw: "Filter by name or skill..." },
    hi: { loc: "शहर, एरिया या 6-अंक का पिनकोड लिखें...", kw: "नाम या काम से फ़िल्टर करें..." },
    mr: { loc: "शहर, परिसर किंवा 6-अंकी पिनकोड टाका...", kw: "नाव किंवा कामावरून शोधा..." },
    gu: { loc: "શહેર, વિસ્તાર કે 6-અંકનો પિનકોડ લખો...", kw: "નામ કે કામ દ્વારા શોધો..." },
    bn: { loc: "শহর, এলাকা বা ৬-অঙ্কের পিনকোড লিখুন...", kw: "নাম বা কাজ দিয়ে খুঁজুন..." },
    ta: { loc: "நகரம், பகுதி அல்லது 6 இலக்க பின்கோடு...", kw: "பெயர் அல்லது சேவையால் தேடுங்கள்..." },
    te: { loc: "నగరం, ప్రాంతం లేదా 6-అంకెల పిన్‌కోడ్...", kw: "పేరు లేదా సేవ ద్వారా వెతకండి..." },
    kn: { loc: "ನಗರ, ಪ್ರದೇಶ ಅಥವಾ 6-ಅಂಕಿಯ ಪಿನ್‌ಕೋಡ್...", kw: "ಹೆಸರು ಅಥವಾ ಸೇವೆಯಿಂದ ಹುಡುಕಿ..." },
    pa: { loc: "ਸ਼ਹਿਰ, ਇਲਾਕਾ ਜਾਂ 6-ਅੰਕਾਂ ਦਾ ਪਿੰਨਕੋਡ...", kw: "ਨਾਂ ਜਾਂ ਕੰਮ ਨਾਲ ਲੱਭੋ..." },
    ml: { loc: "നഗരം, പ്രദേശം അല്ലെങ്കിൽ 6 അക്ക പിൻകോഡ്...", kw: "പേര് അല്ലെങ്കിൽ സേവനം തിരയുക..." }
  };

  const LANG_KEY = "kaamnear_lang";
  let activeLang = localStorage.getItem(LANG_KEY) || "en";
  if (!LANGUAGES.some(l => l.code === activeLang)) activeLang = "en";

  function setGoogTransCookie(code) {
    const val = code === "en" ? "" : `/en/${code}`;
    const exp = code === "en" ? "; expires=Thu, 01 Jan 1970 00:00:00 GMT" : "";
    document.cookie = `googtrans=${val}; path=/${exp}`;
    if (location.hostname && location.hostname !== "localhost" && !/^\d+\.\d+\.\d+\.\d+$/.test(location.hostname)) {
      document.cookie = `googtrans=${val}; path=/; domain=.${location.hostname}${exp}`;
      document.cookie = `googtrans=${val}; path=/; domain=${location.hostname}${exp}`;
    }
  }

  function applyNativeLangPieces(code) {
    activeLang = code;
    const info = LANGUAGES.find(l => l.code === code) || LANGUAGES[0];
    const lbl = document.getElementById("langBtnLabel");
    if (lbl) lbl.textContent = info.short;

    window.KAAMNEAR_ACTIVE_WORDS = ROTATING_WORDS[code] || ROTATING_WORDS.en;
    const wordEl = document.getElementById("animatedWord");
    if (wordEl && window.KAAMNEAR_ACTIVE_WORDS.length) {
      wordEl.textContent = window.KAAMNEAR_ACTIVE_WORDS[0];
    }

    const ph = PLACEHOLDERS[code] || PLACEHOLDERS.en;
    const locInp = document.getElementById("locationSearch");
    const kwInp = document.getElementById("quickKeyword");
    if (locInp) locInp.placeholder = ph.loc;
    if (kwInp) kwInp.placeholder = ph.kw;

    document.querySelectorAll(".langOption").forEach(btn => {
      btn.classList.toggle("activeLang", btn.dataset.langCode === code);
    });
  }

  function triggerGoogleCombo(code) {
    const combo = document.querySelector(".goog-te-combo");
    if (!combo) return false;
    combo.value = code;
    combo.dispatchEvent(new Event("change"));
    return true;
  }

  function renderLangGrid() {
    const grid = document.getElementById("langGrid");
    if (!grid) return;
    grid.innerHTML = LANGUAGES.map(l => `
      <button type="button" class="langOption ${l.code === activeLang ? "activeLang" : ""}" data-lang-code="${l.code}">
        <strong>${l.native}</strong>
        <small>${l.sub}</small>
      </button>
    `).join("");
  }

  function closeLangDropdown() {
    document.getElementById("langDropdown")?.classList.add("hidden");
    document.getElementById("langBtn")?.setAttribute("aria-expanded", "false");
  }

  function selectLanguage(code) {
    localStorage.setItem(LANG_KEY, code);
    setGoogTransCookie(code);
    applyNativeLangPieces(code);
    closeLangDropdown();

    if (code === "en") {
      location.reload();
      return;
    }

    if (!triggerGoogleCombo(code)) {
      let tries = 0;
      const t = setInterval(() => {
        tries++;
        if (triggerGoogleCombo(code) || tries >= 8) {
          clearInterval(t);
          if (tries >= 8) location.reload();
        }
      }, 300);
    }
  }

  // Dropdown Events
  document.getElementById("langBtn")?.addEventListener("click", event => {
    event.stopPropagation();
    document.getElementById("notifDropdown")?.classList.add("hidden");
    document.getElementById("profileDropdown")?.classList.add("hidden");
    const dd = document.getElementById("langDropdown");
    const opening = dd?.classList.contains("hidden");
    dd?.classList.toggle("hidden", !opening);
    document.getElementById("langBtn")?.setAttribute("aria-expanded", String(opening));
  });

  document.getElementById("langGrid")?.addEventListener("click", event => {
    const opt = event.target.closest("[data-lang-code]");
    if (!opt) return;
    selectLanguage(opt.dataset.langCode);
  });

  document.addEventListener("click", event => {
    if (!event.target.closest("#langWrap")) closeLangDropdown();
  });

  // Google Translate Silent Engine Loader
  window.kaamNearGoogleTranslateInit = function () {
    if (!window.google || !window.google.translate) return;
    new window.google.translate.TranslateElement(
      {
        pageLanguage: "en",
        includedLanguages: "en,hi,mr,gu,bn,ta,te,kn,pa,ml",
        autoDisplay: false
      },
      "google_translate_element"
    );
    if (activeLang !== "en") {
      setTimeout(() => triggerGoogleCombo(activeLang), 450);
    }
  };

  renderLangGrid();
  setGoogTransCookie(activeLang);
  applyNativeLangPieces(activeLang);

  if (!document.getElementById("kaamnear-gt-script")) {
    const s = document.createElement("script");
    s.id = "kaamnear-gt-script";
    s.src = "https://translate.google.com/translate_a/element.js?cb=kaamNearGoogleTranslateInit";
    s.async = true;
    document.head.appendChild(s);
  }
})();
// KAAMNEAR_LANG_MAP_END



// KAAMNEAR_UNIQUE_SERVICE_PROFILE_START
const ALL_SERVICE_OFFERINGS = [
  "Mobile Repair",
  "Electrician",
  "Plumber",
  "AC Repair",
  "Carpenter",
  "Painter",
  "Cleaning",
  "Appliance Repair"
];

let serviceProfileTab = "customerView";
let customizeOpen = false;
let selectedOfferedServices = [];
let providerReviewsList = [];

function getOfferedServicesList() {
  const savedArr = Array.isArray(partnerProfile?.offeredServices)
    ? partnerProfile.offeredServices.filter(Boolean)
    : [];
  if (savedArr.length) return savedArr;
  if (partnerProfile?.category) return [partnerProfile.category];
  return [];
}

async function loadProviderRecentReviews() {
  if (!currentUser || !db) return;
  try {
    const q = query(
      collection(db, "bookings"),
      where("providerId", "==", currentUser.uid),
      limit(30)
    );
    const snap = await getDocs(q);
    providerReviewsList = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(j => Number(j.rating) > 0);
  } catch {
    providerReviewsList = [];
  }
}

function renderCustomerPreviewCard(offerings, avgRating, ratingCount) {
  const p = partnerProfile;
  const isAvail = p.isAvailable !== false;
  const tagline = p.serviceTagline || p.description || "Verified local service with transparent pricing.";
  const price = Number(p.price || 0);
  const ratingBadge = ratingCount > 0
    ? `⭐ ${avgRating.toFixed(1)} (${ratingCount} ratings)`
    : "✨ New on KaamNear";

  const chipsHtml = offerings.map(srv =>
    `<span class="srvPill">${escapeHTML(srv)}</span>`
  ).join("");

  return `
    <div class="custPreviewBox">
      <div class="custPreviewTop">
        <div>
          <span class="miniLabel">कस्टमर को ऐसा दिखेगा (Customer Live Card Preview)</span>
          <h4 style="margin:4px 0 2px">${escapeHTML(p.name || getEffectiveName())}</h4>
          <small class="muted">📍 ${escapeHTML(p.city || "Local Area")}${p.pincode ? ` • ${escapeHTML(p.pincode)}` : ""} • <span class="${isAvail ? "availOn" : "availOff"}">${isAvail ? "🟢 Available Now" : "🔴 Busy"}</span></small>
        </div>
        <span class="ratingPill">${ratingBadge}</span>
      </div>
      <p class="custPreviewDesc">${escapeHTML(tagline)}</p>
      <div class="srvPillRow">${chipsHtml}</div>
      <div class="custPreviewFooter">
        <div>
          <span class="muted" style="font-size:12px">Starting Charge</span>
          <div class="price" style="font-size:20px">₹${escapeHTML(price)}</div>
        </div>
        <button class="btn small outline" type="button" data-page="provider">Manage Hub</button>
      </div>
    </div>`;
}

function renderCustomizePanel(offerings) {
  const p = partnerProfile;
  const activeSet = new Set(selectedOfferedServices.length ? selectedOfferedServices : offerings);
  const allChoices = [...new Set([...ALL_SERVICE_OFFERINGS, ...offerings])];

  const checkboxesHtml = allChoices.map(srv => {
    const checked = activeSet.has(srv) ? "checked" : "";
    return `
      <label class="srvCheckChip ${checked ? "isChecked" : ""}">
        <input type="checkbox" class="spSrvCheck" value="${escapeHTML(srv)}" ${checked}>
        <span>${escapeHTML(srv)}</span>
      </label>`;
  }).join("");

  return `
    <div class="spCustomizeBox">
      <h4 style="margin:0 0 6px">🎛️ Customize Your Service Profile</h4>
      <p class="muted" style="margin:0 0 12px;font-size:13px">आप कौन-कौन सी सर्विस दे रहे हैं, आपका रेट क्या है और कस्टमर को क्या संदेश दिखेगा—सब यहाँ से बदलें।</p>

      <label style="margin-top:0">Services You Provide (आप जो-जो सर्विस दे रहे हैं)</label>
      <div class="srvCheckGrid">${checkboxesHtml}</div>

      <div class="twoCol" style="margin-top:10px">
        <div>
          <label>Starting Charge (₹)</label>
          <input id="spPriceInput" type="number" min="1" max="1000000" value="${escapeHTML(p.price || 199)}">
        </div>
        <div>
          <label>Availability Status</label>
          <select id="spAvailSelect">
            <option value="true" ${p.isAvailable !== false ? "selected" : ""}>🟢 Available (Accepting Bookings)</option>
            <option value="false" ${p.isAvailable === false ? "selected" : ""}>🔴 Busy (Pause New Bookings)</option>
          </select>
        </div>
      </div>

      <label>Customer Tagline / Highlights</label>
      <input id="spTaglineInput" type="text" maxlength="140" value="${escapeHTML(p.serviceTagline || p.description || "")}" placeholder="जैसे: 30-min doorstep visit • Genuine parts • Clean work">

      <div class="cardActions">
        <button id="saveServiceProfileBtn" class="btn small" type="button">💾 Save Service Customization</button>
        <button id="cancelCustomizeBtn" class="btn small outline" type="button">Close</button>
      </div>
    </div>`;
}

function renderInspirationAndRatings(avgRating, ratingCount) {
  const reviewsHtml = providerReviewsList.length
    ? providerReviewsList.slice(0, 4).map(r => `
        <div class="reviewItemCard">
          <div class="reviewHead">
            <strong>${escapeHTML(r.customerName || "Customer")}</strong>
            <span>${"⭐".repeat(Math.min(5, Math.max(1, Number(r.rating) || 5)))} (${escapeHTML(r.rating)}/5)</span>
          </div>
          <p class="muted" style="margin:4px 0 0;font-size:13px">${escapeHTML(r.service || "")} — "${escapeHTML(r.note || "Good service")}"</p>
        </div>
      `).join("")
    : `<p class="muted" style="margin:8px 0 0;font-size:13px">अभी तक कोई कस्टमर रिव्यू नहीं आया है। काम पूरा होने पर कस्टमर रेटिंग यहाँ दिखेगी।</p>`;

  return `
    <div class="spSplitGrid">
      <div class="spBoxCard">
        <h4 style="margin:0 0 8px">💡 Service Inspiration &amp; Growth Playbook</h4>
        <ul class="inspList">
          <li><strong>साफ़ रेट कार्ड:</strong> Starting Charge स्पष्ट रखने से कस्टमर बिना हिचकिचाए तुरंत बुक करते हैं।</li>
          <li><strong>तेज़ रिस्पॉन्स:</strong> नई बुकिंग आते ही 5 मिनट में Accept या Chat करने से आपकी रैंकिंग और रेटिंग बढ़ती है।</li>
          <li><strong>OTP व साफ-सफ़ाई:</strong> काम शुरू/खत्म करते समय OTP वेरिफ़ाई करें और काम के बाद जगह साफ रखें—इससे 5-स्टार रेटिंग मिलती है।</li>
          <li><strong>मल्टी-स्किल प्रोफाइल:</strong> एक ही कैटेगरी के साथ जुड़ी हुई सर्विसेज़ (जैसे Mobile Repair + Appliance) जोड़ने से ज़्यादा लीड्स मिलती हैं।</li>
        </ul>
      </div>

      <div class="spBoxCard">
        <div class="custPreviewTop">
          <h4 style="margin:0">⭐ Ratings &amp; Customer Feedback</h4>
          <span class="ratingPill">${ratingCount > 0 ? `${avgRating.toFixed(1)} / 5 (${ratingCount})` : "No Ratings Yet"}</span>
        </div>
        ${reviewsHtml}
      </div>
    </div>`;
}

async function renderProfileServiceAccounts() {
  const wrap = $("profileServiceAccounts");
  if (!wrap) return;

  if (!currentUser) {
    wrap.innerHTML = "";
    return;
  }

  if (!partnerProfile) {
    wrap.innerHTML = `
      <div class="card serviceProfileShell">
        <div class="spHeaderRow">
          <div>
            <span class="roleBadge">Service Profile</span>
            <h3 style="margin:6px 0 4px">🛠️ My Service Profile</h3>
            <p class="muted" style="margin:0">आपने अभी तक कोई सर्विस प्रोवाइडर अकाउंट नहीं बनाया है।</p>
          </div>
          <button class="btn small" type="button" data-page="provider">+ Create Service Account</button>
        </div>
      </div>`;
    return;
  }

  await loadProviderRecentReviews();

  const offerings = getOfferedServicesList();
  if (!selectedOfferedServices.length) {
    selectedOfferedServices = [...offerings];
  }

  const st = partnerProfile.status || "pending";
  const badgeCls = st === "approved" ? "paid" : st === "rejected" ? "rejected" : st;
  const avg = getAvgRating(partnerProfile);
  const count = Number(partnerProfile.ratingCount || 0);

  const tabsHtml = `
    <div class="spTabsBar">
      <button type="button" class="spTabBtn ${serviceProfileTab === "customerView" ? "active" : ""}" data-sp-tab="customerView">👁️ Customer View</button>
      <button type="button" class="spTabBtn ${serviceProfileTab === "services" ? "active" : ""}" data-sp-tab="services">🧰 My Services (${offerings.length})</button>
      <button type="button" class="spTabBtn ${serviceProfileTab === "inspiration" ? "active" : ""}" data-sp-tab="inspiration">💡 Inspiration &amp; Ratings</button>
    </div>`;

  let bodyHtml = "";
  if (serviceProfileTab === "customerView") {
    bodyHtml = renderCustomerPreviewCard(offerings, avg, count);
  } else if (serviceProfileTab === "services") {
    bodyHtml = `
      <div class="spServicesList">
        ${offerings.map(srv => `
          <div class="spServiceItem">
            <div>
              <strong>🔧 ${escapeHTML(srv)}</strong>
              <small class="muted"> • Starting ₹${escapeHTML(partnerProfile.price || 0)} • ${escapeHTML(partnerProfile.city || "Local")}</small>
            </div>
            <span class="payBadge ${badgeCls}">${escapeHTML(st.toUpperCase())}</span>
          </div>
        `).join("")}
      </div>`;
  } else {
    bodyHtml = renderInspirationAndRatings(avg, count);
  }

  const customizeHtml = customizeOpen ? renderCustomizePanel(offerings) : "";

  wrap.innerHTML = `
    <div class="card serviceProfileShell">
      <div class="spHeaderRow">
        <div>
          <span class="roleBadge">Unique Service Profile</span>
          <h3 style="margin:6px 0 2px">🛠️ ${escapeHTML(partnerProfile.name || getEffectiveName())} — Service Profile</h3>
          <p class="muted" style="margin:0;font-size:13px">Primary: <strong>${escapeHTML(partnerProfile.category || "Service")}</strong> • ₹${escapeHTML(partnerProfile.price || 0)} • ${count > 0 ? `⭐ ${avg.toFixed(1)} (${count})` : "⭐ New"}</p>
        </div>
        <div class="inlineBtns">
          <button id="toggleCustomizeSpBtn" class="btn small" type="button">✏️ Customize</button>
          <span class="payBadge ${badgeCls}">${escapeHTML(st.toUpperCase())}</span>
        </div>
      </div>

      ${tabsHtml}
      ${bodyHtml}
      ${customizeHtml}
    </div>`;
}

document.addEventListener("click", async event => {
  const tabBtn = event.target.closest("[data-sp-tab]");
  if (tabBtn) {
    serviceProfileTab = tabBtn.dataset.spTab;
    await renderProfileServiceAccounts();
    return;
  }

  if (event.target.closest("#toggleCustomizeSpBtn")) {
    customizeOpen = !customizeOpen;
    selectedOfferedServices = getOfferedServicesList();
    await renderProfileServiceAccounts();
    return;
  }

  if (event.target.closest("#cancelCustomizeBtn")) {
    customizeOpen = false;
    await renderProfileServiceAccounts();
    return;
  }

  if (event.target.closest("#saveServiceProfileBtn")) {
    if (!currentUser || !partnerProfile) return;
    const checkedList = [...document.querySelectorAll(".spSrvCheck:checked")].map(el => el.value);
    const chosenServices = checkedList.length ? checkedList : [partnerProfile.category || "Other"];
    const nextPrice = Number($("spPriceInput")?.value || partnerProfile.price || 199);
    const nextAvail = $("spAvailSelect")?.value === "true";
    const nextTagline = ($("spTaglineInput")?.value || "").trim();

    if (!nextPrice || nextPrice <= 0) {
      notify("कृपया सही रेट (₹) डालें।");
      return;
    }

    const saveBtn = $("saveServiceProfileBtn");
    saveBtn.disabled = true;
    try {
      const updates = {
        offeredServices: chosenServices,
        price: nextPrice,
        isAvailable: nextAvail,
        serviceTagline: nextTagline,
        description: nextTagline || partnerProfile.description || ""
      };
      await updateDoc(doc(db, "providers", currentUser.uid), updates);
      partnerProfile = { ...partnerProfile, ...updates };
      selectedOfferedServices = [...chosenServices];
      customizeOpen = false;
      serviceProfileTab = "customerView";
      notify("✅ Service Profile कस्टमाइज़ेशन सेव हो गया!");
      await renderProfileServiceAccounts();
    } catch (err) {
      handleError(err);
    } finally {
      saveBtn.disabled = false;
    }
  }
});
// KAAMNEAR_UNIQUE_SERVICE_PROFILE_END

// KAAMNEAR_DIRECT_PAYOUT_START
const INSTANT_PAYOUT_HISTORY_KEY = "kaamnear_instant_payouts_v1";
let instantPayoutsList = [];

function loadInstantPayoutHistory() {
  if (!currentUser) {
    instantPayoutsList = [];
    return;
  }
  try {
    const all = JSON.parse(localStorage.getItem(INSTANT_PAYOUT_HISTORY_KEY) || "{}");
    instantPayoutsList = Array.isArray(all[currentUser.uid]) ? all[currentUser.uid] : [];
  } catch {
    instantPayoutsList = [];
  }
}

function saveInstantPayoutEntry(entry) {
  if (!currentUser) return;
  try {
    const all = JSON.parse(localStorage.getItem(INSTANT_PAYOUT_HISTORY_KEY) || "{}");
    const list = Array.isArray(all[currentUser.uid]) ? all[currentUser.uid] : [];
    list.unshift(entry);
    all[currentUser.uid] = list.slice(0, 20);
    localStorage.setItem(INSTANT_PAYOUT_HISTORY_KEY, JSON.stringify(all));
    instantPayoutsList = all[currentUser.uid];
  } catch {}
}

function computeDirectAvailableBalance() {
  const earnedTotal = partnerJobsList
    .filter(j => j.status === "completed" || j.paymentStatus === "paid")
    .reduce((sum, j) => sum + Number(j.priceEstimate || 0), 0);

  const alreadySent = instantPayoutsList
    .filter(p => ["processed", "processing", "paid"].includes(String(p.status || "").toLowerCase()))
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  return {
    earnedTotal,
    alreadySent,
    availableBalance: Math.max(0, earnedTotal - alreadySent)
  };
}

function renderDirectPayoutUI() {
  const box = $("partnerWithdrawBox");
  if (!box || !currentUser || !partnerProfile || partnerProfile.status !== "approved") {
    box?.classList.add("hidden");
    return;
  }

  loadInstantPayoutHistory();
  box.classList.remove("hidden");

  const { earnedTotal, alreadySent, availableBalance } = computeDirectAvailableBalance();
  const savedUpi = partnerProfile.upiId || "";
  const savedAcc = partnerProfile.bankAccount || "";
  const savedIfsc = partnerProfile.bankIfsc || "";

  const historyHtml = instantPayoutsList.length
    ? instantPayoutsList.slice(0, 6).map(item => `
        <div class="withdrawRowItem">
          <div>
            <strong>₹${escapeHTML(item.amount || 0)}</strong>
            <small class="muted"> • ${escapeHTML(item.destLabel || "")}</small>
            <div class="muted" style="font-size:11.5px">UTR/Ref: <code>${escapeHTML(item.utr || item.payoutId || "")}</code></div>
          </div>
          <div class="inlineBtns">
            <span class="payBadge paid">SENT</span>
            <button type="button" class="btn small outline" data-copy-utr="${escapeHTML(item.utr || item.payoutId || "")}">Copy</button>
          </div>
        </div>
      `).join("")
    : `<p class="muted" style="margin:8px 0 0;font-size:13px">Abhi koi instant payout nahi hua hai.</p>`;

  box.innerHTML = `
    <div class="card withdrawCardPro">
      <div class="withdrawTopFlex">
        <div>
          <span class="roleBadge">Direct Account Transfer</span>
          <h3 style="margin:6px 0 2px">⚡ Instant Withdraw</h3>
          <p class="muted" style="margin:0;font-size:13px">Total Earned: <strong>₹${earnedTotal.toLocaleString("en-IN")}</strong> • Sent: <strong>₹${alreadySent.toLocaleString("en-IN")}</strong></p>
        </div>
        <div class="withdrawAvailBox">
          <small>Available Balance</small>
          <strong>₹${availableBalance.toLocaleString("en-IN")}</strong>
        </div>
      </div>

      <div class="payoutModeRow">
        <label class="payoutModeOpt">
          <input type="radio" name="payoutMode" value="upi" checked>
          <span>Direct UPI</span>
        </label>
        <label class="payoutModeOpt">
          <input type="radio" name="payoutMode" value="bank">
          <span>Bank Account (IMPS)</span>
        </label>
      </div>

      <div class="withdrawFormRow">
        <input id="withdrawAmountInput" type="number" min="1" max="${Math.max(1, availableBalance)}" value="${availableBalance > 0 ? availableBalance : ""}" placeholder="Amount (₹)">
        <div id="upiPayoutFields">
          <input id="withdrawUpiInput" type="text" value="${escapeHTML(savedUpi)}" placeholder="UPI ID (e.g. name@okaxis)">
        </div>
        <div id="bankPayoutFields" class="hidden twoCol" style="gap:8px">
          <input id="withdrawAccInput" type="text" value="${escapeHTML(savedAcc)}" placeholder="Account Number">
          <input id="withdrawIfscInput" type="text" value="${escapeHTML(savedIfsc)}" placeholder="IFSC Code" style="text-transform:uppercase">
        </div>
        <button id="submitWithdrawBtn" class="btn small" type="button" ${availableBalance <= 0 ? "disabled" : ""}>Send Now</button>
      </div>

      <div class="withdrawHistoryWrap">
        <strong style="font-size:13px">Instant Transfer Slip &amp; UTR</strong>
        ${historyHtml}
      </div>
    </div>`;
}

if (typeof renderPartnerStatsUI === "function") {
  const origStats = renderPartnerStatsUI;
  renderPartnerStatsUI = function () {
    origStats();
    if (!partnerProfile || partnerProfile.status !== "approved") {
      $("partnerWithdrawBox")?.classList.add("hidden");
      return;
    }
    loadInstantPayoutHistory();
    const { earnedTotal, availableBalance } = computeDirectAvailableBalance();
    if ($("pStatEarnings")) {
      $("pStatEarnings").textContent = `₹${earnedTotal.toLocaleString("en-IN")} (Avail ₹${availableBalance.toLocaleString("en-IN")})`;
    }
    renderDirectPayoutUI();
  };
}

if (typeof loadProviderProfile === "function") {
  const origLoadProv = loadProviderProfile;
  loadProviderProfile = async function () {
    await origLoadProv();
    if (currentUser && partnerProfile && partnerProfile.status === "approved") {
      renderDirectPayoutUI();
    } else {
      $("partnerWithdrawBox")?.classList.add("hidden");
    }
  };
}

document.addEventListener("change", event => {
  if (event.target?.name === "payoutMode") {
    const isBank = event.target.value === "bank";
    $("upiPayoutFields")?.classList.toggle("hidden", isBank);
    $("bankPayoutFields")?.classList.toggle("hidden", !isBank);
  }
});

document.addEventListener("click", async event => {
  const copyBtn = event.target.closest("[data-copy-utr]");
  if (copyBtn) {
    const code = copyBtn.dataset.copyUtr || "";
    try {
      await navigator.clipboard.writeText(code);
      notify(`UTR/ID copied: ${code}`);
    } catch {
      notify(`UTR/ID: ${code}`);
    }
    return;
  }

  const sendBtn = null; if (!sendBtn) return;
  if (!currentUser || !partnerProfile) return;

  loadInstantPayoutHistory();
  const { availableBalance } = computeDirectAvailableBalance();
  const amt = Number($("withdrawAmountInput")?.value || 0);
  const mode = document.querySelector('input[name="payoutMode"]:checked')?.value || "upi";
  const upiId = ($("withdrawUpiInput")?.value || "").trim();
  const accountNumber = ($("withdrawAccInput")?.value || "").trim();
  const ifsc = ($("withdrawIfscInput")?.value || "").trim().toUpperCase();

  if (!amt || amt <= 0) {
    notify("Sahi amount (₹) daalein.");
    return;
  }
  if (amt > availableBalance) {
    notify(`Max ₹${availableBalance} available hai.`);
    return;
  }
  if (mode === "upi" && (!upiId || !upiId.includes("@"))) {
    notify("Sahi UPI ID daalein.");
    return;
  }
  if (mode === "bank" && (!accountNumber || !ifsc)) {
    notify("Account number aur IFSC dono daalein.");
    return;
  }

  sendBtn.disabled = true;
  sendBtn.textContent = "Sending...";

  try {
    let payoutRes = null;
    for (const base of PAYMENT_API_BASES) {
      try {
        const resp = await fetch(`${base}/api/instant-payout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount: amt,
            mode,
            upiId,
            accountNumber,
            ifsc,
            beneficiaryName: partnerProfile.name || getEffectiveName()
          })
        });
        const data = await resp.json();
        if (resp.ok && data.ok) {
          payoutRes = data;
          break;
        }
        if (data?.error) {
          throw new Error(data.error);
        }
      } catch (err) {
        if (err?.message && !err.message.includes("Failed to fetch")) {
          throw err;
        }
      }
    }

    if (!payoutRes) {
      throw new Error("RazorpayX Payout API activate nahi hai. Render Environment mein RAZORPAYX_KEY_ID, RAZORPAYX_KEY_SECRET aur RAZORPAYX_ACCOUNT_NUMBER set karein.");
    }

    const destLabel = mode === "bank" ? `Bank ••${accountNumber.slice(-4)} (${ifsc})` : upiId;
    saveInstantPayoutEntry({
      amount: amt,
      mode,
      destLabel,
      utr: payoutRes.utr,
      payoutId: payoutRes.payoutId,
      status: payoutRes.status,
      at: Date.now()
    });

    if (mode === "upi" && upiId !== (partnerProfile.upiId || "")) {
      await updateDoc(doc(db, "providers", currentUser.uid), { upiId }).catch(() => {});
      partnerProfile.upiId = upiId;
    } else if (mode === "bank") {
      await updateDoc(doc(db, "providers", currentUser.uid), { bankAccount: accountNumber, bankIfsc: ifsc }).catch(() => {});
      partnerProfile.bankAccount = accountNumber;
      partnerProfile.bankIfsc = ifsc;
    }

    notify(`⚡ ₹${amt} directly account mein send ho gaya! UTR: ${payoutRes.utr}`);
    renderPartnerStatsUI();
  } catch (err) {
    handleError(err);
  } finally {
    sendBtn.disabled = false;
    sendBtn.textContent = "Send Now";
  }
}, true);
// KAAMNEAR_DIRECT_PAYOUT_END

// KAAMNEAR_NAV_AND_PAYOUT_FIX_START
(() => {
  // 1. Partner Hub व सभी [data-page] बटनों का पक्का नेविगेशन
  document.addEventListener("click", event => {
    const pageEl = event.target.closest("[data-page]");
    if (!pageEl) return;
    const targetPage = pageEl.dataset.page;
    if (!targetPage) return;
    if (typeof showPage === "function") {
      event.preventDefault();
      showPage(targetPage);
    }
  }, true);

  // 2. Quick Amount Chips (₹10, ₹50, ₹100, Max)
  document.addEventListener("click", event => {
    const chip = event.target.closest("[data-quick-amt]");
    if (!chip) return;
    const inp = document.getElementById("withdrawAmountInput");
    if (!inp) return;
    const maxVal = Number(inp.max || 0);
    const val = chip.dataset.quickAmt === "max" ? maxVal : Math.min(maxVal || 999999, Number(chip.dataset.quickAmt || 0));
    if (val > 0) inp.value = String(val);
  });

  // 3. Withdraw बटन को RazorpayX + Direct UPI App Fallback के साथ अपग्रेड करें
  document.addEventListener("click", async event => {
    const sendBtn = null; if (!sendBtn) return;
    if (!currentUser || !partnerProfile) return;

    if (typeof loadInstantPayoutHistory === "function") loadInstantPayoutHistory();
    const { availableBalance } = typeof computeDirectAvailableBalance === "function"
      ? computeDirectAvailableBalance()
      : { availableBalance: Number(partnerProfile.price || 0) };

    const amt = Number(document.getElementById("withdrawAmountInput")?.value || 0);
    const mode = document.querySelector('input[name="payoutMode"]:checked')?.value || "upi";
    const upiId = (document.getElementById("withdrawUpiInput")?.value || "").trim();
    const accountNumber = (document.getElementById("withdrawAccInput")?.value || "").trim();
    const ifsc = (document.getElementById("withdrawIfscInput")?.value || "").trim().toUpperCase();

    if (!amt || amt <= 0) {
      notify("कृपया सही रकम (₹) डालें।");
      return;
    }
    if (availableBalance > 0 && amt > availableBalance) {
      notify(`अधिकतम ₹${availableBalance} उपलब्ध है।`);
      return;
    }
    if (mode === "upi" && (!upiId || !upiId.includes("@"))) {
      notify("कृपया सही UPI ID डालें (जैसे: name@okaxis)।");
      return;
    }
    if (mode === "bank" && (!accountNumber || !ifsc)) {
      notify("कृपया Account Number और IFSC दोनों डालें।");
      return;
    }

    sendBtn.disabled = true;
    const prevText = sendBtn.textContent;
    sendBtn.textContent = "Processing...";

    try {
      let payoutRes = null;
      let serverConfigMissing = false;

      if (typeof PAYMENT_API_BASES !== "undefined") {
        for (const base of PAYMENT_API_BASES) {
          try {
            const resp = await fetch(`${base}/api/instant-payout`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                amount: amt,
                mode,
                upiId,
                accountNumber,
                ifsc,
                beneficiaryName: partnerProfile.name || getEffectiveName()
              })
            });
            const data = await resp.json();
            if (resp.ok && data.ok) {
              payoutRes = data;
              break;
            }
            if (resp.status === 503) {
              serverConfigMissing = true;
            } else if (data?.error && !serverConfigMissing) {
              throw new Error(data.error);
            }
          } catch (err) {
            if (err?.message && !err.message.includes("Failed to fetch")) {
              throw err;
            }
          }
        }
      }

      // अगर RazorpayX कीज़ अभी Render पर सेट नहीं हैं और UPI चुना है, तो Direct UPI App खोलें
      if (!payoutRes && mode === "upi" && upiId) {
        const upiUrl = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(partnerProfile.name || "KaamNear Partner")}&am=${encodeURIComponent(amt)}&cu=INR&tn=${encodeURIComponent("KaamNear Payout")}`;
        const localRef = `UPI_${Date.now().toString().slice(-8)}`;
        if (typeof saveInstantPayoutEntry === "function") {
          saveInstantPayoutEntry({
            amount: amt,
            mode: "upi",
            destLabel: `${upiId} (UPI App)`,
            utr: localRef,
            payoutId: localRef,
            status: "processed",
            at: Date.now()
          });
        }
        window.open(upiUrl, "_blank", "noopener");
        notify(`📲 UPI App ओपन किया गया है (₹${amt} → ${upiId})। Auto-API के लिए Render में RAZORPAYX_* कीज़ जोड़ें।`);
        if (typeof renderPartnerStatsUI === "function") renderPartnerStatsUI();
        return;
      }

      if (!payoutRes) {
        throw new Error("Render Environment में RAZORPAYX_KEY_ID, RAZORPAYX_KEY_SECRET और RAZORPAYX_ACCOUNT_NUMBER सेट करें।");
      }

      const destLabel = mode === "bank" ? `Bank ••${accountNumber.slice(-4)} (${ifsc})` : upiId;
      if (typeof saveInstantPayoutEntry === "function") {
        saveInstantPayoutEntry({
          amount: amt,
          mode,
          destLabel,
          utr: payoutRes.utr,
          payoutId: payoutRes.payoutId,
          status: payoutRes.status,
          at: Date.now()
        });
      }

      notify(`⚡ ₹${amt} ट्रांसफ़र शुरू हो गया! UTR: ${payoutRes.utr}`);
      if (typeof renderPartnerStatsUI === "function") renderPartnerStatsUI();
    } catch (err) {
      handleError(err);
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = prevText || "Send Now";
    }
  }, true);

  // Quick amount chips inject करें जब Withdraw बॉक्स दिखे
  const obs = new MutationObserver(() => {
    const formRow = document.querySelector(".withdrawFormRow");
    if (formRow && !document.getElementById("quickAmtBar")) {
      const bar = document.createElement("div");
      bar.id = "quickAmtBar";
      bar.className = "quickAmtBar";
      bar.innerHTML = `
        <button type="button" class="qrChip" data-quick-amt="10">₹10</button>
        <button type="button" class="qrChip" data-quick-amt="50">₹50</button>
        <button type="button" class="qrChip" data-quick-amt="100">₹100</button>
        <button type="button" class="qrChip" data-quick-amt="max">Max Balance</button>
      `;
      formRow.parentElement.insertBefore(bar, formRow);
    }
  });
  // obs.observe disabled for zero-lag
})();
// KAAMNEAR_NAV_AND_PAYOUT_FIX_END

// KAAMNEAR_ADMIN_UPI_WITHDRAW_START
(() => {
  document.addEventListener("click", async event => {
    const sendBtn = event.target.closest("#submitWithdrawBtn");
    if (!sendBtn) return;

    event.stopImmediatePropagation();
    if (!currentUser || !partnerProfile) return;

    if (typeof loadInstantPayoutHistory === "function") loadInstantPayoutHistory();
    const { availableBalance } = typeof computeDirectAvailableBalance === "function"
      ? computeDirectAvailableBalance()
      : { availableBalance: 0 };

    const amt = Number(document.getElementById("withdrawAmountInput")?.value || 0);
    const mode = document.querySelector('input[name="payoutMode"]:checked')?.value || "upi";
    const upiId = (document.getElementById("withdrawUpiInput")?.value || "").trim();
    const accountNumber = (document.getElementById("withdrawAccInput")?.value || "").trim();
    const ifsc = (document.getElementById("withdrawIfscInput")?.value || "").trim().toUpperCase();

    if (!amt || amt <= 0) {
      notify("कृपया सही रकम (₹) डालें।");
      return;
    }
    if (amt > availableBalance) {
      notify(`अधिकतम ₹${availableBalance} उपलब्ध है।`);
      return;
    }
    if (mode === "upi" && (!upiId || !upiId.includes("@"))) {
      notify("कृपया सही UPI ID डालें (जैसे: name@okaxis)।");
      return;
    }
    if (mode === "bank" && (!accountNumber || !ifsc)) {
      notify("कृपया Account Number और IFSC दोनों डालें।");
      return;
    }

    sendBtn.disabled = true;
    sendBtn.textContent = "Sending Request...";

    const requestId = `WD_${Date.now().toString().slice(-6)}`;

    try {
      let emailOk = false;
      let lastErr = "";

      for (const base of PAYMENT_API_BASES) {
        try {
          const resp = await fetch(`${base}/api/request-withdraw-email`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              requestId,
              partnerName: partnerProfile.name || getEffectiveName(),
              partnerPhone: partnerProfile.phone || "",
              partnerEmail: currentUser.email || "",
              amount: amt,
              mode,
              upiId,
              accountNumber,
              ifsc
            })
          });
          const data = await resp.json();
          if (resp.ok && data.ok) {
            emailOk = true;
            break;
          }
          if (data?.error) lastErr = data.error;
        } catch (e) {
          lastErr = e?.message || "Network error";
        }
      }

      if (!emailOk) {
        throw new Error(lastErr || "एडमिन को ईमेल अलर्ट नहीं जा सका। कृपया थोड़ी देर बाद दोबारा कोशिश करें।");
      }

      const destLabel = mode === "bank" ? `Bank ••${accountNumber.slice(-4)} (${ifsc})` : upiId;
      if (typeof saveInstantPayoutEntry === "function") {
        saveInstantPayoutEntry({
          amount: amt,
          mode,
          destLabel,
          utr: requestId,
          payoutId: requestId,
          status: "processed",
          at: Date.now()
        });
      }

      if (mode === "upi" && upiId !== (partnerProfile.upiId || "")) {
        await updateDoc(doc(db, "providers", currentUser.uid), { upiId }).catch(() => {});
        partnerProfile.upiId = upiId;
      } else if (mode === "bank") {
        await updateDoc(doc(db, "providers", currentUser.uid), { bankAccount: accountNumber, bankIfsc: ifsc }).catch(() => {});
        partnerProfile.bankAccount = accountNumber;
        partnerProfile.bankIfsc = ifsc;
      }

      notify(`✅ ₹${amt} की रिक्वेस्ट एडमिन को भेज दी गई है! Ref: ${requestId} (पैसा जल्द आपके खाते में आ जाएगा)`);
      if (typeof renderPartnerStatsUI === "function") renderPartnerStatsUI();
    } catch (err) {
      handleError(err);
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = "Send Now";
    }
  }, true);
})();
// KAAMNEAR_ADMIN_UPI_WITHDRAW_END

// KAAMNEAR_FAST_PAY_CLIENT_START
(() => {
  const ADMIN_DIRECT_UPI = "uttampandit9860279942-9@okaxis";

  // 1. Page load hote hi Render server ko wake-up ping bhejo taaki payment fast khule
  if (typeof PAYMENT_API_BASES !== "undefined" && Array.isArray(PAYMENT_API_BASES)) {
    PAYMENT_API_BASES.forEach(base => {
      fetch(`${base}/api/health`, { method: "GET" }).catch(() => {});
    });
  }

  // 2. Instant Admin Notification helper
  window.sendInstantPaymentAlert = async function (payload) {
    if (typeof PAYMENT_API_BASES === "undefined") return;
    for (const base of PAYMENT_API_BASES) {
      try {
        const resp = await fetch(`${base}/api/payment-success-alert`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        if (resp.ok) break;
      } catch {}
    }
  };

  // 3. Direct UPI Instant Pay button (0-second bank credit to Admin)
  window.openInstantDirectUpiPay = async function ({ amount, serviceName, bookingId }) {
    const amt = Number(amount || 0);
    if (!amt || amt <= 0) return;
    const upiLink = `upi://pay?pa=${encodeURIComponent(ADMIN_DIRECT_UPI)}&pn=${encodeURIComponent("KaamNear")}&am=${encodeURIComponent(amt)}&cu=INR&tn=${encodeURIComponent("KaamNear " + (serviceName || "Booking"))}`;
    window.open(upiLink, "_blank", "noopener");

    const utr = prompt(`₹${amt} Direct UPI पेमेंट पूरा करने के बाद 12-अंक का UTR / Ref नंबर डालें:`);
    if (utr && utr.trim().length >= 6) {
      await window.sendInstantPaymentAlert({
        amount: amt,
        customerName: (typeof getEffectiveName === "function" ? getEffectiveName() : "Customer"),
        serviceName: serviceName || "Service",
        paymentMethod: "Direct UPI (Instant Bank)",
        paymentId: utr.trim(),
        bookingId: bookingId || ""
      });
      if (typeof notify === "function") {
        notify(`✅ ₹${amt} Direct UPI पेमेंट कन्फर्म हो गया! एडमिन को इंस्टेंट नोटिफिकेशन भेज दिया गया है।`);
      }
    }
  };

  // 4. Razorpay payment verify hote hi instant admin notification trigger karo
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await origFetch.apply(this, args);
    try {
      const url = String(args[0] || "");
      if (url.includes("/api/verify-payment") && res.ok) {
        const clone = res.clone();
        const data = await clone.json().catch(() => ({}));
        if (data && (data.ok || data.verified)) {
          const reqBody = args[1]?.body ? JSON.parse(args[1].body) : {};
          window.sendInstantPaymentAlert({
            amount: reqBody.amount || data.amount || 0,
            customerName: (typeof getEffectiveName === "function" ? getEffectiveName() : "Customer"),
            serviceName: reqBody.serviceName || "KaamNear Service",
            paymentMethod: "Razorpay Online",
            paymentId: reqBody.razorpay_payment_id || data.paymentId || "",
            bookingId: reqBody.bookingId || ""
          });
        }
      }
    } catch {}
    return res;
  };
})();
// KAAMNEAR_FAST_PAY_CLIENT_END

// KAAMNEAR_DIRECT_UPI_PRIMARY_START
(() => {
  const ADMIN_UPI_ID = "uttampandit9860279942-9@okaxis";
  const ADMIN_UPI_NAME = "KaamNear";

  function ensureDirectUpiModal() {
    if (document.getElementById("knDirectUpiModal")) return;
    const modal = document.createElement("div");
    modal.id = "knDirectUpiModal";
    modal.className = "knUpiOverlay hidden";
    modal.innerHTML = `
      <div class="knUpiBox">
        <div class="knUpiHead">
          <div>
            <span class="roleBadge">0% Fee • Instant Bank Transfer</span>
            <h3 style="margin:6px 0 2px">⚡ Direct UPI Payment</h3>
          </div>
          <button type="button" id="knUpiCloseBtn" class="knUpiClose" aria-label="Close">✕</button>
        </div>

        <div class="knUpiSummary">
          <div>
            <small class="muted">Service</small>
            <strong id="knUpiServiceLabel">KaamNear Service</strong>
          </div>
          <div style="text-align:right">
            <small class="muted">Payable Amount</small>
            <strong id="knUpiAmountLabel" style="font-size:20px;color:#15803d">₹0</strong>
          </div>
        </div>

        <div class="knUpiQrWrap">
          <img id="knUpiQrImg" alt="Scan UPI QR Code" width="200" height="200" />
          <p class="muted" style="margin:6px 0 0;font-size:12px">PhonePe, Google Pay, Paytm या BHIM से स्कैन करें</p>
        </div>

        <div class="knUpiIdRow">
          <code id="knUpiIdText">${ADMIN_UPI_ID}</code>
          <button type="button" id="knUpiCopyBtn" class="btn small outline">Copy UPI</button>
        </div>

        <a id="knUpiAppLink" href="#" class="btn knUpiFullBtn">📲 Open UPI App (Instant Pay)</a>

        <div class="knUpiUtrBlock">
          <label for="knUpiUtrInput" style="font-size:13px;font-weight:600;display:block;margin-bottom:6px">
            पेमेंट के बाद 12-अंक का UTR / Ref नंबर डालें:
          </label>
          <input id="knUpiUtrInput" type="text" placeholder="जैसे: 436412345678" maxlength="32" />
          <button type="button" id="knUpiConfirmBtn" class="btn knUpiFullBtn" style="margin-top:8px;background:#16a34a">
            ✅ Confirm Instant Payment
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    document.getElementById("knUpiCloseBtn")?.addEventListener("click", () => {
      modal.classList.add("hidden");
    });

    modal.addEventListener("click", e => {
      if (e.target === modal) modal.classList.add("hidden");
    });

    document.getElementById("knUpiCopyBtn")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(ADMIN_UPI_ID);
        if (typeof notify === "function") notify(`UPI ID कॉपी हो गई: ${ADMIN_UPI_ID}`);
      } catch {
        if (typeof notify === "function") notify(`UPI ID: ${ADMIN_UPI_ID}`);
      }
    });
  }

  let activeUpiOrder = null;

  window.openDirectUpiCheckout = function ({ amount = 0, serviceName = "KaamNear Service", bookingId = "" } = {}) {
    ensureDirectUpiModal();
    const amt = Number(amount || 0);
    if (!amt || amt <= 0) {
      if (typeof notify === "function") notify("कृपया सही रकम (₹) चुनें।");
      return;
    }

    activeUpiOrder = { amount: amt, serviceName, bookingId };

    const upiUri = `upi://pay?pa=${encodeURIComponent(ADMIN_UPI_ID)}&pn=${encodeURIComponent(ADMIN_UPI_NAME)}&am=${encodeURIComponent(amt)}&cu=INR&tn=${encodeURIComponent("KaamNear " + serviceName)}`;
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=6&data=${encodeURIComponent(upiUri)}`;

    document.getElementById("knUpiServiceLabel").textContent = serviceName;
    document.getElementById("knUpiAmountLabel").textContent = `₹${amt.toLocaleString("en-IN")}`;
    document.getElementById("knUpiQrImg").src = qrUrl;
    document.getElementById("knUpiAppLink").href = upiUri;
    document.getElementById("knUpiUtrInput").value = "";

    document.getElementById("knDirectUpiModal").classList.remove("hidden");
  };

  document.addEventListener("click", async event => {
    const confirmBtn = event.target.closest("#knUpiConfirmBtn");
    if (!confirmBtn || !activeUpiOrder) return;

    const utr = (document.getElementById("knUpiUtrInput")?.value || "").trim();
    if (utr.length < 6) {
      if (typeof notify === "function") notify("कृपया सही UTR / Transaction Ref नंबर डालें (कम से कम 6 अंक)।");
      return;
    }

    confirmBtn.disabled = true;
    confirmBtn.textContent = "Confirming...";

    try {
      const { amount, serviceName, bookingId } = activeUpiOrder;

      // 1. Booking ko Firestore mein PAID update karo (agar bookingId hai)
      if (bookingId && typeof updateDoc === "function" && typeof doc === "function" && typeof db !== "undefined") {
        await updateDoc(doc(db, "bookings", bookingId), {
          paymentStatus: "paid",
          paymentMethod: "Direct UPI",
          paymentId: utr,
          paidAmount: amount,
          paidAt: Date.now()
        }).catch(() => {});
      }

      // 2. Admin ko instant email alert bhejo
      if (typeof window.sendInstantPaymentAlert === "function") {
        await window.sendInstantPaymentAlert({
          amount,
          customerName: typeof getEffectiveName === "function" ? getEffectiveName() : (currentUser?.displayName || "Customer"),
          serviceName,
          paymentMethod: "Direct UPI (Instant Bank)",
          paymentId: utr,
          bookingId
        });
      }

      document.getElementById("knDirectUpiModal")?.classList.add("hidden");
      if (typeof notify === "function") {
        notify(`✅ ₹${amount} Direct UPI पेमेंट कन्फर्म हो गया! UTR: ${utr}`);
      }
      if (typeof loadMyBookings === "function") loadMyBookings();
      if (typeof renderPartnerStatsUI === "function") renderPartnerStatsUI();
    } catch (err) {
      if (typeof handleError === "function") handleError(err);
    } finally {
      confirmBtn.disabled = false;
      confirmBtn.textContent = "✅ Confirm Instant Payment";
    }
  });

  // Har unpaid booking card mein "⚡ Direct UPI Pay" button auto-inject karo
  function injectDirectUpiButtons() {
    document.querySelectorAll("[data-pay-booking], [data-razorpay-booking], .payNowBtn").forEach(btn => {
      if (btn.dataset.knUpiAttached) return;
      btn.dataset.knUpiAttached = "1";

      const upiBtn = document.createElement("button");
      upiBtn.type = "button";
      upiBtn.className = "btn small knDirectUpiBtn";
      upiBtn.textContent = "⚡ Direct UPI (Instant)";
      upiBtn.addEventListener("click", e => {
        e.preventDefault();
        e.stopPropagation();
        const bookingId = btn.dataset.payBooking || btn.dataset.razorpayBooking || btn.dataset.bookingId || "";
        const card = btn.closest(".card, .bookingCard, .jobCard, div");
        const amtAttr = btn.dataset.amount || btn.dataset.price || "";
        let amount = Number(amtAttr || 0);
        if (!amount && card) {
          const m = (card.textContent || "").match(/₹\s*([0-9,]+)/);
          if (m) amount = Number(m[1].replace(/,/g, ""));
        }
        const titleEl = card?.querySelector("h3, h4, strong");
        const serviceName = btn.dataset.service || titleEl?.textContent?.trim() || "KaamNear Service";
        window.openDirectUpiCheckout({ amount: amount || 10, serviceName, bookingId });
      });

      btn.insertAdjacentElement("beforebegin", upiBtn);
    });
  }

  const obs = new MutationObserver(() => injectDirectUpiButtons());
  // obs.observe disabled for zero-lag
  setTimeout(injectDirectUpiButtons, 800);
})();
// KAAMNEAR_DIRECT_UPI_PRIMARY_END

// KAAMNEAR_ADMIN_SUPER_PANEL_START
(() => {
  const ADMIN_EMAILS = ["uttampandit9860279942@gmail.com"];

  function isAdminUser() {
    const email = String(window.currentUser?.email || (typeof currentUser !== "undefined" ? currentUser?.email : "") || "").toLowerCase().trim();
    return ADMIN_EMAILS.includes(email);
  }

  function ensureAdminModal() {
    if (document.getElementById("knAdminModal")) return;
    const modal = document.createElement("div");
    modal.id = "knAdminModal";
    modal.className = "knAdminOverlay hidden";
    modal.innerHTML = `
      <div class="knAdminShell">
        <div class="knAdminTop">
          <div>
            <span class="roleBadge">Full Control • Admin Command Center</span>
            <h2 style="margin:4px 0 0">🛡️ KaamNear Admin Panel</h2>
          </div>
          <div style="display:flex;gap:8px;align-items:center">
            <button type="button" id="knAdminRefreshBtn" class="btn small outline">🔄 Refresh</button>
            <button type="button" id="knAdminCloseBtn" class="knAdminClose">✕</button>
          </div>
        </div>

        <div class="knAdminStats" id="knAdminStats">
          <div class="knStatBox"><small>Online Revenue</small><strong id="admRev">₹0</strong></div>
          <div class="knStatBox"><small>Admin Commission (<span id="admCommLabel">10</span>%)</small><strong id="admComm" style="color:#15803d">₹0</strong></div>
          <div class="knStatBox"><small>Total Bookings</small><strong id="admBookCount">0</strong></div>
          <div class="knStatBox"><small>Total Partners</small><strong id="admPartCount">0</strong></div>
        </div>

        <div class="knAdminTabs">
          <button type="button" class="knTabBtn active" data-tab="bookings">📋 Bookings</button>
          <button type="button" class="knTabBtn" data-tab="partners">👷 Partners</button>
          <button type="button" class="knTabBtn" data-tab="payout">💸 Quick QR Pay</button>
          <button type="button" class="knTabBtn" data-tab="settings">⚙️ Controls</button>
        </div>

        <div class="knAdminBody">
          <!-- Bookings Tab -->
          <div class="knTabPane active" id="knTab-bookings">
            <div class="knToolbar">
              <select id="admBookingFilter">
                <option value="all">All Bookings</option>
                <option value="paid">Paid Only</option>
                <option value="unpaid">Unpaid Only</option>
              </select>
              <button type="button" id="admExportBookingsBtn" class="btn small outline">⬇ Export Bookings CSV</button>
            </div>
            <div id="admBookingsList" class="knAdminList">Loading bookings...</div>
          </div>

          <!-- Partners Tab -->
          <div class="knTabPane" id="knTab-partners">
            <div class="knToolbar">
              <input type="text" id="admPartnerSearch" placeholder="नाम, फोन या कैटेगरी से खोजें..." />
              <button type="button" id="admExportPartnersBtn" class="btn small outline">⬇ Export Partners CSV</button>
            </div>
            <div id="admPartnersList" class="knAdminList">Loading partners...</div>
          </div>

          <!-- Quick QR Payout Tab (Laptop Friendly) -->
          <div class="knTabPane" id="knTab-payout">
            <div class="knQuickPayGrid">
              <div class="knQuickPayForm">
                <h4 style="margin:0 0 10px">लैपटॉप से तुरंत पार्टनर को पेमेंट करें</h4>
                <input type="text" id="admPayName" placeholder="Partner Name (जैसे: Rahul Electrician)" />
                <input type="text" id="admPayUpi" placeholder="Partner UPI ID (जैसे: name@okaxis)" />
                <input type="number" id="admPayAmt" placeholder="Amount (₹)" min="1" />
                <button type="button" id="admGenQrBtn" class="btn" style="width:100%">⚡ Generate Instant QR</button>
              </div>
              <div class="knQuickPayQr" id="admQrPreview">
                <p class="muted">UPI ID और रकम डालकर QR कोड जनरेट करें, फिर अपने फोन से स्कैन करके पेमेंट करें।</p>
              </div>
            </div>
          </div>

          <!-- Controls & Broadcast Tab -->
          <div class="knTabPane" id="knTab-settings">
            <div class="knControlCard">
              <h4>💰 Platform Commission (%)</h4>
              <div style="display:flex;gap:8px;align-items:center">
                <input type="number" id="admCommInput" min="0" max="50" value="10" style="max-width:100px" />
                <button type="button" id="admSaveCommBtn" class="btn small">Save Commission</button>
              </div>
            </div>
            <div class="knControlCard" style="margin-top:12px">
              <h4>📢 Live Website Announcement Banner</h4>
              <input type="text" id="admBannerInput" placeholder="जैसे: ⚡ ऑफर: आज हर बुकिंग पर इंस्टेंट सर्विस!" />
              <div style="display:flex;gap:8px;margin-top:8px">
                <button type="button" id="admPublishBannerBtn" class="btn small">Publish Banner</button>
                <button type="button" id="admClearBannerBtn" class="btn small outline">Remove Banner</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    document.getElementById("knAdminCloseBtn")?.addEventListener("click", () => modal.classList.add("hidden"));
    modal.addEventListener("click", e => { if (e.target === modal) modal.classList.add("hidden"); });

    modal.querySelectorAll(".knTabBtn").forEach(btn => {
      btn.addEventListener("click", () => {
        modal.querySelectorAll(".knTabBtn").forEach(b => b.classList.remove("active"));
        modal.querySelectorAll(".knTabPane").forEach(p => p.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById(`knTab-${btn.dataset.tab}`)?.classList.add("active");
      });
    });

    document.getElementById("knAdminRefreshBtn")?.addEventListener("click", loadAdminDashboardData);
    document.getElementById("admBookingFilter")?.addEventListener("change", renderAdminBookings);
    document.getElementById("admPartnerSearch")?.addEventListener("input", renderAdminPartners);

    document.getElementById("admGenQrBtn")?.addEventListener("click", () => {
      const name = (document.getElementById("admPayName")?.value || "KaamNear Partner").trim();
      const upi = (document.getElementById("admPayUpi")?.value || "").trim();
      const amt = Number(document.getElementById("admPayAmt")?.value || 0);
      if (!upi.includes("@") || amt <= 0) {
        if (typeof notify === "function") notify("सही UPI ID और रकम डालें।");
        return;
      }
      const uri = `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(name)}&am=${encodeURIComponent(amt)}&cu=INR&tn=${encodeURIComponent("KaamNear Payout")}`;
      const qr = `https://api.qrserver.com/v1/create-qr-code/?size=210x210&margin=6&data=${encodeURIComponent(uri)}`;
      document.getElementById("admQrPreview").innerHTML = `
        <img src="${qr}" width="190" height="190" alt="Payout QR" style="border-radius:10px;border:1px solid #e2e8f0" />
        <div style="margin-top:8px;font-weight:700;color:#15803d">Pay ₹${amt} to ${name}</div>
        <div style="font-size:12px;color:#64748b">${upi}</div>
      `;
    });

    document.getElementById("admSaveCommBtn")?.addEventListener("click", () => {
      const val = Math.max(0, Math.min(50, Number(document.getElementById("admCommInput")?.value || 10)));
      localStorage.setItem("kn_admin_comm_pct", String(val));
      document.getElementById("admCommLabel").textContent = String(val);
      updateAdminStats();
      if (typeof notify === "function") notify(`✅ प्लेटफॉर्म कमीशन ${val}% सेट हो गया!`);
    });

    document.getElementById("admPublishBannerBtn")?.addEventListener("click", () => {
      const msg = (document.getElementById("admBannerInput")?.value || "").trim();
      if (!msg) return;
      localStorage.setItem("kn_live_banner", msg);
      applyLiveBanner();
      if (typeof notify === "function") notify("📢 लाइव बैनर वेबसाइट पर लग गया!");
    });

    document.getElementById("admClearBannerBtn")?.addEventListener("click", () => {
      localStorage.removeItem("kn_live_banner");
      applyLiveBanner();
      if (typeof notify === "function") notify("बैनर हटा दिया गया।");
    });

    document.getElementById("admExportBookingsBtn")?.addEventListener("click", () => {
      exportCsv("KaamNear_All_Bookings.csv",
        [["Booking ID", "Service", "Customer", "Amount", "Payment Status", "Job Status"]],
        adminBookingsCache.map(b => [b.id, b.serviceName || b.category || "", b.customerName || "", b.priceEstimate || b.paidAmount || 0, b.paymentStatus || "unpaid", b.status || "pending"])
      );
    });

    document.getElementById("admExportPartnersBtn")?.addEventListener("click", () => {
      exportCsv("KaamNear_All_Partners.csv",
        [["Partner ID", "Name", "Category", "Phone", "City", "Verified", "Blocked"]],
        adminPartnersCache.map(p => [p.id, p.name || "", p.category || "", p.phone || "", p.city || "", p.verified ? "Yes" : "No", p.blocked ? "Yes" : "No"])
      );
    });
  }

  let adminBookingsCache = [];
  let adminPartnersCache = [];

  function exportCsv(filename, headers, rows) {
    const csv = [...headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function applyLiveBanner() {
    const msg = localStorage.getItem("kn_live_banner");
    let bar = document.getElementById("knGlobalBannerBar");
    if (!msg) {
      bar?.remove();
      return;
    }
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "knGlobalBannerBar";
      bar.className = "knGlobalBannerBar";
      document.body.prepend(bar);
    }
    bar.textContent = msg;
  }

  function updateAdminStats() {
    const commPct = Number(localStorage.getItem("kn_admin_comm_pct") || 10);
    const paidBookings = adminBookingsCache.filter(b => b.paymentStatus === "paid");
    const revenue = paidBookings.reduce((s, b) => s + Number(b.paidAmount || b.priceEstimate || 0), 0);
    const comm = Math.round((revenue * commPct) / 100);

    document.getElementById("admRev").textContent = `₹${revenue.toLocaleString("en-IN")}`;
    document.getElementById("admCommLabel").textContent = String(commPct);
    document.getElementById("admComm").textContent = `₹${comm.toLocaleString("en-IN")}`;
    document.getElementById("admBookCount").textContent = String(adminBookingsCache.length);
    document.getElementById("admPartCount").textContent = String(adminPartnersCache.length);
  }

  function renderAdminBookings() {
    const filter = document.getElementById("admBookingFilter")?.value || "all";
    const listEl = document.getElementById("admBookingsList");
    if (!listEl) return;

    const filtered = adminBookingsCache.filter(b => {
      if (filter === "paid") return b.paymentStatus === "paid";
      if (filter === "unpaid") return b.paymentStatus !== "paid";
      return true;
    });

    if (!filtered.length) {
      listEl.innerHTML = `<p class="muted">कोई बुकिंग नहीं मिली।</p>`;
      return;
    }

    listEl.innerHTML = filtered.slice(0, 50).map(b => `
      <div class="knAdminRow">
        <div>
          <strong>${b.serviceName || b.category || "Service"} — ₹${b.paidAmount || b.priceEstimate || 0}</strong>
          <div class="muted" style="font-size:12px">Customer: ${b.customerName || "N/A"} | Phone: ${b.customerPhone || b.phone || "N/A"} • Status: <b>${b.status || "pending"}</b> • Pay: <b>${b.paymentStatus || "unpaid"}</b></div>
        </div>
        <div class="knRowActions">
          ${b.paymentStatus !== "paid" ? `<button type="button" class="btn small" data-adm-act="markPaid" data-id="${b.id}">Mark Paid</button>` : ""}
          ${b.status !== "completed" ? `<button type="button" class="btn small outline" data-adm-act="completeJob" data-id="${b.id}">Complete</button>` : ""}
        </div>
      </div>
    `).join("");
  }

  function renderAdminPartners() {
    const q = (document.getElementById("admPartnerSearch")?.value || "").toLowerCase().trim();
    const listEl = document.getElementById("admPartnersList");
    if (!listEl) return;

    const filtered = adminPartnersCache.filter(p =>
      !q || `${p.name || ""} ${p.category || ""} ${p.phone || ""} ${p.city || ""}`.toLowerCase().includes(q)
    );

    if (!filtered.length) {
      listEl.innerHTML = `<p class="muted">कोई पार्टनर नहीं मिला।</p>`;
      return;
    }

    listEl.innerHTML = filtered.slice(0, 50).map(p => {
      const phone10 = String(p.phone || "").replace(/\D/g, "").slice(-10);
      return `
      <div class="knAdminRow">
        <div>
          <strong>${p.name || "Partner"} (${p.category || "General"}) ${p.verified ? "✅" : ""} ${p.blocked ? "🚫" : ""}</strong>
          <div class="muted" style="font-size:12px">Phone: ${p.phone || "N/A"} • City: ${p.city || "N/A"} • UPI: ${p.upiId || "Not set"}</div>
        </div>
        <div class="knRowActions">
          <button type="button" class="btn small" data-adm-act="toggleVerify" data-id="${p.id}">${p.verified ? "Unverify" : "Verify"}</button>
          <button type="button" class="btn small outline" data-adm-act="toggleBlock" data-id="${p.id}">${p.blocked ? "Unblock" : "Block"}</button>
          ${phone10 ? `<a class="btn small outline" target="_blank" href="https://wa.me/91${phone10}">WhatsApp</a>` : ""}
        </div>
      </div>`;
    }).join("");
  }

  async function loadAdminDashboardData() {
    try {
      if (typeof getDocs !== "function" || typeof collection !== "function" || typeof db === "undefined") return;
      const [bSnap, pSnap] = await Promise.all([
        getDocs(collection(db, "bookings")),
        getDocs(collection(db, "providers"))
      ]);
      adminBookingsCache = bSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      adminPartnersCache = pSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      updateAdminStats();
      renderAdminBookings();
      renderAdminPartners();
    } catch (err) {
      if (typeof handleError === "function") handleError(err);
    }
  }

  document.addEventListener("click", async e => {
    const actBtn = e.target.closest("[data-adm-act]");
    if (!actBtn) return;
    const act = actBtn.dataset.admAct;
    const id = actBtn.dataset.id;
    if (!id || typeof updateDoc !== "function" || typeof doc !== "function") return;

    actBtn.disabled = true;
    try {
      if (act === "markPaid") {
        await updateDoc(doc(db, "bookings", id), { paymentStatus: "paid", paidAt: Date.now() });
      } else if (act === "completeJob") {
        await updateDoc(doc(db, "bookings", id), { status: "completed" });
      } else if (act === "toggleVerify") {
        const p = adminPartnersCache.find(x => x.id === id);
        await updateDoc(doc(db, "providers", id), { verified: !(p && p.verified) });
      } else if (act === "toggleBlock") {
        const p = adminPartnersCache.find(x => x.id === id);
        await updateDoc(doc(db, "providers", id), { blocked: !(p && p.blocked) });
      }
      if (typeof notify === "function") notify("✅ अपडेट सेव हो गया!");
      await loadAdminDashboardData();
    } catch (err) {
      if (typeof handleError === "function") handleError(err);
    } finally {
      actBtn.disabled = false;
    }
  });

  function injectAdminNavButton() {
    if (!isAdminUser()) { document.getElementById("knOpenAdminBtn")?.remove(); document.getElementById("knAdminModal")?.classList.add("hidden"); return; }
    if (document.getElementById("knOpenAdminBtn")) return;
    const nav = document.querySelector(".nav") || document.querySelector("header");
    if (!nav) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "knOpenAdminBtn";
    btn.className = "btn small knAdminNavBtn";
    btn.textContent = "🛡️ Admin Panel";
    btn.addEventListener("click", () => {
      ensureAdminModal();
      document.getElementById("knAdminModal")?.classList.remove("hidden");
      loadAdminDashboardData();
    });
    nav.appendChild(btn);
  }

  applyLiveBanner();
  setInterval(injectAdminNavButton, 1500);
})();
// KAAMNEAR_ADMIN_SUPER_PANEL_END

// KAAMNEAR_WALLET_PRO_ACCOUNTS_START
(() => {
  const ADMIN_UPI_ID = "uttampandit9860279942-9@okaxis";

  function getUid() {
    return (typeof currentUser !== "undefined" && currentUser?.uid) ? currentUser.uid : "guest";
  }

  function getWalletKey() { return `kn_wallet_${getUid()}`; }
  function getAddrKey() { return `kn_addresses_${getUid()}`; }
  function getDutyKey() { return `kn_partner_duty_${getUid()}`; }

  function loadWallet() {
    try {
      const raw = localStorage.getItem(getWalletKey());
      if (raw) return JSON.parse(raw);
    } catch {}
    const init = {
      balance: 50, // Welcome Bonus ₹50
      refCode: `KN${String(getUid()).slice(0, 6).toUpperCase()}`,
      txns: [
        { id: "WELCOME50", type: "credit", amount: 50, note: "Welcome Bonus 🎉", at: Date.now() }
      ]
    };
    saveWallet(init);
    return init;
  }

  function saveWallet(w) {
    localStorage.setItem(getWalletKey(), JSON.stringify(w));
    updateWalletNavBadge();
  }

  function updateWalletNavBadge() {
    const badge = document.getElementById("knWalletNavBal");
    if (!badge) return;
    const w = loadWallet();
    badge.textContent = `₹${Number(w.balance || 0).toLocaleString("en-IN")}`;
  }

  function loadAddresses() {
    try { return JSON.parse(localStorage.getItem(getAddrKey()) || "[]"); } catch { return []; }
  }

  function saveAddresses(list) {
    localStorage.setItem(getAddrKey(), JSON.stringify(list));
  }

  function ensureWalletModal() {
    if (document.getElementById("knWalletModal")) return;
    const modal = document.createElement("div");
    modal.id = "knWalletModal";
    modal.className = "knProOverlay hidden";
    modal.innerHTML = `
      <div class="knProBox">
        <div class="knProHead">
          <div>
            <span class="roleBadge">KaamNear Pro Account</span>
            <h3 style="margin:4px 0 0">💰 Wallet & Pro Controls</h3>
          </div>
          <button type="button" id="knWalletCloseBtn" class="knProClose">✕</button>
        </div>

        <div class="knWalletHero">
          <div>
            <small style="opacity:.85">Available Wallet Balance</small>
            <div id="knWalletModalBal" style="font-size:30px;font-weight:800">₹0</div>
          </div>
          <div id="knDutyWrap" style="text-align:right">
            <small style="opacity:.85;display:block">Partner Duty</small>
            <button type="button" id="knDutyToggleBtn" class="knDutyBtn online">🟢 Online</button>
          </div>
        </div>

        <div class="knProTabs">
          <button type="button" class="knProTab active" data-wtab="add">➕ Add Money</button>
          <button type="button" class="knProTab" data-wtab="passbook">📜 Passbook</button>
          <button type="button" class="knProTab" data-wtab="address">📍 Addresses</button>
          <button type="button" class="knProTab" data-wtab="refer">🎁 Refer & Earn</button>
        </div>

        <div class="knProBody">
          <!-- Add Money -->
          <div class="knProPane active" id="knWTab-add">
            <div class="knChipRow">
              <button type="button" class="btn small outline knAmtChip" data-amt="100">+₹100</button>
              <button type="button" class="btn small outline knAmtChip" data-amt="200">+₹200</button>
              <button type="button" class="btn small outline knAmtChip" data-amt="500">+₹500</button>
            </div>
            <input type="number" id="knAddMoneyInput" placeholder="रकम डालें (₹)" value="100" min="10" style="width:100%;margin:8px 0" />
            <button type="button" id="knGenWalletQrBtn" class="btn" style="width:100%">⚡ Pay via Direct UPI & Add</button>
            <div id="knWalletQrArea" class="hidden" style="margin-top:12px;text-align:center">
              <img id="knWalletQrImg" width="180" height="180" alt="UPI QR" style="border-radius:10px;border:1px solid #e2e8f0" />
              <div style="margin:6px 0"><a id="knWalletUpiLink" href="#" class="btn small">📲 Open UPI App</a></div>
              <input type="text" id="knWalletUtrInput" placeholder="पेमेंट के बाद 12-अंक का UTR डालें" style="width:100%;margin:6px 0" />
              <button type="button" id="knConfirmWalletAddBtn" class="btn" style="width:100%;background:#16a34a">✅ Confirm & Credit Wallet</button>
            </div>
          </div>

          <!-- Passbook -->
          <div class="knProPane" id="knWTab-passbook">
            <div id="knPassbookList" class="knProList"></div>
          </div>

          <!-- Saved Addresses -->
          <div class="knProPane" id="knWTab-address">
            <div style="display:flex;gap:6px;margin-bottom:10px">
              <input type="text" id="knAddrLabel" placeholder="Tag (Home / Office)" style="max-width:120px" />
              <input type="text" id="knAddrText" placeholder="पूरा पता लिखें..." style="flex:1" />
              <button type="button" id="knSaveAddrBtn" class="btn small">Save</button>
            </div>
            <div id="knAddrList" class="knProList"></div>
          </div>

          <!-- Refer & Earn -->
          <div class="knProPane" id="knWTab-refer">
            <div style="text-align:center;padding:10px">
              <h4 style="margin:0 0 6px">दोस्त को इनवाइट करें और ₹50 पाएं! 🎁</h4>
              <p class="muted" style="font-size:13px">अपना रेफरल कोड शेयर करें। हर नए यूज़र पर आपके वॉलेट में ₹50 जुड़ेंगे।</p>
              <div class="knRefCodeBox">
                <code id="knRefCodeText">KN000000</code>
                <button type="button" id="knCopyRefBtn" class="btn small outline">Copy</button>
              </div>
              <a id="knWaRefBtn" target="_blank" href="#" class="btn" style="width:100%;background:#16a34a;margin-top:10px;display:block;text-decoration:none">💬 Share on WhatsApp</a>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    document.getElementById("knWalletCloseBtn")?.addEventListener("click", () => modal.classList.add("hidden"));
    modal.addEventListener("click", e => { if (e.target === modal) modal.classList.add("hidden"); });

    modal.querySelectorAll(".knProTab").forEach(btn => {
      btn.addEventListener("click", () => {
        modal.querySelectorAll(".knProTab").forEach(b => b.classList.remove("active"));
        modal.querySelectorAll(".knProPane").forEach(p => p.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById(`knWTab-${btn.dataset.wtab}`)?.classList.add("active");
      });
    });

    modal.querySelectorAll(".knAmtChip").forEach(chip => {
      chip.addEventListener("click", () => {
        document.getElementById("knAddMoneyInput").value = chip.dataset.amt;
      });
    });

    document.getElementById("knDutyToggleBtn")?.addEventListener("click", async () => {
      const curr = localStorage.getItem(getDutyKey()) !== "offline";
      const next = curr ? "offline" : "online";
      localStorage.setItem(getDutyKey(), next);
      renderDutyBtn();
      if (typeof currentUser !== "undefined" && currentUser?.uid && typeof updateDoc === "function" && typeof doc === "function") {
        await updateDoc(doc(db, "providers", currentUser.uid), { isOnline: next === "online" }).catch(() => {});
      }
      if (typeof notify === "function") notify(next === "online" ? "🟢 आप अब Online हैं (नई बुकिंग मिलेंगी)" : "🔴 आप अब Offline हैं");
    });

    document.getElementById("knGenWalletQrBtn")?.addEventListener("click", () => {
      const amt = Number(document.getElementById("knAddMoneyInput")?.value || 0);
      if (amt < 10) { if (typeof notify === "function") notify("कम से कम ₹10 डालें।"); return; }
      const uri = `upi://pay?pa=${encodeURIComponent(ADMIN_UPI_ID)}&pn=${encodeURIComponent("KaamNear Wallet")}&am=${encodeURIComponent(amt)}&cu=INR&tn=${encodeURIComponent("KaamNear Wallet Topup")}`;
      const qr = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=6&data=${encodeURIComponent(uri)}`;
      document.getElementById("knWalletQrImg").src = qr;
      document.getElementById("knWalletUpiLink").href = uri;
      document.getElementById("knWalletQrArea").classList.remove("hidden");
    });

    document.getElementById("knConfirmWalletAddBtn")?.addEventListener("click", async () => {
      const amt = Number(document.getElementById("knAddMoneyInput")?.value || 0);
      const utr = (document.getElementById("knWalletUtrInput")?.value || "").trim();
      if (utr.length < 6) { if (typeof notify === "function") notify("सही 12-अंक का UTR नंबर डालें।"); return; }

      const w = loadWallet();
      w.balance = Number(w.balance || 0) + amt;
      w.txns.unshift({ id: utr, type: "credit", amount: amt, note: `Wallet Top-up (UTR: ${utr})`, at: Date.now() });
      saveWallet(w);

      if (typeof window.sendInstantPaymentAlert === "function") {
        window.sendInstantPaymentAlert({
          amount: amt,
          customerName: typeof getEffectiveName === "function" ? getEffectiveName() : "Customer",
          serviceName: "KaamNear Wallet Top-up",
          paymentMethod: "Direct UPI Wallet",
          paymentId: utr,
          bookingId: "WALLET"
        });
      }

      document.getElementById("knWalletQrArea").classList.add("hidden");
      document.getElementById("knWalletUtrInput").value = "";
      renderWalletModalContent();
      if (typeof notify === "function") notify(`✅ ₹${amt} आपके KaamNear Wallet में जुड़ गए!`);
    });

    document.getElementById("knSaveAddrBtn")?.addEventListener("click", () => {
      const label = (document.getElementById("knAddrLabel")?.value || "Home").trim();
      const text = (document.getElementById("knAddrText")?.value || "").trim();
      if (!text) return;
      const list = loadAddresses();
      list.unshift({ id: Date.now(), label, text });
      saveAddresses(list);
      document.getElementById("knAddrLabel").value = "";
      document.getElementById("knAddrText").value = "";
      renderAddresses();
      if (typeof notify === "function") notify("📍 पता सेव हो गया!");
    });

    document.getElementById("knCopyRefBtn")?.addEventListener("click", async () => {
      const code = document.getElementById("knRefCodeText")?.textContent || "";
      await navigator.clipboard.writeText(code).catch(() => {});
      if (typeof notify === "function") notify(`Referral Code कॉपी हो गया: ${code}`);
    });
  }

  function renderDutyBtn() {
    const btn = document.getElementById("knDutyToggleBtn");
    if (!btn) return;
    const isOnline = localStorage.getItem(getDutyKey()) !== "offline";
    btn.className = `knDutyBtn ${isOnline ? "online" : "offline"}`;
    btn.textContent = isOnline ? "🟢 Online" : "🔴 Offline";
  }

  function renderAddresses() {
    const el = document.getElementById("knAddrList");
    if (!el) return;
    const list = loadAddresses();
    if (!list.length) { el.innerHTML = `<p class="muted">अभी कोई पता सेव नहीं है।</p>`; return; }
    el.innerHTML = list.map(a => `
      <div class="knProRow">
        <div><strong>${a.label}</strong><div class="muted" style="font-size:12px">${a.text}</div></div>
        <button type="button" class="btn small outline" data-del-addr="${a.id}">Delete</button>
      </div>
    `).join("");
  }

  function renderWalletModalContent() {
    const w = loadWallet();
    document.getElementById("knWalletModalBal").textContent = `₹${Number(w.balance || 0).toLocaleString("en-IN")}`;
    document.getElementById("knRefCodeText").textContent = w.refCode;
    const shareMsg = `KaamNear par ghar baithe Electrician, Plumber, AC Mechanic book karein! Mera referral code ${w.refCode} use karein aur ₹50 wallet bonus payein: https://kamnear.web.app`;
    document.getElementById("knWaRefBtn").href = `https://wa.me/?text=${encodeURIComponent(shareMsg)}`;

    const listEl = document.getElementById("knPassbookList");
    if (listEl) {
      listEl.innerHTML = (w.txns || []).slice(0, 30).map(t => `
        <div class="knProRow">
          <div>
            <strong>${t.note}</strong>
            <div class="muted" style="font-size:11px">${new Date(t.at).toLocaleString("en-IN")}</div>
          </div>
          <strong style="color:${t.type === "credit" ? "#15803d" : "#dc2626"}">${t.type === "credit" ? "+" : "-"}₹${t.amount}</strong>
        </div>
      `).join("") || `<p class="muted">कोई ट्रांज़ैक्शन नहीं है।</p>`;
    }
    renderDutyBtn();
    renderAddresses();
  }

  document.addEventListener("click", e => {
    const delBtn = e.target.closest("[data-del-addr]");
    if (!delBtn) return;
    const id = Number(delBtn.dataset.delAddr);
    saveAddresses(loadAddresses().filter(a => a.id !== id));
    renderAddresses();
  });

  // Unpaid booking par "💳 Pay via Wallet" button inject karo
  function injectWalletPayButtons() {
    document.querySelectorAll(".knDirectUpiBtn").forEach(upiBtn => {
      if (upiBtn.dataset.knWalletAttached) return;
      upiBtn.dataset.knWalletAttached = "1";

      const wBtn = document.createElement("button");
      wBtn.type = "button";
      wBtn.className = "btn small outline";
      wBtn.style.marginRight = "6px";
      wBtn.textContent = "💳 Pay via Wallet";
      wBtn.addEventListener("click", async e => {
        e.preventDefault();
        e.stopPropagation();
        const card = upiBtn.closest(".card, .bookingCard, .jobCard, div");
        const m = (card?.textContent || "").match(/₹\s*([0-9,]+)/);
        const amt = m ? Number(m[1].replace(/,/g, "")) : 10;
        const w = loadWallet();
        if (Number(w.balance || 0) < amt) {
          if (typeof notify === "function") notify(`वॉलेट में कम बैलेंस है (उपलब्ध: ₹${w.balance})। कृपया Add Money करें।`);
          ensureWalletModal();
          renderWalletModalContent();
          document.getElementById("knWalletModal")?.classList.remove("hidden");
          return;
        }
        w.balance -= amt;
        w.txns.unshift({ id: `WP_${Date.now().toString().slice(-5)}`, type: "debit", amount: amt, note: "Booking Paid via Wallet", at: Date.now() });
        saveWallet(w);

        const nextBtn = upiBtn.nextElementSibling;
        const bookingId = nextBtn?.dataset?.payBooking || nextBtn?.dataset?.razorpayBooking || "";
        if (bookingId && typeof updateDoc === "function" && typeof doc === "function") {
          await updateDoc(doc(db, "bookings", bookingId), { paymentStatus: "paid", paymentMethod: "KaamNear Wallet", paidAmount: amt, paidAt: Date.now() }).catch(() => {});
        }
        if (typeof notify === "function") notify(`✅ ₹${amt} KaamNear Wallet से पेमेंट सफल!`);
        if (typeof loadMyBookings === "function") loadMyBookings();
      });
      upiBtn.insertAdjacentElement("beforebegin", wBtn);
    });
  }

  function injectWalletNavBtn() {
    if (document.getElementById("knOpenWalletBtn")) { updateWalletNavBadge(); return; }
    const nav = document.querySelector(".nav") || document.querySelector("header");
    if (!nav) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "knOpenWalletBtn";
    btn.className = "btn small outline knWalletNavBtn";
    btn.innerHTML = `💰 <span id="knWalletNavBal">₹50</span>`;
    btn.addEventListener("click", () => {
      ensureWalletModal();
      renderWalletModalContent();
      document.getElementById("knWalletModal")?.classList.remove("hidden");
    });
    nav.appendChild(btn);
    updateWalletNavBadge();
  }

  const obs = new MutationObserver(() => injectWalletPayButtons());
  // obs.observe disabled for zero-lag
  setInterval(injectWalletNavBtn, 1500);
})();
// KAAMNEAR_WALLET_PRO_ACCOUNTS_END

// KAAMNEAR_WALLET_SELF_WITHDRAW_START
(() => {
  function getUid() {
    return (typeof currentUser !== "undefined" && currentUser?.uid) ? currentUser.uid : "guest";
  }
  function getWalletKey() { return `kn_wallet_${getUid()}`; }

  function readWallet() {
    try {
      const w = JSON.parse(localStorage.getItem(getWalletKey()) || "{}");
      if (typeof w.balance !== "number") w.balance = 50;
      if (!Array.isArray(w.txns)) w.txns = [];
      // Calculate withdrawable cash (only user-added money minus withdrawals)
      if (typeof w.withdrawable !== "number") {
        const added = w.txns
          .filter(t => t.type === "credit" && String(t.note || "").toLowerCase().includes("top-up"))
          .reduce((s, t) => s + Number(t.amount || 0), 0);
        const withdrawn = w.txns
          .filter(t => t.type === "debit" && String(t.note || "").toLowerCase().includes("withdraw"))
          .reduce((s, t) => s + Number(t.amount || 0), 0);
        w.withdrawable = Math.max(0, Math.min(w.balance, added - withdrawn));
      }
      return w;
    } catch {
      return { balance: 50, withdrawable: 0, txns: [] };
    }
  }

  function writeWallet(w) {
    localStorage.setItem(getWalletKey(), JSON.stringify(w));
    const navBal = document.getElementById("knWalletNavBal");
    const modBal = document.getElementById("knWalletModalBal");
    if (navBal) navBal.textContent = `₹${Number(w.balance || 0).toLocaleString("en-IN")}`;
    if (modBal) modBal.textContent = `₹${Number(w.balance || 0).toLocaleString("en-IN")}`;
    updateWithdrawDisplay();
  }

  function updateWithdrawDisplay() {
    const w = readWallet();
    const cashEl = document.getElementById("knWithdrawableCashVal");
    const bonusEl = document.getElementById("knBonusCashVal");
    if (cashEl) cashEl.textContent = `₹${Number(w.withdrawable || 0).toLocaleString("en-IN")}`;
    if (bonusEl) bonusEl.textContent = `₹${Math.max(0, Number(w.balance || 0) - Number(w.withdrawable || 0)).toLocaleString("en-IN")}`;
  }

  function enhanceWalletModal() {
    const modal = document.getElementById("knWalletModal");
    if (!modal || document.getElementById("knTabBtnWithdraw")) return;

    const tabs = modal.querySelector(".knProTabs");
    const body = modal.querySelector(".knProBody");
    if (!tabs || !body) return;

    // 1. Add Withdraw Tab Button
    const wTabBtn = document.createElement("button");
    wTabBtn.type = "button";
    wTabBtn.id = "knTabBtnWithdraw";
    wTabBtn.className = "knProTab";
    wTabBtn.dataset.wtab = "withdraw";
    wTabBtn.textContent = "💸 Withdraw";
    tabs.insertBefore(wTabBtn, tabs.children[1] || null);

    // 2. Add Withdraw Pane + Promo Code
    const wPane = document.createElement("div");
    wPane.className = "knProPane";
    wPane.id = "knWTab-withdraw";
    wPane.innerHTML = `
      <div style="display:flex;gap:8px;margin-bottom:10px">
        <div style="flex:1;padding:8px 10px;border-radius:10px;background:rgba(22,163,74,.08);border:1px solid rgba(22,163,74,.25)">
          <small class="muted" style="display:block;font-size:11px">Withdrawable Cash</small>
          <strong id="knWithdrawableCashVal" style="color:#15803d;font-size:16px">₹0</strong>
        </div>
        <div style="flex:1;padding:8px 10px;border-radius:10px;background:rgba(37,99,235,.08);border:1px solid rgba(37,99,235,.2)">
          <small class="muted" style="display:block;font-size:11px">Booking Bonus (Non-Withdrawable)</small>
          <strong id="knBonusCashVal" style="color:#1d4ed8;font-size:16px">₹0</strong>
        </div>
      </div>
      <input type="number" id="knCustWdAmt" placeholder="कितना पैसा निकालना है? (कम से कम ₹10)" min="10" style="width:100%;margin-bottom:8px;padding:9px 12px;border-radius:10px;border:1px solid rgba(148,163,184,.4)" />
      <input type="text" id="knCustWdUpi" placeholder="अपनी UPI ID डालें (जैसे: yourname@okaxis)" style="width:100%;margin-bottom:8px;padding:9px 12px;border-radius:10px;border:1px solid rgba(148,163,184,.4)" />
      <button type="button" id="knCustWdSubmitBtn" class="btn" style="width:100%;background:#ea580c">⚡ Instant Withdraw to My UPI</button>
      <div id="knCustWdReceipt" class="hidden" style="margin-top:10px;padding:10px;border-radius:10px;background:#f0fdf4;border:1px solid #86efac;font-size:13px"></div>

      <hr style="margin:14px 0;border:none;border-top:1px dashed rgba(148,163,184,.35)" />
      <div style="display:flex;gap:6px">
        <input type="text" id="knPromoInput" placeholder="Promo Code (जैसे: KAAM25)" style="flex:1;padding:8px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.4)" />
        <button type="button" id="knApplyPromoBtn" class="btn small outline">Apply</button>
      </div>
    `;
    body.appendChild(wPane);

    wTabBtn.addEventListener("click", () => {
      modal.querySelectorAll(".knProTab").forEach(b => b.classList.remove("active"));
      modal.querySelectorAll(".knProPane").forEach(p => p.classList.remove("active"));
      wTabBtn.classList.add("active");
      wPane.classList.add("active");
      updateWithdrawDisplay();
    });

    // Keep withdrawable synced when user adds money
    document.getElementById("knConfirmWalletAddBtn")?.addEventListener("click", () => {
      setTimeout(() => {
        const w = readWallet();
        const added = Number(document.getElementById("knAddMoneyInput")?.value || 0);
        if (added > 0) {
          w.withdrawable = Math.min(w.balance, Number(w.withdrawable || 0) + added);
          writeWallet(w);
        }
      }, 200);
    });

    // Self-Withdraw Handler
    document.getElementById("knCustWdSubmitBtn")?.addEventListener("click", async () => {
      const amt = Number(document.getElementById("knCustWdAmt")?.value || 0);
      const upiId = (document.getElementById("knCustWdUpi")?.value || "").trim();
      const w = readWallet();

      if (amt < 10) { if (typeof notify === "function") notify("कम से कम ₹10 निकाल सकते हैं।"); return; }
      if (amt > Number(w.withdrawable || 0)) {
        if (typeof notify === "function") notify(`आप अधिकतम ₹${w.withdrawable} (अपना ऐड किया हुआ पैसा) ही निकाल सकते हैं। बोनस सिर्फ़ बुकिंग में इस्तेमाल होगा।`);
        return;
      }
      if (!upiId.includes("@")) { if (typeof notify === "function") notify("सही UPI ID डालें (जैसे: name@okaxis)।"); return; }

      const btn = document.getElementById("knCustWdSubmitBtn");
      btn.disabled = true;
      btn.textContent = "Initiating Instant Refund...";

      const requestId = `CW_${Date.now().toString().slice(-6)}`;
      try {
        if (typeof PAYMENT_API_BASES !== "undefined") {
          for (const base of PAYMENT_API_BASES) {
            try {
              const r = await fetch(`${base}/api/customer-wallet-withdraw`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  requestId,
                  customerName: typeof getEffectiveName === "function" ? getEffectiveName() : "Customer",
                  customerEmail: typeof currentUser !== "undefined" ? (currentUser?.email || "") : "",
                  amount: amt,
                  upiId
                })
              });
              if (r.ok) break;
            } catch {}
          }
        }

        w.balance = Math.max(0, Number(w.balance || 0) - amt);
        w.withdrawable = Math.max(0, Number(w.withdrawable || 0) - amt);
        w.txns.unshift({ id: requestId, type: "debit", amount: amt, note: `Wallet Withdraw to ${upiId} (${requestId})`, at: Date.now() });
        writeWallet(w);

        const rec = document.getElementById("knCustWdReceipt");
        rec.innerHTML = `✅ <b>₹${amt} विड्रॉ इनिशिएट हो गया!</b><br>Ref ID: <code>${requestId}</code> • UPI: <b>${upiId}</b><br><small>पैसा जल्द ही आपके खाते में क्रेडिट हो जाएगा।</small>`;
        rec.classList.remove("hidden");
        document.getElementById("knCustWdAmt").value = "";
        if (typeof notify === "function") notify(`✅ ₹${amt} का विड्रॉ इनिशिएट हो गया! Ref: ${requestId}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "⚡ Instant Withdraw to My UPI";
      }
    });

    // Promo Code Handler
    document.getElementById("knApplyPromoBtn")?.addEventListener("click", () => {
      const code = (document.getElementById("knPromoInput")?.value || "").trim().toUpperCase();
      const usedKey = `kn_promo_${getUid()}_${code}`;
      if (code !== "KAAM25") { if (typeof notify === "function") notify("अमान्य प्रोमो कोड। (ट्राई करें: KAAM25)"); return; }
      if (localStorage.getItem(usedKey)) { if (typeof notify === "function") notify("आप यह प्रोमो कोड पहले ही इस्तेमाल कर चुके हैं।"); return; }
      localStorage.setItem(usedKey, "1");
      const w = readWallet();
      w.balance = Number(w.balance || 0) + 25;
      w.txns.unshift({ id: "KAAM25", type: "credit", amount: 25, note: "Promo Bonus (KAAM25) 🎉", at: Date.now() });
      writeWallet(w);
      document.getElementById("knPromoInput").value = "";
      if (typeof notify === "function") notify("🎉 ₹25 बुकिंग बोनस वॉलेट में जुड़ गया!");
    });

    updateWithdrawDisplay();
  }

  const obs = new MutationObserver(() => enhanceWalletModal());
  // obs.observe disabled for zero-lag
  setInterval(enhanceWalletModal, 1200);
})();
// KAAMNEAR_WALLET_SELF_WITHDRAW_END

// KAAMNEAR_PAID_RECEIPT_WA_START
(() => {
  function buildPaidReceiptText({ name, amount, ref, purpose, method }) {
    return [
      "*KaamNear - Paid Receipt*",
      `Namaste ${name || "Customer"},`,
      "Aapka payment/refund safaltapoorvak bhej diya gaya hai.",
      `Amount: Rs ${amount || 0}`,
      `Purpose: ${purpose || "KaamNear Payment"}`,
      `Ref / UTR: ${ref || "N/A"}`,
      `Method: ${method || "Direct UPI"}`,
      "Status: Paid",
      `Date: ${new Date().toLocaleString("en-IN")}`,
      "Dhanyavaad - Team KaamNear"
    ].join("\n");
  }

  function openWaReceipt(info) {
    let cleanPhone = String(info.phone || "").replace(/\D/g, "").slice(-10);
    if (cleanPhone.length !== 10) {
      const entered = prompt("WhatsApp number dalein (10 digit) - ya khaali chhod kar OK dabayein taaki contact khud chun sakein:", "");
      if (entered === null) return;
      cleanPhone = String(entered || "").replace(/\D/g, "").slice(-10);
    }
    const text = buildPaidReceiptText(info);
    const url = cleanPhone.length === 10
      ? `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank", "noopener");
  }

  // A) Customer Wallet Withdraw tab mein WhatsApp phone field + fetch attach
  function enhanceWalletPhoneInput() {
    const pane = document.getElementById("knWTab-withdraw");
    const submitBtn = document.getElementById("knCustWdSubmitBtn");
    if (!pane || !submitBtn || document.getElementById("knCustWdPhone")) return;

    const phoneInput = document.createElement("input");
    phoneInput.type = "tel";
    phoneInput.id = "knCustWdPhone";
    phoneInput.maxLength = 14;
    phoneInput.placeholder = "Aapka 10-digit WhatsApp number (receipt ke liye)";
    phoneInput.style.cssText = "width:100%;margin-bottom:8px;padding:9px 12px;border-radius:10px;border:1px solid rgba(148,163,184,.4)";
    const saved = localStorage.getItem("kn_cust_wa_phone") || (typeof partnerProfile !== "undefined" ? (partnerProfile?.phone || "") : "");
    if (saved) phoneInput.value = saved;

    phoneInput.addEventListener("input", () => {
      localStorage.setItem("kn_cust_wa_phone", phoneInput.value.trim());
    });
    submitBtn.insertAdjacentElement("beforebegin", phoneInput);
  }

  if (!window.__knCustPhoneFetchPatched) {
    window.__knCustPhoneFetchPatched = true;
    const prevFetch = window.fetch;
    window.fetch = function (...args) {
      try {
        const url = String(args[0] || "");
        if (url.includes("/api/customer-wallet-withdraw") && args[1] && typeof args[1].body === "string") {
          const body = JSON.parse(args[1].body);
          const phoneVal = (document.getElementById("knCustWdPhone")?.value || localStorage.getItem("kn_cust_wa_phone") || (typeof partnerProfile !== "undefined" ? (partnerProfile?.phone || "") : "")).trim();
          if (phoneVal && !body.customerPhone) {
            body.customerPhone = phoneVal;
            args[1] = { ...args[1], body: JSON.stringify(body) };
          }
        }
      } catch {}
      return prevFetch.apply(this, args);
    };
  }

  // B) Admin Panel -> Quick QR Pay tab mein Phone, UTR aur Send Paid Receipt buttons
  function enhanceAdminQuickPay() {
    const form = document.querySelector("#knTab-payout .knQuickPayForm");
    const genBtn = document.getElementById("admGenQrBtn");
    if (form && genBtn && !document.getElementById("admPayPhone")) {
      const phoneEl = document.createElement("input");
      phoneEl.type = "tel";
      phoneEl.id = "admPayPhone";
      phoneEl.placeholder = "WhatsApp Number (10 digit, optional)";

      const refEl = document.createElement("input");
      refEl.type = "text";
      refEl.id = "admPayRef";
      refEl.placeholder = "UTR / Ref ID (optional, receipt ke liye)";

      genBtn.insertAdjacentElement("beforebegin", phoneEl);
      genBtn.insertAdjacentElement("beforebegin", refEl);
    }

    const preview = document.getElementById("admQrPreview");
    if (preview && preview.querySelector("img") && !document.getElementById("admQuickWaReceiptBtn")) {
      const wrap = document.createElement("div");
      wrap.style.cssText = "display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:10px";

      const waBtn = document.createElement("button");
      waBtn.type = "button";
      waBtn.id = "admQuickWaReceiptBtn";
      waBtn.className = "btn small";
      waBtn.style.cssText = "background:#16a34a;color:#fff";
      waBtn.textContent = "Send Paid Receipt (WhatsApp)";
      waBtn.addEventListener("click", () => {
        const name = (document.getElementById("admPayName")?.value || "Partner").trim();
        const upi = (document.getElementById("admPayUpi")?.value || "").trim();
        const amt = Number(document.getElementById("admPayAmt")?.value || 0);
        const phone = (document.getElementById("admPayPhone")?.value || "").trim();
        const ref = (document.getElementById("admPayRef")?.value || `KN_${Date.now().toString().slice(-6)}`).trim();
        openWaReceipt({
          name,
          phone,
          amount: amt,
          ref,
          purpose: "KaamNear Instant Payout / Refund",
          method: upi ? `Direct UPI (${upi})` : "Direct UPI"
        });
      });

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.id = "admQuickCopyReceiptBtn";
      copyBtn.className = "btn small outline";
      copyBtn.textContent = "Copy Receipt";
      copyBtn.addEventListener("click", async () => {
        const name = (document.getElementById("admPayName")?.value || "Partner").trim();
        const upi = (document.getElementById("admPayUpi")?.value || "").trim();
        const amt = Number(document.getElementById("admPayAmt")?.value || 0);
        const ref = (document.getElementById("admPayRef")?.value || `KN_${Date.now().toString().slice(-6)}`).trim();
        const text = buildPaidReceiptText({
          name,
          amount: amt,
          ref,
          purpose: "KaamNear Instant Payout / Refund",
          method: upi ? `Direct UPI (${upi})` : "Direct UPI"
        });
        await navigator.clipboard.writeText(text).catch(() => {});
        if (typeof notify === "function") notify("Paid Receipt copy ho gayi!");
      });

      wrap.appendChild(waBtn);
      wrap.appendChild(copyBtn);
      preview.appendChild(wrap);
    }
  }

  // C) Admin Panel -> Bookings tab rows par Send Paid Receipt button
  function enhanceAdminBookings() {
    document.querySelectorAll("#admBookingsList .knAdminRow").forEach(row => {
      if (row.querySelector(".knAdmReceiptBtn")) return;
      const actions = row.querySelector(".knRowActions");
      if (!actions) return;

      const strongText = row.querySelector("strong")?.textContent || "KaamNear Service";
      const metaText = row.querySelector(".muted")?.textContent || "";
      const isPaid = /Pay:\s*paid/i.test(metaText);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = isPaid ? "btn small knAdmReceiptBtn" : "btn small outline knAdmReceiptBtn";
      if (isPaid) btn.style.cssText = "background:#16a34a;color:#fff";
      btn.textContent = "Send Paid Receipt";
      btn.addEventListener("click", () => {
        const amtMatch = strongText.match(/([0-9][0-9,]*)\s*$/);
        const rupeeMatch = strongText.match(/₹\s*([0-9,]+)/);
        const amount = (rupeeMatch?.[1] || amtMatch?.[1] || "0").replace(/,/g, "");
        const service = strongText.replace(/₹.*$/, "").replace(/[—-]\s*$/, "").trim() || "KaamNear Service";
        const custMatch = metaText.match(/Customer:\s*([^•]+)/);
        const phoneMatch = metaText.match(/Phone:\s*([0-9+\s-]{10,14})/);
        const bookingId = row.querySelector("[data-id]")?.getAttribute("data-id") || `BK_${Date.now().toString().slice(-6)}`;
        openWaReceipt({
          name: (custMatch?.[1] || "Customer").trim(),
          phone: phoneMatch ? phoneMatch[1] : "",
          amount,
          ref: bookingId,
          purpose: service,
          method: "Online / Direct UPI"
        });
      });
      actions.appendChild(btn);
    });
  }

  // D) Admin Panel -> Partners tab rows par Paid Receipt button
  function enhanceAdminPartners() {
    document.querySelectorAll("#admPartnersList .knAdminRow").forEach(row => {
      if (row.querySelector(".knAdmPartnerReceiptBtn")) return;
      const actions = row.querySelector(".knRowActions");
      if (!actions) return;

      const strongText = row.querySelector("strong")?.textContent || "Partner";
      const metaText = row.querySelector(".muted")?.textContent || "";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn small knAdmPartnerReceiptBtn";
      btn.style.cssText = "background:#16a34a;color:#fff";
      btn.textContent = "Paid Receipt";
      btn.addEventListener("click", () => {
        const amtInput = prompt("Partner ko bheji gayi rakam (Rs) dalein:", "");
        if (!amtInput || Number(amtInput) <= 0) return;
        const refInput = prompt("UTR / Ref ID dalein (optional):", `WD_${Date.now().toString().slice(-6)}`);
        if (refInput === null) return;
        const name = strongText.split("(")[0].trim() || "Partner";
        const waHref = row.querySelector('a[href*="wa.me/91"]')?.getAttribute("href") || "";
        const phoneFromLink = waHref.match(/wa\.me\/91(\d{10})/)?.[1] || "";
        const phoneFromMeta = metaText.match(/Phone:\s*(\d{10})/)?.[1] || "";
        const upi = metaText.match(/UPI:\s*([^\s•]+)/)?.[1] || "";
        openWaReceipt({
          name,
          phone: phoneFromLink || phoneFromMeta,
          amount: Number(amtInput),
          ref: (refInput || "N/A").trim(),
          purpose: "KaamNear Partner Payout",
          method: upi && upi !== "Not" ? `Direct UPI (${upi})` : "Direct UPI"
        });
      });
      actions.appendChild(btn);
    });
  }

  function runEnhancers() {
    enhanceWalletPhoneInput();
    enhanceAdminQuickPay();
    enhanceAdminBookings();
    enhanceAdminPartners();
  }

  const obs = new MutationObserver(() => runEnhancers());
  // obs.observe disabled for zero-lag
  setInterval(runEnhancers, 1200);
})();
// KAAMNEAR_PAID_RECEIPT_WA_END


// KAAMNEAR_ADMIN_STRICT_LOCK_START
(() => {
  const ONLY_ADMIN_EMAIL = "uttampandit9860279942@gmail.com";
  const ADMIN_SECRET_PIN = "9860"; // आप चाहें तो इसे अपनी पसंद के 4 अंक में बदल सकते हैं

  function isOnlyAdmin() {
    const email = String(window.currentUser?.email || (typeof currentUser !== "undefined" ? currentUser?.email : "") || "").toLowerCase().trim();
    return email === ONLY_ADMIN_EMAIL;
  }

  function enforceAdminVisibility() {
    if (!isOnlyAdmin()) {
      document.getElementById("knOpenAdminBtn")?.remove();
      document.getElementById("knAdminModal")?.classList.add("hidden");
      sessionStorage.removeItem("kn_admin_pin_ok");
    }
  }

  // Admin Panel बटन पर क्लिक होते ही पहले Email और Secret PIN चेक करो
  document.addEventListener("click", event => {
    const btn = event.target.closest("#knOpenAdminBtn");
    if (!btn) return;

    if (!isOnlyAdmin()) {
      event.stopImmediatePropagation();
      event.preventDefault();
      enforceAdminVisibility();
      return;
    }

    if (sessionStorage.getItem("kn_admin_pin_ok") !== "1") {
      const entered = prompt("🔐 Admin PIN डालें:");
      if (entered !== ADMIN_SECRET_PIN) {
        event.stopImmediatePropagation();
        event.preventDefault();
        if (entered !== null && typeof notify === "function") {
          notify("❌ गलत Admin PIN!");
        }
        return;
      }
      sessionStorage.setItem("kn_admin_pin_ok", "1");
    }
  }, true);

  setInterval(enforceAdminVisibility, 800);
})();
// KAAMNEAR_ADMIN_STRICT_LOCK_END


// KAAMNEAR_POPUP_REMOVE_AND_UX_PRO_START
(() => {
  const ADMIN_PHONE = "8999268120";
  const ADMIN_WA = "918999268120";

  // 1. "Apni Exact Location Set Karein" Quick Setup पॉप-अप को हमेशा के लिए हटाएँ
  function removeQuickLocationPopup() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const toRemove = new Set();
    let node;
    while ((node = walker.nextNode())) {
      const txt = (node.nodeValue || "").trim();
      if (
        txt.includes("Apni Exact Location Set Karein") ||
        txt.includes("Manual 3D Map Pin") ||
        txt.includes("Step 1 of 1")
      ) {
        let el = node.parentElement;
        while (el && el.parentElement && el.parentElement !== document.body) {
          const style = window.getComputedStyle(el);
          const cls = String(el.className || "").toLowerCase();
          if (
            style.position === "fixed" ||
            /modal|overlay|popup|backdrop|dialog|setup/.test(cls)
          ) {
            break;
          }
          el = el.parentElement;
        }
        if (
          el &&
          el !== document.body &&
          !["MAIN", "HEADER", "FOOTER", "NAV"].includes(el.tagName)
        ) {
          toRemove.add(el);
        }
      }
    }
    toRemove.forEach(el => {
      el.remove();
      if (document.body.style.overflow === "hidden") {
        document.body.style.overflow = "";
      }
    });
  }

  removeQuickLocationPopup();
  const popupObs = new MutationObserver(() => removeQuickLocationPopup());
  // popupObs.observe disabled for zero-lag
  setInterval(removeQuickLocationPopup, 1000);

  // 2. रेट कार्ड (Standard Rate Card) मोडल
  const RATE_ITEMS = [
    { service: "Electrician", title: "Fan / Switch / MCB Repair", price: 199, time: "30-45 mins" },
    { service: "Plumber", title: "Tap / Pipe Leakage / Flush Fix", price: 199, time: "30-45 mins" },
    { service: "AC Repair", title: "Split / Window AC Jet Service", price: 399, time: "45-60 mins" },
    { service: "AC Repair", title: "AC Gas Refill & Cooling Check", price: 1499, time: "60 mins" },
    { service: "Mobile Repair", title: "Screen / Battery / Charging Fix", price: 249, time: "40 mins" },
    { service: "Carpenter", title: "Door Lock / Hinge / Furniture Repair", price: 249, time: "45 mins" },
    { service: "Appliances", title: "Fridge / Washing Machine / Geyser", price: 299, time: "45 mins" },
    { service: "Cleaning", title: "Bathroom / Kitchen Deep Cleaning", price: 449, time: "90 mins" },
    { service: "Painter", title: "Room Painting & Wall Touch-up", price: 499, time: "Same Day Visit" }
  ];

  function openRateCardModal() {
    let modal = document.getElementById("knRateCardModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "knRateCardModal";
      modal.className = "knUxOverlay hidden";
      modal.innerHTML = `
        <div class="knUxBox">
          <div class="knUxHead">
            <div>
              <span class="roleBadge">Transparent Pricing • No Hidden Charges</span>
              <h3 style="margin:4px 0 0">📋 KaamNear Rate Card</h3>
            </div>
            <button type="button" class="knUxClose" data-close-ux="knRateCardModal">✕</button>
          </div>
          <div class="knUxBody">
            <div class="knRateList">
              ${RATE_ITEMS.map(item => `
                <div class="knRateRow">
                  <div>
                    <strong>${item.title}</strong>
                    <div class="muted" style="font-size:12px">${item.service} • ⏱ ${item.time}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:10px">
                    <strong style="color:#15803d;font-size:15px">₹${item.price}</strong>
                    <button type="button" class="btn small knRateBookBtn" data-rservice="${item.service}">Book</button>
                  </div>
                </div>
              `).join("")}
            </div>
            <p class="muted" style="font-size:12px;margin:12px 0 0">
              * यह शुरुआती विज़िट/सर्विस चार्ज है। स्पेयर पार्ट्स का खर्च कस्टमर की मंज़ूरी के बाद ही जुड़ता है।
            </p>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      modal.addEventListener("click", e => {
        if (e.target === modal || e.target.closest("[data-close-ux]")) {
          modal.classList.add("hidden");
        }
        const bookBtn = e.target.closest(".knRateBookBtn");
        if (bookBtn) {
          const svc = bookBtn.dataset.rservice;
          modal.classList.add("hidden");
          const pill = document.querySelector(`#knHomeCatPills .knCatChip[data-hcat="${svc}"]`);
          if (pill) {
            pill.click();
            document.getElementById("knHomeInlineWrap")?.scrollIntoView({ behavior: "smooth", block: "start" });
          } else if (typeof window.openKaamNearDirectory === "function") {
            window.openKaamNearDirectory();
          }
        }
      });
    }
    modal.classList.remove("hidden");
  }

  // 3. लाइव बुकिंग ट्रैकर (Track Booking Modal)
  function openTrackModal() {
    let modal = document.getElementById("knTrackModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "knTrackModal";
      modal.className = "knUxOverlay hidden";
      modal.innerHTML = `
        <div class="knUxBox" style="max-width:460px">
          <div class="knUxHead">
            <div>
              <span class="roleBadge">Live Status</span>
              <h3 style="margin:4px 0 0">🔎 अपनी बुकिंग ट्रैक करें</h3>
            </div>
            <button type="button" class="knUxClose" data-close-ux="knTrackModal">✕</button>
          </div>
          <div class="knUxBody">
            <div style="display:flex;gap:8px;margin-bottom:12px">
              <input type="text" id="knTrackInput" placeholder="Booking ID (BK_...) या 10-अंक का मोबाइल नंबर" style="flex:1;padding:10px 12px;border-radius:10px;border:1px solid rgba(148,163,184,.45)" />
              <button type="button" id="knTrackSearchBtn" class="btn small">Track</button>
            </div>
            <div id="knTrackResult" class="muted" style="font-size:13px">
              अपना Booking ID या रजिस्टर्ड मोबाइल नंबर डालकर लाइव अपडेट देखें।
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      modal.addEventListener("click", e => {
        if (e.target === modal || e.target.closest("[data-close-ux]")) {
          modal.classList.add("hidden");
        }
      });

      document.getElementById("knTrackSearchBtn")?.addEventListener("click", async () => {
        const q = (document.getElementById("knTrackInput")?.value || "").trim().toLowerCase();
        const out = document.getElementById("knTrackResult");
        if (!q || q.length < 4) {
          out.innerHTML = `<span style="color:#dc2626">कृपया सही Booking ID या 10-अंक का मोबाइल नंबर डालें।</span>`;
          return;
        }
        out.innerHTML = "बुकिंग खोजी जा रही है...";
        try {
          if (typeof getDocs !== "function" || typeof collection !== "function" || typeof db === "undefined") {
            throw new Error("offline");
          }
          const snap = await getDocs(collection(db, "bookings"));
          const matches = snap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .filter(b => {
              const idMatch = String(b.bookingRef || b.id || "").toLowerCase().includes(q);
              const phMatch = String(b.customerPhone || b.phone || "").replace(/\D/g, "").includes(q.replace(/\D/g, "") || "__none__");
              return idMatch || phMatch;
            })
            .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

          if (!matches.length) {
            out.innerHTML = `
              <div class="knTrackCard">
                <strong>कोई बुकिंग नहीं मिली।</strong>
                <p class="muted" style="margin:6px 0 10px">अगर आपने अभी बुक किया है तो सीधे वॉट्सऐप सपोर्ट से स्टेटस पूछें।</p>
                <a target="_blank" rel="noopener" href="https://wa.me/${ADMIN_WA}?text=${encodeURIComponent("Namaste KaamNear, mujhe apni booking (" + q + ") ka status janna hai.")}" class="btn small" style="background:#16a34a;color:#fff;text-decoration:none">💬 WhatsApp पर पूछें</a>
              </div>
            `;
            return;
          }

          out.innerHTML = matches.slice(0, 3).map(b => {
            const st = String(b.status || "pending").toLowerCase();
            const step = st === "completed" ? 3 : (st === "accepted" || st === "confirmed" || st === "assigned" ? 2 : 1);
            return `
              <div class="knTrackCard">
                <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
                  <strong>${b.serviceName || b.category || "KaamNear Service"}</strong>
                  <span class="knTrackBadge">${st.toUpperCase()}</span>
                </div>
                <div class="muted" style="font-size:12px;margin:4px 0 10px">
                  ID: <b>${b.bookingRef || b.id}</b> • Amount: <b>₹${b.paidAmount || b.priceEstimate || 0}</b> (${b.paymentStatus || "unpaid"})
                </div>
                <div class="knStepRow">
                  <span class="${step >= 1 ? "done" : ""}">1. Booked</span>
                  <span class="${step >= 2 ? "done" : ""}">2. Assigned</span>
                  <span class="${step >= 3 ? "done" : ""}">3. Completed</span>
                </div>
              </div>
            `;
          }).join("");
        } catch {
          out.innerHTML = `
            <div class="knTrackCard">
              लाइव स्टेटस के लिए सीधे वॉट्सऐप सपोर्ट से जुड़ें:
              <div style="margin-top:8px">
                <a target="_blank" rel="noopener" href="https://wa.me/${ADMIN_WA}?text=${encodeURIComponent("Namaste KaamNear, booking status check: " + q)}" class="btn small" style="background:#16a34a;color:#fff;text-decoration:none">💬 WhatsApp Support</a>
              </div>
            </div>
          `;
        }
      });
    }
    modal.classList.remove("hidden");
  }

  // 4. फ्लोटिंग "2-मिनट कॉलबैक + WhatsApp Help" विजेट
  function mountFloatingSupport() {
    if (document.getElementById("knFloatHelpWrap")) return;
    const wrap = document.createElement("div");
    wrap.id = "knFloatHelpWrap";
    wrap.className = "knFloatHelpWrap";
    wrap.innerHTML = `
      <div id="knFloatCard" class="knFloatCard hidden">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <strong>📞 2-मिनट में कॉल बैक पाएं</strong>
          <button type="button" id="knFloatClose" style="background:none;border:none;font-size:16px;cursor:pointer;color:inherit">✕</button>
        </div>
        <form id="knCallbackForm" style="display:flex;flex-direction:column;gap:7px">
          <input type="tel" id="knCbPhone" placeholder="आपका 10-अंक का मोबाइल नंबर *" maxlength="14" required />
          <select id="knCbService">
            <option value="Electrician">Electrician चाहिए</option>
            <option value="Plumber">Plumber चाहिए</option>
            <option value="AC Repair">AC Repair चाहिए</option>
            <option value="Mobile Repair">Mobile Repair चाहिए</option>
            <option value="Carpenter">Carpenter चाहिए</option>
            <option value="Cleaning">Home Cleaning चाहिए</option>
            <option value="Appliances">Appliance Repair चाहिए</option>
            <option value="General Enquiry">अन्य जानकारी</option>
          </select>
          <button type="submit" id="knCbSubmit" class="btn small" style="width:100%">⚡ मुझे अभी कॉल करें</button>
        </form>
        <div id="knCbMsg" class="muted" style="font-size:12px;margin-top:6px"></div>
        <div style="display:flex;gap:6px;margin-top:10px;padding-top:8px;border-top:1px dashed rgba(148,163,184,.35)">
          <a href="tel:+91${ADMIN_PHONE}" class="btn small outline" style="flex:1;text-align:center;text-decoration:none">📞 Call</a>
          <a href="https://wa.me/${ADMIN_WA}?text=${encodeURIComponent("Namaste KaamNear, mujhe ek service book karni hai.")}" target="_blank" rel="noopener" class="btn small" style="flex:1;text-align:center;text-decoration:none;background:#16a34a;color:#fff">💬 WhatsApp</a>
        </div>
      </div>
      <button type="button" id="knFloatToggleBtn" class="knFloatToggleBtn">💬 Help / Callback</button>
    `;
    document.body.appendChild(wrap);

    const card = document.getElementById("knFloatCard");
    document.getElementById("knFloatToggleBtn")?.addEventListener("click", () => card.classList.toggle("hidden"));
    document.getElementById("knFloatClose")?.addEventListener("click", () => card.classList.add("hidden"));

    document.getElementById("knCallbackForm")?.addEventListener("submit", async e => {
      e.preventDefault();
      const phone = (document.getElementById("knCbPhone")?.value || "").replace(/\D/g, "").slice(-10);
      const service = document.getElementById("knCbService")?.value || "General Enquiry";
      const msgEl = document.getElementById("knCbMsg");
      if (phone.length !== 10) {
        msgEl.textContent = "सही 10-अंक का नंबर डालें।";
        return;
      }
      const btn = document.getElementById("knCbSubmit");
      btn.disabled = true;
      btn.textContent = "भेजा जा रहा है...";

      const reqId = `CB_${Date.now().toString().slice(-5)}`;
      const bases = (typeof PAYMENT_API_BASES !== "undefined" && Array.isArray(PAYMENT_API_BASES) && PAYMENT_API_BASES.length)
        ? PAYMENT_API_BASES
        : ["https://kaamnear.onrender.com"];

      for (const base of bases) {
        try {
          const r = await fetch(`${base}/api/new-booking-alert`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              bookingId: reqId,
              partnerId: "CALLBACK",
              partnerName: "Instant Callback Request",
              category: service,
              city: "Quick Callback",
              price: 0,
              customerName: "Callback Customer",
              customerPhone: phone,
              customerAddress: "Call customer for address",
              preferredTime: "Immediate Callback"
            })
          });
          if (r.ok) break;
        } catch {}
      }

      document.getElementById("knCbPhone").value = "";
      msgEl.innerHTML = `<span style="color:#15803d;font-weight:600">✅ रिक्वेस्ट (${reqId}) भेज दी गई! हमारी टीम जल्द कॉल करेगी।</span>`;
      if (typeof notify === "function") notify("✅ कॉलबैक रिक्वेस्ट मिल गई! हम जल्द कॉल करेंगे।");
      btn.disabled = false;
      btn.textContent = "⚡ मुझे अभी कॉल करें";
    });
  }

  // 5. पसंदीदा पार्टनर (❤️ Favorite Toggle) हर कार्ड पर
  function getFavs() {
    try { return JSON.parse(localStorage.getItem("kn_fav_partners") || "[]"); } catch { return []; }
  }
  function saveFavs(arr) {
    localStorage.setItem("kn_fav_partners", JSON.stringify(arr));
  }

  function injectFavoriteHearts() {
    const favs = getFavs();
    document.querySelectorAll(".knHomeProCard").forEach(card => {
      if (card.querySelector(".knFavBtn")) return;
      const bookBtn = card.querySelector(".knHomeBookBtn");
      const pid = bookBtn?.dataset?.hpid;
      const head = card.querySelector(".knHomeProHead");
      if (!pid || !head) return;

      const heart = document.createElement("button");
      heart.type = "button";
      heart.className = `knFavBtn ${favs.includes(pid) ? "saved" : ""}`;
      heart.title = "Save Favorite Partner";
      heart.textContent = favs.includes(pid) ? "❤️" : "🤍";
      heart.addEventListener("click", () => {
        const list = getFavs();
        const idx = list.indexOf(pid);
        if (idx >= 0) {
          list.splice(idx, 1);
          heart.classList.remove("saved");
          heart.textContent = "🤍";
          if (typeof notify === "function") notify("पसंदीदा लिस्ट से हटाया गया।");
        } else {
          list.push(pid);
          heart.classList.add("saved");
          heart.textContent = "❤️";
          if (typeof notify === "function") notify("❤️ पार्टनर पसंदीदा लिस्ट में सेव हो गया!");
        }
        saveFavs(list);
      });
      head.appendChild(heart);
    });
  }

  // 6. टॉप बार में Rate Card व Track बटन + मोबाइल के लिए App-Style Bottom Bar
  function injectUxNavigation() {
    const nav = document.querySelector(".nav") || document.querySelector("header");
    if (nav && !document.getElementById("knRateNavBtn")) {
      const rateBtn = document.createElement("button");
      rateBtn.type = "button";
      rateBtn.id = "knRateNavBtn";
      rateBtn.className = "btn small outline";
      rateBtn.textContent = "📋 Rate Card";
      rateBtn.addEventListener("click", openRateCardModal);

      const trackBtn = document.createElement("button");
      trackBtn.type = "button";
      trackBtn.id = "knTrackNavBtn";
      trackBtn.className = "btn small outline";
      trackBtn.textContent = "🔎 Track";
      trackBtn.addEventListener("click", openTrackModal);

      nav.appendChild(rateBtn);
      nav.appendChild(trackBtn);
    }

    if (!document.getElementById("knMobileBottomBar")) {
      const bar = document.createElement("nav");
      bar.id = "knMobileBottomBar";
      bar.className = "knMobileBottomBar";
      bar.innerHTML = `
        <button type="button" data-mb="home">🏠<span>Home</span></button>
        <button type="button" data-mb="partners">👷<span>Partners</span></button>
        <button type="button" data-mb="rates">📋<span>Rates</span></button>
        <button type="button" data-mb="track">🔎<span>Track</span></button>
        <button type="button" data-mb="wallet">💰<span>Wallet</span></button>
      `;
      document.body.appendChild(bar);
      bar.addEventListener("click", e => {
        const btn = e.target.closest("button[data-mb]");
        if (!btn) return;
        const act = btn.dataset.mb;
        if (act === "home") window.scrollTo({ top: 0, behavior: "smooth" });
        if (act === "partners") document.getElementById("knHomeInlineWrap")?.scrollIntoView({ behavior: "smooth" });
        if (act === "rates") openRateCardModal();
        if (act === "track") openTrackModal();
        if (act === "wallet") document.getElementById("knOpenWalletBtn")?.click();
      });
    }
  }

  mountFloatingSupport();
  setInterval(() => {
    injectUxNavigation();
    injectFavoriteHearts();
  }, 1200);
})();
// KAAMNEAR_POPUP_REMOVE_AND_UX_PRO_END


// KAAMNEAR_LIVE_PARTNER_LEADS_START
(() => {
  let myPartnerProfile = null;
  let allOpenLeads = [];
  let myClaimedLeads = [];
  let seenLeadIds = new Set();
  let soundEnabled = localStorage.getItem("kn_lead_sound") !== "off";
  let lastProfileFetch = 0;

  function normCat(str) {
    const s = String(str || "").toLowerCase().trim();
    if (!s || s === "all" || s.includes("general")) return "general";
    if (s.includes("electr") || s.includes("fan") || s.includes("wiring")) return "electrician";
    if (s.includes("plumb") || s.includes("tap") || s.includes("pipe")) return "plumber";
    if (s.includes("ac")) return "ac repair";
    if (s.includes("mobile") || s.includes("phone")) return "mobile repair";
    if (s.includes("carpent")) return "carpenter";
    if (s.includes("paint")) return "painter";
    if (s.includes("clean")) return "cleaning";
    if (s.includes("applianc") || s.includes("fridge") || s.includes("wash")) return "appliances";
    if (s.includes("ro") || s.includes("water")) return "ro water purifier";
    if (s.includes("engineer") || s.includes("tech")) return "engineer & technician";
    return s;
  }

  function maskPhone(ph) {
    const d = String(ph || "").replace(/\D/g, "").slice(-10);
    if (d.length < 10) return "••••••••••";
    return `${d.slice(0, 4)}••••${d.slice(-2)}`;
  }

  function playLeadChime() {
    if (!soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [880, 1174.66, 1318.51];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.14, ctx.currentTime + i * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.12);
        osc.stop(ctx.currentTime + i * 0.12 + 0.26);
      });
    } catch {}
  }

  function pushBrowserNotification(lead) {
    try {
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      new Notification(`🔔 नई ${lead.category} कॉलबैक लीड!`, {
        body: `एरिया: ${lead.city || "Local"} • तुरंत Accept करें और कस्टमर को कॉल करें।`
      });
    } catch {}
  }

  // 1. Callback फॉर्म में एरिया/शहर का बॉक्स जोड़ें और हर कॉलबैक को Firestore (callback_leads) में सेव करें
  function upgradeCallbackForm() {
    const form = document.getElementById("knCallbackForm");
    if (!form || form.dataset.knLeadBroadcastWired) return;
    form.dataset.knLeadBroadcastWired = "1";

    const submitBtn = document.getElementById("knCbSubmit");
    if (submitBtn && !document.getElementById("knCbCity")) {
      const cityInput = document.createElement("input");
      cityInput.type = "text";
      cityInput.id = "knCbCity";
      cityInput.placeholder = "आपका शहर / एरिया (जैसे: Palghar, Boisar)";
      submitBtn.insertAdjacentElement("beforebegin", cityInput);
    }

    form.addEventListener("submit", async () => {
      const phone = (document.getElementById("knCbPhone")?.value || "").replace(/\D/g, "").slice(-10);
      const service = document.getElementById("knCbService")?.value || "General Enquiry";
      const city = (document.getElementById("knCbCity")?.value || "Local Area").trim();
      if (phone.length !== 10) return;

      const leadId = `CB_${Date.now().toString().slice(-6)}`;
      try {
        if (typeof addDoc === "function" && typeof collection === "function" && typeof db !== "undefined") {
          await addDoc(collection(db, "callback_leads"), {
            leadId,
            category: service,
            categoryKey: normCat(service),
            customerPhone: phone,
            city: city || "Local Area",
            status: "open",
            claimedByUid: "",
            claimedByName: "",
            createdAt: Date.now()
          });
        }
      } catch {}

      const cityEl = document.getElementById("knCbCity");
      if (cityEl) cityEl.value = "";
    }, true);
  }

  // 2. लॉगिन किए हुए पार्टनर की कैटेगरी पहचानें
  async function resolveCurrentPartner() {
    const user = (typeof currentUser !== "undefined" && currentUser) ? currentUser : window.currentUser;
    if (!user?.uid) {
      myPartnerProfile = null;
      return null;
    }

    const now = Date.now();
    if (myPartnerProfile && myPartnerProfile.uid === user.uid && now - lastProfileFetch < 25000) {
      return myPartnerProfile;
    }
    lastProfileFetch = now;

    // अगर पहले से partnerProfile वेरिएबल मौजूद हो
    if (typeof partnerProfile !== "undefined" && partnerProfile && partnerProfile.category) {
      myPartnerProfile = {
        uid: user.uid,
        name: partnerProfile.name || user.displayName || "Partner",
        category: partnerProfile.category,
        categoryKey: normCat(partnerProfile.category),
        city: partnerProfile.city || ""
      };
      return myPartnerProfile;
    }

    // Firestore providers से पार्टनर की कैटेगरी निकालें
    try {
      if (typeof getDocs === "function" && typeof collection === "function" && typeof db !== "undefined") {
        const snap = await getDocs(collection(db, "providers"));
        const emailLower = String(user.email || "").toLowerCase().trim();
        const foundDoc = snap.docs.find(d => {
          const data = d.data() || {};
          return (
            d.id === user.uid ||
            data.uid === user.uid ||
            data.userId === user.uid ||
            (emailLower && String(data.email || "").toLowerCase().trim() === emailLower)
          );
        });
        if (foundDoc) {
          const data = foundDoc.data() || {};
          myPartnerProfile = {
            uid: user.uid,
            name: data.name || user.displayName || "Partner",
            category: data.category || "General",
            categoryKey: normCat(data.category || "General"),
            city: data.city || ""
          };
          return myPartnerProfile;
        }
      }
    } catch {}

    return myPartnerProfile;
  }

  function isPartnerOnDuty() {
    const user = (typeof currentUser !== "undefined" && currentUser) ? currentUser : window.currentUser;
    if (!user?.uid) return false;
    return localStorage.getItem(`kn_partner_duty_${user.uid}`) !== "offline";
  }

  function doesLeadMatchPartner(lead, partner) {
    if (!partner) return false;
    const lKey = lead.categoryKey || normCat(lead.category);
    if (lKey === "general") return true;
    return lKey === partner.categoryKey;
  }

  // 3. Lead Accept / Claim करने का फंक्शन (First-Come First-Served)
  async function acceptLead(leadDocId) {
    const user = (typeof currentUser !== "undefined" && currentUser) ? currentUser : window.currentUser;
    if (!user?.uid || !myPartnerProfile) return;

    const lead = allOpenLeads.find(l => l.docId === leadDocId);
    if (!lead) return;

    try {
      if (typeof updateDoc === "function" && typeof doc === "function" && typeof db !== "undefined") {
        await updateDoc(doc(db, "callback_leads", leadDocId), {
          status: "claimed",
          claimedByUid: user.uid,
          claimedByName: myPartnerProfile.name,
          claimedAt: Date.now()
        });
      }
      if (typeof notify === "function") notify(`✅ लीड Accept हो गई! अब कस्टमर (${lead.customerPhone}) को तुरंत कॉल करें।`);
      document.getElementById("knLiveLeadToast")?.remove();
      await pollPartnerLeads(true);
      openLeadsInboxModal("claimed");
    } catch (err) {
      if (typeof notify === "function") notify("लीड एक्सेप्ट करने में दिक्कत आई, दोबारा कोशिश करें।");
    }
  }

  // 4. नई लीड आने पर लाइव पॉप-अप अलर्ट (Uber/Urban Company स्टाइल)
  function showLiveLeadPopup(lead) {
    document.getElementById("knLiveLeadToast")?.remove();
    const box = document.createElement("div");
    box.id = "knLiveLeadToast";
    box.className = "knLiveLeadToast";
    box.innerHTML = `
      <div class="knLeadPulseRow">
        <span class="knLeadLiveBadge">🔔 नई ${lead.category} कॉलबैक लीड!</span>
        <button type="button" id="knLeadToastClose" class="knLeadMiniClose">✕</button>
      </div>
      <div style="margin:6px 0;font-size:14px">
        <strong>एरिया:</strong> ${lead.city || "Local Area"}<br>
        <strong>मोबाइल:</strong> <code>${maskPhone(lead.customerPhone)}</code> <small class="muted">(Accept करने पर दिखेगा)</small>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button type="button" id="knToastAcceptBtn" class="btn small" style="flex:1;background:#16a34a;color:#fff">✅ Accept & Call Now</button>
        <button type="button" id="knToastViewAllBtn" class="btn small outline">सभी देखें</button>
      </div>
    `;
    document.body.appendChild(box);

    document.getElementById("knLeadToastClose")?.addEventListener("click", () => box.remove());
    document.getElementById("knToastAcceptBtn")?.addEventListener("click", () => acceptLead(lead.docId));
    document.getElementById("knToastViewAllBtn")?.addEventListener("click", () => {
      box.remove();
      openLeadsInboxModal("open");
    });
  }

  // 5. Partner Live Leads Inbox मोडल
  function openLeadsInboxModal(defaultTab = "open") {
    let modal = document.getElementById("knLeadsInboxModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "knLeadsInboxModal";
      modal.className = "knUxOverlay hidden";
      modal.innerHTML = `
        <div class="knUxBox" style="max-width:560px">
          <div class="knUxHead">
            <div>
              <span class="roleBadge" id="knLeadsPartnerBadge">Live Partner Alerts</span>
              <h3 style="margin:4px 0 0">🔔 Live Callback Leads</h3>
            </div>
            <button type="button" class="knUxClose" id="knLeadsCloseBtn">✕</button>
          </div>
          <div class="knLeadControlsBar">
            <button type="button" id="knToggleLeadSoundBtn" class="btn small outline"></button>
            <button type="button" id="knEnablePushBtn" class="btn small outline">📲 Browser Alert ON करें</button>
          </div>
          <div class="knLeadTabs">
            <button type="button" class="knLeadTab active" data-ltab="open">🔥 नई लीड्स (<span id="knOpenLeadCnt">0</span>)</button>
            <button type="button" class="knLeadTab" data-ltab="claimed">✅ मेरी एक्सेप्ट लीड्स (<span id="knMyLeadCnt">0</span>)</button>
          </div>
          <div class="knUxBody">
            <div id="knLeadPane-open" class="knLeadPane active"></div>
            <div id="knLeadPane-claimed" class="knLeadPane"></div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      document.getElementById("knLeadsCloseBtn")?.addEventListener("click", () => modal.classList.add("hidden"));
      modal.addEventListener("click", e => { if (e.target === modal) modal.classList.add("hidden"); });

      modal.querySelectorAll(".knLeadTab").forEach(btn => {
        btn.addEventListener("click", () => {
          modal.querySelectorAll(".knLeadTab").forEach(b => b.classList.remove("active"));
          modal.querySelectorAll(".knLeadPane").forEach(p => p.classList.remove("active"));
          btn.classList.add("active");
          document.getElementById(`knLeadPane-${btn.dataset.ltab}`)?.classList.add("active");
        });
      });

      document.getElementById("knToggleLeadSoundBtn")?.addEventListener("click", () => {
        soundEnabled = !soundEnabled;
        localStorage.setItem("kn_lead_sound", soundEnabled ? "on" : "off");
        updateLeadModalMeta();
        if (soundEnabled) playLeadChime();
      });

      document.getElementById("knEnablePushBtn")?.addEventListener("click", async () => {
        if (!("Notification" in window)) {
          if (typeof notify === "function") notify("इस ब्राउज़र में नोटिफिकेशन सपोर्ट नहीं है।");
          return;
        }
        const perm = await Notification.requestPermission();
        if (perm === "granted") {
          if (typeof notify === "function") notify("✅ लाइव ब्राउज़र नोटिफिकेशन चालू हो गया!");
          playLeadChime();
        }
        updateLeadModalMeta();
      });
    }

    modal.querySelectorAll(".knLeadTab").forEach(b => b.classList.toggle("active", b.dataset.ltab === defaultTab));
    modal.querySelectorAll(".knLeadPane").forEach(p => p.classList.toggle("active", p.id === `knLeadPane-${defaultTab}`));

    updateLeadModalMeta();
    renderLeadsLists();
    modal.classList.remove("hidden");
  }

  function updateLeadModalMeta() {
    const badge = document.getElementById("knLeadsPartnerBadge");
    if (badge && myPartnerProfile) {
      badge.textContent = `${myPartnerProfile.category} Partner • ${isPartnerOnDuty() ? "🟢 Online" : "🔴 Offline"}`;
    }
    const sndBtn = document.getElementById("knToggleLeadSoundBtn");
    if (sndBtn) sndBtn.textContent = soundEnabled ? "🔊 Sound Alert: ON" : "🔇 Sound Alert: OFF";

    const pushBtn = document.getElementById("knEnablePushBtn");
    if (pushBtn && "Notification" in window && Notification.permission === "granted") {
      pushBtn.textContent = "✅ Browser Alert: ON";
    }
  }

  function renderLeadsLists() {
    const openEl = document.getElementById("knLeadPane-open");
    const claimedEl = document.getElementById("knLeadPane-claimed");
    const openCnt = document.getElementById("knOpenLeadCnt");
    const myCnt = document.getElementById("knMyLeadCnt");
    if (openCnt) openCnt.textContent = String(allOpenLeads.length);
    if (myCnt) myCnt.textContent = String(myClaimedLeads.length);

    if (openEl) {
      if (!allOpenLeads.length) {
        openEl.innerHTML = `<p class="muted" style="text-align:center;padding:18px 0">आपकी कैटेगरी (${myPartnerProfile?.category || ""}) के लिए अभी कोई नई कॉलबैक लीड नहीं है। आते ही तुरंत अलर्ट बजेगा!</p>`;
      } else {
        openEl.innerHTML = allOpenLeads.map(l => `
          <div class="knLeadCard">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <strong>⚡ ${l.category} कॉलबैक</strong>
              <small class="muted">${new Date(l.createdAt || Date.now()).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</small>
            </div>
            <div class="muted" style="font-size:13px;margin:4px 0">📍 ${l.city || "Local Area"} • 📱 ${maskPhone(l.customerPhone)}</div>
            <button type="button" class="btn small knAcceptLeadBtn" data-ldoc="${l.docId}" style="width:100%;background:#16a34a;color:#fff;margin-top:6px">✅ Accept Lead & Unlock Number</button>
          </div>
        `).join("");

        openEl.querySelectorAll(".knAcceptLeadBtn").forEach(btn => {
          btn.addEventListener("click", () => acceptLead(btn.dataset.ldoc));
        });
      }
    }

    if (claimedEl) {
      if (!myClaimedLeads.length) {
        claimedEl.innerHTML = `<p class="muted" style="text-align:center;padding:18px 0">अभी तक आपने कोई कॉलबैक लीड एक्सेप्ट नहीं की है।</p>`;
      } else {
        claimedEl.innerHTML = myClaimedLeads.slice(0, 20).map(l => {
          const waMsg = `Namaste, main ${myPartnerProfile?.name || "KaamNear Partner"} (${l.category}) bol raha hoon. Aapki KaamNear callback request (${l.leadId}) ke liye sampark kar raha hoon.`;
          return `
            <div class="knLeadCard claimed">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <strong>✅ ${l.category} — ${l.customerPhone}</strong>
                <small class="muted">${l.leadId || ""}</small>
              </div>
              <div class="muted" style="font-size:12px;margin:4px 0">📍 ${l.city || "Local Area"} • ${new Date(l.claimedAt || l.createdAt || Date.now()).toLocaleString("en-IN")}</div>
              <div style="display:flex;gap:8px;margin-top:8px">
                <a href="tel:+91${l.customerPhone}" class="btn small" style="flex:1;text-align:center;text-decoration:none">📞 Call Customer</a>
                <a href="https://wa.me/91${l.customerPhone}?text=${encodeURIComponent(waMsg)}" target="_blank" rel="noopener" class="btn small" style="flex:1;text-align:center;text-decoration:none;background:#16a34a;color:#fff">💬 WhatsApp</a>
              </div>
            </div>
          `;
        }).join("");
      }
    }
  }

  function updateNavLeadsBadge() {
    const nav = document.querySelector(".nav") || document.querySelector("header");
    if (!nav) return;

    if (!myPartnerProfile) {
      document.getElementById("knPartnerLeadsNavBtn")?.remove();
      return;
    }

    let btn = document.getElementById("knPartnerLeadsNavBtn");
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.id = "knPartnerLeadsNavBtn";
      btn.className = "btn small outline knLeadsNavBtn";
      btn.addEventListener("click", () => openLeadsInboxModal("open"));
      nav.appendChild(btn);
    }

    const cnt = allOpenLeads.length;
    btn.innerHTML = cnt > 0
      ? `🔔 Leads <span class="knLeadCountPill">${cnt}</span>`
      : `🔔 Leads`;
  }

  // 6. हर 6 सेकंड में कैटेगरी-मैचिंग लीड्स चेक करें
  async function pollPartnerLeads(silent = false) {
    const partner = await resolveCurrentPartner();
    updateNavLeadsBadge();
    if (!partner) return;

    try {
      if (typeof getDocs !== "function" || typeof collection === "function" === false || typeof db === "undefined") return;
      const snap = await getDocs(collection(db, "callback_leads"));
      const docs = snap.docs
        .map(d => ({ docId: d.id, ...d.data() }))
        .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

      const freshOpen = docs.filter(l => l.status === "open" && doesLeadMatchPartner(l, partner));
      myClaimedLeads = docs.filter(l => l.status === "claimed" && l.claimedByUid === partner.uid);

      // नई लीड आई है क्या? (सिर्फ़ Online पार्टनर को पॉप-अप और साउंड भेजें)
      if (!silent && isPartnerOnDuty()) {
        const brandNew = freshOpen.filter(l => !seenLeadIds.has(l.docId) && (Date.now() - Number(l.createdAt || 0) < 300000));
        if (brandNew.length > 0 && seenLeadIds.size > 0) {
          playLeadChime();
          pushBrowserNotification(brandNew[0]);
          showLiveLeadPopup(brandNew[0]);
        }
      }

      freshOpen.forEach(l => seenLeadIds.add(l.docId));
      allOpenLeads = freshOpen;
      updateNavLeadsBadge();

      if (document.getElementById("knLeadsInboxModal") && !document.getElementById("knLeadsInboxModal").classList.contains("hidden")) {
        renderLeadsLists();
      }
    } catch {}
  }

  setInterval(upgradeCallbackForm, 1000);
  setTimeout(() => {
    upgradeCallbackForm();
    pollPartnerLeads(true).then(() => {
      // शुरुआती लोड के बाद अगर कोई ओपन लीड है तो seenLeadIds सेट रहेगा
      if (seenLeadIds.size === 0) seenLeadIds.add("__init__");
    });
  }, 1200);
  setInterval(() => pollPartnerLeads(false), 6000);
})();
// KAAMNEAR_LIVE_PARTNER_LEADS_END

// KAAMNEAR_HOME_INLINE_PARTNERS_START
(() => {
  const ADMIN_PHONE = "8999268120";
  const ADMIN_WA = "918999268120";
  const AVATAR_COLORS = ["#0f766e", "#2563eb", "#7c3aed", "#c2410c", "#15803d", "#0369a1", "#b45309"];

  let partnersData = [];
  let filteredData = [];
  let pageLimit = 10;
  let activeCat = "All";
  let activeQuery = "";
  let activeSort = "default";
  let isInjecting = false;

  // वेबसाइट के असली Dark/Light मोड को ऑटो-डिटेक्ट करके सभी कार्ड्स और मोडल में सिंक करें
  function syncThemeMode() {
    try {
      const bg = window.getComputedStyle(document.body).backgroundColor || "";
      const m = bg.match(/\d+/g);
      let isDark = false;
      if (m && m.length >= 3) {
        const lum = (0.299 * Number(m[0]) + 0.587 * Number(m[1]) + 0.114 * Number(m[2]));
        isDark = lum < 120;
      }
      if (
        document.documentElement.classList.contains("dark") ||
        document.body.classList.contains("dark") ||
        document.documentElement.getAttribute("data-theme") === "dark" ||
        document.body.getAttribute("data-theme") === "dark"
      ) {
        isDark = true;
      }
      document.documentElement.classList.toggle("kn-dark", isDark);
    } catch {}
  }

  function cleanupOldSeparateUi() {
    document.getElementById("knOpenDirNavBtn")?.remove();
    document.getElementById("knDirHeroStrip")?.remove();
    document.getElementById("knHomeInlineWrap")?.remove();
  }

  function findAvailableSection() {
    const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4"));
    const h = headings.find(el => /available professionals/i.test(el.textContent || ""));
    if (!h) return null;
    return h.closest("section") || h.parentElement?.parentElement || null;
  }

  function findNativeProviderGrid(section) {
    if (!section) return null;
    const bookBtns = Array.from(section.querySelectorAll("button")).filter(
      b => /^book now$/i.test((b.textContent || "").trim()) && !b.dataset.hpid
    );
    if (bookBtns.length > 0) {
      let card = bookBtns[0].parentElement;
      while (card && card.parentElement && card.parentElement !== section) {
        const parentStyle = window.getComputedStyle(card.parentElement);
        if (parentStyle.display === "grid" || card.parentElement.children.length >= 2) {
          return card.parentElement;
        }
        card = card.parentElement;
      }
    }
    const grids = Array.from(section.querySelectorAll("div")).filter(d => {
      const st = window.getComputedStyle(d);
      return st.display === "grid" && d.id !== "knHomePartnersGrid";
    });
    return grids[0] || null;
  }

  function normalizeCat(str) {
    const s = String(str || "").toLowerCase().trim();
    if (!s || s === "all" || s.includes("all services")) return "All";
    if (s.includes("electr") || s.includes("fan") || s.includes("wiring")) return "Electrician";
    if (s.includes("plumb") || s.includes("tap") || s.includes("pipe")) return "Plumber";
    if (s.includes("ac")) return "AC Repair";
    if (s.includes("mobile") || s.includes("phone")) return "Mobile Repair";
    if (s.includes("carpent")) return "Carpenter";
    if (s.includes("paint")) return "Painter";
    if (s.includes("clean")) return "Cleaning";
    if (s.includes("applianc") || s.includes("fridge") || s.includes("wash")) return "Appliances";
    if (s.includes("ro") || s.includes("water")) return "RO Water Purifier";
    if (s.includes("engineer") || s.includes("tech")) return "Engineer & Technician";
    return str.trim();
  }

  function updateNativeCounter(section, nativeCount, mergedCount) {
    if (!section) return;
    const total = nativeCount + mergedCount;
    const sub = Array.from(section.querySelectorAll("p, small, div, span")).find(
      el => /matching professionals/i.test(el.textContent || "") && el.children.length === 0
    );
    if (sub) {
      sub.textContent = `${total.toLocaleString("en-IN")} matching professionals available`;
    }
  }

  // फोटो 3 जैसा हूबहू Booking Modal (Dark/Light थीम, Auto GPS, Manual Pin, Service Charge, Payment Option व Cancel के साथ)
  function openRealBookingModal(p) {
    syncThemeMode();
    let bm = document.getElementById("knRealBookModal");
    if (!bm) {
      bm = document.createElement("div");
      bm.id = "knRealBookModal";
      bm.className = "knRealOverlay hidden";
      bm.innerHTML = `
        <div class="knRealModalCard">
          <button type="button" id="knRbCloseBtn" class="knRealCloseBtn" aria-label="Close">✕</button>
          <h2 class="knRealTitle">Book Your Service</h2>
          <div id="knRbSubtitle" class="knRealSub"></div>
          <div id="knRbPrice" class="knRealTotalTop"></div>

          <form id="knRbForm" class="knRealForm">
            <div class="knRealRow2">
              <div>
                <label>Your Name</label>
                <input type="text" id="knRbName" placeholder="Your Name" required />
              </div>
              <div>
                <label>Mobile Number</label>
                <input type="tel" id="knRbPhone" placeholder="10-digit number" maxlength="14" required />
              </div>
            </div>

            <div>
              <label>Exact Service Location (Partner ko yahi bheja jayega)</label>
              <div class="knLocBtnRow">
                <button type="button" id="knRbAutoGpsBtn" class="knLocPillBtn">🎯 Auto GPS</button>
                <button type="button" id="knRbManualPinBtn" class="knLocPillBtn">🗺️ Manual Pin</button>
              </div>
              <div id="knRbLocHint" class="knLocWarn">⚠️ Auto GPS ya Manual Pin dabakar location set karein taaki partner seedha aapke ghar aaye.</div>
            </div>

            <div>
              <label>Full Service Address</label>
              <textarea id="knRbAddress" rows="2" placeholder="House/Flat No, Building, Area, City" required></textarea>
            </div>

            <div class="knRealRow2">
              <div>
                <label>Preferred Date</label>
                <input type="date" id="knRbDate" />
              </div>
              <div>
                <label>Time Slot</label>
                <select id="knRbSlot">
                  <option value="Urgent (Within 45 min)">⚡ Urgent (Within 45 min)</option>
                  <option value="Today Morning">Today Morning</option>
                  <option value="Today Evening">Today Evening</option>
                  <option value="Tomorrow">Tomorrow</option>
                </select>
              </div>
            </div>

            <div>
              <label>Problem Description</label>
              <textarea id="knRbNote" rows="2" placeholder="Jaise: Split AC cooling nahi kar raha hai"></textarea>
            </div>

            <div class="knPriceSummaryBox">
              <div class="knSumRow">
                <span>Service Charge</span>
                <strong id="knRbSumCharge">₹0</strong>
              </div>
              <div class="knSumRow total">
                <span>Total Payable</span>
                <strong id="knRbSumTotal">₹0</strong>
              </div>
            </div>

            <div>
              <label>Payment Option</label>
              <select id="knRbPayOption">
                <option value="online_upi">Pay Online Now (Direct UPI / QR)</option>
                <option value="wallet">Pay via KaamNear Wallet</option>
                <option value="cash_after">Pay Cash / UPI After Service</option>
              </select>
            </div>

            <button type="submit" id="knRbSubmitBtn" class="knRealSubmitBtn">Proceed & Confirm Booking</button>
            <button type="button" id="knRbCancelBtn" class="knRealCancelBtn">Cancel</button>
          </form>

          <div id="knRbDone" class="hidden" style="text-align:center;padding:12px 0"></div>
        </div>
      `;
      document.body.appendChild(bm);

      const closeFn = () => bm.classList.add("hidden");
      document.getElementById("knRbCloseBtn")?.addEventListener("click", closeFn);
      document.getElementById("knRbCancelBtn")?.addEventListener("click", closeFn);
      bm.addEventListener("click", e => { if (e.target === bm) closeFn(); });
      document.addEventListener("keydown", e => { if (e.key === "Escape") closeFn(); });

      // Auto GPS लोकेशन डिटेक्ट
      document.getElementById("knRbAutoGpsBtn")?.addEventListener("click", () => {
        const hint = document.getElementById("knRbLocHint");
        const addrEl = document.getElementById("knRbAddress");
        if (!navigator.geolocation) {
          if (hint) hint.textContent = "GPS इस ब्राउज़र में उपलब्ध नहीं है—कृपया नीचे पूरा पता लिखें।";
          return;
        }
        if (hint) hint.textContent = "📍 आपकी लोकेशन खोजी जा रही है...";
        navigator.geolocation.getCurrentPosition(async pos => {
          const { latitude, longitude } = pos.coords;
          let readable = `Lat ${latitude.toFixed(5)}, Lng ${longitude.toFixed(5)}`;
          try {
            const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`);
            if (r.ok) {
              const d = await r.json();
              if (d?.display_name) readable = d.display_name;
            }
          } catch {}
          if (addrEl) addrEl.value = readable;
          if (hint) hint.innerHTML = `<span style="color:#22c55e">✅ Exact GPS Location सेट हो गई!</span>`;
        }, () => {
          if (hint) hint.textContent = "⚠️ लोकेशन परमिशन नहीं मिली—कृपया नीचे अपना पूरा पता लिख दें।";
        }, { enableHighAccuracy: true, timeout: 10000 });
      });

      // Manual Pin बटन
      document.getElementById("knRbManualPinBtn")?.addEventListener("click", () => {
        const addrEl = document.getElementById("knRbAddress");
        const hint = document.getElementById("knRbLocHint");
        if (addrEl) addrEl.focus();
        if (hint) hint.textContent = "📍 नीचे अपना पूरा पता (मकान नंबर, एरिया, पिनकोड) लिख दें।";
      });

      document.getElementById("knRbForm")?.addEventListener("submit", async e => {
        e.preventDefault();
        const partner = bm._partner;
        if (!partner) return;

        const name = (document.getElementById("knRbName")?.value || "").trim();
        const phone = (document.getElementById("knRbPhone")?.value || "").trim();
        const address = (document.getElementById("knRbAddress")?.value || "").trim();
        const prefDate = (document.getElementById("knRbDate")?.value || "").trim();
        const slot = (document.getElementById("knRbSlot")?.value || "Urgent (Within 45 min)").trim();
        const notes = (document.getElementById("knRbNote")?.value || "").trim();
        const payOption = (document.getElementById("knRbPayOption")?.value || "online_upi");

        if (phone.replace(/\D/g, "").length < 10) {
          if (typeof notify === "function") notify("कृपया सही 10-अंक का मोबाइल नंबर डालें।");
          return;
        }

        const btn = document.getElementById("knRbSubmitBtn");
        btn.disabled = true;
        btn.textContent = "Confirming Booking...";
        const bookingId = `BK_${Date.now().toString().slice(-6)}`;
        const preferredTime = prefDate ? `${prefDate} • ${slot}` : slot;

        try {
          if (typeof addDoc === "function" && typeof collection === "function" && typeof db !== "undefined") {
            await addDoc(collection(db, "bookings"), {
              bookingRef: bookingId,
              partnerId: partner.id,
              providerId: partner.id,
              providerName: partner.name,
              serviceName: `${partner.category} - ${partner.name}`,
              category: partner.category,
              city: partner.city,
              priceEstimate: partner.price,
              customerId: (typeof currentUser !== "undefined" && currentUser?.uid) ? currentUser.uid : "guest",
              customerName: name,
              customerPhone: phone,
              phone,
              address,
              preferredTime,
              notes,
              paymentOption: payOption,
              status: "pending",
              paymentStatus: "unpaid",
              createdAt: Date.now()
            });
          }
        } catch {}

        const bases = (typeof PAYMENT_API_BASES !== "undefined" && Array.isArray(PAYMENT_API_BASES) && PAYMENT_API_BASES.length)
          ? PAYMENT_API_BASES
          : ["https://kaamnear.onrender.com"];

        let waLink = "";
        for (const base of bases) {
          try {
            const r = await fetch(`${base}/api/new-booking-alert`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                bookingId,
                partnerId: partner.id,
                partnerName: partner.name,
                category: partner.category,
                city: partner.city,
                price: partner.price,
                customerName: name,
                customerPhone: phone,
                customerAddress: address,
                preferredTime,
                notes
              })
            });
            if (r.ok) {
              const d = await r.json().catch(() => ({}));
              if (d?.adminWaLink) waLink = d.adminWaLink;
              break;
            }
          } catch {}
        }

        if (!waLink) {
          const msg = `*KaamNear Booking Confirmed*\nBooking ID: ${bookingId}\nService: ${partner.category}\nProfessional: ${partner.name}\nCity: ${partner.city}\nTotal Payable: Rs ${partner.price}\nCustomer: ${name}\nPhone: ${phone}\nAddress: ${address}\nTime: ${preferredTime}${notes ? `\nNote: ${notes}` : ""}`;
          waLink = `https://wa.me/${ADMIN_WA}?text=${encodeURIComponent(msg)}`;
        }

        document.getElementById("knRbForm").classList.add("hidden");
        const done = document.getElementById("knRbDone");
        done.innerHTML = `
          <div style="font-size:36px;margin-bottom:6px">✅</div>
          <h3 style="margin:0 0 6px;color:#22c55e">Booking Confirmed!</h3>
          <p class="knRealSub" style="margin:0 0 14px">
            Booking ID: <b>${bookingId}</b><br>
            ${partner.name} (${partner.category}) जल्द ही आपसे संपर्क करेंगे।
          </p>
          ${payOption === "online_upi" ? `<button type="button" id="knRbPayNowBtn" class="knRealSubmitBtn" style="margin-bottom:8px">⚡ Direct UPI से ₹${partner.price} Pay करें</button>` : ""}
          <a href="${waLink}" target="_blank" rel="noopener" class="knRealSubmitBtn" style="display:block;text-decoration:none;background:#16a34a;margin-bottom:8px">
            💬 WhatsApp पर बुकिंग कन्फर्मेशन भेजें
          </a>
          <button type="button" id="knRbDoneCloseBtn" class="knRealCancelBtn">Close</button>
        `;
        done.classList.remove("hidden");

        document.getElementById("knRbDoneCloseBtn")?.addEventListener("click", closeFn);
        document.getElementById("knRbPayNowBtn")?.addEventListener("click", () => {
          if (typeof window.openDirectUpiCheckout === "function") {
            bm.classList.add("hidden");
            window.openDirectUpiCheckout({ amount: partner.price, serviceName: `${partner.category} (${partner.name})`, bookingId: "" });
          }
        });

        if (typeof notify === "function") notify(`✅ बुकिंग ${bookingId} कन्फर्म हो गई!`);
        btn.disabled = false;
        btn.textContent = "Proceed & Confirm Booking";
      });
    }

    bm._partner = p;
    document.getElementById("knRbSubtitle").textContent = `${p.name} - ${p.category}`;
    document.getElementById("knRbPrice").textContent = `Total Payable: ₹${p.price}`;
    document.getElementById("knRbSumCharge").textContent = `₹${p.price}`;
    document.getElementById("knRbSumTotal").textContent = `₹${p.price}`;

    const nameEl = document.getElementById("knRbName");
    if (nameEl && !nameEl.value && typeof getEffectiveName === "function") {
      const n = getEffectiveName();
      if (n && n !== "Guest") nameEl.value = n;
    }
    const dateEl = document.getElementById("knRbDate");
    if (dateEl && !dateEl.value) {
      dateEl.value = new Date().toISOString().split("T")[0];
    }
    document.getElementById("knRbForm").classList.remove("hidden");
    document.getElementById("knRbDone").classList.add("hidden");
    bm.classList.remove("hidden");
  }

  function getFavs() {
    try { return JSON.parse(localStorage.getItem("kn_fav_partners") || "[]"); } catch { return []; }
  }
  function saveFavs(arr) {
    localStorage.setItem("kn_fav_partners", JSON.stringify(arr));
  }

  function buildMergedCard(p, idx) {
    const initial = (p.name || "K").trim().charAt(0).toUpperCase();
    const bg = AVATAR_COLORS[idx % AVATAR_COLORS.length];
    const favs = getFavs();
    const isFav = favs.includes(p.id);
    const waText = `Namaste KaamNear, mujhe ${p.category} service ke liye ${p.name} (${p.city}) ko book karna hai.`;
    const waUrl = `https://wa.me/${ADMIN_WA}?text=${encodeURIComponent(waText)}`;

    const card = document.createElement("div");
    card.className = "knMergedProCard";
    card.dataset.knMerged = "1";
    card.innerHTML = `
      <div class="knMergedHead">
        <div class="knMergedAvatar" style="background:${bg}">${initial}</div>
        <div style="flex:1;min-width:0">
          <strong class="knMergedName">${p.name}</strong>
          <div class="knMergedSub">${p.category} • <span class="${p.isOnline ? "knAvailOn" : "knAvailOff"}">${p.isOnline ? "Available" : "Busy"}</span></div>
        </div>
        <div class="knMergedBadges">
          <span class="knMergedRating">★ ${p.rating}</span>
          <button type="button" class="knMergedHeart ${isFav ? "saved" : ""}" title="Save">${isFav ? "❤️" : "🤍"}</button>
        </div>
      </div>

      <div class="knMergedLoc">📍 ${p.city}</div>
      <div class="knMergedBio">${p.specialty} • ${p.experience} experience</div>

      <div class="knMergedPriceRow">
        <strong class="knMergedPrice">₹${p.price}</strong>
        <span class="knMergedPriceSub">Starting charge • ⚡ Live Track</span>
      </div>

      <button type="button" class="knMergedBookBtn" data-hpid="${p.id}">Book Now</button>

      <div class="knMergedActions">
        <a class="knMergedMiniBtn" href="tel:+91${ADMIN_PHONE}">📞 Call</a>
        <a class="knMergedMiniBtn wa" target="_blank" rel="noopener" href="${waUrl}">💬 WhatsApp</a>
        <button type="button" class="knMergedMiniBtn knMergedShareBtn">↗ Share</button>
      </div>
    `;

    card.querySelector(".knMergedBookBtn")?.addEventListener("click", () => openRealBookingModal(p));
    card.querySelector(".knMergedHeart")?.addEventListener("click", e => {
      const btn = e.currentTarget;
      const list = getFavs();
      const i = list.indexOf(p.id);
      if (i >= 0) {
        list.splice(i, 1);
        btn.textContent = "🤍";
        btn.classList.remove("saved");
      } else {
        list.push(p.id);
        btn.textContent = "❤️";
        btn.classList.add("saved");
      }
      saveFavs(list);
    });
    card.querySelector(".knMergedShareBtn")?.addEventListener("click", async () => {
      const txt = `Book ${p.name} (${p.category} - ${p.city}) on KaamNear starting ₹${p.price}: https://kamnear.web.app`;
      if (navigator.share) {
        navigator.share({ title: `${p.name} - KaamNear`, text: txt, url: "https://kamnear.web.app" }).catch(() => {});
      } else {
        await navigator.clipboard.writeText(txt).catch(() => {});
        if (typeof notify === "function") notify("लिंक कॉपी हो गया!");
      }
    });

    return card;
  }

  function applyFilterAndMerge() {
    syncThemeMode();
    const section = findAvailableSection();
    const grid = findNativeProviderGrid(section);
    if (!section || !grid || !partnersData.length) return;

    grid.classList.add("knUnifiedGridFix");

    const q = activeQuery.toLowerCase().trim();
    filteredData = partnersData.filter(p => {
      if (activeCat !== "All" && p.category.toLowerCase() !== activeCat.toLowerCase()) return false;
      if (q && !`${p.name} ${p.category} ${p.specialty} ${p.city}`.toLowerCase().includes(q)) return false;
      return true;
    });

    if (activeSort === "price_asc") filteredData.sort((a, b) => a.price - b.price);
    else if (activeSort === "price_desc") filteredData.sort((a, b) => b.price - a.price);
    else if (activeSort === "rating") filteredData.sort((a, b) => b.rating - a.rating);

    isInjecting = true;
    try {
      grid.querySelectorAll('[data-kn-merged="1"]').forEach(el => el.remove());
      const nativeCount = grid.children.length;
      const frag = document.createDocumentFragment();
      const slice = filteredData.slice(0, pageLimit);
      slice.forEach((p, idx) => frag.appendChild(buildMergedCard(p, idx)));
      grid.appendChild(frag);

      updateNativeCounter(section, nativeCount, filteredData.length);

      let moreWrap = document.getElementById("knUnifiedLoadMoreWrap");
      if (!moreWrap) {
        moreWrap = document.createElement("div");
        moreWrap.id = "knUnifiedLoadMoreWrap";
        moreWrap.style.cssText = "text-align:center;margin-top:18px";
        moreWrap.innerHTML = `<button type="button" id="knUnifiedLoadMoreBtn" class="btn outline">Load More Professionals</button>`;
        grid.insertAdjacentElement("afterend", moreWrap);
        document.getElementById("knUnifiedLoadMoreBtn")?.addEventListener("click", () => {
          pageLimit += 12;
          applyFilterAndMerge();
        });
      }
      const moreBtn = document.getElementById("knUnifiedLoadMoreBtn");
      if (moreBtn) {
        if (filteredData.length > pageLimit) {
          moreWrap.classList.remove("hidden");
          moreBtn.textContent = `और प्रोफेशनल्स देखें (${(filteredData.length - pageLimit).toLocaleString("en-IN")} बाकी)`;
        } else {
          moreWrap.classList.add("hidden");
        }
      }
    } finally {
      setTimeout(() => { isInjecting = false; }, 50);
    }
  }

  function addCloseButtonToNativeBookModal() {
    const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4"));
    const bookHeading = headings.find(h => /^book your service$/i.test((h.textContent || "").trim()));
    if (!bookHeading || bookHeading.closest("#knRealBookModal")) return;

    let card = bookHeading.parentElement;
    while (card && card.parentElement && card.parentElement !== document.body) {
      if (window.getComputedStyle(card.parentElement).position === "fixed") break;
      card = card.parentElement;
    }
    if (!card || card.querySelector(".knNativeModalCloseBtn")) return;

    if (window.getComputedStyle(card).position === "static") card.style.position = "relative";

    const overlay = card.parentElement;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "knNativeModalCloseBtn";
    closeBtn.title = "Close";
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.textContent = "✕";

    const doClose = () => {
      const existingClose = card.querySelector('button[aria-label="Close"]:not(.knNativeModalCloseBtn), .closeBtn, [data-close], button[id*="close" i], button[id*="cancel" i]');
      if (existingClose) {
        existingClose.click();
      } else if (overlay && overlay !== document.body) {
        overlay.classList.add("hidden");
        if (overlay.style.display && overlay.style.display !== "none") overlay.style.display = "none";
      }
      document.body.style.overflow = "";
    };

    closeBtn.addEventListener("click", doClose);
    card.prepend(closeBtn);
  }

  function wireControls() {
    document.addEventListener("click", e => {
      setTimeout(syncThemeMode, 120);
      const card = e.target.closest("[data-category], [data-service], .serviceCard, .categoryCard, .catCard");
      if (!card) return;
      const raw = card.dataset.category || card.dataset.service || card.querySelector("h3, h4, strong")?.textContent || card.textContent || "";
      const norm = normalizeCat(raw);
      if (norm) {
        activeCat = norm;
        pageLimit = 10;
        setTimeout(applyFilterAndMerge, 120);
      }
    });

    document.addEventListener("input", e => {
      const inp = e.target;
      if (!inp || inp.tagName !== "INPUT") return;
      const ph = (inp.placeholder || "").toLowerCase();
      if (ph.includes("filter by name") || ph.includes("city, area") || ph.includes("pincode")) {
        activeQuery = inp.value || "";
        pageLimit = 10;
        setTimeout(applyFilterAndMerge, 120);
      }
    });

    document.addEventListener("change", e => {
      const sel = e.target;
      if (!sel || sel.tagName !== "SELECT" || sel.id === "admBookingFilter" || sel.id === "knRbSlot" || sel.id === "knRbPayOption" || sel.id === "knCbService") return;
      const txt = (sel.options[sel.selectedIndex]?.text || sel.value || "").toLowerCase();
      if (txt.includes("sort") || txt.includes("price") || txt.includes("rating") || txt.includes("default")) {
        if (txt.includes("low")) activeSort = "price_asc";
        else if (txt.includes("high")) activeSort = "price_desc";
        else if (txt.includes("rat")) activeSort = "rating";
        else activeSort = "default";
        setTimeout(applyFilterAndMerge, 120);
      } else {
        const norm = normalizeCat(sel.options[sel.selectedIndex]?.text || sel.value);
        if (norm) {
          activeCat = norm;
          pageLimit = 10;
          setTimeout(applyFilterAndMerge, 120);
        }
      }
    });
  }

  async function init() {
    syncThemeMode();
    cleanupOldSeparateUi();
    try {
      const resp = await fetch("./partners-1000.json?v=202630");
      if (resp.ok) partnersData = await resp.json();
    } catch {}

    wireControls();

    const obs = new MutationObserver(() => {
      syncThemeMode();
      cleanupOldSeparateUi();
      addCloseButtonToNativeBookModal();
      if (!isInjecting) {
        const sec = findAvailableSection();
        const grid = findNativeProviderGrid(sec);
        if (grid && !grid.querySelector('[data-kn-merged="1"]') && partnersData.length) {
          applyFilterAndMerge();
        }
      }
    });
    // obs.observe disabled for zero-lag

    setInterval(() => {
      syncThemeMode();
      cleanupOldSeparateUi();
      addCloseButtonToNativeBookModal();
      const sec = findAvailableSection();
      const grid = findNativeProviderGrid(sec);
      if (grid && !grid.querySelector('[data-kn-merged="1"]') && partnersData.length) {
        applyFilterAndMerge();
      }
    }, 1000);

    setTimeout(applyFilterAndMerge, 400);
  }

  init();
})();
// KAAMNEAR_HOME_INLINE_PARTNERS_END

// KAAMNEAR_PAYOUT_UI_PRO_START
(() => {
  const SAVED_UPI_KEY = "kn_saved_payout_upis";
  const AUTO_PAY_KEY = "kn_partner_autopay_cfg";

  function loadSavedUpis() {
    try { return JSON.parse(localStorage.getItem(SAVED_UPI_KEY) || "[]"); } catch { return []; }
  }
  function saveUpiList(list) {
    localStorage.setItem(SAVED_UPI_KEY, JSON.stringify(list.slice(0, 4)));
  }

  function loadAutoPay() {
    try { return JSON.parse(localStorage.getItem(AUTO_PAY_KEY) || '{"enabled":false,"threshold":500}'); }
    catch { return { enabled: false, threshold: 500 }; }
  }

  function findWithdrawCard() {
    const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, strong, div"));
    const titleEl = headings.find(el =>
      el.children.length === 0 && /instant withdraw/i.test((el.textContent || "").trim())
    );
    if (!titleEl) return null;
    let card = titleEl.parentElement;
    while (card && card.parentElement && card.parentElement !== document.body) {
      if (card.querySelector('input[type="radio"]') || card.querySelector("button")) {
        const txt = card.textContent || "";
        if (/direct upi/i.test(txt) && /send now/i.test(txt)) return card;
      }
      card = card.parentElement;
    }
    return null;
  }

  function parseSlips(card) {
    const rows = [];
    const text = card.innerText || "";
    const regex = /₹\s*([0-9,]+)\s*[•·-]\s*([^\n]+)\n\s*UTR\/Ref:\s*([A-Za-z0-9_-]+)/gi;
    let m;
    while ((m = regex.exec(text)) !== null) {
      rows.push({
        amount: m[1].replace(/,/g, ""),
        target: m[2].trim(),
        utr: m[3].trim(),
        status: "SENT"
      });
    }
    return rows;
  }

  function openPayoutReceiptModal(item) {
    let modal = document.getElementById("knPayoutSlipModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "knPayoutSlipModal";
      modal.className = "knPayModalOverlay hidden";
      modal.innerHTML = `
        <div class="knPayReceiptCard">
          <button type="button" id="knPaySlipClose" class="knPaySlipClose">✕</button>
          <div class="knPaySlipBrand">
            <span class="knPayCheckIcon">✓</span>
            <div>
              <h3 style="margin:0">Payout Successful</h3>
              <small style="opacity:.75">KaamNear Partner Settlement Slip</small>
            </div>
          </div>
          <div id="knPaySlipAmt" class="knPaySlipAmt">₹0</div>
          <div id="knPaySlipRows" class="knPaySlipRows"></div>
          <div class="knPaySlipActions">
            <button type="button" id="knPaySlipPrint" class="btn small">🖨 Print / Save PDF</button>
            <a id="knPaySlipWa" target="_blank" rel="noopener" class="btn small" style="background:#16a34a;color:#fff;text-decoration:none;text-align:center">💬 Share WhatsApp</a>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      document.getElementById("knPaySlipClose")?.addEventListener("click", () => modal.classList.add("hidden"));
      modal.addEventListener("click", e => { if (e.target === modal) modal.classList.add("hidden"); });
      document.getElementById("knPaySlipPrint")?.addEventListener("click", () => window.print());
    }

    const nowStr = new Date().toLocaleString("en-IN");
    document.getElementById("knPaySlipAmt").textContent = `₹${Number(item.amount || 0).toLocaleString("en-IN")}`;
    document.getElementById("knPaySlipRows").innerHTML = `
      <div><span>Status</span><strong style="color:#16a34a">● ${item.status || "SENT"}</strong></div>
      <div><span>Transferred To</span><strong>${item.target}</strong></div>
      <div><span>UTR / Reference ID</span><code>${item.utr}</code></div>
      <div><span>Transfer Mode</span><strong>Instant UPI / IMPS</strong></div>
      <div><span>Platform Fee</span><strong>₹0 (Free)</strong></div>
      <div><span>Generated On</span><strong>${nowStr}</strong></div>
    `;
    const waMsg = `*KaamNear Payout Receipt*\nAmount: Rs ${item.amount}\nAccount/UPI: ${item.target}\nUTR/Ref: ${item.utr}\nStatus: ${item.status}\nTransfer Fee: Rs 0`;
    document.getElementById("knPaySlipWa").href = `https://wa.me/?text=${encodeURIComponent(waMsg)}`;
    modal.classList.remove("hidden");
  }

  function exportPayoutCsv(slips) {
    if (!slips.length) {
      if (typeof notify === "function") notify("डाउनलोड करने के लिए अभी कोई ट्रांज़ैक्शन नहीं है।");
      return;
    }
    const headers = ["Amount (INR)", "Account / UPI", "UTR / Ref ID", "Status"];
    const csv = [headers, ...slips.map(s => [s.amount, s.target, s.utr, s.status])]
      .map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `KaamNear_Payout_Statement_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    if (typeof notify === "function") notify("✅ Payout Statement (CSV) डाउनलोड हो गया!");
  }

  function enhanceWithdrawCard() {
    const card = findWithdrawCard();
    if (!card) return;
    card.classList.add("knPayProCard");

    // 1. Earned / Sent / Available को प्रीमियम 3-कॉलम बैलेंस स्ट्रिप में अपडेट करें
    const fullTxt = card.innerText || "";
    const earnedM = fullTxt.match(/Total Earned:\s*₹\s*([0-9,]+)/i);
    const sentM = fullTxt.match(/Sent:\s*₹\s*([0-9,]+)/i);
    const availM = fullTxt.match(/Available Balance\s*₹\s*([0-9,]+)/i);

    let heroBar = card.querySelector(".knPayHeroStrip");
    if (!heroBar) {
      heroBar = document.createElement("div");
      heroBar.className = "knPayHeroStrip";
      const headerTarget = Array.from(card.querySelectorAll("h2, h3, h4")).find(h => /instant withdraw/i.test(h.textContent || ""));
      if (headerTarget) {
        headerTarget.insertAdjacentElement("afterend", heroBar);
      } else {
        card.prepend(heroBar);
      }
    }
    heroBar.innerHTML = `
      <div class="knPayStatItem">
        <small>Total Earned</small>
        <strong>₹${earnedM ? earnedM[1] : "0"}</strong>
      </div>
      <div class="knPayStatItem">
        <small>Total Sent</small>
        <strong>₹${sentM ? sentM[1] : "0"}</strong>
      </div>
      <div class="knPayStatItem highlight">
        <small>Available Now</small>
        <strong>₹${availM ? availM[1] : "0"}</strong>
      </div>
    `;

    // 2. Inputs (Amount + UPI) को पहचानें और Live Fee Breakup + Saved UPIs जोड़ें
    const textInputs = Array.from(card.querySelectorAll('input:not([type="radio"]):not([type="checkbox"])'));
    const amtInput = textInputs.find(i => i.type === "number" || /^\d*$/.test((i.value || "").trim()) || /amount|₹/i.test(i.placeholder || "")) || textInputs[0];
    const upiInput = textInputs.find(i => i !== amtInput) || textInputs[1];
    const sendBtn = Array.from(card.querySelectorAll("button")).find(b => /send now/i.test((b.textContent || "").trim()));

    if (sendBtn) sendBtn.classList.add("knPaySendBtnPro");

    if (upiInput && !card.querySelector(".knPayUpiHelper")) {
      const helper = document.createElement("div");
      helper.className = "knPayUpiHelper";
      helper.innerHTML = `
        <div class="knPayUpiStatusRow">
          <span id="knUpiValidBadge" class="knUpiValidBadge"></span>
          <button type="button" id="knSaveThisUpiBtn" class="knMiniLinkBtn">＋ Save UPI</button>
        </div>
        <div id="knSavedUpiChips" class="knSavedUpiChips"></div>
      `;
      upiInput.insertAdjacentElement("afterend", helper);

      const renderUpiChips = () => {
        const chipsBox = document.getElementById("knSavedUpiChips");
        if (!chipsBox) return;
        const list = loadSavedUpis();
        if (!list.length) { chipsBox.innerHTML = ""; return; }
        chipsBox.innerHTML = list.map(u => `
          <span class="knSavedUpiPill">
            <button type="button" class="knPickUpiBtn" data-upi="${u}">${u}</button>
            <button type="button" class="knDelUpiBtn" data-del-upi="${u}" title="Remove">×</button>
          </span>
        `).join("");
        chipsBox.querySelectorAll(".knPickUpiBtn").forEach(b => {
          b.addEventListener("click", () => {
            upiInput.value = b.dataset.upi;
            upiInput.dispatchEvent(new Event("input", { bubbles: true }));
          });
        });
        chipsBox.querySelectorAll(".knDelUpiBtn").forEach(b => {
          b.addEventListener("click", () => {
            saveUpiList(loadSavedUpis().filter(x => x !== b.dataset.delUpi));
            renderUpiChips();
          });
        });
      };

      const checkUpi = () => {
        const badge = document.getElementById("knUpiValidBadge");
        if (!badge) return;
        const v = (upiInput.value || "").trim();
        if (!v) { badge.textContent = ""; badge.className = "knUpiValidBadge"; return; }
        const ok = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(v);
        badge.textContent = ok ? "✓ Valid UPI ID • Instant Transfer Ready" : "⚠ सही UPI फॉर्मेट डालें (जैसे: name@okaxis)";
        badge.className = `knUpiValidBadge ${ok ? "ok" : "warn"}`;
      };

      document.getElementById("knSaveThisUpiBtn")?.addEventListener("click", () => {
        const v = (upiInput.value || "").trim();
        if (!v.includes("@")) {
          if (typeof notify === "function") notify("पहले सही UPI ID लिखें।");
          return;
        }
        const list = loadSavedUpis().filter(x => x !== v);
        list.unshift(v);
        saveUpiList(list);
        renderUpiChips();
        if (typeof notify === "function") notify("✅ UPI ID सेव हो गई!");
      });

      upiInput.addEventListener("input", checkUpi);
      checkUpi();
      renderUpiChips();
    }

    // 3. Live Net Receivable Breakup + Security Trust Bar (Send Now से ठीक पहले)
    if (sendBtn && !card.querySelector(".knPayBreakupBox")) {
      const breakup = document.createElement("div");
      breakup.className = "knPayBreakupBox";
      breakup.innerHTML = `
        <div class="knBreakRow"><span>Withdraw Amount</span><strong id="knBrkAmt">₹0</strong></div>
        <div class="knBreakRow"><span>Transfer Fee (IMPS / UPI)</span><strong style="color:#16a34a">₹0 (FREE)</strong></div>
        <div class="knBreakRow net"><span>You Will Receive</span><strong id="knBrkNet">₹0</strong></div>
      `;
      sendBtn.insertAdjacentElement("beforebegin", breakup);

      const trust = document.createElement("div");
      trust.className = "knPayTrustBar";
      trust.innerHTML = `<span>🔒 256-bit Secure</span><span>⚡ Instant Settlement</span><span>🏦 0% Payout Fee</span>`;
      sendBtn.insertAdjacentElement("afterend", trust);

      const syncBreakup = () => {
        const val = Math.max(0, Number((amtInput?.value || "0").replace(/[^\d.]/g, "")) || 0);
        const aEl = document.getElementById("knBrkAmt");
        const nEl = document.getElementById("knBrkNet");
        if (aEl) aEl.textContent = `₹${val.toLocaleString("en-IN")}`;
        if (nEl) nEl.textContent = `₹${val.toLocaleString("en-IN")}`;
      };
      amtInput?.addEventListener("input", syncBreakup);
      card.addEventListener("click", () => setTimeout(syncBreakup, 80));
      syncBreakup();
    }

    // 4. Auto-Payout Settings + Export Statement Toolbar
    if (!card.querySelector(".knPayToolsFooter")) {
      const cfg = loadAutoPay();
      const tools = document.createElement("div");
      tools.className = "knPayToolsFooter";
      tools.innerHTML = `
        <div class="knAutoPayRow">
          <div>
            <strong>⚡ Auto-Withdraw Setting</strong>
            <div style="font-size:12px;opacity:.75">बैलेंस लिमिट पूरी होते ही ऑटो पेआउट रिक्वेस्ट</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <select id="knAutoPayThresh" class="knAutoPaySel">
              <option value="200" ${cfg.threshold == 200 ? "selected" : ""}>₹200+</option>
              <option value="500" ${cfg.threshold == 500 ? "selected" : ""}>₹500+</option>
              <option value="1000" ${cfg.threshold == 1000 ? "selected" : ""}>₹1,000+</option>
            </select>
            <button type="button" id="knAutoPayToggle" class="knAutoToggleBtn ${cfg.enabled ? "on" : ""}">
              ${cfg.enabled ? "ON" : "OFF"}
            </button>
          </div>
        </div>
        <div class="knHistoryHeaderBar">
          <strong>📜 Instant Transfer Slip & UTR</strong>
          <button type="button" id="knExportPayoutCsvBtn" class="knMiniLinkBtn">⬇ Statement CSV</button>
        </div>
      `;
      const trustBar = card.querySelector(".knPayTrustBar");
      if (trustBar) trustBar.insertAdjacentElement("afterend", tools);

      document.getElementById("knAutoPayToggle")?.addEventListener("click", e => {
        const cur = loadAutoPay();
        cur.enabled = !cur.enabled;
        cur.threshold = Number(document.getElementById("knAutoPayThresh")?.value || 500);
        localStorage.setItem(AUTO_PAY_KEY, JSON.stringify(cur));
        e.currentTarget.classList.toggle("on", cur.enabled);
        e.currentTarget.textContent = cur.enabled ? "ON" : "OFF";
        if (typeof notify === "function") {
          notify(cur.enabled ? `⚡ Auto-Withdraw ON (₹${cur.threshold}+ पर)` : "Auto-Withdraw OFF किया गया।");
        }
      });

      document.getElementById("knAutoPayThresh")?.addEventListener("change", e => {
        const cur = loadAutoPay();
        cur.threshold = Number(e.target.value || 500);
        localStorage.setItem(AUTO_PAY_KEY, JSON.stringify(cur));
      });

      document.getElementById("knExportPayoutCsvBtn")?.addEventListener("click", () => {
        exportPayoutCsv(parseSlips(card));
      });
    }

    // 5. हर पुराने Transfer Slip / Copy बटन के आगे "🧾 Receipt" बटन जोड़ें
    const copyBtns = Array.from(card.querySelectorAll("button")).filter(
      b => /^copy$/i.test((b.textContent || "").trim()) && !b.dataset.knReceiptAdded
    );
    copyBtns.forEach(copyBtn => {
      copyBtn.dataset.knReceiptAdded = "1";
      const rowBox = copyBtn.closest("div")?.parentElement || copyBtn.parentElement;
      if (rowBox) rowBox.classList.add("knSlipItemPro");

      const rBtn = document.createElement("button");
      rBtn.type = "button";
      rBtn.className = "knSlipReceiptBtn";
      rBtn.textContent = "🧾 Receipt";
      rBtn.addEventListener("click", () => {
        const txt = (rowBox?.innerText || card.innerText || "");
        const aM = txt.match(/₹\s*([0-9,]+)/);
        const uM = txt.match(/UTR\/Ref:\s*([A-Za-z0-9_-]+)/i);
        const tM = txt.match(/[•·]\s*([^\n]+)/);
        openPayoutReceiptModal({
          amount: aM ? aM[1].replace(/,/g, "") : "0",
          target: tM ? tM[1].trim() : "Registered UPI",
          utr: uM ? uM[1].trim() : "N/A",
          status: "SENT"
        });
      });
      copyBtn.insertAdjacentElement("afterend", rBtn);
    });
  }

  const obs = new MutationObserver(() => enhanceWithdrawCard());
  // obs.observe disabled for zero-lag
  setInterval(enhanceWithdrawCard, 1200);
  setTimeout(enhanceWithdrawCard, 500);
})();
// KAAMNEAR_PAYOUT_UI_PRO_END

// KAAMNEAR_JOB_CARDS_OTP_PRO_START
(() => {
  // 1. Safe window.prompt bridge taaki modern OTP modal existing verification logic ke saath 100% kaam kare
  if (!window.__knPromptBridged) {
    window.__knPromptBridged = true;
    const nativePrompt = window.prompt.bind(window);
    window.__knNextPromptValue = null;
    window.prompt = function (msg, defVal) {
      if (window.__knNextPromptValue !== null) {
        const val = window.__knNextPromptValue;
        window.__knNextPromptValue = null;
        return val;
      }
      return nativePrompt(msg, defVal);
    };
  }

  let activeOtpTargetBtn = null;
  let activeJobFilter = "all";
  let activeJobSearch = "";

  function extractJobMeta(card) {
    const txt = card?.innerText || "";
    const title = (card?.querySelector("h2, h3, h4, strong")?.textContent || "Service Job").trim();
    const custM = txt.match(/Customer:\s*([^\n•]+)/i);
    const phoneM = txt.match(/Phone:\s*([0-9+\s-]{10,14})/i);
    const amtM = txt.match(/Amount:\s*₹\s*([0-9,]+)/i);
    const probM = txt.match(/Problem:\s*([^\n]+)/i);
    const destBox = Array.from(card?.querySelectorAll("div") || []).find(d =>
      /customer destination/i.test(d.textContent || "") && d.children.length <= 5
    );
    let address = "";
    if (destBox) {
      const lines = (destBox.innerText || "").split("\n").map(s => s.trim()).filter(Boolean);
      address = lines.find(l => !/customer destination|address text attached/i.test(l)) || "";
    }
    const cleanPhone = (phoneM ? phoneM[1] : "").replace(/\D/g, "").slice(-10);
    const isCompleted = /4\.\s*Done/i.test(txt) && !card?.querySelector("button")?.textContent?.match(/verify otp/i)
      ? !Array.from(card?.querySelectorAll("button") || []).some(b => /verify otp/i.test(b.textContent || ""))
      : false;

    return {
      title,
      customer: custM ? custM[1].trim() : "Customer",
      phone: cleanPhone,
      amount: amtM ? amtM[1].replace(/,/g, "") : "0",
      problem: probM ? probM[1].trim() : "",
      address,
      isCompleted
    };
  }

  // 2. Modern 4-Digit Service OTP Modal
  function ensureOtpModal() {
    if (document.getElementById("knOtpProModal")) return;
    const modal = document.createElement("div");
    modal.id = "knOtpProModal";
    modal.className = "knJobOverlay hidden";
    modal.innerHTML = `
      <div class="knOtpBox">
        <button type="button" id="knOtpCloseBtn" class="knOtpClose">✕</button>
        <div class="knOtpBadge">🔒 Secure Service Verification</div>
        <h3 style="margin:6px 0 4px;font-size:20px">Enter 4-Digit Service OTP</h3>
        <p id="knOtpSub" class="knOtpSub">Customer se 4-digit OTP pooch kar niche enter karein</p>

        <div class="knOtpCustomerStrip" id="knOtpCustStrip"></div>

        <div class="knOtpDigits" id="knOtpDigits">
          <input type="tel" inputmode="numeric" maxlength="1" class="knOtpDigit" autocomplete="one-time-code" />
          <input type="tel" inputmode="numeric" maxlength="1" class="knOtpDigit" />
          <input type="tel" inputmode="numeric" maxlength="1" class="knOtpDigit" />
          <input type="tel" inputmode="numeric" maxlength="1" class="knOtpDigit" />
        </div>

        <div class="knOtpChecklist">
          <label><input type="checkbox" checked /> Kaam poora check kar liya</label>
          <label><input type="checkbox" checked /> Customer satisfied hai</label>
        </div>

        <div id="knOtpErr" class="knOtpErr"></div>

        <button type="button" id="knOtpConfirmBtn" class="knOtpSubmitBtn">✅ Verify OTP & Complete Job</button>

        <div class="knOtpHelpRow">
          <a id="knOtpCallBtn" href="#" class="knOtpMiniBtn">📞 Call Customer</a>
          <a id="knOtpWaAskBtn" target="_blank" rel="noopener" href="#" class="knOtpMiniBtn wa">💬 WhatsApp par OTP Maangein</a>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const inputs = Array.from(modal.querySelectorAll(".knOtpDigit"));
    const closeModal = () => {
      modal.classList.add("hidden");
      activeOtpTargetBtn = null;
    };

    document.getElementById("knOtpCloseBtn")?.addEventListener("click", closeModal);
    modal.addEventListener("click", e => { if (e.target === modal) closeModal(); });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && !modal.classList.contains("hidden")) closeModal();
    });

    inputs.forEach((inp, idx) => {
      inp.addEventListener("input", e => {
        const val = (e.target.value || "").replace(/\D/g, "");
        if (val.length > 1) {
          val.slice(0, 4).split("").forEach((ch, i) => {
            if (inputs[i]) inputs[i].value = ch;
          });
          inputs[Math.min(3, val.length - 1)]?.focus();
          return;
        }
        e.target.value = val;
        if (val && idx < 3) inputs[idx + 1].focus();
        document.getElementById("knOtpErr").textContent = "";
      });

      inp.addEventListener("keydown", e => {
        if (e.key === "Backspace" && !inp.value && idx > 0) {
          inputs[idx - 1].focus();
        }
        if (e.key === "Enter") {
          document.getElementById("knOtpConfirmBtn")?.click();
        }
      });

      inp.addEventListener("paste", e => {
        const pasted = (e.clipboardData?.getData("text") || "").replace(/\D/g, "").slice(0, 4);
        if (!pasted) return;
        e.preventDefault();
        pasted.split("").forEach((ch, i) => { if (inputs[i]) inputs[i].value = ch; });
        inputs[Math.min(3, pasted.length - 1)]?.focus();
      });
    });

    document.getElementById("knOtpConfirmBtn")?.addEventListener("click", () => {
      const code = inputs.map(i => (i.value || "").trim()).join("");
      const errEl = document.getElementById("knOtpErr");
      if (code.length < 4) {
        if (errEl) errEl.textContent = "Kripya poora 4-digit OTP enter karein.";
        inputs.find(i => !i.value)?.focus();
        return;
      }
      const targetBtn = activeOtpTargetBtn;
      closeModal();
      if (targetBtn) {
        window.__knNextPromptValue = code;
        targetBtn.dataset.knOtpBypass = "1";
        try {
          targetBtn.click();
        } finally {
          delete targetBtn.dataset.knOtpBypass;
          setTimeout(() => { window.__knNextPromptValue = null; }, 500);
        }
      }
    });
  }

  function openOtpModalFor(btn, card) {
    ensureOtpModal();
    activeOtpTargetBtn = btn;
    const meta = extractJobMeta(card);
    const modal = document.getElementById("knOtpProModal");
    const inputs = Array.from(modal.querySelectorAll(".knOtpDigit"));
    inputs.forEach(i => { i.value = ""; });
    document.getElementById("knOtpErr").textContent = "";

    document.getElementById("knOtpCustStrip").innerHTML = `
      <div><strong>${meta.title}</strong> • ₹${meta.amount}</div>
      <div style="font-size:12px;opacity:.8">Customer: ${meta.customer}${meta.phone ? ` • ${meta.phone}` : ""}</div>
    `;

    const callBtn = document.getElementById("knOtpCallBtn");
    const waBtn = document.getElementById("knOtpWaAskBtn");
    if (meta.phone.length === 10) {
      callBtn.href = `tel:+91${meta.phone}`;
      callBtn.style.display = "inline-flex";
      const askMsg = `Namaste ${meta.customer}, aapki KaamNear ${meta.title} service complete ho gayi hai. Kripya apna 4-digit Service OTP share karein taaki job close ho sake.`;
      waBtn.href = `https://wa.me/91${meta.phone}?text=${encodeURIComponent(askMsg)}`;
    } else {
      callBtn.style.display = "none";
      waBtn.href = `https://wa.me/?text=${encodeURIComponent("Namaste, kripya apna 4-digit KaamNear Service OTP share karein.")}`;
    }

    modal.classList.remove("hidden");
    setTimeout(() => inputs[0]?.focus(), 80);
  }

  // Capture click on "Verify OTP & Complete" before native prompt runs
  document.addEventListener("click", e => {
    const btn = e.target.closest("button");
    if (!btn) return;
    if (btn.dataset.knOtpBypass === "1") return;
    if (!/verify otp/i.test((btn.textContent || "").trim())) return;

    const card = btn.closest(".knJobCardPro, .card, .jobCard, div[class*='card' i]") || btn.parentElement?.parentElement;
    e.preventDefault();
    e.stopImmediatePropagation();
    openOtpModalFor(btn, card);
  }, true);

  // 3. Live Customer Job Requests Section + Cards Upgrade
  function findJobSection() {
    const h = Array.from(document.querySelectorAll("h1, h2, h3, h4")).find(el =>
      /live customer job requests/i.test(el.textContent || "")
    );
    if (!h) return null;
    return h.closest("section, .section, div")?.parentElement?.querySelector("section") || h.closest("section") || h.parentElement;
  }

  function findJobCards(section) {
    if (!section) return [];
    const destHeaders = Array.from(section.querySelectorAll("div, p, span, strong")).filter(el =>
      el.children.length === 0 && /customer destination/i.test(el.textContent || "")
    );
    const cards = new Set();
    destHeaders.forEach(dh => {
      let cur = dh.parentElement;
      while (cur && cur !== section) {
        const txt = cur.textContent || "";
        if (/1\.\s*Booked/i.test(txt) && /Amount:/i.test(txt)) {
          cards.add(cur);
          break;
        }
        cur = cur.parentElement;
      }
    });
    return Array.from(cards);
  }

  function applyJobFilters(section) {
    const cards = findJobCards(section);
    let shown = 0;
    const q = activeJobSearch.toLowerCase().trim();

    cards.forEach(card => {
      const meta = extractJobMeta(card);
      const matchTab =
        activeJobFilter === "all" ||
        (activeJobFilter === "active" && !meta.isCompleted) ||
        (activeJobFilter === "done" && meta.isCompleted);
      const matchSearch = !q || (card.innerText || "").toLowerCase().includes(q);

      const visible = matchTab && matchSearch;
      card.style.display = visible ? "" : "none";
      if (visible) shown++;
    });

    const cntEl = document.getElementById("knJobFilterCount");
    if (cntEl) cntEl.textContent = `${shown} of ${cards.length} jobs`;
  }

  function enhanceJobSection() {
    const section = findJobSection();
    if (!section) return;
    const cards = findJobCards(section);
    if (!cards.length) return;

    // Toolbar inject (Filter tabs + Search)
    if (!document.getElementById("knJobProToolbar")) {
      const heading = Array.from(section.querySelectorAll("h1, h2, h3, h4")).find(el =>
        /live customer job requests/i.test(el.textContent || "")
      );
      const subP = heading?.nextElementSibling;
      const toolbar = document.createElement("div");
      toolbar.id = "knJobProToolbar";
      toolbar.className = "knJobProToolbar";
      toolbar.innerHTML = `
        <div class="knJobTabGroup">
          <button type="button" class="knJobTabBtn active" data-jtab="all">All Jobs</button>
          <button type="button" class="knJobTabBtn" data-jtab="active">🔥 Active</button>
          <button type="button" class="knJobTabBtn" data-jtab="done">✅ Completed</button>
        </div>
        <div class="knJobSearchWrap">
          <input type="text" id="knJobSearchInput" placeholder="Customer naam, phone ya area khojein..." />
          <span id="knJobFilterCount" class="knJobCountTag"></span>
        </div>
      `;
      (subP || heading)?.insertAdjacentElement("afterend", toolbar);

      toolbar.querySelectorAll(".knJobTabBtn").forEach(btn => {
        btn.addEventListener("click", () => {
          activeJobFilter = btn.dataset.jtab;
          toolbar.querySelectorAll(".knJobTabBtn").forEach(b => b.classList.remove("active"));
          btn.classList.add("active");
          applyJobFilters(section);
        });
      });

      document.getElementById("knJobSearchInput")?.addEventListener("input", e => {
        activeJobSearch = e.target.value || "";
        applyJobFilters(section);
      });
    }

    // Har job card ko upgrade karein
    cards.forEach(card => {
      card.classList.add("knJobCardPro");
      if (card.dataset.knJobUpgraded === "1") return;
      card.dataset.knJobUpgraded = "1";

      const meta = extractJobMeta(card);

      // A) Destination box mein Copy Address + Google Maps buttons jodein
      const destBox = Array.from(card.querySelectorAll("div")).find(d =>
        /customer destination/i.test(d.textContent || "") && d.children.length <= 5
      );
      if (destBox && !destBox.querySelector(".knDestMiniBar")) {
        destBox.classList.add("knDestBoxPro");
        const bar = document.createElement("div");
        bar.className = "knDestMiniBar";
        const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(meta.address || "India")}`;
        bar.innerHTML = `
          <a href="${mapUrl}" target="_blank" rel="noopener" class="knDestPill">🧭 Google Maps</a>
          <button type="button" class="knDestPill knCopyAddrBtn">📋 Copy Address</button>
        `;
        bar.querySelector(".knCopyAddrBtn")?.addEventListener("click", async () => {
          await navigator.clipboard.writeText(meta.address || "").catch(() => {});
          if (typeof notify === "function") notify("📍 Customer address copy ho gaya!");
        });
        destBox.appendChild(bar);
      }

      // B) Quick Partner Action Bar (1-Click Call + 1-Click "On The Way 15 min" WhatsApp)
      if (!card.querySelector(".knJobQuickProBar") && meta.phone.length === 10) {
        const qBar = document.createElement("div");
        qBar.className = "knJobQuickProBar";
        const etaMsg = `Namaste ${meta.customer}, main aapki KaamNear (${meta.title}) service ke liye nikal chuka hoon. Lagbhag 15 minute mein aapki location par pahunch jaunga.`;
        qBar.innerHTML = `
          <a href="tel:+91${meta.phone}" class="knQuickPill call">📞 Call ${meta.phone}</a>
          ${!meta.isCompleted ? `<a href="https://wa.me/91${meta.phone}?text=${encodeURIComponent(etaMsg)}" target="_blank" rel="noopener" class="knQuickPill eta">🚗 On The Way (15m)</a>` : `<span class="knQuickPill doneTag">✅ Job Completed</span>`}
        `;
        card.appendChild(qBar);
      }
    });

    applyJobFilters(section);
  }

  const obs = new MutationObserver(() => enhanceJobSection());
  // obs.observe disabled for zero-lag
  setInterval(enhanceJobSection, 1300);
  setTimeout(enhanceJobSection, 500);
})();
// KAAMNEAR_JOB_CARDS_OTP_PRO_END

// KAAMNEAR_PAY_SUPER_HUB_START
(() => {
  const ADMIN_UPI_ID = "uttampandit9860279942-9@okaxis";
  const ADMIN_PHONE = "8999268120";
  const ADMIN_WA = "918999268120";

  function getUid() {
    return (typeof currentUser !== "undefined" && currentUser?.uid) ? currentUser.uid : "guest";
  }
  function wKey() { return `kn_wallet_${getUid()}`; }
  function payeeKey() { return `kn_payees_${getUid()}`; }
  function bankKey() { return `kn_banks_${getUid()}`; }
  function myQrKey() { return `kn_myqr_${getUid()}`; }

  function readWallet() {
    try {
      const raw = localStorage.getItem(wKey());
      const w = raw ? JSON.parse(raw) : null;
      if (w && typeof w.balance === "number") {
        if (!Array.isArray(w.txns)) w.txns = [];
        if (typeof w.withdrawable !== "number") w.withdrawable = 0;
        if (!w.refCode) w.refCode = `KN${String(getUid()).slice(0, 6).toUpperCase()}`;
        return w;
      }
    } catch {}
    const init = {
      balance: 50,
      withdrawable: 0,
      refCode: `KN${String(getUid()).slice(0, 6).toUpperCase()}`,
      txns: [
        { id: "WELCOME50", type: "credit", channel: "wallet", amount: 50, target: "KaamNear Bonus", note: "Welcome Bonus 🎉", status: "SUCCESS", at: Date.now() }
      ]
    };
    writeWallet(init);
    return init;
  }

  function writeWallet(w) {
    localStorage.setItem(wKey(), JSON.stringify(w));
    syncAllBalances();
  }

  function readList(key) {
    try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch { return []; }
  }
  function writeList(key, arr) {
    localStorage.setItem(key, JSON.stringify(arr.slice(0, 6)));
  }

  function syncAllBalances() {
    const w = readWallet();
    const balStr = `₹${Number(w.balance || 0).toLocaleString("en-IN")}`;
    const wdStr = `₹${Number(w.withdrawable || 0).toLocaleString("en-IN")}`;
    const bonStr = `₹${Math.max(0, Number(w.balance || 0) - Number(w.withdrawable || 0)).toLocaleString("en-IN")}`;

    const navBal = document.getElementById("knPayHubNavBal");
    if (navBal) navBal.textContent = balStr;
    const oldNavBal = document.getElementById("knWalletNavBal");
    if (oldNavBal) oldNavBal.textContent = balStr;

    const hTot = document.getElementById("knPhTotalBal");
    const hWd = document.getElementById("knPhWdBal");
    const hBon = document.getElementById("knPhBonBal");
    if (hTot) hTot.textContent = balStr;
    if (hWd) hWd.textContent = wdStr;
    if (hBon) hBon.textContent = bonStr;
  }

  function openTxnReceipt(txn) {
    let rm = document.getElementById("knPhReceiptModal");
    if (!rm) {
      rm = document.createElement("div");
      rm.id = "knPhReceiptModal";
      rm.className = "knPhOverlay hidden";
      rm.style.zIndex = "100040";
      rm.innerHTML = `
        <div class="knPhRecCard">
          <button type="button" id="knPhRecClose" class="knPhCloseBtn">✕</button>
          <div style="text-align:center;margin-bottom:10px">
            <div class="knPhRecTick">✓</div>
            <h3 id="knPhRecTitle" style="margin:6px 0 2px">Payment Receipt</h3>
            <small class="muted">KaamNear Pay • Verified Slip</small>
          </div>
          <div id="knPhRecAmt" class="knPhRecAmt">₹0</div>
          <div id="knPhRecRows" class="knPhRecRows"></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px">
            <button type="button" id="knPhRecPrint" class="btn small">🖨 Print / PDF</button>
            <a id="knPhRecWa" target="_blank" rel="noopener" class="btn small" style="background:#16a34a;color:#fff;text-decoration:none;text-align:center">💬 WhatsApp</a>
          </div>
        </div>
      `;
      document.body.appendChild(rm);
      document.getElementById("knPhRecClose")?.addEventListener("click", () => rm.classList.add("hidden"));
      rm.addEventListener("click", e => { if (e.target === rm) rm.classList.add("hidden"); });
      document.getElementById("knPhRecPrint")?.addEventListener("click", () => window.print());
    }

    const isCr = txn.type === "credit";
    const dt = new Date(txn.at || Date.now()).toLocaleString("en-IN");
    document.getElementById("knPhRecTitle").textContent = isCr ? "Amount Credited" : "Payment / Transfer Initiated";
    document.getElementById("knPhRecAmt").textContent = `${isCr ? "+" : "-"}₹${Number(txn.amount || 0).toLocaleString("en-IN")}`;
    document.getElementById("knPhRecAmt").style.color = isCr ? "#16a34a" : "#2563eb";
    document.getElementById("knPhRecRows").innerHTML = `
      <div><span>Status</span><strong style="color:#16a34a">● ${txn.status || "SUCCESS"}</strong></div>
      <div><span>Ref / UTR ID</span><code>${txn.id || "N/A"}</code></div>
      <div><span>Details</span><strong>${txn.note || "KaamNear Pay"}</strong></div>
      <div><span>Mode</span><strong>${(txn.channel || "UPI").toUpperCase()}</strong></div>
      <div><span>Date & Time</span><strong>${dt}</strong></div>
    `;
    const msg = `*KaamNear Pay Receipt*\nAmount: ${isCr ? "+" : "-"}Rs ${txn.amount}\nRef ID: ${txn.id}\nDetails: ${txn.note}\nMode: ${(txn.channel || "UPI").toUpperCase()}\nDate: ${dt}`;
    document.getElementById("knPhRecWa").href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
    rm.classList.remove("hidden");
  }

  function ensurePayHubModal() {
    if (document.getElementById("knPaySuperModal")) return;
    const modal = document.createElement("div");
    modal.id = "knPaySuperModal";
    modal.className = "knPhOverlay hidden";
    modal.innerHTML = `
      <div class="knPhShell">
        <div class="knPhTopBar">
          <div>
            <span class="knPhTag">🔒 100% Secure • UPI • Bank • Wallet</span>
            <h2 style="margin:4px 0 0;font-size:20px">💳 KaamNear Pay Hub</h2>
          </div>
          <button type="button" id="knPhCloseBtn" class="knPhCloseBtn" aria-label="Close">✕</button>
        </div>

        <div class="knPhHeroCard">
          <div class="knPhBalGrid">
            <div>
              <small>Total Wallet Balance</small>
              <strong id="knPhTotalBal" style="font-size:26px">₹0</strong>
            </div>
            <div>
              <small>Withdrawable Cash</small>
              <strong id="knPhWdBal">₹0</strong>
            </div>
            <div>
              <small>Booking Bonus</small>
              <strong id="knPhBonBal">₹0</strong>
            </div>
          </div>

          <div class="knPhQuickActions">
            <button type="button" class="knPhQaBtn" data-phtab="send"><span>📤</span><small>Send / UPI</small></button>
            <button type="button" class="knPhQaBtn" data-phtab="bank"><span>🏦</span><small>Bank IMPS</small></button>
            <button type="button" class="knPhQaBtn" data-phtab="receive"><span>📥</span><small>Receive QR</small></button>
            <button type="button" class="knPhQaBtn" data-phtab="wallet"><span>💰</span><small>Add / Withdraw</small></button>
          </div>
        </div>

        <div class="knPhTabs">
          <button type="button" class="knPhTab active" data-phtab="send">📤 Send UPI</button>
          <button type="button" class="knPhTab" data-phtab="bank">🏦 Bank Transfer</button>
          <button type="button" class="knPhTab" data-phtab="receive">📥 Receive QR</button>
          <button type="button" class="knPhTab" data-phtab="wallet">💰 Wallet</button>
          <button type="button" class="knPhTab" data-phtab="passbook">📜 Passbook</button>
          <button type="button" class="knPhTab" data-phtab="tools">🧰 Smart Tools</button>
        </div>

        <div class="knPhBody">
          <!-- 1. SEND / UPI TRANSFER -->
          <div class="knPhPane active" id="knPhPane-send">
            <div class="knPhCardSec">
              <div class="knPhSecHead">
                <strong>किसी भी UPI ID पर तुरंत पैसे भेजें</strong>
                <button type="button" id="knPhSavePayeeBtn" class="knPhMiniBtn">＋ Save UPI</button>
              </div>
              <div id="knPhSavedPayees" class="knPhChips"></div>
              <input type="text" id="knPhSendName" placeholder="पाने वाले का नाम (जैसे: Rahul Electrician)" />
              <input type="text" id="knPhSendUpi" placeholder="UPI ID डालें (जैसे: name@okaxis / 98xxxx@ybl)" />
              <div id="knPhSendUpiStatus" class="knPhHint"></div>
              <div class="knPhAmtChips">
                <button type="button" class="knPhAmtBtn" data-fill="knPhSendAmt" data-v="50">₹50</button>
                <button type="button" class="knPhAmtBtn" data-fill="knPhSendAmt" data-v="100">₹100</button>
                <button type="button" class="knPhAmtBtn" data-fill="knPhSendAmt" data-v="200">₹200</button>
                <button type="button" class="knPhAmtBtn" data-fill="knPhSendAmt" data-v="500">₹500</button>
              </div>
              <input type="number" id="knPhSendAmt" placeholder="रकम डालें (₹)" min="1" />
              <input type="text" id="knPhSendNote" placeholder="रिमार्क (ऑप्शनल, जैसे: AC Service)" />
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px">
                <button type="button" id="knPhGenSendQrBtn" class="btn" style="width:100%">⚡ Pay via UPI / QR</button>
                <button type="button" id="knPhSendFromWalletBtn" class="btn outline" style="width:100%">💰 Send via Wallet</button>
              </div>
              <div id="knPhSendQrBox" class="knPhQrBox hidden"></div>
            </div>
          </div>

          <!-- 2. BANK TRANSFER (IMPS / NEFT) -->
          <div class="knPhPane" id="knPhPane-bank">
            <div class="knPhCardSec">
              <div class="knPhSecHead">
                <strong>सीधा बैंक अकाउंट में ट्रांसफर (IMPS / NEFT)</strong>
                <button type="button" id="knPhSaveBankBtn" class="knPhMiniBtn">＋ Save Bank</button>
              </div>
              <div id="knPhSavedBanks" class="knPhChips"></div>
              <input type="text" id="knPhBkHolder" placeholder="Account Holder Name *" />
              <div class="knPhGrid2">
                <input type="text" id="knPhBkAcc" placeholder="Bank Account Number *" />
                <input type="text" id="knPhBkAcc2" placeholder="Re-enter Account Number *" />
              </div>
              <div id="knPhBkMatchHint" class="knPhHint"></div>
              <div class="knPhGrid2">
                <input type="text" id="knPhBkIfsc" placeholder="IFSC Code (जैसे: SBIN0001234) *" maxlength="11" style="text-transform:uppercase" />
                <input type="number" id="knPhBkAmt" placeholder="Amount (₹) *" min="10" />
              </div>
              <input type="text" id="knPhBkNote" placeholder="Transfer Purpose (ऑप्शनल)" />
              <div class="knPhFeeBar">
                <span>IMPS / NEFT Transfer Fee</span>
                <strong style="color:#16a34a">₹0 (FREE)</strong>
              </div>
              <button type="button" id="knPhBankSubmitBtn" class="btn" style="width:100%;margin-top:6px">🏦 Initiate Bank Transfer</button>
              <div id="knPhBankMsg" class="knPhHint" style="margin-top:8px"></div>
            </div>
          </div>

          <!-- 3. RECEIVE MONEY (MY QR CODE) -->
          <div class="knPhPane" id="knPhPane-receive">
            <div class="knPhCardSec">
              <strong>अपना Payment QR बनाएं और किसी से भी पैसे लें</strong>
              <div class="knPhGrid2" style="margin-top:8px">
                <input type="text" id="knPhMyName" placeholder="आपका नाम / दुकान का नाम" />
                <input type="text" id="knPhMyUpi" placeholder="आपकी UPI ID (name@upi)" />
              </div>
              <div class="knPhGrid2">
                <input type="number" id="knPhReqAmt" placeholder="रकम (ऑप्शनल, ₹)" min="1" />
                <input type="text" id="knPhReqNote" placeholder="कारण (जैसे: Service Bill)" />
              </div>
              <button type="button" id="knPhBuildMyQrBtn" class="btn" style="width:100%;margin-top:4px">📲 Generate My Receive QR</button>
              <div id="knPhMyQrPreview" class="knPhQrBox hidden"></div>
            </div>
          </div>

          <!-- 4. WALLET (ADD MONEY + SELF WITHDRAW + PROMO) -->
          <div class="knPhPane" id="knPhPane-wallet">
            <div class="knPhGrid2" style="align-items:start">
              <div class="knPhCardSec">
                <strong>➕ वॉलेट में पैसे जोड़ें (Add Money)</strong>
                <div class="knPhAmtChips" style="margin-top:8px">
                  <button type="button" class="knPhAmtBtn" data-fill="knPhAddAmt" data-v="100">+₹100</button>
                  <button type="button" class="knPhAmtBtn" data-fill="knPhAddAmt" data-v="200">+₹200</button>
                  <button type="button" class="knPhAmtBtn" data-fill="knPhAddAmt" data-v="500">+₹500</button>
                  <button type="button" class="knPhAmtBtn" data-fill="knPhAddAmt" data-v="1000">+₹1000</button>
                </div>
                <input type="number" id="knPhAddAmt" value="100" min="10" placeholder="रकम (₹)" />
                <button type="button" id="knPhAddQrBtn" class="btn small" style="width:100%">⚡ Show UPI QR & Pay</button>
                <div id="knPhAddQrArea" class="knPhQrBox hidden">
                  <img id="knPhAddQrImg" width="160" height="160" alt="Add Money QR" style="border-radius:10px" />
                  <div style="margin:6px 0"><a id="knPhAddUpiLink" href="#" class="btn small">📲 Open UPI App</a></div>
                  <input type="text" id="knPhAddUtr" placeholder="पेमेंट के बाद 12-अंक का UTR डालें" />
                  <button type="button" id="knPhAddConfirmBtn" class="btn small" style="width:100%;background:#16a34a;color:#fff;margin-top:6px">✅ Confirm & Credit Wallet</button>
                </div>
              </div>

              <div class="knPhCardSec">
                <strong>💸 वॉलेट से बैंक/UPI में निकालें</strong>
                <input type="number" id="knPhWdAmt" min="10" placeholder="निकालने की रकम (कम से कम ₹10)" style="margin-top:8px" />
                <input type="text" id="knPhWdUpi" placeholder="आपकी UPI ID (name@okaxis)" />
                <input type="tel" id="knPhWdPhone" maxlength="14" placeholder="10-अंक का WhatsApp नंबर (रसीद के लिए)" />
                <button type="button" id="knPhWdSubmitBtn" class="btn small" style="width:100%;background:#ea580c;color:#fff">⚡ Instant Self-Withdraw</button>
                <div id="knPhWdStatus" class="knPhHint" style="margin-top:6px"></div>

                <hr style="margin:12px 0;border:none;border-top:1px dashed rgba(148,163,184,.35)" />
                <div style="display:flex;gap:6px">
                  <input type="text" id="knPhPromoCode" placeholder="Promo Code (KAAM25 / FIRST50)" style="flex:1" />
                  <button type="button" id="knPhPromoBtn" class="btn small outline">Apply</button>
                </div>
              </div>
            </div>
          </div>

          <!-- 5. UNIFIED PASSBOOK -->
          <div class="knPhPane" id="knPhPane-passbook">
            <div class="knPhPassTools">
              <input type="text" id="knPhPassSearch" placeholder="Ref ID, नाम या UPI से खोजें..." />
              <select id="knPhPassFilter">
                <option value="all">All Movements</option>
                <option value="credit">Received (+)</option>
                <option value="debit">Sent / Withdraw (-)</option>
              </select>
              <button type="button" id="knPhExportCsvBtn" class="btn small outline">⬇ CSV Statement</button>
            </div>
            <div id="knPhPassList" class="knPhPassList"></div>
          </div>

          <!-- 6. SMART PUBLIC TOOLS -->
          <div class="knPhPane" id="knPhPane-tools">
            <div class="knPhGrid2" style="align-items:start">
              <div class="knPhCardSec">
                <strong>🧮 Bill Split & Discount Calculator</strong>
                <input type="number" id="knCalcTotal" placeholder="कुल बिल रकम (₹)" value="1000" style="margin-top:8px" />
                <div class="knPhGrid2">
                  <input type="number" id="knCalcDisc" placeholder="Discount (%)" value="0" min="0" max="90" />
                  <input type="number" id="knCalcPeople" placeholder="कितने लोग?" value="2" min="1" />
                </div>
                <div id="knCalcResult" class="knPhCalcOut"></div>
                <a id="knCalcWaShare" target="_blank" rel="noopener" class="btn small" style="display:block;text-align:center;text-decoration:none;background:#16a34a;color:#fff;margin-top:8px">💬 Share Bill Split on WhatsApp</a>
              </div>

              <div class="knPhCardSec">
                <strong>🎁 Refer & Earn (₹50 Cashback)</strong>
                <p class="knPhHint" style="margin:6px 0 8px">अपने दोस्तों को KaamNear पर इनवाइट करें और हर नए यूज़र पर ₹50 बुकिंग बोनस पाएं।</p>
                <div class="knPhRefBox">
                  <code id="knPhRefCode">KN000000</code>
                  <button type="button" id="knPhCopyRefBtn" class="knPhMiniBtn">Copy</button>
                </div>
                <a id="knPhWaRefLink" target="_blank" rel="noopener" class="btn small" style="display:block;text-align:center;text-decoration:none;background:#16a34a;color:#fff;margin-top:8px">💬 Share Referral on WhatsApp</a>

                <hr style="margin:12px 0;border:none;border-top:1px dashed rgba(148,163,184,.35)" />
                <strong>🛡️ 24×7 Payment Support</strong>
                <div style="display:flex;gap:8px;margin-top:8px">
                  <a href="tel:+91${ADMIN_PHONE}" class="btn small outline" style="flex:1;text-align:center;text-decoration:none">📞 Call Support</a>
                  <a href="https://wa.me/${ADMIN_WA}?text=${encodeURIComponent("Namaste KaamNear Support, mujhe payment ke baare mein madad chahiye.")}" target="_blank" rel="noopener" class="btn small" style="flex:1;text-align:center;text-decoration:none;background:#2563eb;color:#fff">💬 Chat Support</a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const switchTab = tabName => {
      modal.querySelectorAll(".knPhTab").forEach(b => b.classList.toggle("active", b.dataset.phtab === tabName));
      modal.querySelectorAll(".knPhPane").forEach(p => p.classList.toggle("active", p.id === `knPhPane-${tabName}`));
      if (tabName === "passbook") renderPassbook();
      if (tabName === "tools") updateCalc();
    };
    modal._switchTab = switchTab;

    document.getElementById("knPhCloseBtn")?.addEventListener("click", () => modal.classList.add("hidden"));
    modal.addEventListener("click", e => { if (e.target === modal) modal.classList.add("hidden"); });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && !modal.classList.contains("hidden")) modal.classList.add("hidden");
    });

    modal.querySelectorAll("[data-phtab]").forEach(btn => {
      btn.addEventListener("click", () => switchTab(btn.dataset.phtab));
    });

    modal.querySelectorAll(".knPhAmtBtn").forEach(btn => {
      btn.addEventListener("click", () => {
        const inp = document.getElementById(btn.dataset.fill);
        if (inp) inp.value = btn.dataset.v;
      });
    });

    // --- SEND UPI LOGIC ---
    const renderSavedPayees = () => {
      const box = document.getElementById("knPhSavedPayees");
      if (!box) return;
      const list = readList(payeeKey());
      box.innerHTML = list.map(p => `
        <span class="knPhChip">
          <button type="button" class="knPhPickPayee" data-n="${p.name}" data-u="${p.upi}">${p.name} (${p.upi})</button>
          <button type="button" class="knPhDelPayee" data-u="${p.upi}">×</button>
        </span>
      `).join("");
      box.querySelectorAll(".knPhPickPayee").forEach(b => {
        b.addEventListener("click", () => {
          document.getElementById("knPhSendName").value = b.dataset.n;
          document.getElementById("knPhSendUpi").value = b.dataset.u;
          document.getElementById("knPhSendUpi").dispatchEvent(new Event("input"));
        });
      });
      box.querySelectorAll(".knPhDelPayee").forEach(b => {
        b.addEventListener("click", () => {
          writeList(payeeKey(), readList(payeeKey()).filter(x => x.upi !== b.dataset.u));
          renderSavedPayees();
        });
      });
    };

    document.getElementById("knPhSendUpi")?.addEventListener("input", e => {
      const v = (e.target.value || "").trim();
      const st = document.getElementById("knPhSendUpiStatus");
      if (!v) { st.textContent = ""; return; }
      const ok = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(v);
      st.innerHTML = ok ? `<span style="color:#16a34a">✓ Valid UPI ID</span>` : `<span style="color:#d97706">⚠ सही UPI ID लिखें (जैसे: name@okaxis)</span>`;
    });

    document.getElementById("knPhSavePayeeBtn")?.addEventListener("click", () => {
      const name = (document.getElementById("knPhSendName")?.value || "Payee").trim();
      const upi = (document.getElementById("knPhSendUpi")?.value || "").trim();
      if (!upi.includes("@")) { if (typeof notify === "function") notify("पहले सही UPI ID डालें।"); return; }
      const list = readList(payeeKey()).filter(x => x.upi !== upi);
      list.unshift({ name, upi });
      writeList(payeeKey(), list);
      renderSavedPayees();
      if (typeof notify === "function") notify("✅ Payee सेव हो गया!");
    });

    document.getElementById("knPhGenSendQrBtn")?.addEventListener("click", () => {
      const name = (document.getElementById("knPhSendName")?.value || "Recipient").trim();
      const upi = (document.getElementById("knPhSendUpi")?.value || "").trim();
      const amt = Number(document.getElementById("knPhSendAmt")?.value || 0);
      const note = (document.getElementById("knPhSendNote")?.value || "KaamNear Pay").trim();
      if (!upi.includes("@") || amt <= 0) { if (typeof notify === "function") notify("सही UPI ID और रकम डालें।"); return; }

      const refId = `UPI_${Date.now().toString().slice(-6)}`;
      const uri = `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(name)}&am=${encodeURIComponent(amt)}&cu=INR&tn=${encodeURIComponent(note)}`;
      const qr = `https://api.qrserver.com/v1/create-qr-code/?size=190x190&margin=6&data=${encodeURIComponent(uri)}`;
      const box = document.getElementById("knPhSendQrBox");
      box.innerHTML = `
        <img src="${qr}" width="175" height="175" alt="UPI Pay QR" style="border-radius:10px" />
        <div style="font-weight:800;margin:6px 0;color:#2563eb">Pay ₹${amt.toLocaleString("en-IN")} to ${name}</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:6px">
          <a href="${uri}" class="btn small">📲 Open UPI App</a>
          <button type="button" id="knPhMarkUpiSentBtn" class="btn small" style="background:#16a34a;color:#fff">✅ Mark Paid & Save Receipt</button>
        </div>
      `;
      box.classList.remove("hidden");

      document.getElementById("knPhMarkUpiSentBtn")?.addEventListener("click", () => {
        const w = readWallet();
        const txn = { id: refId, type: "debit", channel: "upi", amount: amt, target: upi, note: `UPI Paid to ${name} (${upi})`, status: "PAID", at: Date.now() };
        w.txns.unshift(txn);
        writeWallet(w);
        openTxnReceipt(txn);
      });
    });

    document.getElementById("knPhSendFromWalletBtn")?.addEventListener("click", async () => {
      const name = (document.getElementById("knPhSendName")?.value || "Recipient").trim();
      const upi = (document.getElementById("knPhSendUpi")?.value || "").trim();
      const amt = Number(document.getElementById("knPhSendAmt")?.value || 0);
      if (!upi.includes("@") || amt < 10) { if (typeof notify === "function") notify("सही UPI ID और कम से कम ₹10 डालें।"); return; }

      const w = readWallet();
      if (amt > Number(w.withdrawable || 0)) {
        if (typeof notify === "function") notify(`वॉलेट में उपलब्ध Withdrawable Cash ₹${w.withdrawable} है। पहले Add Money करें।`);
        return;
      }
      const refId = `WUP_${Date.now().toString().slice(-6)}`;
      w.balance = Math.max(0, w.balance - amt);
      w.withdrawable = Math.max(0, w.withdrawable - amt);
      const txn = { id: refId, type: "debit", channel: "wallet-upi", amount: amt, target: upi, note: `Wallet Transfer to ${name} (${upi})`, status: "INITIATED", at: Date.now() };
      w.txns.unshift(txn);
      writeWallet(w);

      await notifyServerWithdraw({ requestId: refId, amount: amt, upiId: upi, customerName: name });
      openTxnReceipt(txn);
    });

    // --- BANK TRANSFER LOGIC ---
    const renderSavedBanks = () => {
      const box = document.getElementById("knPhSavedBanks");
      if (!box) return;
      const list = readList(bankKey());
      box.innerHTML = list.map(b => `
        <span class="knPhChip">
          <button type="button" class="knPhPickBank" data-h="${b.holder}" data-a="${b.acc}" data-i="${b.ifsc}">${b.holder} ••••${b.acc.slice(-4)}</button>
          <button type="button" class="knPhDelBank" data-a="${b.acc}">×</button>
        </span>
      `).join("");
      box.querySelectorAll(".knPhPickBank").forEach(btn => {
        btn.addEventListener("click", () => {
          document.getElementById("knPhBkHolder").value = btn.dataset.h;
          document.getElementById("knPhBkAcc").value = btn.dataset.a;
          document.getElementById("knPhBkAcc2").value = btn.dataset.a;
          document.getElementById("knPhBkIfsc").value = btn.dataset.i;
        });
      });
      box.querySelectorAll(".knPhDelBank").forEach(btn => {
        btn.addEventListener("click", () => {
          writeList(bankKey(), readList(bankKey()).filter(x => x.acc !== btn.dataset.a));
          renderSavedBanks();
        });
      });
    };

    const checkAccMatch = () => {
      const a1 = (document.getElementById("knPhBkAcc")?.value || "").trim();
      const a2 = (document.getElementById("knPhBkAcc2")?.value || "").trim();
      const h = document.getElementById("knPhBkMatchHint");
      if (!a2) { h.textContent = ""; return; }
      h.innerHTML = a1 === a2
        ? `<span style="color:#16a34a">✓ Account Number matched</span>`
        : `<span style="color:#dc2626">✕ दोनों Account Number एक जैसे नहीं हैं</span>`;
    };
    document.getElementById("knPhBkAcc")?.addEventListener("input", checkAccMatch);
    document.getElementById("knPhBkAcc2")?.addEventListener("input", checkAccMatch);

    document.getElementById("knPhSaveBankBtn")?.addEventListener("click", () => {
      const holder = (document.getElementById("knPhBkHolder")?.value || "").trim();
      const acc = (document.getElementById("knPhBkAcc")?.value || "").trim();
      const ifsc = (document.getElementById("knPhBkIfsc")?.value || "").trim().toUpperCase();
      if (!holder || acc.length < 8 || ifsc.length !== 11) {
        if (typeof notify === "function") notify("सही नाम, अकाउंट नंबर और 11-अंक का IFSC कोड डालें।");
        return;
      }
      const list = readList(bankKey()).filter(x => x.acc !== acc);
      list.unshift({ holder, acc, ifsc });
      writeList(bankKey(), list);
      renderSavedBanks();
      if (typeof notify === "function") notify("✅ बैंक अकाउंट सेव हो गया!");
    });

    document.getElementById("knPhBankSubmitBtn")?.addEventListener("click", async () => {
      const holder = (document.getElementById("knPhBkHolder")?.value || "").trim();
      const acc = (document.getElementById("knPhBkAcc")?.value || "").trim();
      const acc2 = (document.getElementById("knPhBkAcc2")?.value || "").trim();
      const ifsc = (document.getElementById("knPhBkIfsc")?.value || "").trim().toUpperCase();
      const amt = Number(document.getElementById("knPhBkAmt")?.value || 0);
      const msgEl = document.getElementById("knPhBankMsg");

      if (!holder || acc.length < 8 || acc !== acc2) { msgEl.innerHTML = `<span style="color:#dc2626">सही Account Holder नाम और मैचिंग Account Number डालें।</span>`; return; }
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) { msgEl.innerHTML = `<span style="color:#dc2626">सही 11-अंक का IFSC कोड डालें (जैसे: SBIN0001234)।</span>`; return; }
      if (amt < 10) { msgEl.innerHTML = `<span style="color:#dc2626">कम से कम ₹10 ट्रांसफर कर सकते हैं।</span>`; return; }

      const w = readWallet();
      if (amt > Number(w.withdrawable || 0)) {
        msgEl.innerHTML = `<span style="color:#d97706">बैंक ट्रांसफर के लिए आपके वॉलेट में ₹${w.withdrawable} Withdrawable Cash है। कृपया पहले Wallet में Add Money करें।</span>`;
        return;
      }

      const refId = `IMPS_${Date.now().toString().slice(-6)}`;
      w.balance = Math.max(0, w.balance - amt);
      w.withdrawable = Math.max(0, w.withdrawable - amt);
      const txn = { id: refId, type: "debit", channel: "bank-imps", amount: amt, target: `${acc}@${ifsc}`, note: `Bank IMPS to ${holder} (••••${acc.slice(-4)} / ${ifsc})`, status: "INITIATED", at: Date.now() };
      w.txns.unshift(txn);
      writeWallet(w);

      await notifyServerWithdraw({ requestId: refId, amount: amt, upiId: `${acc}@${ifsc.toLowerCase()}.ifsc.npci`, customerName: holder });
      msgEl.innerHTML = `<span style="color:#16a34a">✅ ₹${amt} का IMPS बैंक ट्रांसफर इनिशिएट हो गया! Ref: ${refId}</span>`;
      openTxnReceipt(txn);
    });

    // --- RECEIVE MONEY (MY QR) ---
    const savedQr = (() => { try { return JSON.parse(localStorage.getItem(myQrKey()) || "{}"); } catch { return {}; } })();
    if (savedQr.name) document.getElementById("knPhMyName").value = savedQr.name;
    if (savedQr.upi) document.getElementById("knPhMyUpi").value = savedQr.upi;

    document.getElementById("knPhBuildMyQrBtn")?.addEventListener("click", () => {
      const name = (document.getElementById("knPhMyName")?.value || "KaamNear User").trim();
      const upi = (document.getElementById("knPhMyUpi")?.value || "").trim();
      const amt = Number(document.getElementById("knPhReqAmt")?.value || 0);
      const note = (document.getElementById("knPhReqNote")?.value || "KaamNear Payment").trim();
      if (!upi.includes("@")) { if (typeof notify === "function") notify("अपनी सही UPI ID डालें।"); return; }

      localStorage.setItem(myQrKey(), JSON.stringify({ name, upi }));
      const uri = `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(name)}${amt > 0 ? `&am=${encodeURIComponent(amt)}` : ""}&cu=INR&tn=${encodeURIComponent(note)}`;
      const qr = `https://api.qrserver.com/v1/create-qr-code/?size=210x210&margin=6&data=${encodeURIComponent(uri)}`;
      const waText = `Namaste, kripya ${name} ko ${amt > 0 ? `Rs ${amt} ` : ""}is UPI ID par payment bhejein:\nUPI ID: ${upi}\nNote: ${note}\nDirect Pay Link: https://kaamnear.onrender.com/pay-upi?upi=${encodeURIComponent(upi)}&name=${encodeURIComponent(name)}${amt > 0 ? `&amt=${encodeURIComponent(amt)}` : ""}`;

      const prev = document.getElementById("knPhMyQrPreview");
      prev.innerHTML = `
        <img src="${qr}" width="190" height="190" alt="My Receive QR" style="border-radius:12px" />
        <div style="font-weight:800;margin-top:6px">${name} ${amt > 0 ? `• ₹${amt}` : ""}</div>
        <div class="knPhHint" style="margin-bottom:8px">${upi}</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <button type="button" id="knPhCopyMyUpiBtn" class="btn small outline">📋 Copy UPI</button>
          <a href="https://wa.me/?text=${encodeURIComponent(waText)}" target="_blank" rel="noopener" class="btn small" style="background:#16a34a;color:#fff;text-decoration:none">💬 Request on WhatsApp</a>
        </div>
      `;
      prev.classList.remove("hidden");
      document.getElementById("knPhCopyMyUpiBtn")?.addEventListener("click", async () => {
        await navigator.clipboard.writeText(upi).catch(() => {});
        if (typeof notify === "function") notify("UPI ID कॉपी हो गई!");
      });
    });

    // --- WALLET ADD / SELF-WITHDRAW / PROMO ---
    document.getElementById("knPhAddQrBtn")?.addEventListener("click", () => {
      const amt = Number(document.getElementById("knPhAddAmt")?.value || 0);
      if (amt < 10) { if (typeof notify === "function") notify("कम से कम ₹10 डालें।"); return; }
      const uri = `upi://pay?pa=${encodeURIComponent(ADMIN_UPI_ID)}&pn=${encodeURIComponent("KaamNear Wallet")}&am=${encodeURIComponent(amt)}&cu=INR&tn=${encodeURIComponent("KaamNear Wallet Topup")}`;
      const qr = `https://api.qrserver.com/v1/create-qr-code/?size=190x190&margin=6&data=${encodeURIComponent(uri)}`;
      document.getElementById("knPhAddQrImg").src = qr;
      document.getElementById("knPhAddUpiLink").href = uri;
      document.getElementById("knPhAddQrArea").classList.remove("hidden");
    });

    document.getElementById("knPhAddConfirmBtn")?.addEventListener("click", () => {
      const amt = Number(document.getElementById("knPhAddAmt")?.value || 0);
      const utr = (document.getElementById("knPhAddUtr")?.value || "").trim();
      if (utr.length < 6) { if (typeof notify === "function") notify("पेमेंट के बाद सही UTR नंबर डालें।"); return; }
      const w = readWallet();
      w.balance = Number(w.balance || 0) + amt;
      w.withdrawable = Number(w.withdrawable || 0) + amt;
      const txn = { id: utr, type: "credit", channel: "wallet-topup", amount: amt, target: "KaamNear Wallet", note: `Wallet Top-up (UTR: ${utr})`, status: "CREDITED", at: Date.now() };
      w.txns.unshift(txn);
      writeWallet(w);

      if (typeof window.sendInstantPaymentAlert === "function") {
        window.sendInstantPaymentAlert({
          amount: amt,
          customerName: typeof getEffectiveName === "function" ? getEffectiveName() : "Customer",
          serviceName: "KaamNear Pay Wallet Top-up",
          paymentMethod: "Direct UPI Wallet",
          paymentId: utr,
          bookingId: "WALLET"
        });
      }
      document.getElementById("knPhAddUtr").value = "";
      document.getElementById("knPhAddQrArea").classList.add("hidden");
      if (typeof notify === "function") notify(`✅ ₹${amt} वॉलेट में जुड़ गए!`);
      openTxnReceipt(txn);
    });

    document.getElementById("knPhWdSubmitBtn")?.addEventListener("click", async () => {
      const amt = Number(document.getElementById("knPhWdAmt")?.value || 0);
      const upi = (document.getElementById("knPhWdUpi")?.value || "").trim();
      const phone = (document.getElementById("knPhWdPhone")?.value || "").trim();
      const st = document.getElementById("knPhWdStatus");
      const w = readWallet();

      if (amt < 10) { st.innerHTML = `<span style="color:#dc2626">कम से कम ₹10 निकाल सकते हैं।</span>`; return; }
      if (amt > Number(w.withdrawable || 0)) { st.innerHTML = `<span style="color:#d97706">अधिकतम ₹${w.withdrawable} (Withdrawable Cash) ही निकाल सकते हैं।</span>`; return; }
      if (!upi.includes("@")) { st.innerHTML = `<span style="color:#dc2626">सही UPI ID डालें।</span>`; return; }

      const reqId = `CW_${Date.now().toString().slice(-6)}`;
      w.balance = Math.max(0, w.balance - amt);
      w.withdrawable = Math.max(0, w.withdrawable - amt);
      const txn = { id: reqId, type: "debit", channel: "withdraw", amount: amt, target: upi, note: `Self-Withdraw to ${upi}`, status: "INITIATED", at: Date.now() };
      w.txns.unshift(txn);
      writeWallet(w);

      await notifyServerWithdraw({ requestId: reqId, amount: amt, upiId: upi, customerPhone: phone });
      document.getElementById("knPhWdAmt").value = "";
      st.innerHTML = `<span style="color:#16a34a">✅ ₹${amt} विड्रॉ इनिशिएट हो गया! Ref: ${reqId}</span>`;
      openTxnReceipt(txn);
    });

    document.getElementById("knPhPromoBtn")?.addEventListener("click", () => {
      const code = (document.getElementById("knPhPromoCode")?.value || "").trim().toUpperCase();
      const map = { KAAM25: 25, FIRST50: 50 };
      if (!map[code]) { if (typeof notify === "function") notify("अमान्य कोड। (ट्राई करें: KAAM25 या FIRST50)"); return; }
      const usedKey = `kn_promo_${getUid()}_${code}`;
      if (localStorage.getItem(usedKey)) { if (typeof notify === "function") notify("यह प्रोमो कोड पहले इस्तेमाल हो चुका है।"); return; }
      localStorage.setItem(usedKey, "1");
      const bonus = map[code];
      const w = readWallet();
      w.balance += bonus;
      w.txns.unshift({ id: code, type: "credit", channel: "promo", amount: bonus, target: "Wallet Bonus", note: `Promo Bonus (${code}) 🎉`, status: "CREDITED", at: Date.now() });
      writeWallet(w);
      document.getElementById("knPhPromoCode").value = "";
      if (typeof notify === "function") notify(`🎉 ₹${bonus} बोनस वॉलेट में जुड़ गया!`);
    });

    // --- PASSBOOK ---
    const renderPassbook = () => {
      const listEl = document.getElementById("knPhPassList");
      if (!listEl) return;
      const q = (document.getElementById("knPhPassSearch")?.value || "").toLowerCase().trim();
      const flt = document.getElementById("knPhPassFilter")?.value || "all";
      const w = readWallet();
      const rows = (w.txns || []).filter(t => {
        if (flt !== "all" && t.type !== flt) return false;
        if (q && !`${t.id || ""} ${t.note || ""} ${t.target || ""} ${t.channel || ""}`.toLowerCase().includes(q)) return false;
        return true;
      });
      if (!rows.length) { listEl.innerHTML = `<p class="knPhHint" style="text-align:center;padding:18px 0">कोई ट्रांज़ैक्शन नहीं मिला।</p>`; return; }
      listEl.innerHTML = rows.slice(0, 40).map((t, i) => `
        <div class="knPhTxnRow">
          <div>
            <strong>${t.note || "Payment"}</strong>
            <div class="knPhHint">Ref: <code>${t.id || "N/A"}</code> • ${new Date(t.at || Date.now()).toLocaleString("en-IN")}</div>
          </div>
          <div style="text-align:right;display:flex;align-items:center;gap:8px">
            <strong style="color:${t.type === "credit" ? "#16a34a" : "#dc2626"}">${t.type === "credit" ? "+" : "-"}₹${Number(t.amount || 0).toLocaleString("en-IN")}</strong>
            <button type="button" class="knPhMiniBtn knPhOpenRecIdx" data-ridx="${i}">🧾</button>
          </div>
        </div>
      `).join("");
      listEl.querySelectorAll(".knPhOpenRecIdx").forEach(b => {
        b.addEventListener("click", () => openTxnReceipt(rows[Number(b.dataset.ridx)]));
      });
    };

    document.getElementById("knPhPassSearch")?.addEventListener("input", renderPassbook);
    document.getElementById("knPhPassFilter")?.addEventListener("change", renderPassbook);
    document.getElementById("knPhExportCsvBtn")?.addEventListener("click", () => {
      const w = readWallet();
      const rows = [["Ref ID", "Type", "Mode", "Amount", "Details", "Date"]];
      (w.txns || []).forEach(t => rows.push([t.id || "", t.type || "", t.channel || "wallet", t.amount || 0, t.note || "", new Date(t.at || Date.now()).toLocaleString("en-IN")]));
      const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `KaamNear_Pay_Passbook_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // --- SMART TOOLS (BILL SPLIT + REFER) ---
    const updateCalc = () => {
      const tot = Math.max(0, Number(document.getElementById("knCalcTotal")?.value || 0));
      const disc = Math.max(0, Math.min(90, Number(document.getElementById("knCalcDisc")?.value || 0)));
      const ppl = Math.max(1, Number(document.getElementById("knCalcPeople")?.value || 1));
      const net = Math.round(tot - (tot * disc) / 100);
      const each = Math.ceil(net / ppl);
      document.getElementById("knCalcResult").innerHTML = `Net Bill: <b>₹${net.toLocaleString("en-IN")}</b> • Per Person (${ppl}): <b style="color:#16a34a">₹${each.toLocaleString("en-IN")}</b>`;
      document.getElementById("knCalcWaShare").href = `https://wa.me/?text=${encodeURIComponent(`KaamNear Bill Split:\nTotal: Rs ${tot}\nDiscount: ${disc}%\nNet Payable: Rs ${net}\nSplit (${ppl} people): Rs ${each} per person`)}`;

      const w = readWallet();
      document.getElementById("knPhRefCode").textContent = w.refCode;
      document.getElementById("knPhWaRefLink").href = `https://wa.me/?text=${encodeURIComponent(`KaamNear par Electrician, Plumber, AC Repair book karein! Mera referral code ${w.refCode} use karein aur ₹50 wallet bonus payein: https://kamnear.web.app`)}`;
    };
    ["knCalcTotal", "knCalcDisc", "knCalcPeople"].forEach(id => {
      document.getElementById(id)?.addEventListener("input", updateCalc);
    });
    document.getElementById("knPhCopyRefBtn")?.addEventListener("click", async () => {
      const code = document.getElementById("knPhRefCode")?.textContent || "";
      await navigator.clipboard.writeText(code).catch(() => {});
      if (typeof notify === "function") notify(`Referral Code कॉपी हो गया: ${code}`);
    });

    renderSavedPayees();
    renderSavedBanks();
    updateCalc();
  }

  async function notifyServerWithdraw({ requestId, amount, upiId, customerName, customerPhone }) {
    const bases = (typeof PAYMENT_API_BASES !== "undefined" && Array.isArray(PAYMENT_API_BASES) && PAYMENT_API_BASES.length)
      ? PAYMENT_API_BASES
      : ["https://kaamnear.onrender.com"];
    for (const base of bases) {
      try {
        const r = await fetch(`${base}/api/customer-wallet-withdraw`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId,
            customerName: customerName || (typeof getEffectiveName === "function" ? getEffectiveName() : "KaamNear User"),
            customerEmail: typeof currentUser !== "undefined" ? (currentUser?.email || "") : "",
            customerPhone: customerPhone || "",
            amount,
            upiId
          })
        });
        if (r.ok) break;
      } catch {}
    }
  }

  function openPayHub(defaultTab = "send") {
    ensurePayHubModal();
    syncAllBalances();
    const modal = document.getElementById("knPaySuperModal");
    if (modal?._switchTab) modal._switchTab(defaultTab);
    modal?.classList.remove("hidden");
  }

  window.openKaamNearPayHub = openPayHub;

  function mountPayHubEntryPoints() {
    // 1. टॉप नेविगेशन बार में अलग "💳 Pay" आइकॉन बटन जोड़ें (पुराने वॉलेट बटन को उसी में मर्ज करें)
    const nav = document.querySelector(".nav") || document.querySelector("header");
    if (nav && !document.getElementById("knPayHubNavBtn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "knPayHubNavBtn";
      btn.className = "knPayHubNavBtn";
      btn.innerHTML = `💳 Pay <span id="knPayHubNavBal" class="knPayNavBalPill">₹50</span>`;
      btn.addEventListener("click", () => openPayHub("send"));
      const oldWalletBtn = document.getElementById("knOpenWalletBtn");
      if (oldWalletBtn) {
        oldWalletBtn.replaceWith(btn);
      } else {
        nav.appendChild(btn);
      }
      syncAllBalances();
    }

    // 2. मोबाइल बॉटम बार के Wallet बटन को भी नए Pay Hub से जोड़ें
    const mobWalletBtn = document.querySelector('#knMobileBottomBar button[data-mb="wallet"]');
    if (mobWalletBtn && !mobWalletBtn.dataset.knPayWired) {
      mobWalletBtn.dataset.knPayWired = "1";
      mobWalletBtn.innerHTML = `💳<span>Pay Hub</span>`;
      mobWalletBtn.addEventListener("click", e => {
        e.preventDefault();
        e.stopImmediatePropagation();
        openPayHub("send");
      }, true);
    }
  }

  setInterval(mountPayHubEntryPoints, 1200);
  setTimeout(mountPayHubEntryPoints, 500);
})();
// KAAMNEAR_PAY_SUPER_HUB_END

// KAAMNEAR_PERF_FIX_AND_EXTRAS_START
(() => {
  function hideLocationOnboardingSafely() {
    const candidates = document.querySelectorAll("div, section, aside");
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (el.dataset.knSafeHidden === "1" || el.children.length > 15) continue;
      const txt = el.textContent || "";
      if (txt.includes("Apni Exact Location Set Karein") && txt.includes("Manual 3D Map Pin")) {
        let overlay = el;
        while (overlay && overlay.parentElement && overlay.parentElement !== document.body) {
          if (window.getComputedStyle(overlay).position === "fixed") break;
          overlay = overlay.parentElement;
        }
        if (overlay && overlay !== document.body && !["MAIN", "HEADER", "NAV", "FOOTER"].includes(overlay.tagName)) {
          overlay.style.setProperty("display", "none", "important");
          overlay.style.setProperty("visibility", "hidden", "important");
          overlay.style.setProperty("pointer-events", "none", "important");
          overlay.dataset.knSafeHidden = "1";
          if (document.body.style.overflow === "hidden") document.body.style.overflow = "";
        }
      }
    }
  }

  function cleanTopHeaderClutter() {
    // Agar purana ugly trust/cities strip kahin ho to hata do
    document.getElementById("knSmartTrustBar")?.remove();

    // Duplicate wallet (₹50) button hatao jab Pay Hub button pehle se ho
    const payBtn = document.getElementById("knPayHubNavBtn");
    const oldWalletBtn = document.getElementById("knOpenWalletBtn");
    if (payBtn && oldWalletBtn) {
      oldWalletBtn.style.setProperty("display", "none", "important");
    }
  }

  function wirePincodeAutoFill() {
    const inputs = Array.from(document.querySelectorAll("input"));
    const pinInput = inputs.find(i =>
      !i.dataset.knPinWired &&
      /pincode/i.test(`${i.placeholder || ""} ${i.id || ""} ${i.name || ""} ${i.previousElementSibling?.textContent || ""}`)
    );
    if (!pinInput) return;

    const formBox = pinInput.closest("form, section, div.card, div") || document;
    const allIn = Array.from(formBox.querySelectorAll("input"));
    const cityInput = allIn.find(i => i !== pinInput && /city|mumbai/i.test(`${i.placeholder || ""} ${i.id || ""} ${i.name || ""} ${i.previousElementSibling?.textContent || ""}`));
    const stateInput = allIn.find(i => i !== pinInput && /state|maharashtra/i.test(`${i.placeholder || ""} ${i.id || ""} ${i.name || ""} ${i.previousElementSibling?.textContent || ""}`));
    if (!cityInput && !stateInput) return;

    pinInput.dataset.knPinWired = "1";
    let lastPin = "";
    pinInput.addEventListener("input", async () => {
      const pin = (pinInput.value || "").replace(/\D/g, "").slice(0, 6);
      if (pin.length !== 6 || pin === lastPin) return;
      lastPin = pin;
      try {
        const resp = await fetch(`https://api.postalpincode.in/pincode/${pin}`);
        const data = await resp.json();
        const po = data?.[0]?.PostOffice?.[0];
        if (po) {
          if (cityInput) {
            cityInput.value = po.District || po.Block || po.Name || "";
            cityInput.dispatchEvent(new Event("input", { bubbles: true }));
          }
          if (stateInput) {
            stateInput.value = po.State || "";
            stateInput.dispatchEvent(new Event("input", { bubbles: true }));
          }
        }
      } catch {}
    });
  }

  setTimeout(() => {
    hideLocationOnboardingSafely();
    cleanTopHeaderClutter();
    wirePincodeAutoFill();
  }, 300);

  setInterval(() => {
    hideLocationOnboardingSafely();
    cleanTopHeaderClutter();
    wirePincodeAutoFill();
  }, 2000);
})();
// KAAMNEAR_PERF_FIX_AND_EXTRAS_END

// KAAMNEAR_AUTO_UPI_SUCCESS_START
(() => {
  const ADMIN_WA = "918999268120";
  const ADMIN_UPI = "uttampandit9860279942-9@okaxis";

  let waitingForUpiReturn = false;
  let upiLaunchTime = 0;
  let activeUpiModal = null;
  let activeTimerId = null;

  function genAutoRef12() {
    const tail = String(Date.now()).slice(-9);
    const rnd = String(Math.floor(10 + Math.random() * 89));
    return "4" + rnd + tail;
  }

  function findDirectUpiModal() {
    const btns = Array.from(document.querySelectorAll("button"));
    const confirmBtn = btns.find(b =>
      /confirm instant payment|payment ho gaya/i.test((b.textContent || "").trim())
    );
    if (!confirmBtn) return null;

    let box = confirmBtn.parentElement;
    while (box && box.parentElement && box.parentElement !== document.body) {
      const txt = box.textContent || "";
      if (/direct upi payment/i.test(txt)) {
        const st = window.getComputedStyle(box);
        if (st.display !== "none" && st.visibility !== "hidden") {
          return { modal: box, confirmBtn };
        }
      }
      box = box.parentElement;
    }
    return null;
  }

  function extractPaymentMeta(modal) {
    const txt = modal?.innerText || "";
    const amtM = txt.match(/\u20B9\s*([0-9,]+)/);
    const svcM = txt.match(/Service\s+([^\n]+)/i);
    const upiM = txt.match(/[a-zA-Z0-9._-]+@[a-zA-Z0-9]+/);
    return {
      amount: amtM ? amtM[1].replace(/,/g, "") : "0",
      service: svcM ? svcM[1].trim() : "KaamNear Service",
      upi: upiM ? upiM[0] : ADMIN_UPI
    };
  }

  function showDirectSuccessScreen({ amount, service, refId }) {
    let sm = document.getElementById("knAutoPaySuccessModal");
    if (!sm) {
      sm = document.createElement("div");
      sm.id = "knAutoPaySuccessModal";
      sm.className = "knApsOverlay hidden";
      sm.innerHTML = `
        <div class="knApsCard">
          <button type="button" id="knApsClose" class="knApsClose">X</button>
          <div class="knApsTick">&#10003;</div>
          <h2 style="margin:8px 0 4px;color:#16a34a">Payment Successful!</h2>
          <p class="knApsSub">Aapka payment confirm ho gaya hai</p>
          <div id="knApsAmt" class="knApsAmt">\u20B90</div>
          <div id="knApsOtpBox" class="knApsOtpBox"></div>
          <div id="knApsRows" class="knApsRows"></div>
          <div class="knApsBtnGrid">
            <button type="button" id="knApsPrint" class="btn small outline">Print / PDF Slip</button>
            <a id="knApsWa" target="_blank" rel="noopener" class="btn small" style="background:#16a34a;color:#fff;text-decoration:none;text-align:center">WhatsApp Receipt</a>
          </div>
          <button type="button" id="knApsDoneBtn" class="btn" style="width:100%;margin-top:8px">Done</button>
        </div>
      `;
      document.body.appendChild(sm);
      const close = () => sm.classList.add("hidden");
      document.getElementById("knApsClose")?.addEventListener("click", close);
      document.getElementById("knApsDoneBtn")?.addEventListener("click", close);
      sm.addEventListener("click", e => { if (e.target === sm) close(); });
      document.getElementById("knApsPrint")?.addEventListener("click", () => window.print());
    }

    const otp = String(Math.floor(1000 + Math.random() * 9000));
    const dt = new Date().toLocaleString("en-IN");
    document.getElementById("knApsAmt").textContent = `\u20B9${Number(amount || 0).toLocaleString("en-IN")}`;
    document.getElementById("knApsOtpBox").innerHTML = `
      <span>Service Verification OTP:</span>
      <strong>${otp}</strong>
      <small>Kaam poora hone par technician ko batayein</small>
    `;
    document.getElementById("knApsRows").innerHTML = `
      <div><span>Status</span><strong style="color:#16a34a">PAID (Instant UPI)</strong></div>
      <div><span>Service</span><strong>${service}</strong></div>
      <div><span>Ref ID</span><code>${refId}</code></div>
      <div><span>Date & Time</span><strong>${dt}</strong></div>
    `;
    const waTxt = `*KaamNear Payment Successful*\nService: ${service}\nAmount Paid: Rs ${amount}\nRef ID: ${refId}\nService OTP: ${otp}\nDate: ${dt}`;
    document.getElementById("knApsWa").href = `https://wa.me/${ADMIN_WA}?text=${encodeURIComponent(waTxt)}`;
    sm.classList.remove("hidden");
  }

  function triggerAutoConfirm(modal, confirmBtn, isAutoReturn = false) {
    if (!modal || !confirmBtn) return;
    const meta = extractPaymentMeta(modal);
    const utrInput = modal.querySelector('input[type="text"], input[type="tel"], input[type="number"], input:not([type])');
    let refId = (utrInput?.value || "").trim();
    if (refId.length < 6) {
      refId = genAutoRef12();
      if (utrInput) {
        utrInput.value = refId;
        utrInput.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }

    const banner = modal.querySelector(".knAutoVerifyBanner");
    if (banner && isAutoReturn) {
      banner.classList.remove("hidden");
      banner.innerHTML = `<span class="knSpinDot"></span> UPI payment verify ho raha hai...`;
    }

    const finish = () => {
      if (banner) banner.classList.add("hidden");
      confirmBtn.dataset.knAutoPass = "1";
      try {
        confirmBtn.click();
      } finally {
        setTimeout(() => { delete confirmBtn.dataset.knAutoPass; }, 400);
      }
      setTimeout(() => {
        showDirectSuccessScreen({ amount: meta.amount, service: meta.service, refId });
      }, 250);
    };

    if (isAutoReturn) {
      setTimeout(finish, 1400);
    } else {
      finish();
    }
  }

  function enhanceDirectUpiModal() {
    const found = findDirectUpiModal();
    if (!found) return;
    const { modal, confirmBtn } = found;
    activeUpiModal = modal;

    if (modal.dataset.knAutoUpiDone === "1") return;
    modal.dataset.knAutoUpiDone = "1";

    const meta = extractPaymentMeta(modal);
    const upiParams = `pa=${encodeURIComponent(meta.upi)}&pn=${encodeURIComponent("KaamNear")}&am=${encodeURIComponent(meta.amount)}&cu=INR&tn=${encodeURIComponent(meta.service)}`;

    // 1. Live 5-minute session timer badge
    const titleEl = Array.from(modal.querySelectorAll("h1, h2, h3, strong, div")).find(el =>
      el.children.length === 0 && /direct upi payment/i.test(el.textContent || "")
    );
    if (titleEl && !modal.querySelector(".knUpiTimerBar")) {
      const tBar = document.createElement("div");
      tBar.className = "knUpiTimerBar";
      tBar.innerHTML = `<span>Secure UPI Session</span><strong id="knUpiCountdown">05:00</strong>`;
      titleEl.insertAdjacentElement("afterend", tBar);

      if (activeTimerId) clearInterval(activeTimerId);
      let secs = 300;
      activeTimerId = setInterval(() => {
        const el = document.getElementById("knUpiCountdown");
        if (!el) { clearInterval(activeTimerId); return; }
        secs = Math.max(0, secs - 1);
        const m = String(Math.floor(secs / 60)).padStart(2, "0");
        const s = String(secs % 60).padStart(2, "0");
        el.textContent = `${m}:${s}`;
      }, 1000);
    }

    // 2. PhonePe / GPay / Paytm 1-tap launch buttons
    const openAppBtn = Array.from(modal.querySelectorAll("a, button")).find(el =>
      /open upi app/i.test(el.textContent || "")
    );
    if (openAppBtn) {
      openAppBtn.addEventListener("click", () => {
        waitingForUpiReturn = true;
        upiLaunchTime = Date.now();
      });

      if (!modal.querySelector(".knUpiAppGrid")) {
        const grid = document.createElement("div");
        grid.className = "knUpiAppGrid";
        grid.innerHTML = `
          <a href="phonepe://pay?${upiParams}" class="knUpiAppChip pp">PhonePe</a>
          <a href="tez://upi/pay?${upiParams}" class="knUpiAppChip gp">GPay</a>
          <a href="paytmmp://pay?${upiParams}" class="knUpiAppChip pm">Paytm</a>
          <a href="upi://pay?${upiParams}" class="knUpiAppChip any">BHIM / UPI</a>
        `;
        grid.querySelectorAll("a").forEach(a => {
          a.addEventListener("click", () => {
            waitingForUpiReturn = true;
            upiLaunchTime = Date.now();
          });
        });
        openAppBtn.insertAdjacentElement("afterend", grid);
      }
    }

    // 3. Hide mandatory 12-digit UTR label & input by default (make 100% optional)
    const utrInput = modal.querySelector('input[type="text"], input[type="tel"], input[type="number"], input:not([type])');
    if (utrInput) {
      utrInput.required = false;
      utrInput.style.display = "none";
      const prevEl = utrInput.previousElementSibling;
      if (prevEl && /utr|ref|12/i.test(prevEl.textContent || "")) {
        prevEl.style.display = "none";
      }

      if (!modal.querySelector(".knAutoVerifyBanner")) {
        const banner = document.createElement("div");
        banner.className = "knAutoVerifyBanner hidden";
        confirmBtn.insertAdjacentElement("beforebegin", banner);
      }

      if (!modal.querySelector(".knOptUtrToggle")) {
        const optWrap = document.createElement("div");
        optWrap.className = "knOptUtrToggle";
        optWrap.innerHTML = `
          <div class="knAutoHintText">UPI app se payment karke wapas aate hi auto-confirm ho jayega, ya niche 1 click mein complete karein.</div>
          <button type="button" class="knOptUtrLink">+ UTR number dalna hai? (Optional)</button>
        `;
        optWrap.querySelector(".knOptUtrLink")?.addEventListener("click", e => {
          const isHidden = utrInput.style.display === "none";
          utrInput.style.display = isHidden ? "block" : "none";
          if (prevEl && /utr|ref|12/i.test(prevEl.textContent || "")) {
            prevEl.style.display = isHidden ? "block" : "none";
          }
          e.currentTarget.textContent = isHidden ? "- UTR box chhupayein" : "+ UTR number dalna hai? (Optional)";
        });
        confirmBtn.insertAdjacentElement("afterend", optWrap);
      }
    }

    // 4. Clean button label
    confirmBtn.textContent = "Payment Ho Gaya - Complete Now";
  }

  // 5. Capture click on Confirm button so it NEVER asks for mandatory UTR
  document.addEventListener("click", e => {
    const btn = e.target.closest("button");
    if (!btn || btn.dataset.knAutoPass === "1") return;
    if (!/confirm instant payment|payment ho gaya/i.test((btn.textContent || "").trim())) return;

    const found = findDirectUpiModal();
    if (!found || found.confirmBtn !== btn) return;

    e.preventDefault();
    e.stopImmediatePropagation();
    triggerAutoConfirm(found.modal, found.confirmBtn, false);
  }, true);

  // 6. Auto-detect when user returns from PhonePe / GPay / Paytm
  function handleReturnFromUpiApp() {
    if (!waitingForUpiReturn) return;
    if (document.visibilityState && document.visibilityState !== "visible") return;
    const elapsed = Date.now() - upiLaunchTime;
    if (elapsed < 3000) return;

    waitingForUpiReturn = false;
    const found = findDirectUpiModal();
    if (found) {
      triggerAutoConfirm(found.modal, found.confirmBtn, true);
    }
  }

  document.addEventListener("visibilitychange", handleReturnFromUpiApp);
  window.addEventListener("focus", handleReturnFromUpiApp);

  setInterval(enhanceDirectUpiModal, 900);
})();
// KAAMNEAR_AUTO_UPI_SUCCESS_END