// ============================================================
// RJ DIGITAL CREATION - GOOGLE APPS SCRIPT BACKEND (Code.gs)
// Paste this entire file into Extensions -> Apps Script
// Auto-creates 5 tabs: Events, Students, Users, Scans, Settings
// ============================================================

function getOrCreateSheet(sheetName, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    if (headers && headers.length) {
      sheet.appendRow(headers);
    }
  }
  return sheet;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  return jsonResponse({ ok: true, message: "RJ QR Script is live!" });
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var action = payload.action;
    var data = payload.data || {};

    // --- SETTINGS ACTIONS ---
    if (action === "getSettings")   return jsonResponse(getSettings());
    if (action === "saveSetting")   return jsonResponse(saveSetting(data.key, data.value));

    // --- EVENT ACTIONS ---
    if (action === "getEvents")     return jsonResponse(getEvents());
    if (action === "addEvent")      return jsonResponse(addEvent(data));
    if (action === "toggleEvent")   return jsonResponse(toggleEvent(data));
    if (action === "deleteEvent")   return jsonResponse(deleteEvent(data.id));

    // --- PEOPLE / STUDENTS ACTIONS ---
    if (action === "getStudents")   return jsonResponse(getStudents());
    if (action === "addStudents")   return jsonResponse(addStudents(data.students));
    if (action === "deleteStudent") return jsonResponse(deleteStudentRow(data.id));

    // --- TEACHER LOGIN ACTIONS ---
    if (action === "getUsers")      return jsonResponse(getUsers());
    if (action === "addUser")       return jsonResponse(addUser(data));
    if (action === "deleteUser")    return jsonResponse(deleteUser(data.id));
    if (action === "loginTeacher")  return jsonResponse(loginTeacher(data));

    // --- SCANNING & EXPORT ACTIONS ---
    if (action === "getScans")      return jsonResponse(getScans(data.eventId));
    if (action === "addScan")       return jsonResponse(addScan(data));
    if (action === "addScansBatch") return jsonResponse(addScansBatch(data.scans));

    return jsonResponse({ ok: false, message: "Unknown action: " + action });
  } catch (err) {
    return jsonResponse({ ok: false, message: err.toString() });
  }
}

// ==========================================
// SETTINGS (Synced across Admin & Teachers)
// ==========================================
function getSettings() {
  var sheet = getOrCreateSheet("Settings", ["Key", "Value"]);
  var values = sheet.getDataRange().getValues();
  var settings = { confirmLabel: "SCANNED", allowAnyone: "false" };
  for (var i = 1; i < values.length; i++) {
    if (!values[i][0]) continue;
    settings[String(values[i][0])] = String(values[i][1]);
  }
  return { ok: true, settings: settings };
}

function saveSetting(key, value) {
  if (!key) return { ok: false, message: "Setting key required." };
  var sheet = getOrCreateSheet("Settings", ["Key", "Value"]);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(key)) {
      sheet.getRange(i + 1, 2).setValue(String(value));
      return { ok: true };
    }
  }
  sheet.appendRow([String(key), String(value)]);
  return { ok: true };
}

// ==========================================
// EVENTS FUNCTIONS
// ==========================================
function getEvents() {
  var sheet = getOrCreateSheet("Events", ["ID", "Name", "Date", "Status"]);
  var values = sheet.getDataRange().getValues();
  var events = [];
  for (var i = 1; i < values.length; i++) {
    if (!values[i][0]) continue;
    events.push({
      id: String(values[i][0]),
      name: String(values[i][1]),
      date: String(values[i][2]),
      status: String(values[i][3] || "OFF")
    });
  }
  return { ok: true, events: events };
}

function addEvent(data) {
  var sheet = getOrCreateSheet("Events", ["ID", "Name", "Date", "Status"]);
  var id = "EV-" + new Date().getTime();
  sheet.appendRow([id, data.name || "", data.date || "", "ON"]);
  return { ok: true, id: id };
}

function toggleEvent(data) {
  var sheet = getOrCreateSheet("Events", ["ID", "Name", "Date", "Status"]);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(data.id)) {
      sheet.getRange(i + 1, 4).setValue(data.status);
      return { ok: true };
    }
  }
  return { ok: false, message: "Event not found." };
}

function deleteEvent(id) {
  var sheet = getOrCreateSheet("Events", ["ID", "Name", "Date", "Status"]);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(id)) {
      sheet.deleteRow(i + 1);
      return { ok: true };
    }
  }
  return { ok: false, message: "Event not found." };
}

// ==========================================
// PEOPLE / STUDENTS FUNCTIONS
// ==========================================
function getStudents() {
  var sheet = getOrCreateSheet("Students", ["ID", "Name", "Class", "Section", "Gender"]);
  var values = sheet.getDataRange().getValues();
  var students = [];
  for (var i = 1; i < values.length; i++) {
    if (!values[i][0]) continue;
    students.push({
      id: String(values[i][0]),
      name: String(values[i][1]),
      className: String(values[i][2]),
      section: String(values[i][3]),
      gender: String(values[i][4])
    });
  }
  return { ok: true, students: students };
}

function addStudents(list) {
  var sheet = getOrCreateSheet("Students", ["ID", "Name", "Class", "Section", "Gender"]);
  var added = 0;
  if (list && list.length) {
    var rows = list.map(function(s) {
      added++;
      return [s.id || "", s.name || "", s.className || "", s.section || "", s.gender || ""];
    });
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
  }
  return { ok: true, added: added };
}

function deleteStudentRow(id) {
  var sheet = getOrCreateSheet("Students", ["ID", "Name", "Class", "Section", "Gender"]);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(id)) {
      sheet.deleteRow(i + 1);
      return { ok: true };
    }
  }
  return { ok: false, message: "ID not found." };
}

// ==========================================
// TEACHER LOGIN FUNCTIONS
// ==========================================
function getUsers() {
  var sheet = getOrCreateSheet("Users", ["ID", "Name", "Password"]);
  var values = sheet.getDataRange().getValues();
  var users = [];
  for (var i = 1; i < values.length; i++) {
    if (!values[i][0]) continue;
    users.push({
      id: String(values[i][0]),
      name: String(values[i][1]),
      password: String(values[i][2])
    });
  }
  return { ok: true, users: users };
}

function addUser(data) {
  var sheet = getOrCreateSheet("Users", ["ID", "Name", "Password"]);
  sheet.appendRow([data.id || "", data.name || "", data.password || ""]);
  return { ok: true };
}

function deleteUser(id) {
  var sheet = getOrCreateSheet("Users", ["ID", "Name", "Password"]);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(id)) {
      sheet.deleteRow(i + 1);
      return { ok: true };
    }
  }
  return { ok: false, message: "User not found." };
}

function loginTeacher(data) {
  var inputId = String(data.id || "").trim().toUpperCase();
  var inputPass = String(data.password || "").trim();

  var settingsRes = getSettings();
  var allowAnyone = settingsRes.settings && settingsRes.settings.allowAnyone === "true";

  // Check allocated teacher accounts first
  var usersRes = getUsers();
  var users = usersRes.users || [];
  for (var i = 0; i < users.length; i++) {
    var u = users[i];
    if (String(u.id).trim().toUpperCase() === inputId && String(u.password).trim() === inputPass) {
      return { ok: true, teacher: { id: u.id, name: u.name } };
    }
  }

  // If "Allow Anyone" is ON, allow any name/ID with non-empty PIN
  if (allowAnyone && inputId) {
    return { ok: true, teacher: { id: inputId, name: inputId } };
  }

  return { ok: false, message: "Invalid Teacher ID or Password." };
}

// ==========================================
// SCANS FUNCTIONS (WITH DUPLICATE BLOCKING)
// ==========================================
function getScans(eventId) {
  var sheet = getOrCreateSheet("Scans", ["Timestamp", "EventID", "StudentID", "TeacherID", "Status"]);
  var values = sheet.getDataRange().getValues();
  var scans = [];
  for (var i = 1; i < values.length; i++) {
    if (!eventId || String(values[i][1]) === String(eventId)) {
      scans.push({
        timestamp: String(values[i][0]),
        eventId: String(values[i][1]),
        studentId: String(values[i][2]),
        teacherId: String(values[i][3]),
        status: String(values[i][4])
      });
    }
  }
  return { ok: true, scans: scans };
}

function addScan(data) {
  var sheet = getOrCreateSheet("Scans", ["Timestamp", "EventID", "StudentID", "TeacherID", "Status"]);
  var values = sheet.getDataRange().getValues();
  var evId = String(data.eventId || "").trim();
  var stId = String(data.studentId || "").trim();

  // Server-side duplicate check
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][1]).trim() === evId && String(values[i][2]).trim() === stId) {
      return { ok: true, duplicate: true, message: "Already scanned." };
    }
  }

  sheet.appendRow([
    data.timestamp || new Date().toISOString(),
    evId,
    stId,
    data.teacherId || "",
    data.status || "OK"
  ]);
  return { ok: true, duplicate: false };
}

function addScansBatch(scans) {
  var sheet = getOrCreateSheet("Scans", ["Timestamp", "EventID", "StudentID", "TeacherID", "Status"]);
  if (!scans || !scans.length) return { ok: true, saved: 0 };

  var values = sheet.getDataRange().getValues();
  var existing = {};
  for (var i = 1; i < values.length; i++) {
    existing[String(values[i][1]).trim() + "|" + String(values[i][2]).trim()] = true;
  }

  var rowsToAdd = [];
  scans.forEach(function(s) {
    var evId = String(s.eventId || "").trim();
    var stId = String(s.studentId || "").trim();
    var key = evId + "|" + stId;
    if (!existing[key]) {
      existing[key] = true;
      rowsToAdd.push([
        s.timestamp || new Date().toISOString(),
        evId,
        stId,
        s.teacherId || "",
        s.status || "OK"
      ]);
    }
  });

  if (rowsToAdd.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rowsToAdd.length, 5).setValues(rowsToAdd);
  }
  return { ok: true, saved: rowsToAdd.length };
}