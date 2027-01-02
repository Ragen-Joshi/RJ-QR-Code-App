// ============================================================
// RJ QR CODE APP - ADMIN PANEL LOGIC (admin.js)
// Complete Version: Dynamic Teacher Link + Synced Settings
// + Collision-Free Auto-IDs + Live Status + 3-Col Excel + Delete
// ============================================================

let cachedStudents = [];
let cachedUsers = [];
const CONFIRM_LABEL_KEY = "rj_confirm_label";
const ALLOW_ANYONE_KEY = "rj_allow_anyone";

window.addEventListener("DOMContentLoaded", () => {
  if (typeof SCHOOL_CONFIG !== "undefined") {
    document.title = SCHOOL_CONFIG.schoolName + " - Admin Panel";
    document.getElementById("schoolTitle").textContent = SCHOOL_CONFIG.schoolName;
    document.getElementById("schoolLogo").src = SCHOOL_CONFIG.schoolLogo;
    document.getElementById("rjLogo").src = SCHOOL_CONFIG.providerLogo;
    document.getElementById("providerText").textContent = SCHOOL_CONFIG.providerName;
  }

  const dateInput = document.getElementById("eventDateInput");
  if (dateInput) dateInput.value = new Date().toISOString().slice(0, 10);

  const savedLabel = getConfirmLabel();
  const labelInput = document.getElementById("confirmLabelInput");
  if (labelInput) labelInput.value = savedLabel;
  highlightActivePreset(savedLabel);
  updateAllowAnyoneUI();
});

// ==========================================
// CUSTOM CONFIRMATION LABEL HELPERS
// ==========================================
function getConfirmLabel() {
  return (localStorage.getItem(CONFIRM_LABEL_KEY) || "SCANNED").toUpperCase().trim();
}

async function pickPresetLabel(label, btn) {
  const input = document.getElementById("confirmLabelInput");
  if (input) input.value = label;
  localStorage.setItem(CONFIRM_LABEL_KEY, label);
  highlightActivePreset(label);
  await apiCall("saveSetting", { key: "confirmLabel", value: label });
  loadStudents();
}

async function saveConfirmLabel() {
  const input = document.getElementById("confirmLabelInput");
  const clean = (input ? input.value : "").trim().toUpperCase() || "SCANNED";
  if (input) input.value = clean;
  localStorage.setItem(CONFIRM_LABEL_KEY, clean);
  highlightActivePreset(clean);
  await apiCall("saveSetting", { key: "confirmLabel", value: clean });
  alert(`Confirmation word saved & synced as: ${clean}`);
  loadStudents();
}

function highlightActivePreset(label) {
  document.querySelectorAll(".preset-pill").forEach(pill => {
    pill.classList.toggle("active", pill.textContent.trim().toUpperCase() === label);
  });
}

// ==========================================
// DYNAMIC TEACHER SCANNER LINK
// ==========================================
function copyTeacherLink() {
  const label = encodeURIComponent(getConfirmLabel());
  const baseDir = window.location.href.substring(0, window.location.href.lastIndexOf("/") + 1);
  const teacherUrl = `${baseDir}teacher.html?label=${label}`;
  const btn = document.getElementById("copyTeacherLinkBtn");

  if (navigator.clipboard) {
    navigator.clipboard.writeText(teacherUrl).then(() => {
      const oldText = btn.textContent;
      btn.textContent = "Copied!";
      btn.className = "btn btn-sm btn-success";
      setTimeout(() => {
        btn.textContent = oldText;
        btn.className = "btn btn-sm btn-warning";
      }, 1800);
    }).catch(() => prompt("Copy this Teacher Scanner link:", teacherUrl));
  } else {
    prompt("Copy this Teacher Scanner link:", teacherUrl);
  }
}

// ==========================================
// ADMIN LOGIN
// ==========================================
function loginAdmin() {
  const pin = document.getElementById("adminPinInput").value.trim();
  const msg = document.getElementById("loginMsg");

  if (pin === String(SCHOOL_CONFIG.adminPin)) {
    document.getElementById("loginBox").classList.add("hidden");
    document.getElementById("adminDashboard").classList.remove("hidden");
    loadRemoteSettings();
    loadEvents();
    loadStudents();
    loadUsers();
  } else {
    msg.textContent = "Incorrect Admin PIN.";
  }
}

async function loadRemoteSettings() {
  const res = await apiCall("getSettings");
  if (res.ok && res.settings) {
    if (res.settings.confirmLabel) {
      localStorage.setItem(CONFIRM_LABEL_KEY, res.settings.confirmLabel);
      const labelInput = document.getElementById("confirmLabelInput");
      if (labelInput) labelInput.value = res.settings.confirmLabel;
      highlightActivePreset(res.settings.confirmLabel);
    }
    if (res.settings.allowAnyone !== undefined) {
      localStorage.setItem(ALLOW_ANYONE_KEY, String(res.settings.allowAnyone));
      updateAllowAnyoneUI();
    }
  }
}

// ==========================================
// TAB SWITCHING & HELPER
// ==========================================
function switchTab(tabId, btn) {
  document.querySelectorAll("section.card").forEach(sec => sec.classList.add("hidden"));
  document.getElementById(tabId).classList.remove("hidden");
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");

  const helper = document.getElementById("excelHelperWidget");
  if (helper) helper.classList.toggle("hidden", tabId !== "studentsTab");
}

// ==========================================
// GOOGLE APPS SCRIPT API HELPER
// ==========================================
async function apiCall(action, data = {}) {
  const url = SCHOOL_CONFIG.scriptUrl;
  if (!url || url.includes("PASTE_GOOGLE_SCRIPT")) {
    return { ok: false, message: "Google Script URL not set in config.js yet." };
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      body: JSON.stringify({ action, data })
    });
    return await res.json();
  } catch (err) {
    return { ok: false, message: "Network/Script error: " + err.message };
  }
}

function formatShortDate(raw) {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
}

// Collision-free Auto-ID Helper
function getNextNumericId(items, prefix) {
  let maxNum = 0;
  items.forEach(item => {
    const id = String(item.id || "").trim();
    if (id.startsWith(prefix)) {
      const n = parseInt(id.replace(prefix, ""), 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  });
  return maxNum + 1;
}

// ==========================================
// EVENT MANAGEMENT
// ==========================================
async function loadEvents() {
  const tbody = document.getElementById("eventsTableBody");
  const res = await apiCall("getEvents");

  if (!res.ok) {
    tbody.innerHTML = `<tr><td colspan="4" style="color:#f87171;">${res.message || "Could not load events."}</td></tr>`;
    return;
  }
  if (!res.events.length) {
    tbody.innerHTML = `<tr><td colspan="4" style="color:var(--muted);">No events created yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = res.events.map(ev => {
    const isOn = ev.status === "ON";
    return `
      <tr>
        <td>${ev.name}</td>
        <td>${formatShortDate(ev.date)}</td>
        <td><span class="badge ${isOn ? "badge-on" : "badge-off"}">${ev.status}</span></td>
        <td style="display:flex; gap:6px; flex-wrap:wrap;">
          <button class="btn btn-sm ${isOn ? "btn-warning" : "btn-success"}" onclick="toggleEvent('${ev.id}', '${isOn ? "OFF" : "ON"}')">
            Turn ${isOn ? "OFF" : "ON"}
          </button>
          <button class="btn btn-sm btn-secondary" onclick="exportScansCsv('${ev.id}', '${ev.name.replace(/'/g, "")}')">
            Export CSV
          </button>
          <button class="btn btn-sm btn-danger" onclick="deleteEvent('${ev.id}')">Delete</button>
        </td>
      </tr>
    `;
  }).join("");

  const statusSelect = document.getElementById("statusEventSelect");
  if (statusSelect) {
    const prev = statusSelect.value;
    statusSelect.innerHTML = `<option value="">-- Select Event --</option>` +
      res.events.map(ev => `<option value="${ev.id}">${ev.name} (${formatShortDate(ev.date)})</option>`).join("");
    if (prev) statusSelect.value = prev;
    else if (res.events.length) statusSelect.value = res.events[0].id;
  }
}

async function addNewEvent() {
  const name = document.getElementById("eventNameInput").value.trim();
  const date = document.getElementById("eventDateInput").value;
  if (!name) return alert("Enter an event name.");

  const res = await apiCall("addEvent", { name, date });
  if (res.ok) {
    document.getElementById("eventNameInput").value = "";
    loadEvents();
  } else {
    alert(res.message || "Could not create event.");
  }
}

async function toggleEvent(id, newStatus) {
  await apiCall("toggleEvent", { id, status: newStatus });
  loadEvents();
}

async function deleteEvent(id) {
  if (!confirm("Delete this event?")) return;
  await apiCall("deleteEvent", { id });
  loadEvents();
}

async function exportScansCsv(eventId, eventName) {
  const res = await apiCall("getScans", { eventId });
  if (!res.ok) return alert(res.message || "Failed to fetch scans.");

  let csv = "Timestamp,EventID,StudentID,TeacherID,Status\n";
  res.scans.forEach(s => {
    csv += `"${s.timestamp}","${s.eventId}","${s.studentId}","${s.teacherId}","${s.status}"\n`;
  });

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${eventName.replace(/\s+/g, "_")}_Scans.csv`;
  link.click();
}

// ==========================================
// PEOPLE MANAGEMENT (LIVE CUSTOM STATUS)
// ==========================================
async function loadStudents() {
  const tbody = document.getElementById("studentsTableBody");
  const summaryBadge = document.getElementById("scanSummaryBadge");
  const statusSelect = document.getElementById("statusEventSelect");
  const selectedEventId = statusSelect ? statusSelect.value : "";
  const confirmLabel = getConfirmLabel();

  const res = await apiCall("getStudents");
  if (!res.ok) {
    tbody.innerHTML = `<tr><td colspan="6" style="color:#f87171;">${res.message || "Could not load list."}</td></tr>`;
    return;
  }

  cachedStudents = res.students || [];
  if (!cachedStudents.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="color:var(--muted);">No entries added yet.</td></tr>`;
    if (summaryBadge) summaryBadge.textContent = `${confirmLabel}: 0 / 0`;
    return;
  }

  const scanMap = {};
  if (selectedEventId) {
    const scanRes = await apiCall("getScans", { eventId: selectedEventId });
    if (scanRes.ok && Array.isArray(scanRes.scans)) {
      scanRes.scans.forEach(s => {
        const sid = String(s.studentId).trim();
        scanMap[sid] = (s.status && s.status !== "OK") ? String(s.status).toUpperCase() : confirmLabel;
      });
    }
  }

  let confirmedCount = 0;
  tbody.innerHTML = cachedStudents.map(s => {
    const sid = String(s.id).trim();
    const isScanned = selectedEventId && Boolean(scanMap[sid]);
    if (isScanned) confirmedCount++;
    const statusText = isScanned ? scanMap[sid] : "PENDING";
    const statusHtml = selectedEventId
      ? `<span class="badge ${isScanned ? "badge-on" : "badge-off"}">${statusText}</span>`
      : `<span style="color:var(--muted); font-size:0.8rem;">Select event</span>`;

    return `
      <tr>
        <td><strong>${s.id}</strong></td>
        <td>${s.name}</td>
        <td>${s.className}</td>
        <td>${s.gender}</td>
        <td>${statusHtml}</td>
        <td><button class="btn btn-sm btn-danger" onclick="deleteStudent('${s.id}')">Delete</button></td>
      </tr>
    `;
  }).join("");

  if (summaryBadge) summaryBadge.textContent = `${confirmLabel}: ${confirmedCount} / ${cachedStudents.length}`;
}

async function deleteStudent(id) {
  if (!confirm(`Delete ${id} from the list?`)) return;
  const res = await apiCall("deleteStudent", { id });
  if (res.ok) loadStudents();
  else alert(res.message || "Could not delete entry.");
}

function loadStudentFile(event) {
  const file = event.target.files[0];
  if (!file) return;

  const fileName = file.name.toLowerCase();
  const textarea = document.getElementById("studentCsvText");

  if (fileName.endsWith(".xlsx") || fileName.endsWith(".xls")) {
    const reader = new FileReader();
    reader.onload = e => {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      textarea.value = XLSX.utils.sheet_to_csv(firstSheet);
    };
    reader.readAsArrayBuffer(file);
  } else {
    const reader = new FileReader();
    reader.onload = e => { textarea.value = e.target.result; };
    reader.readAsText(file);
  }
}

async function saveStudents() {
  const raw = document.getElementById("studentCsvText").value.trim();
  if (!raw) return alert("Upload an Excel file or paste lines first.");

  const lines = raw.split(/\r?\n/).filter(l => l.trim() !== "");
  let autoCounter = getNextNumericId(cachedStudents, "RJ-");

  const students = lines.map(line => {
    const parts = line.split(",").map(p => p.trim());
    const firstCol = (parts[0] || "").toLowerCase();
    if (firstCol === "name" || firstCol === "student name" || firstCol === "full name") return null;

    const name = parts[0] || "";
    const classOrDesignation = parts[1] || "";
    const gender = parts[2] || "";
    if (!name) return null;

    const id = "RJ-" + String(autoCounter).padStart(3, "0");
    autoCounter++;
    return { id, name, className: classOrDesignation, section: "", gender };
  }).filter(s => s !== null);

  if (!students.length) return alert("No valid rows found.");

  const res = await apiCall("addStudents", { students });
  if (res.ok) {
    alert(`Added ${res.added} entries with auto-generated IDs.`);
    document.getElementById("studentCsvText").value = "";
    loadStudents();
  } else {
    alert(res.message || "Could not save entries.");
  }
}

// ==========================================
// A4 MULTI-QR SHEET GENERATOR
// ==========================================
function generateQRSheet() {
  const container = document.getElementById("qrSheetContainer");
  container.innerHTML = "";
  if (!cachedStudents.length) return alert("No entries available to generate QR codes.");

  cachedStudents.forEach((s, idx) => {
    const tile = document.createElement("div");
    tile.className = "qr-tile";
    tile.innerHTML = `
      <div class="qr-school">${SCHOOL_CONFIG.schoolName}</div>
      <div id="qr-box-${idx}"></div>
      <div class="qr-id">${s.id}</div>
      <div class="qr-name">${s.name}</div>
    `;
    container.appendChild(tile);

    new QRCode(document.getElementById(`qr-box-${idx}`), {
      text: s.id,
      width: 96,
      height: 96,
      correctLevel: QRCode.CorrectLevel.M
    });
  });
}

// ==========================================
// TEACHER LOGINS (COLLISION-FREE AUTO-ID + SYNCED TOGGLE)
// ==========================================
function updateAllowAnyoneUI() {
  const btn = document.getElementById("allowAnyoneBtn");
  if (!btn) return;
  const isOpen = localStorage.getItem(ALLOW_ANYONE_KEY) === "true";
  btn.textContent = isOpen
    ? "Allow Anyone (No Allocation): ON"
    : "Allow Anyone (No Allocation): OFF";
  btn.className = isOpen ? "btn btn-success" : "btn btn-warning";
}

async function toggleAllowAnyone() {
  const current = localStorage.getItem(ALLOW_ANYONE_KEY) === "true";
  const nextVal = String(!current);
  localStorage.setItem(ALLOW_ANYONE_KEY, nextVal);
  updateAllowAnyoneUI();
  await apiCall("saveSetting", { key: "allowAnyone", value: nextVal });
}

async function loadUsers() {
  const tbody = document.getElementById("usersTableBody");
  const res = await apiCall("getUsers");

  if (!res.ok) {
    tbody.innerHTML = `<tr><td colspan="4" style="color:#f87171;">${res.message || "Could not load teachers."}</td></tr>`;
    return;
  }

  cachedUsers = res.users || [];
  if (!cachedUsers.length) {
    tbody.innerHTML = `<tr><td colspan="4" style="color:var(--muted);">No teacher logins added yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = cachedUsers.map(u => `
    <tr>
      <td><strong>${u.id}</strong></td>
      <td>${u.name}</td>
      <td>${u.password}</td>
      <td><button class="btn btn-sm btn-danger" onclick="deleteTeacher('${u.id}')">Remove</button></td>
    </tr>
  `).join("");
}

async function createTeacher() {
  const name = document.getElementById("teacherNameInput").value.trim();
  const password = document.getElementById("teacherPassInput").value.trim();
  if (!name || !password) return alert("Enter Teacher Name and Password/PIN.");

  const nextNum = getNextNumericId(cachedUsers, "T");
  const id = "T" + String(nextNum).padStart(2, "0");

  const res = await apiCall("addUser", { id, name, password });
  if (res.ok) {
    document.getElementById("teacherNameInput").value = "";
    document.getElementById("teacherPassInput").value = "";
    loadUsers();
  } else {
    alert(res.message || "Could not add teacher.");
  }
}

async function deleteTeacher(id) {
  if (!confirm("Remove this teacher login?")) return;
  await apiCall("deleteUser", { id });
  loadUsers();
}
