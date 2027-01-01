// ============================================================
// RJ DIGITAL CREATION - GOOGLE APPS SCRIPT BACKEND (Code.gs)
// Paste this entire file into Extensions -> Apps Script
// Auto-creates 4 tabs: Events, Students, Users, Scans
// ============================================================

// ==========================================
// 1. SHEET SETUP HELPER (Auto-creates tabs)
// ==========================================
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

// ==========================================
// 2. JSON RESPONSE HELPER
// ==========================================
function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ==========================================
// 3. QUICK BROWSER TEST (GET REQUEST)
// ==========================================
function doGet(e) {
  return jsonResponse({ ok: true, message: "RJ QR Script is live!" });
}

// ==========================================
// 4. MAIN API ROUTER (POST REQUEST)
// ==========================================
function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var action = payload.action;
    var data = payload.data || {};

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
// 5. EVENTS FUNCTIONS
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
// 6. PEOPLE / STUDENTS FUNCTIONS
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
// 7. TEACHER LOGIN FUNCTIONS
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

// ==========================================
// 8. SCANS FUNCTIONS (SINGLE & OFFLINE BATCH)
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
  sheet.appendRow([
    data.timestamp || new Date().toISOString(),
    data.eventId || "",
    data.studentId || "",
    data.teacherId || "",
    data.status || "OK"
  ]);
  return { ok: true };
}

function addScansBatch(scans) {
  var sheet = getOrCreateSheet("Scans", ["Timestamp", "EventID", "StudentID", "TeacherID", "Status"]);
  if (scans && scans.length) {
    var rows = scans.map(function(s) {
      return [
        s.timestamp || new Date().toISOString(),
        s.eventId || "",
        s.studentId || "",
        s.teacherId || "",
        s.status || "OK"
      ];
    });
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
  }
  return { ok: true, saved: scans ? scans.length : 0 };
}