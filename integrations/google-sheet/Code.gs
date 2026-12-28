/**
 * Mercy Welfare Trust: website failure events and alerts (T-035, #133; specs/08 §7, runbook specs/09 §6).
 *
 * Paste this file into the "Website failure events" spreadsheet: Extensions -> Apps Script. Setup steps:
 * docs/QUERIES-SHEET-SETUP.md. It runs inside the charity's Google Workspace as the person who deploys it.
 *
 * Contact enquiries are not stored here or anywhere else: the charity's mailbox is their only record (owner,
 * 2026-12-06, #133). A signed request holding anything but a failure event is refused.
 *
 *  - doPost: receives one signed failure event (which form, what failed, a status code; never personal data) and
 *    adds it to the "Ops events" tab. The website has no other access to Google Drive.
 *  - checkOpsAlerts: runs hourly and emails ALERT_RECIPIENTS when failures repeat.
 *  - purgeOldOpsEvents: deletes events older than OPS_RETENTION_DAYS (90 days).
 *  - setup: creates the tab and headers and installs the timed triggers. Run it again after updating the script.
 *
 * Script properties (Project Settings -> Script properties):
 *   WEBHOOK_SECRET     the same long random value as SHEETS_WEBHOOK_SECRET in Cloudflare (required)
 *   ALERT_RECIPIENTS   comma-separated email addresses for failure alerts (no alert is sent without it)
 */

var MAX_AGE_MS = 5 * 60 * 1000; // signed requests older than 5 minutes are refused

// Failure events and alerts (T-035). Thresholds are the agreed starting point; change them here (specs/08 §7).
var OPS_SHEET_NAME = 'Ops events';
var OPS_HEADERS = ['Received', 'Reference', 'Form', 'Failure', 'Status'];
var OPS_KINDS = ['contact', 'gift-aid'];
var OPS_OUTCOMES = ['email-failed', 'sheet-failed', 'verification-unavailable', 'verification-misconfigured'];
var OPS_RETENTION_DAYS = 90;
var ALERT_WINDOW_MS = 60 * 60 * 1000; // look back one hour
var ALERT_THRESHOLD = 3; // failures of one form in the window
var ALERT_AT_ONCE = ['verification-misconfigured']; // a wrong key breaks every submission: alert on the first one
var ALERT_QUIET_MS = 6 * 60 * 60 * 1000; // at most one alert per form every 6 hours

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function hex_(bytes) {
  return bytes
    .map(function (b) {
      return ('0' + (b & 0xff).toString(16)).slice(-2);
    })
    .join('');
}

/** Same message as lib/contact/sheet.ts: "<ts>.<id>.<record JSON>". */
function expectedSignature_(secret, ts, id, record) {
  var message = ts + '.' + id + '.' + JSON.stringify(record);
  return hex_(Utilities.computeHmacSha256Signature(message, secret));
}

function safeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Stops spreadsheet formula injection: text starting with = + - @ (or a tab/return) is stored as plain text. */
function cell_(value) {
  var text = String(value === undefined || value === null ? '' : value).slice(0, 5000);
  return /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
}

function opsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(OPS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(OPS_SHEET_NAME);
    sheet.appendRow(OPS_HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** Stores one signed failure event. Only the fixed fields are kept; anything else is refused. */
function recordOpsEvent_(ts, id, r) {
  var keys = Object.keys(r).sort().join(',');
  if (keys !== 'kind,outcome,status' || OPS_KINDS.indexOf(r.kind) < 0 || OPS_OUTCOMES.indexOf(r.outcome) < 0 || !/^[a-z0-9-]{1,20}$/.test(String(r.status))) {
    return json_({ ok: false, error: 'bad-request' });
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    opsSheet_().appendRow([new Date(ts), id, r.kind, r.outcome, cell_(r.status)]);
  } finally {
    lock.releaseLock();
  }
  return json_({ ok: true, id: id });
}

function doPost(e) {
  try {
    var secret = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET');
    if (!secret) return json_({ ok: false, error: 'not-configured' });
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var ts = Number(body.ts);
    if (body.v !== 1 || !ts || Math.abs(Date.now() - ts) > MAX_AGE_MS) return json_({ ok: false, error: 'stale' });
    if (typeof body.id !== 'string' || !/^E-[0-9a-f]{8}$/.test(body.id)) return json_({ ok: false, error: 'bad-request' });
    var r = body.record || {};
    if (!safeEqual_(body.sig, expectedSignature_(secret, ts, body.id, r))) return json_({ ok: false, error: 'bad-signature' });
    return recordOpsEvent_(ts, body.id, r);
  } catch (err) {
    // Never echo the request back.
    return json_({ ok: false, error: 'error' });
  }
}

/**
 * Hourly (T-035): emails ALERT_RECIPIENTS when one form had ALERT_THRESHOLD or more
 * failures in the last hour, or any failure listed in ALERT_AT_ONCE. At most one alert per form every
 * ALERT_QUIET_MS. Counts only: the events hold no personal data. Returns the forms alerted about.
 */
function checkOpsAlerts(nowMs) {
  var now = typeof nowMs === 'number' ? nowMs : Date.now();
  var props = PropertiesService.getScriptProperties();
  var recipients = props.getProperty('ALERT_RECIPIENTS');
  if (!recipients) return [];
  var rows = opsSheet_().getDataRange().getValues().slice(1);
  var counts = {};
  rows.forEach(function (row) {
    var at = row[0] instanceof Date ? row[0].getTime() : new Date(row[0]).getTime();
    if (!(at >= now - ALERT_WINDOW_MS) || OPS_KINDS.indexOf(row[2]) < 0 || OPS_OUTCOMES.indexOf(row[3]) < 0) return;
    counts[row[2]] = counts[row[2]] || { total: 0, byOutcome: {} };
    counts[row[2]].total++;
    counts[row[2]].byOutcome[row[3]] = (counts[row[2]].byOutcome[row[3]] || 0) + 1;
  });
  var alerted = [];
  OPS_KINDS.forEach(function (kind) {
    var c = counts[kind];
    if (!c) return;
    var urgent = ALERT_AT_ONCE.some(function (o) {
      return c.byOutcome[o] > 0;
    });
    if (c.total < ALERT_THRESHOLD && !urgent) return;
    var last = Number(props.getProperty('LAST_ALERT_' + kind) || 0);
    if (now - last < ALERT_QUIET_MS) return;
    var lines = Object.keys(c.byOutcome)
      .sort()
      .map(function (o) {
        return '  ' + o + ': ' + c.byOutcome[o];
      });
    MailApp.sendEmail({
      to: recipients,
      subject: 'Website alert: ' + kind + ' form failures',
      body:
        'The website reported ' + c.total + ' failure(s) of the ' + kind + ' form in the last hour:\n' + lines.join('\n') + '\n\n' +
        'What to do: follow the runbook in specs/09-editorial-and-delivery.md section 6 of the website repository.\n' +
        'This email contains counts only. No visitor details are recorded with these events.',
    });
    props.setProperty('LAST_ALERT_' + kind, String(now));
    alerted.push(kind);
  });
  return alerted;
}

/** Deletes failure events older than OPS_RETENTION_DAYS. */
function purgeOldOpsEvents() {
  var sheet = opsSheet_();
  var rows = sheet.getDataRange().getValues();
  var cutoff = Date.now() - OPS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  for (var i = rows.length - 1; i >= 1; i--) {
    var at = rows[i][0] instanceof Date ? rows[i][0].getTime() : new Date(rows[i][0]).getTime();
    if (at && at < cutoff) sheet.deleteRow(i + 1);
  }
}

/** Run once from the Apps Script editor after pasting: creates the tab and the timed triggers. */
function setup() {
  opsSheet_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    // The first two belong to an earlier version of this script that stored enquiries.
    if (['weeklyReport', 'purgeOldQueries', 'purgeOldOpsEvents', 'checkOpsAlerts'].indexOf(fn) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('purgeOldOpsEvents').timeBased().everyDays(1).atHour(3).create();
  ScriptApp.newTrigger('checkOpsAlerts').timeBased().everyHours(1).create();
}

/**
 * Run once from the Apps Script editor: creates a long random WEBHOOK_SECRET (if none exists) as a script
 * property. The secret is never logged or returned: copy it from Project Settings -> Script properties straight
 * into Cloudflare as SHEETS_WEBHOOK_SECRET. To rotate it, delete the property and run this again.
 */
function generateSecret() {
  var props = PropertiesService.getScriptProperties();
  var exists = Boolean(props.getProperty('WEBHOOK_SECRET'));
  if (!exists) props.setProperty('WEBHOOK_SECRET', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  Logger.log((exists ? 'WEBHOOK_SECRET already exists.' : 'WEBHOOK_SECRET created.') + ' Copy it from Project Settings -> Script properties.');
}
