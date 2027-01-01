// ============================================================
// RJ QR CODE APP - TEACHER SCANNER LOGIC (teacher.js)
// Features: Instant green-dot UI, local duplicate check,
// background/offline sync queue, last 5 scans
// ============================================================

let currentTeacher = null;
let selectedEventId = "";
let html5QrCode = null;
let lastScanLock = {};      // Short cooldown to stop double-read of same frame
let scannedSet = new Set(); // Local instant duplicate check: "eventId|studentId"
let lastFiveScans = [];

const QUEUE_KEY = "rj_qr_pending_queue";
const SCANNED_KEY = "rj_qr_scanned_set";

window.addEventListener("DOMContentLoaded", () => {
  if (typeof SCHOOL_CONFIG !== "undefined") {
    document.title = SCHOOL_CONFIG.schoolName + " - Teacher Scanner";
    document.getElementById("schoolTitle").textContent = SCHOOL_CONFIG.schoolName;
    document.getElementById("schoolLogo").src = SCHOOL_CONFIG.schoolLogo;
    document.getElementById("rjLogo").src = SCHOOL_CONFIG.providerLogo;
    document.getElementById("providerText").textContent = SCHOOL_CONFIG.providerName;
  }

  // Restore local duplicate memory and pending queue count
  try {
    const saved = JSON.parse(localStorage.getItem(SCANNED_KEY) || "[]");
    scannedSet = new Set(saved);
  } catch (e) {
    scannedSet = new Set();
  }
  updatePendingBadge();

  // Auto-sync whenever internet comes back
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
      document.getElementById("teacherBadge").textContent = `Logged in: ${currentTeacher.name} (${currentTeacher.id})`;
      document.getElementById("teacherLoginBox").classList.add("hidden");
      document.getElementById("scannerBox").classList.remove("hidden");
      loadActiveEvents();
    } else {
      msg.textContent = res.message || "Invalid Teacher ID or Password.";
    }
  } catch (err) {
    msg.textContent = "Cannot connect. Check internet and config.js URL.";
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
  startScanner();
}

function startScanner() {
  if (html5QrCode) return; // Already running
  html5QrCode = new Html5Qrcode("reader");
  html5QrCode.start(
    { facingMode: "environment" },
    { fps: 10, qrbox: { width: 230, height: 230 } },
    decodedText => processScan(decodedText.trim()),
    () => {} // Ignore frame read errors
  ).catch(err => {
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
    showFeedback("err", "Select an active event first.");
    return;
  }
  if (!studentId) return;

  // Prevent rapid re-reading the same QR frame within 2 seconds
  const now = Date.now();
  if (lastScanLock[studentId] && now - lastScanLock[studentId] < 2000) return;
  lastScanLock[studentId] = now;

  const key = `${selectedEventId}|${studentId}`;
  const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  // Instant local duplicate check
  if (scannedSet.has(key)) {
    playBeep(300, 0.12);
    showFeedback("dup", `ALREADY SCANNED: ${studentId}`);
    addToLastFive(timeStr, studentId, "DUPLICATE");
    return;
  }

  // Instant green-dot UI response (zero waiting for server)
  scannedSet.add(key);
  localStorage.setItem(SCANNED_KEY, JSON.stringify(Array.from(scannedSet)));
  playBeep(880, 0.08);
  showFeedback("ok", `SCANNED: ${studentId}`);
  addToLastFive(timeStr, studentId, "QUEUED");

  // Push to offline-safe queue and sync in background
  enqueueScan({
    eventId: selectedEventId,
    studentId,
    teacherId: currentTeacher ? currentTeacher.id : "Unknown",
    timestamp: new Date().toISOString()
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
      if (!res.ok) {
        remaining.push(item);
      }
    } catch (err) {
      remaining.push(item);
    }
  }

  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  updatePendingBadge();
  isSyncing = false;
}

function updatePendingBadge() {
  const count = getQueue().length;
  const badge = document.getElementById("syncStatus");
  badge.textContent = `Pending Sync: ${count}`;
  badge.className = count === 0 ? "badge badge-on" : "badge badge-off";
}

function showFeedback(type, message) {
  const box = document.getElementById("scanFeedback");
  const dot = document.getElementById("feedbackDot");
  const text = document.getElementById("feedbackText");

  box.className = `scan-status show ${type}`;
  dot.classList.toggle("hidden", type !== "ok");
  text.textContent = message;
}

function addToLastFive(time, studentId, status) {
  lastFiveScans.unshift({ time, studentId, status });
  if (lastFiveScans.length > 5) lastFiveScans.pop();

  const tbody = document.getElementById("lastFiveBody");
  tbody.innerHTML = lastFiveScans.map(s => `
    <tr>
      <td>${s.time}</td>
      <td><strong>${s.studentId}</strong></td>
      <td><span class="badge ${s.status === "DUPLICATE" ? "badge-off" : "badge-on"}">${s.status}</span></td>
    </tr>
  `).join("");
}

function playBeep(freq, duration) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch (e) {}
}