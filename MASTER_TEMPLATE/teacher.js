// ============================================================
// RJ QR CODE APP - TEACHER SCANNER LOGIC (teacher.js)
// Fixes:
// 1. Respects ?label=DELIVERED (never stuck on "PRESENT")
// 2. Auto-clears feedback banner after 1.8 seconds
// 3. Explicit GREEN dot (valid) / RED dot (duplicate/invalid)
//    + Siren alert sound + Phone vibration
// ============================================================

let currentTeacher = null;
let selectedEventId = "";
let html5QrCode = null;
let lastScanLock = {};
let scannedSet = new Set();
let validStudentMap = {};
let lastFiveScans = [];
let feedbackTimer = null;

const QUEUE_KEY = "rj_qr_pending_queue";
const SCANNED_KEY = "rj_qr_scanned_set";
const VALID_STUDENTS_KEY = "rj_qr_valid_students";
const CONFIRM_LABEL_KEY = "rj_confirm_label";

// Reads ?label=DELIVERED from the URL first; defaults to DELIVERED/SCANNED
function getActiveConfirmLabel() {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get("label");
  if (fromUrl && fromUrl.trim()) {
    const clean = fromUrl.trim().toUpperCase();
    localStorage.setItem(CONFIRM_LABEL_KEY, clean);
    return clean;
  }
  const saved = localStorage.getItem(CONFIRM_LABEL_KEY);
  return (saved && saved.trim() && saved.toUpperCase() !== "PRESENT")
    ? saved.trim().toUpperCase()
    : "SCANNED";
}

window.addEventListener("DOMContentLoaded", () => {
  if (typeof SCHOOL_CONFIG !== "undefined") {
    document.title = SCHOOL_CONFIG.schoolName + " - Teacher Scanner";
    document.getElementById("schoolTitle").textContent = SCHOOL_CONFIG.schoolName;
    document.getElementById("schoolLogo").src = SCHOOL_CONFIG.schoolLogo;
    document.getElementById("rjLogo").src = SCHOOL_CONFIG.providerLogo;
    document.getElementById("providerText").textContent = SCHOOL_CONFIG.providerName;
  }

  try {
    scannedSet = new Set(JSON.parse(localStorage.getItem(SCANNED_KEY) || "[]"));
  } catch (e) {
    scannedSet = new Set();
  }
  try {
    validStudentMap = JSON.parse(localStorage.getItem(VALID_STUDENTS_KEY) || "{}");
  } catch (e) {
    validStudentMap = {};
  }

  // Ensure the active confirmation label is loaded from URL
  getActiveConfirmLabel();
  updatePendingBadge();
  window.addEventListener("online", () => syncPendingQueue());
});

async function apiCall(action, data = {}) {
  const url = SCHOOL_CONFIG.scriptUrl;
  const res = await fetch(url, {
    method: "POST",
    body: JSON.stringify({ action, data })
  });
  return await res.json();
}

async function loginTeacher() {
  const id = document.getElementById("tIdInput").value.trim();
  const password = document.getElementById("tPassInput").value.trim();
  const msg = document.getElementById("tLoginMsg");

  if (!id || !password) {
    msg.textContent = "Enter both Teacher ID and Password.";
    return;
  }

  msg.textContent = "Verifying...";
  try {
    const res = await apiCall("loginTeacher", { id, password });
    if (res.ok && res.teacher) {
      currentTeacher = res.teacher;
      const modeLabel = getActiveConfirmLabel();
      document.getElementById("teacherBadge").textContent =
        `Logged in: ${currentTeacher.name} (${currentTeacher.id}) • Mode: ${modeLabel}`;
      document.getElementById("teacherLoginBox").classList.add("hidden");
      document.getElementById("scannerBox").classList.remove("hidden");
      await loadValidStudents();
      loadActiveEvents();
    } else {
      msg.textContent = res.message || "Invalid Teacher ID or Password.";
    }
  } catch (err) {
    msg.textContent = "Cannot connect. Check internet and config.js URL.";
  }
}

async function loadValidStudents() {
  try {
    const res = await apiCall("getStudents");
    if (res.ok && Array.isArray(res.students)) {
      validStudentMap = {};
      res.students.forEach(s => {
        if (s.id) {
          validStudentMap[String(s.id).trim()] = {
            name: s.name || "",
            className: s.className || ""
          };
        }
      });
      localStorage.setItem(VALID_STUDENTS_KEY, JSON.stringify(validStudentMap));
    }
  } catch (err) {
    // Offline fallback uses cached validStudentMap
  }
}

function logoutTeacher() {
  stopScanner();
  currentTeacher = null;
  selectedEventId = "";
  document.getElementById("scannerBox").classList.add("hidden");
  document.getElementById("teacherLoginBox").classList.remove("hidden");
  document.getElementById("tPassInput").value = "";
  document.getElementById("tLoginMsg").textContent = "";
  document.getElementById("teacherBadge").textContent = "Log in to start scanning";
}

async function loadActiveEvents() {
  const select = document.getElementById("activeEventSelect");
  try {
    const res = await apiCall("getEvents");
    const active = (res.events || []).filter(e => e.status === "ON");
    if (!active.length) {
      select.innerHTML = `<option value="">-- No active (ON) events --</option>`;
      return;
    }
    select.innerHTML = `<option value="">-- Select an Event to Start --</option>` +
      active.map(e => `<option value="${e.id}">${e.name} (${e.date})</option>`).join("");
  } catch (err) {
    select.innerHTML = `<option value="">-- Error loading events --</option>`;
  }
}

function onEventChange() {
  selectedEventId = document.getElementById("activeEventSelect").value;
  if (!selectedEventId) {
    stopScanner();
    return;
  }
  loadValidStudents();
  startScanner();
}

function startScanner() {
  if (html5QrCode) return;
  html5QrCode = new Html5Qrcode("reader");
  html5QrCode.start(
    { facingMode: "environment" },
    { fps: 10, qrbox: { width: 230, height: 230 } },
    decodedText => processScan(decodedText.trim()),
    () => {}
  ).catch(() => {
    showFeedback("err", "Camera permission denied or unavailable.");
    html5QrCode = null;
  });
}

function stopScanner() {
  if (html5QrCode) {
    html5QrCode.stop().then(() => {
      html5QrCode.clear();
      html5QrCode = null;
    }).catch(() => {
      html5QrCode = null;
    });
  }
}

function handleManualScan() {
  const input = document.getElementById("manualIdInput");
  const id = input.value.trim();
  if (!id) return;
  processScan(id);
  input.value = "";
}

function processScan(studentId) {
  if (!selectedEventId) {
    triggerAlert("err");
    showFeedback("err", "Select an active event first.");
    return;
  }
  if (!studentId) return;

  // 2-second cooldown so the same frame isn't read twice instantly
  const now = Date.now();
  if (lastScanLock[studentId] && now - lastScanLock[studentId] < 2000) return;
  lastScanLock[studentId] = now;

  const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const confirmLabel = getActiveConfirmLabel();

  // 1. INVALID QR (not in Students list) -> RED dot + siren + vibration
  const studentInfo = validStudentMap[studentId];
  if (Object.keys(validStudentMap).length > 0 && !studentInfo) {
    triggerAlert("err");
    showFeedback("err", `INVALID QR: ${studentId}`);
    addToLastFive(timeStr, studentId, "INVALID");
    return;
  }

  const key = `${selectedEventId}|${studentId}`;
  const displayName = studentInfo && studentInfo.name ? `${studentId} - ${studentInfo.name}` : studentId;

  // 2. DUPLICATE SCAN -> RED dot + siren + vibration
  if (scannedSet.has(key)) {
    triggerAlert("dup");
    showFeedback("dup", `ALREADY ${confirmLabel}: ${displayName}`);
    addToLastFive(timeStr, studentId, "DUPLICATE");
    return;
  }

  // 3. VALID SCAN -> GREEN dot + chime + short vibration
  scannedSet.add(key);
  localStorage.setItem(SCANNED_KEY, JSON.stringify(Array.from(scannedSet)));
  triggerAlert("ok");
  showFeedback("ok", `${confirmLabel}: ${displayName}`);
  addToLastFive(timeStr, studentId, navigator.onLine ? "SYNCING..." : "QUEUED");

  enqueueScan({
    eventId: selectedEventId,
    studentId,
    teacherId: currentTeacher ? currentTeacher.id : "Unknown",
    timestamp: new Date().toISOString(),
    status: confirmLabel
  });
}

function enqueueScan(scanObj) {
  const queue = getQueue();
  queue.push(scanObj);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  updatePendingBadge();
  syncPendingQueue();
}

function getQueue() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
  } catch (e) {
    return [];
  }
}

let isSyncing = false;
async function syncPendingQueue() {
  if (isSyncing || !navigator.onLine) return;
  const queue = getQueue();
  if (!queue.length) return;

  isSyncing = true;
  const remaining = [];

  for (const item of queue) {
    try {
      const res = await apiCall("addScan", item);
      if (res.ok) {
        updateLastFiveStatus(item.studentId, item.status || "SYNCED");
      } else {
        remaining.push(item);
        updateLastFiveStatus(item.studentId, "QUEUED");
      }
    } catch (err) {
      remaining.push(item);
      updateLastFiveStatus(item.studentId, "QUEUED");
    }
  }

  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  updatePendingBadge();
  isSyncing = false;
}

function updatePendingBadge() {
  const count = getQueue().length;
  const badge = document.getElementById("syncStatus");
  if (!badge) return;
  badge.textContent = `Pending Sync: ${count}`;
  badge.className = count === 0 ? "badge badge-on" : "badge badge-off";
}

// ==========================================
// FEEDBACK BANNER: RED/GREEN DOT + AUTO-CLEAR (1.8s)
// ==========================================
function showFeedback(type, message) {
  const box = document.getElementById("scanFeedback");
  const dot = document.getElementById("feedbackDot");
  const text = document.getElementById("feedbackText");
  if (!box || !dot || !text) return;

  if (feedbackTimer) clearTimeout(feedbackTimer);

  box.className = `scan-status show ${type}`;
  dot.classList.remove("hidden");
  dot.style.display = "inline-block";
  dot.style.width = "16px";
  dot.style.height = "16px";
  dot.style.borderRadius = "50%";
  dot.style.flexShrink = "0";

  if (type === "ok") {
    dot.style.background = "#22c55e";
    dot.style.boxShadow = "0 0 12px #22c55e";
  } else {
    // Both "dup" (duplicate) and "err" (invalid) show RED dot
    dot.style.background = "#ef4444";
    dot.style.boxShadow = "0 0 12px #ef4444";
  }

  text.textContent = message;

  // Auto-hide after 1.8 seconds so errors never stay stuck on screen
  feedbackTimer = setTimeout(() => {
    box.classList.remove("show");
    dot.style.display = "none";
    text.textContent = "";
  }, 1800);
}

// ==========================================
// SOUND (SIREN / CHIME) + VIBRATION ALERT
// ==========================================
function triggerAlert(type) {
  // 1. Vibration (works on Android phones; ignored safely on desktop/iOS)
  try {
    if (navigator.vibrate) {
      if (type === "ok") {
        navigator.vibrate(120);                 // Single crisp buzz for valid scan
      } else {
        navigator.vibrate([180, 80, 180]);      // Double/siren buzz for duplicate or invalid
      }
    }
  } catch (e) {}

  // 2. Web Audio Siren / Chime
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.25, now);

    if (type === "ok") {
      // Pleasant ascending chime for VALID scan
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(1040, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.2);
    } else {
      // Short two-tone siren alert for DUPLICATE / INVALID scan
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.setValueAtTime(340, now + 0.15);
      osc.frequency.setValueAtTime(620, now + 0.30);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.45);
      osc.start(now);
      osc.stop(now + 0.48);
    }
  } catch (e) {}
}

function addToLastFive(time, studentId, status) {
  lastFiveScans.unshift({ time, studentId, status });
  if (lastFiveScans.length > 5) lastFiveScans.pop();
  renderLastFive();
}

function updateLastFiveStatus(studentId, newStatus) {
  const entry = lastFiveScans.find(s => s.studentId === studentId && (s.status === "SYNCING..." || s.status === "QUEUED"));
  if (entry) {
    entry.status = newStatus;
    renderLastFive();
  }
}

function renderLastFive() {
  const tbody = document.getElementById("lastFiveBody");
  if (!tbody) return;
  tbody.innerHTML = lastFiveScans.map(s => {
    const isBad = s.status === "DUPLICATE" || s.status === "INVALID" || s.status === "QUEUED";
    return `
      <tr>
        <td>${s.time}</td>
        <td><strong>${s.studentId}</strong></td>
        <td><span class="badge ${isBad ? "badge-off" : "badge-on"}">${s.status}</span></td>
      </tr>
    `;
  }).join("");
}