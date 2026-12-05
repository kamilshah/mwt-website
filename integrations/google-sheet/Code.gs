/**
 * Mercy Welfare Trust: website queries Sheet (T-011, T-013; specs/03 REQ-DATA-001, REQ-REPORT-001).
 *
 * Paste this file into the queries spreadsheet: Extensions -> Apps Script. Setup steps:
 * docs/QUERIES-SHEET-SETUP.md. It runs inside the charity's Google Workspace as the person who deploys it.
 *
 *  - doPost: receives one signed contact-form query from the website and appends it to the "Queries" tab.
 *    The website has no other access to Google Drive.
 *  - weeklyReport: emails the accounts team counts only (no names or emails) with a link to the Sheet,
 *    and sends nothing in a week with no new queries.
 *  - purgeOldQueries: deletes queries older than RETENTION_DAYS (12 months), and failure events older than
 *    OPS_RETENTION_DAYS (90 days).
 *  - Failure events (T-035): the website's functions also send signed failure events (which form, what failed,
 *    a status code; never personal data) to doPost. They go to the "Ops events" tab. checkOpsAlerts runs hourly
 *    and emails ALERT_RECIPIENTS when failures repeat (specs/08 §7, runbook specs/09 §6).
 *  - setup: creates the tab and headers and installs the timed triggers. Run it again after updating the script.
 *
 * Script properties (Project Settings -> Script properties):
 *   WEBHOOK_SECRET     the same long random value as SHEETS_WEBHOOK_SECRET in Cloudflare (required)
 *   REPORT_RECIPIENTS  comma-separated email addresses for the weekly report (required for the report)
 *   ALERT_RECIPIENTS   comma-separated email addresses for failure alerts (optional; REPORT_RECIPIENTS if unset)
 */

var SHEET_NAME = 'Queries';
// 'Emailed' (T-035) is last so the columns of existing Sheets keep their positions.
var HEADERS = ['Received', 'Reference', 'Title', 'Name', 'Email', 'Subject', 'Message', 'Copy requested', 'Status', 'Notes', 'Emailed'];
var RETENTION_DAYS = 365; // 12 months (decided 2026-12-01)
var MAX_AGE_MS = 5 * 60 * 1000; // signed requests older than 5 minutes are refused
var REPORT_WEEKDAY = 'MONDAY';
var REPORT_HOUR = 8; // 08:00 in the script's time zone (set Europe/London in Project Settings)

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

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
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
    var isEvent = typeof body.id === 'string' && /^E-[0-9a-f]{8}$/.test(body.id);
    if (!isEvent && (typeof body.id !== 'string' || !/^Q-[0-9a-f]{8}$/.test(body.id))) return json_({ ok: false, error: 'bad-request' });
    var r = body.record || {};
    if (!safeEqual_(body.sig, expectedSignature_(secret, ts, body.id, r))) return json_({ ok: false, error: 'bad-signature' });
    if (isEvent) return recordOpsEvent_(ts, body.id, r);

    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      sheet_().appendRow([
        new Date(ts),
        body.id,
        cell_(r.title),
        cell_(r.name),
        cell_(r.email),
        cell_(r.subject),
        cell_(r.message),
        r.copyRequested === true ? 'Yes' : 'No',
        'New',
        '',
        r.emailed === false ? 'No' : r.emailed === true ? 'Yes' : '',
      ]);
    } finally {
      lock.releaseLock();
    }
    return json_({ ok: true, id: body.id });
  } catch (err) {
    // Never echo the request back: it contains personal data.
    return json_({ ok: false, error: 'error' });
  }
}

/** Counts only: queries received in the last 7 days, how many are still "New", and how many were not emailed (T-035). */
function weeklySummary_(now) {
  var rows = sheet_().getDataRange().getValues().slice(1);
  var weekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  var lastWeek = 0;
  var open = 0;
  var notEmailed = 0;
  rows.forEach(function (row) {
    var received = row[0] instanceof Date ? row[0].getTime() : new Date(row[0]).getTime();
    if (received >= weekAgo) lastWeek++;
    if (received >= weekAgo && row[10] === 'No') notEmailed++;
    if (row[8] === 'New') open++;
  });
  return { lastWeek: lastWeek, open: open, notEmailed: notEmailed };
}

function weeklyReport() {
  var recipients = PropertiesService.getScriptProperties().getProperty('REPORT_RECIPIENTS');
  if (!recipients) return;
  var summary = weeklySummary_(new Date());
  if (summary.lastWeek === 0) return; // nothing new: no email
  var url = SpreadsheetApp.getActiveSpreadsheet().getUrl();
  var body =
    'Website summary for the last 7 days\n\n' +
    'New contact queries: ' + summary.lastWeek + '\n' +
    'Queries still marked "New": ' + summary.open + '\n' +
    (summary.notEmailed ? 'Saved but not emailed to the inbox (follow these up in the Sheet): ' + summary.notEmailed + '\n' : '') +
    '\n' +
    'Open the Sheet to follow them up: ' + url + '\n\n' +
    'This email contains counts only. Names and messages stay in the Sheet.';
  MailApp.sendEmail({ to: recipients, subject: 'Mercy Welfare Trust website: weekly summary', body: body });
}

/**
 * Hourly (T-035): emails ALERT_RECIPIENTS (or REPORT_RECIPIENTS) when one form had ALERT_THRESHOLD or more
 * failures in the last hour, or any failure listed in ALERT_AT_ONCE. At most one alert per form every
 * ALERT_QUIET_MS. Counts only: the events hold no personal data. Returns the forms alerted about.
 */
function checkOpsAlerts(nowMs) {
  var now = typeof nowMs === 'number' ? nowMs : Date.now();
  var props = PropertiesService.getScriptProperties();
  var recipients = props.getProperty('ALERT_RECIPIENTS') || props.getProperty('REPORT_RECIPIENTS');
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
function purgeOldOpsEvents_() {
  var sheet = opsSheet_();
  var rows = sheet.getDataRange().getValues();
  var cutoff = Date.now() - OPS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  for (var i = rows.length - 1; i >= 1; i--) {
    var at = rows[i][0] instanceof Date ? rows[i][0].getTime() : new Date(rows[i][0]).getTime();
    if (at && at < cutoff) sheet.deleteRow(i + 1);
  }
}

/** Deletes rows older than RETENTION_DAYS, bottom-up so row numbers stay valid. */
function purgeOldQueries() {
  var sheet = sheet_();
  var rows = sheet.getDataRange().getValues();
  var cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  var deleted = 0;
  for (var i = rows.length - 1; i >= 1; i--) {
    var received = rows[i][0] instanceof Date ? rows[i][0].getTime() : new Date(rows[i][0]).getTime();
    if (received && received < cutoff) {
      sheet.deleteRow(i + 1);
      deleted++;
    }
  }
  purgeOldOpsEvents_();
  return deleted;
}

/** Run once from the Apps Script editor after pasting: creates the tab and the timed triggers. */
function setup() {
  sheet_();
  opsSheet_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (fn === 'weeklyReport' || fn === 'purgeOldQueries' || fn === 'checkOpsAlerts') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('weeklyReport').timeBased().onWeekDay(ScriptApp.WeekDay[REPORT_WEEKDAY]).atHour(REPORT_HOUR).create();
  ScriptApp.newTrigger('purgeOldQueries').timeBased().everyDays(1).atHour(3).create();
  ScriptApp.newTrigger('checkOpsAlerts').timeBased().everyHours(1).create();
}

/**
 * Run once from the Apps Script editor: creates a long random WEBHOOK_SECRET (if none exists) and shows it
 * in the execution log, so you can copy it into Cloudflare as SHEETS_WEBHOOK_SECRET. Only editors of this
 * script can see the log. Run it again after deleting the property to rotate the secret.
 */
function generateSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('WEBHOOK_SECRET');
  if (!secret) {
    secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('WEBHOOK_SECRET', secret);
  }
  Logger.log('Copy this into Cloudflare as SHEETS_WEBHOOK_SECRET: ' + secret);
}
