// ============================================================
// RJ QR CODE APP - TEACHER SCANNER LOGIC (teacher.js)
// FINAL FAST-QUEUE + CROSS-DEVICE SYNC BUILD
// ============================================================

let currentTeacher = null;
let selectedEventId = "";
let html5QrCode = null;
let lastScanLock = {};
let scannedSet = new Set();
let validStudentMap = {};
let lastFiveScans = [];
let feedbackTimer = null;
let sharedAudioCtx = null;

const QUEUE_KEY = "rj_qr_pending_queue";
const SCANNED_KEY = "rj_qr_scanned_set";
const VALID_STUDENTS_KEY = "rj_qr_valid_students";
const CONFIRM_LABEL_KEY = "rj_confirm_label";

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

function unlockAudio() {
  try {
    if (!sharedAudioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx && sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume();
    }
  } catch (e) {}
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

  getActiveConfirmLabel();
  updatePendingBadge();
  window.addEventListener("online", () => scheduleSync(100));
});

async function apiCall(action, data = {}) {
  const url = SCHOOL_CONFIG.scriptUrl;
  const res = await fetch(url, {
    method: "POST",
    body: JSON.stringify({ action, data })
  });
  return await res.json();
}

async function loadRemoteSettings() {
  try {
    const res = await apiCall("getSettings");
    if (res.ok && res.settings && res.settings.confirmLabel) {
      const params = new URLSearchParams(window.location.search);
      if (!params.get("label")) {
        localStorage.setItem(CONFIRM_LABEL_KEY, res.settings.confirmLabel.toUpperCase());
      }
    }
  } catch (err) {}
}

async function loginTeacher() {
  unlockAudio();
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
      await loadRemoteSettings();
      const modeLabel = getActiveConfirmLabel();
      document.getElementById("teacherBadge").textContent =
        `Logged in: ${currentTeacher.name} (${currentTeacher.id}) • Mode: ${modeLabel}`;
      document.getElementById("teacherLoginBox").classList.add("hidden");
      document.getElementById("scannerBox").classList.remove("hidden");
      loadValidStudents();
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
  } catch (err) {}
}

async function loadExistingScans(eventId) {
  if (!eventId) return;
  try {
    const res = await apiCall("getScans", { eventId });
    if (res.ok && Array.isArray(res.scans)) {
      res.scans.forEach(s => {
        if (s.studentId) {
          scannedSet.add(`${eventId}|${String(s.studentId).trim()}`);
        }
      });
      localStorage.setItem(SCANNED_KEY, JSON.stringify(Array.from(scannedSet)));
    }
  } catch (err) {}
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
  unlockAudio();
  selectedEventId = document.getElementById("activeEventSelect").value;
  if (!selectedEventId) {
    stopScanner();
    return;
  }
  loadValidStudents();
  loadExistingScans(selectedEventId);
  startScanner();
}

function startScanner() {
  if (html5QrCode) return;
  html5QrCode = new Html5Qrcode("reader");
  html5QrCode.start(
    { facingMode: "environment" },
    { fps: 15, qrbox: { width: 230, height: 230 } },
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
  unlockAudio();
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

  const now = Date.now();
  if (lastScanLock[studentId] && now - lastScanLock[studentId] < 1500) return;
  lastScanLock[studentId] = now;

  const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const confirmLabel = getActiveConfirmLabel();

  const studentInfo = validStudentMap[studentId];
  if (Object.keys(validStudentMap).length > 0 && !studentInfo) {
    triggerAlert("err");
    showFeedback("err", `INVALID QR: ${studentId}`);
    addToLastFive(timeStr, studentId, "INVALID");
    return;
  }

  const key = `${selectedEventId}|${studentId}`;
  const displayName = studentInfo && studentInfo.name ? `${studentId} - ${studentInfo.name}` : studentId;

  if (scannedSet.has(key)) {
    triggerAlert("dup");
    showFeedback("dup", `ALREADY ${confirmLabel}: ${displayName}`);
    addToLastFive(timeStr, studentId, "DUPLICATE");
    return;
  }

  scannedSet.add(key);
  localStorage.setItem(SCANNED_KEY, JSON.stringify(Array.from(scannedSet)));
  triggerAlert("ok");
  showFeedback("ok", `${confirmLabel}: ${displayName}`);
  addToLastFive(timeStr, studentId, navigator.onLine ? "SAVING..." : "QUEUED");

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
  scheduleSync(50);
}

let syncTimer = null;
function scheduleSync(delayMs) {
  if (syncTimer) return;
  syncTimer = setTimeout(() => {
    syncTimer = null;
    syncPendingQueue();
  }, delayMs);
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
  try {
    if (queue.length > 1) {
      const res = await apiCall("addScansBatch", { scans: queue });
      if (res.ok) {
        queue.forEach(item => updateLastFiveStatus(item.studentId, item.status || "SYNCED"));
        localStorage.setItem(QUEUE_KEY, "[]");
      }
    } else {
      const item = queue[0];
      const res = await apiCall("addScan", item);
      if (res.ok) {
        queue.shift();
        localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
        updateLastFiveStatus(item.studentId, res.duplicate ? "DUPLICATE" : (item.status || "SYNCED"));
      } else {
        updateLastFiveStatus(item.studentId, "QUEUED");
      }
    }
  } catch (err) {
    queue.forEach(item => updateLastFiveStatus(item.studentId, "QUEUED"));
  }

  updatePendingBadge();
  isSyncing = false;
}

function updatePendingBadge() {
  const count = getQueue().length;
  const badge = document.getElementById("syncStatus");
  if (!badge) return;
  badge.textContent = count === 0 ? "Synced: All OK" : `Pending Sync: ${count}`;
  badge.className = count === 0 ? "badge badge-on" : "badge badge-off";
}

function showFeedback(type, message) {
  const box = document.getElementById("scanFeedback");
  const dot = document.getElementById("feedbackDot");
  const text = document.getElementById("feedbackText");

  if (feedbackTimer) clearTimeout(feedbackTimer);

  if (box && dot && text) {
    box.className = `scan-status show ${type}`;
    dot.classList.remove("hidden");
    dot.style.display = "inline-block";
    dot.style.width = "16px";
    dot.style.height = "16px";
    dot.style.borderRadius = "50%";
    dot.style.flexShrink = "0";
    dot.style.background = type === "ok" ? "#22c55e" : "#ef4444";
    dot.style.boxShadow = type === "ok" ? "0 0 12px #22c55e" : "0 0 12px #ef4444";
    text.textContent = message;
  }

  const reader = document.getElementById("reader");
  if (reader) {
    reader.style.position = "relative";
    let overlay = document.getElementById("rjDotOverlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "rjDotOverlay";
      overlay.style.position = "absolute";
      overlay.style.inset = "0";
      overlay.style.display = "flex";
      overlay.style.alignItems = "center";
      overlay.style.justifyContent = "center";
      overlay.style.pointerEvents = "none";
      overlay.style.zIndex = "30";
      reader.appendChild(overlay);
    }

    const color = type === "ok" ? "#22c55e" : "#ef4444";
    const glow = type === "ok" ? "rgba(34,197,94,0.8)" : "rgba(239,68,68,0.8)";
    overlay.innerHTML = `
      <div style="
        width: 78px; height: 78px; border-radius: 50%;
        background: ${color};
        box-shadow: 0 0 28px ${glow}, 0 0 60px ${glow};
        border: 4px solid #ffffff;
        display: flex; align-items: center; justify-content: center;
        color: #ffffff; font-size: 38px; font-weight: 900;
      ">${type === "ok" ? "✓" : "✕"}</div>
    `;
    overlay.style.display = "flex";
    setTimeout(() => { overlay.style.display = "none"; }, 1000);
  }

  feedbackTimer = setTimeout(() => {
    if (box) box.classList.remove("show");
    if (dot) dot.style.display = "none";
    if (text) text.textContent = "";
  }, 1500);
}

function triggerAlert(type) {
  try {
    if (navigator.vibrate) {
      navigator.vibrate(type === "ok" ? 100 : [160, 70, 160]);
    }
  } catch (e) {}

  try {
    unlockAudio();
    if (!sharedAudioCtx) return;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);

    const now = sharedAudioCtx.currentTime;
    gain.gain.setValueAtTime(0.25, now);

    if (type === "ok") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(1040, now + 0.11);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.16);
    } else {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.setValueAtTime(340, now + 0.13);
      osc.frequency.setValueAtTime(620, now + 0.26);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.38);
      osc.start(now);
      osc.stop(now + 0.40);
    }
  } catch (e) {}
}

function addToLastFive(time, studentId, status) {
  lastFiveScans.unshift({ time, studentId, status });
  if (lastFiveScans.length > 5) lastFiveScans.pop();
  renderLastFive();
}

function updateLastFiveStatus(studentId, newStatus) {
  const entry = lastFiveScans.find(
    s => s.studentId === studentId && (s.status === "SAVING..." || s.status === "QUEUED")
  );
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