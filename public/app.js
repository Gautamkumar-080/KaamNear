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

// Live Firestore Listeners
let myBookingsUnsub = null;
let providerJobsUnsub = null;
let chatUnsub = null;
let activeChatBookingId = null;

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

function closeProfileDropdown() {
  $("profileDropdown")?.classList.add("hidden");
  $("userChip")?.setAttribute("aria-expanded", "false");
}

function showPage(page) {
  closeProfileDropdown();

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

  if (page === "provider" && currentUser) loadProviderProfile();
  if (page === "orders" && currentUser) subscribeMyBookings();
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

document.addEventListener("click", event => {
  if (!event.target.closest("#profileMenuWrap")) {
    closeProfileDropdown();
  }
});

// ==================================
// 2. GEOCODING & 3D MAP HELPERS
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

// --- 2A. 3D LOCATION PICKER ---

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

// --- 2B. FIRST-TIME SMART LOCATION ONBOARDING ---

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
    notify("Location & Profile setup complete! Ab aap ready hain.");
    if (currentPage === "profile") renderProfilePage();
  } catch (err) {
    handleError(err);
  } finally {
    btn.disabled = false;
  }
});

$("skipOnboardingBtn")?.addEventListener("click", () => $("onboardingDialog").close());

// --- 2C. HOME 3D EXPLORER MAP ---

function ensureHome3dMap() {
  if (!window.maplibregl) return;
  if (!homeMap) {
    const center = userCoords
      ? [userCoords.lng, userCoords.lat]
      : DEFAULT_INDIA_CENTER;

    homeMap = new maplibregl.Map({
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

// --- 2D. 3D REAL-TIME LIVE TRACKING MODAL ---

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
      notify("Partner aapki location par pahunch gaya!");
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

// --- 2E. PROVIDER LIVE GPS SHARING ---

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

  notify("Live GPS ON! Customer ab aapko 3D map par live dekh sakta hai.");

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

  // Immediately open 3D route map for partner too
  openLiveTracking(bookingId);
}

$("stopAllTrackingBtn")?.addEventListener("click", () => {
  stopProviderLiveSharing();
  notify("Live location sharing band kar di gayi.");
});

// ==================================
// 3. IN-APP REAL-TIME BOOKING CHAT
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
      box.innerHTML = `<p class="muted" style="text-align:center;margin:28px 0">Abhi koi message nahi hai. Yahan se direct baat shuru karein!</p>`;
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

$("chatForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!activeChatBookingId || !currentUser) return;

  const text = $("chatInput").value.trim();
  if (!text) return;
  $("chatInput").value = "";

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
});

// ==================================
// 4. EXECUTIVE PROFILE STUDIO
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

  // Auto-create profile in Firestore on first Google/Email login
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

  try {
    const snap = await getDocs(query(
      collection(db, "bookings"),
      where("customerId", "==", currentUser.uid),
      limit(50)
    ));
    const list = snap.docs.map(d => d.data());
    const paid = list.filter(b => b.paymentStatus === "paid");
    const spent = paid.reduce((acc, b) => acc + Number(b.priceEstimate || 0), 0);
    $("statBookings").textContent = String(list.length);
    $("statPaid").textContent = String(paid.length);
    $("statSpent").textContent = `₹${spent.toLocaleString("en-IN")}`;
  } catch (err) {
    console.warn("Profile stats load skipped:", err);
  }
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
// 5. RAZORPAY & RECEIPT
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
// 6. INITIALIZE FIREBASE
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

    currentUser = user;
    userProfile = null;
    partnerProfile = null;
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
        if (partnerDoc.exists()) {
          partnerProfile = partnerDoc.data();
          isPartner = partnerProfile.status === "approved";
        }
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
    } else if (user && currentPage === "orders") {
      subscribeMyBookings();
    } else if (user && currentPage === "provider") {
      loadProviderProfile();
    }

    if (user) {
      setTimeout(maybeShowLocationOnboarding, 500);
    }
  });

  searchProviders();
} else {
  $("searchInfo").textContent =
    "Firebase connection pending. Setup ke baad real providers dikhne lagenge.";
}

// ==================================
// 7. NAVIGATION & AUTH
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
// 8. AUTO GPS + MANUAL MAP + VOICE SEARCH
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
    notify("Voice search Chrome / Edge mobile ya desktop par chalta hai.");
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
// 9. PARTNER HUB & LIVE JOBS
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
  btn.textContent = avail ? "🟢 Available (Click to Pause)" : "🔴 Busy (Click to Go Online)";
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
    updatePartnerAvailButton();
    $("providerForm").classList.add("hidden");

    $("providerStatus").textContent =
      `Partner Status: ${partnerProfile.status.toUpperCase()}` +
      (partnerProfile.upiId ? ` | UPI ID: ${partnerProfile.upiId}` : "");

    if (partnerProfile.status === "approved") {
      subscribeProviderJobs();
    } else {
      $("providerJobs").textContent = "Jobs will appear live here after admin approval.";
    }
  } catch (error) {
    handleError(error);
  }
}

function subscribeProviderJobs() {
  if (!currentUser) return;
  if (providerJobsUnsub) {
    providerJobsUnsub();
    providerJobsUnsub = null;
  }

  const q = query(
    collection(db, "bookings"),
    where("providerId", "==", currentUser.uid),
    limit(40)
  );

  let firstSnap = true;
  providerJobsUnsub = onSnapshot(q, snap => {
    const jobs = snap.docs.map(item => ({ id: item.id, ...item.data() }));
    jobs.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

    if (!firstSnap && snap.docChanges().some(c => c.type === "added")) {
      notify("🔔 Nayi Customer Booking aayi hai! Exact location card par dekhein.");
    }
    firstSnap = false;

    jobs.forEach(j => { bookingsCache[j.id] = j; });
    $("providerJobs").innerHTML = jobs.length
      ? jobs.map(job => bookingCard(job, true)).join("")
      : "<p>Abhi koi customer booking request nahi aayi hai.</p>";
  }, err => handleError(err));
}

// ==================================
// 10. CUSTOMER BOOKING, LOCATION, OTP & LIVE UPDATES
// ==================================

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

  $("bookingProvider").textContent =
    `${selectedProvider.name} - ${selectedProvider.category}`;

  $("bookingAmount").textContent =
    `Service Charge: ₹${selectedProvider.price}`;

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
  const paymentMode = String(form.get("paymentMode") || "online");
  const priceEstimate = Number(selectedProvider.price) || 0;

  let custLat = Number(form.get("customerLat")) || userProfile?.lat || userCoords?.lat || null;
  let custLng = Number(form.get("customerLng")) || userProfile?.lng || userCoords?.lng || null;

  // If user typed address manually without clicking map pin, auto-geocode it so partner still gets a real map pin!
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
      address: addressText,
      customerLat: custLat,
      customerLng: custLng,
      date: String(form.get("date")),
      note: String(form.get("note")).trim(),
      providerId: selectedProvider.id,
      providerName: selectedProvider.name,
      providerPhone: selectedProvider.phone || "",
      providerUpiId: selectedProvider.upiId || "",
      providerLat: Number(selectedProvider.lat) || null,
      providerLng: Number(selectedProvider.lng) || null,
      service: selectedProvider.category,
      priceEstimate,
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

    await addDoc(collection(db, "bookings"), booking);
    if ($("bookingDialog").open) $("bookingDialog").close();

    notify(
      paymentStatus === "paid"
        ? "Payment successful! Aapki exact location partner ko bhej di gayi hai."
        : "Booking sent! Aapki exact location partner ko bhej di gayi hai."
    );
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

  // Provider Live GPS Sharing + Turn-by-Turn Navigation to Customer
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

  // 3D Live Tracking & Route Map
  if (job.status !== "cancelled") {
    actions += `
      <button class="btn small outline"
        data-live-track="${escapeHTML(job.id)}">${forProvider ? "🗺️ 3D Route Map" : "🛰️ 3D Live Track"}</button>`;

    actions += `
      <button class="btn small outline"
        data-open-chat="${escapeHTML(job.id)}">💬 Chat${msgCount ? ` (${msgCount})` : ""}</button>`;
  }

  // Customer can cancel while still requested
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
      <p>Date: ${escapeHTML(job.date)} • Phone: ${escapeHTML(job.phone)}</p>
      <p>Problem: ${escapeHTML(job.note)}</p>
      <p>
        Amount: <strong>₹${escapeHTML(amount)}</strong> •
        <span class="payBadge ${payStatus}">${payStatus === "paid" ? "PAID" : "PENDING"}</span>
      </p>
      ${job.paymentId ? `<p class="muted">Txn ID: ${escapeHTML(job.paymentId)}</p>` : ""}
      ${ratingBox}
      <div class="cardActions">${actions}</div>
    </article>`;
}

function subscribeMyBookings() {
  if (!currentUser) return;
  if (myBookingsUnsub) {
    myBookingsUnsub();
    myBookingsUnsub = null;
  }

  $("myBookings").textContent = "Loading live bookings...";

  const q = query(
    collection(db, "bookings"),
    where("customerId", "==", currentUser.uid),
    limit(40)
  );

  myBookingsUnsub = onSnapshot(q, snapshot => {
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
      : "<p>You have no bookings yet. Home page se apni pehli service book karein!</p>";
  }, error => handleError(error));
}

// ==================================
// 11. PRIVATE ADMIN DASHBOARD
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
      <div class="stat"><strong>${providers.length}</strong>Pending Approvals</div>
      <div class="stat"><strong>${bookings.length}</strong>Recent Bookings</div>
      <div class="stat"><strong>${paidBookings.length}</strong>Paid Orders</div>
      <div class="stat"><strong>₹${totalRevenue.toLocaleString("en-IN")}</strong>Online Revenue</div>`;

    $("pendingProviders").innerHTML = providers.length
      ? providers.map(p => `
        <article class="card">
          <h3>${escapeHTML(p.name)}</h3>
          <p>${escapeHTML(p.category)}</p>
          <p>${escapeHTML(p.city)}, ${escapeHTML(p.state)} (${escapeHTML(p.pincode)})</p>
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
// 12. GLOBAL CLICK HANDLERS
// ==================================

document.addEventListener("click", async event => {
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

      notify("Payment successful!");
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

      // Provider OTP Verification before completing job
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

      notify(nextStatus === "completed" ? "✅ OTP Verified & Job Completed!" : `Booking updated: ${nextStatus}`);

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