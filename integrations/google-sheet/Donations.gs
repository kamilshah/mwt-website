/**
 * Mercy Welfare Trust: donation workflow ledger (T-086, #160; docs/DONATION-WORKFLOW.md).
 *
 * A separate Apps Script project bound to its own restricted "Donation workflow" Sheet in the charity's existing
 * Google Workspace, owned by the same MWT organisation account that already owns the donation (Gift Aid) Sheet
 * and GiftAid.gs: no new account and no ownership change. It is not the queries script (Code.gs) or the Gift Aid
 * script (GiftAid.gs), and it changes neither. Access and secret ownership: docs/DONATION-WORKFLOW.md.
 *
 *  - doPost: receives one HMAC-signed request from the website (lib/donation/appsScriptLedger.ts), using the
 *    same scheme and 5-minute freshness window as GiftAid.gs. Every operation runs under the script lock and
 *    answers with a fixed JSON shape; request data is never echoed back.
 *  - Ledger operations (the WorkLedger contract in lib/donation/ledger.ts, the same semantics as MemoryLedger):
 *      ledger.create   store a work item; idempotent on its work reference
 *      ledger.get      read one work item
 *      ledger.update   compare-and-set on the item's version
 *      ledger.claim    exclusive, expiring lease for one worker
 *      ledger.release  end a lease (only its holder can)
 *      ledger.due      unfinished items with work due, oldest first
 *    Work items are operational metadata only: opaque references, amounts, states, counts and times. The
 *    script refuses any item with fields other than the known ones, so no personal data can be stored in the
 *    "Workflow" tab. One row per work reference; rows are updated in place and never deleted.
 *  - setup: creates the tabs and headers. No triggers yet (the retry processor is #165).
 *  - generateSecret: creates WEBHOOK_SECRET for Cloudflare (DONATION_LEDGER_SECRET).
 *
 * Script properties (Project Settings -> Script properties):
 *   WEBHOOK_SECRET   the same long random value as DONATION_LEDGER_SECRET in Cloudflare (required)
 */

// Decided technical defaults (owner direction 2026-12-07, #168: routine bounds are engineering decisions, not owner
// approvals). Each is explained in docs/DONATION-WORKFLOW.md "Decided technical defaults" and pinned by
// tests/unit/donation-apps-script-ledger.test.mjs. Every bound fails closed: a request outside it is refused
// with a fixed answer and nothing is written.
var MAX_AGE_MS = 5 * 60 * 1000; // signed requests older or newer than 5 minutes are refused (the same window as GiftAid.gs)
var MAX_BODY_CHARS = 100000; // a whole request: one item (40,000) plus the envelope, with room to spare
var MAX_ITEM_CHARS = 40000; // one work item's JSON; a Sheet cell holds at most 50,000 characters, so this always fits
var MAX_AUDIT = 400; // audit entries in one item; 400 of the longest entry still fit in MAX_ITEM_CHARS (tested)
var MAX_DUE = 50; // items returned by one ledger.due, so a processor run stays far inside the 6-minute script limit
var MAX_LEASE_MS = 60 * 60 * 1000; // longest lease: a step takes seconds, and a crashed worker blocks an item for at most 1 hour
var LOCK_WAIT_MS = 10000; // bounded wait for the script lock, shorter than the adapter's 25 s timeout, so "busy" arrives first

var WORKFLOW_SHEET = 'Workflow';
var WORKFLOW_HEADERS = ['Work reference', 'Version', 'Created', 'Updated', 'Payment', 'Recording', 'Receipt', 'Lease', 'Item (JSON)'];
var WF = { ref: 0, version: 1, created: 2, updated: 3, payment: 4, recording: 5, receipt: 6, lease: 7, item: 8 };

var WORK_REF_RE = /^DW-[0-9a-f]{16}$/;
var REQUEST_ID_RE = /^DR-[0-9a-f]{16}$/;
var OPAQUE_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/; // PayPal order/capture ids, payload and stage references
var WORKER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

var PAYMENT_STATES = ['pending', 'order-created', 'capture-pending', 'capture-unknown', 'captured', 'failed', 'cancelled'];
var STAGE_STATES = ['not-started', 'pending', 'in-progress', 'uncertain', 'done', 'manual'];
var FAILURES = ['timeout', 'unavailable', 'rejected', 'invalid-response', 'misconfigured'];
var EVENTS = [
  'order-created', 'capture-requested', 'capture-unknown', 'capture-verified', 'payment-failed', 'payment-cancelled',
  'stage-started', 'stage-uncertain', 'stage-done', 'stage-failed', 'stage-resolved-manually', 'payload-removed',
  // T-091 (#165, PR #169): retry processor and owner recovery events.
  'stage-lookup-failed', 'stage-replay-requested',
];
// T-091 (#169): fixed resolution codes an owner's manual resolution may carry (never free text).
var RESOLUTION_REASONS = ['recorded-manually', 'duplicate-of-existing-record', 'receipt-sent-manually', 'receipt-not-required', 'other'];
var ITEM_KEYS = ['workRef', 'schema', 'version', 'createdAt', 'updatedAt', 'amountPence', 'currency', 'payment', 'recording', 'receipt', 'payloadRef', 'payloadRemoved', 'audit'];
var PAYMENT_KEYS = ['state', 'orderId', 'captureId'];
var STAGE_KEYS = ['state', 'attempts', 'nextAttemptAt', 'lastFailure', 'ref'];
var AUDIT_KEYS = ['at', 'event', 'actor'];
var AUDIT_KEYS_WITH_REASON = ['at', 'event', 'actor', 'reason'];

// Each operation's request fields, exactly (no more, no fewer).
var OPS = {
  'ledger.create': ['op', 'item'],
  'ledger.get': ['op', 'workRef'],
  'ledger.update': ['op', 'workRef', 'expectedVersion', 'item'],
  'ledger.claim': ['op', 'workRef', 'worker', 'leaseMs', 'now'],
  'ledger.release': ['op', 'workRef', 'worker'],
  'ledger.due': ['op', 'now', 'limit'],
};

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(error) {
  return json_({ ok: false, error: error });
}

function hex_(bytes) {
  return bytes
    .map(function (b) {
      return ('0' + (b & 0xff).toString(16)).slice(-2);
    })
    .join('');
}

/** Same message as lib/contact/sheet.ts signRecord: "<ts>.<id>.<record JSON>". */
function expectedSignature_(secret, ts, id, record) {
  return hex_(Utilities.computeHmacSha256Signature(ts + '.' + id + '.' + JSON.stringify(record), secret));
}

function safeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Stops spreadsheet formula injection: text starting with = + - @ (or a tab/return) is stored as plain text. */
function cell_(value) {
  var text = String(value === undefined || value === null ? '' : value).slice(0, 300);
  return /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
}

/** A tab with its header row, created when missing. */
function tab_(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// ---- Validation -------------------------------------------------------------------------------------------

function isObject_(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** True when the object has exactly these keys. */
function exactKeys_(obj, keys) {
  if (!isObject_(obj)) return false;
  var own = Object.keys(obj);
  if (own.length !== keys.length) return false;
  for (var i = 0; i < keys.length; i++) if (!Object.prototype.hasOwnProperty.call(obj, keys[i])) return false;
  return true;
}

function isWholeNumber_(v, min) {
  return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= min && v <= 9007199254740991;
}

function isRefOrNull_(v) {
  return v === null || (typeof v === 'string' && OPAQUE_REF_RE.test(v));
}

function oneOf_(v, list) {
  return typeof v === 'string' && list.indexOf(v) !== -1;
}

function validStage_(s) {
  return (
    exactKeys_(s, STAGE_KEYS) &&
    oneOf_(s.state, STAGE_STATES) &&
    isWholeNumber_(s.attempts, 0) &&
    (s.nextAttemptAt === null || isWholeNumber_(s.nextAttemptAt, 0)) &&
    (s.lastFailure === null || oneOf_(s.lastFailure, FAILURES)) &&
    isRefOrNull_(s.ref)
  );
}

/** A work item exactly as lib/donation/workflow.ts defines it, and nothing else (so it can hold no personal data). */
function validItem_(item) {
  if (!exactKeys_(item, ITEM_KEYS)) return false;
  if (typeof item.workRef !== 'string' || !WORK_REF_RE.test(item.workRef)) return false;
  if (item.schema !== 1 || item.currency !== 'GBP' || typeof item.payloadRemoved !== 'boolean') return false;
  if (!isWholeNumber_(item.version, 1) || !isWholeNumber_(item.createdAt, 0) || !isWholeNumber_(item.updatedAt, 0)) return false;
  if (!isWholeNumber_(item.amountPence, 1)) return false;
  if (!isRefOrNull_(item.payloadRef)) return false;
  var p = item.payment;
  if (!exactKeys_(p, PAYMENT_KEYS) || !oneOf_(p.state, PAYMENT_STATES) || !isRefOrNull_(p.orderId) || !isRefOrNull_(p.captureId)) return false;
  if (!validStage_(item.recording) || !validStage_(item.receipt)) return false;
  if (!Array.isArray(item.audit) || item.audit.length > MAX_AUDIT) return false;
  for (var i = 0; i < item.audit.length; i++) {
    var a = item.audit[i];
    var withReason = exactKeys_(a, AUDIT_KEYS_WITH_REASON);
    if (!(exactKeys_(a, AUDIT_KEYS) || withReason) || !isWholeNumber_(a.at, 0) || !oneOf_(a.event, EVENTS) || (a.actor !== 'system' && a.actor !== 'owner')) return false;
    // A reason only on an owner's manual resolution, and only a fixed code.
    if (withReason && (a.event !== 'stage-resolved-manually' || a.actor !== 'owner' || !oneOf_(a.reason, RESOLUTION_REASONS))) return false;
  }
  return JSON.stringify(item).length <= MAX_ITEM_CHARS;
}

function validWorkRef_(v) {
  return typeof v === 'string' && WORK_REF_RE.test(v);
}

function validWorker_(v) {
  return typeof v === 'string' && WORKER_RE.test(v);
}

/** Checks one operation's fields. Returns true when the request may run. */
function validRequest_(r) {
  if (!isObject_(r) || typeof r.op !== 'string' || !Object.prototype.hasOwnProperty.call(OPS, r.op)) return false;
  if (!exactKeys_(r, OPS[r.op])) return false;
  switch (r.op) {
    case 'ledger.create':
      return validItem_(r.item);
    case 'ledger.get':
      return validWorkRef_(r.workRef);
    case 'ledger.update':
      return validWorkRef_(r.workRef) && isWholeNumber_(r.expectedVersion, 1) && validItem_(r.item);
    case 'ledger.claim':
      return validWorkRef_(r.workRef) && validWorker_(r.worker) && isWholeNumber_(r.leaseMs, 1) && r.leaseMs <= MAX_LEASE_MS && isWholeNumber_(r.now, 0);
    case 'ledger.release':
      return validWorkRef_(r.workRef) && validWorker_(r.worker);
    case 'ledger.due':
      return isWholeNumber_(r.now, 0) && isWholeNumber_(r.limit, 1) && r.limit <= MAX_DUE;
  }
  return false;
}

// ---- Workflow tab -----------------------------------------------------------------------------------------

/** The Workflow rows (header included), read once per request. */
function workflowRows_() {
  return tab_(WORKFLOW_SHEET, WORKFLOW_HEADERS).getDataRange().getValues();
}

/** Row index (0-based, into rows) of a work reference, or -1. */
function findRow_(rows, workRef) {
  for (var i = 1; i < rows.length; i++) if (rows[i][WF.ref] === workRef) return i;
  return -1;
}

function parseCell_(value) {
  if (typeof value !== 'string' || value.charAt(0) !== '{') return null;
  try {
    return JSON.parse(value);
  } catch (err) {
    return null;
  }
}

/** True when a lease cell value is a lease this script wrote: exactly { worker, until }. */
function validLease_(lease) {
  return exactKeys_(lease, ['worker', 'until']) && validWorker_(lease.worker) && isWholeNumber_(lease.until, 0);
}

/**
 * Thrown when a stored row fails the checks below. doPost turns it into the fixed answer "corrupt-row": no row
 * contents, reference or reason is echoed or logged. Every handler reads and checks the row before any write, so
 * a corrupt row is never partly changed and never gets a lease.
 */
function CorruptRow_() {}

/**
 * Reads and checks one stored row. Nothing in the Sheet is trusted because it was valid when written: people can
 * edit the Sheet, and the schema can tighten. The row must hold a work item that passes validItem_ (the complete
 * current schema: exact keys, states, audit-event allowlist, MAX_AUDIT and size), whose reference and version
 * match the row's own Work reference and Version cells, and a Lease cell that is blank or a valid lease.
 * Returns { item, lease } or throws CorruptRow_.
 */
function storedRow_(row) {
  var item = parseCell_(row[WF.item]);
  if (!item || !validItem_(item) || item.workRef !== row[WF.ref] || item.version !== row[WF.version]) throw new CorruptRow_();
  var leaseCell = row[WF.lease];
  var lease = null;
  if (leaseCell !== '' && leaseCell !== null && leaseCell !== undefined) {
    lease = parseCell_(leaseCell);
    if (!validLease_(lease)) throw new CorruptRow_();
  }
  return { item: item, lease: lease };
}

/** The Sheet row for an item. Every text cell goes through cell_; the JSON cells start with "{" and are never formulas. */
function workflowRow_(item, lease) {
  return [
    cell_(item.workRef),
    item.version,
    new Date(item.createdAt),
    new Date(item.updatedAt),
    cell_(item.payment.state),
    cell_(item.recording.state),
    cell_(item.receipt.state),
    lease ? JSON.stringify(lease) : '',
    JSON.stringify(item),
  ];
}

function writeRow_(index, values) {
  tab_(WORKFLOW_SHEET, WORKFLOW_HEADERS).getRange(index + 1, 1, 1, values.length).setValues([values]);
}

// Mirrors of the pure rules in lib/donation/workflow.ts that ledger.due needs (checked by the shared contract tests).
function stageSettled_(s) {
  return s.state === 'done' || s.state === 'manual';
}

function paymentUnsuccessful_(item) {
  return item.payment.state === 'failed' || item.payment.state === 'cancelled';
}

function workflowComplete_(item) {
  // A failed or cancelled payment stays active until its failed/abandoned record is settled (T-091).
  if (paymentUnsuccessful_(item)) return item.payloadRef === null || stageSettled_(item.recording);
  return item.payment.state === 'captured' && stageSettled_(item.recording) && stageSettled_(item.receipt);
}

function dueStage_(item, now) {
  var p = item.payment.state;
  if (p === 'capture-unknown' || p === 'capture-pending') return 'reconcile-capture';
  var unsuccessful = paymentUnsuccessful_(item);
  if (p !== 'captured' && !unsuccessful) return null;
  var stages = ['recording', 'receipt'];
  for (var i = 0; i < stages.length; i++) {
    var s = item[stages[i]];
    if (stages[i] === 'receipt' && (unsuccessful || !stageSettled_(item.recording))) return null; // no receipt for an unpaid donation
    if ((s.state === 'pending' || s.state === 'uncertain') && (s.nextAttemptAt === null || s.nextAttemptAt <= now)) return stages[i];
    if (s.state === 'in-progress') return stages[i]; // its worker may have died; the lease decides who may take it over (T-091)
  }
  return null;
}

// ---- Ledger operations (all called under the script lock) ------------------------------------------------

function ledgerCreate_(r) {
  var rows = workflowRows_();
  var at = findRow_(rows, r.item.workRef);
  if (at !== -1) return { item: storedRow_(rows[at]).item, created: false }; // idempotent only on a valid stored row
  tab_(WORKFLOW_SHEET, WORKFLOW_HEADERS).appendRow(workflowRow_(r.item, null));
  return { created: true }; // the caller already has the item: request data is never echoed back
}

function ledgerGet_(r) {
  var rows = workflowRows_();
  var at = findRow_(rows, r.workRef);
  if (at === -1) return { item: null };
  return { item: storedRow_(rows[at]).item };
}

function ledgerUpdate_(r) {
  var rows = workflowRows_();
  var at = findRow_(rows, r.workRef);
  if (at === -1) return { ok: false, reason: 'not-found' };
  var stored = storedRow_(rows[at]); // checked before any write
  if (stored.item.version !== r.expectedVersion || r.item.workRef !== r.workRef) return { ok: false, reason: 'conflict' };
  writeRow_(at, workflowRow_(r.item, stored.lease));
  return { ok: true };
}

function ledgerClaim_(r) {
  var rows = workflowRows_();
  var at = findRow_(rows, r.workRef);
  if (at === -1) return { ok: false, reason: 'not-found' };
  var lease = storedRow_(rows[at]).lease; // a corrupt row never gets or extends a lease
  if (lease && lease.worker !== r.worker && lease.until > r.now) return { ok: false, reason: 'held' };
  var until = r.now + r.leaseMs;
  tab_(WORKFLOW_SHEET, WORKFLOW_HEADERS)
    .getRange(at + 1, WF.lease + 1)
    .setValue(JSON.stringify({ worker: r.worker, until: until }));
  return { ok: true, leaseUntil: until };
}

function ledgerRelease_(r) {
  var rows = workflowRows_();
  var at = findRow_(rows, r.workRef);
  if (at === -1) return {};
  var lease = storedRow_(rows[at]).lease;
  if (lease && lease.worker === r.worker) tab_(WORKFLOW_SHEET, WORKFLOW_HEADERS).getRange(at + 1, WF.lease + 1).setValue('');
  return {};
}

function ledgerDue_(r) {
  var rows = workflowRows_();
  var due = [];
  var unreadable = 0;
  for (var i = 1; i < rows.length; i++) {
    // Decided default: a hand-edited or unreadable row is skipped, never repaired, guessed at or deleted. It stays
    // in the Sheet for the owner to see; every other operation on it answers the fixed "corrupt-row", so nothing acts on it.
    // Skipped rows are counted, so an alert can say how many need a look (T-100). The answer never says which or why.
    var item;
    try {
      item = storedRow_(rows[i]).item;
    } catch (err) {
      if (!(err instanceof CorruptRow_)) throw err;
      unreadable++;
      continue;
    }
    if (!workflowComplete_(item) && dueStage_(item, r.now) !== null) due.push(item);
  }
  due.sort(function (a, b) {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.workRef < b.workRef ? -1 : a.workRef > b.workRef ? 1 : 0;
  });
  return { items: due.slice(0, r.limit), unreadable: unreadable };
}

var HANDLERS = {
  'ledger.create': ledgerCreate_,
  'ledger.get': ledgerGet_,
  'ledger.update': ledgerUpdate_,
  'ledger.claim': ledgerClaim_,
  'ledger.release': ledgerRelease_,
  'ledger.due': ledgerDue_,
};

// ---- Web app entry point ----------------------------------------------------------------------------------

function doPost(e) {
  try {
    var secret = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET');
    if (!secret) return fail_('not-configured');
    var contents = (e && e.postData && e.postData.contents) || '';
    if (typeof contents !== 'string' || !contents || contents.length > MAX_BODY_CHARS) return fail_('bad-request');
    var body = JSON.parse(contents);
    if (!isObject_(body)) return fail_('bad-request');
    var ts = Number(body.ts);
    if (body.v !== 1 || !ts || Math.abs(Date.now() - ts) > MAX_AGE_MS) return fail_('stale');
    if (typeof body.id !== 'string' || !REQUEST_ID_RE.test(body.id)) return fail_('bad-request');
    var r = body.record;
    if (!isObject_(r)) return fail_('bad-request');
    if (!safeEqual_(body.sig, expectedSignature_(secret, ts, body.id, r))) return fail_('bad-signature');
    if (!validRequest_(r)) return fail_('bad-request');

    var lock = LockService.getScriptLock();
    if (!lock.tryLock(LOCK_WAIT_MS)) return fail_('busy');
    try {
      return json_({ ok: true, result: HANDLERS[r.op](r) });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    // Never echo the request back or say what failed: fixed answers only, and nothing is logged.
    if (err instanceof CorruptRow_) return fail_('corrupt-row');
    return fail_('error');
  }
}

/** Run once from the Apps Script editor after pasting: creates the tabs and headers. */
function setup() {
  tab_(WORKFLOW_SHEET, WORKFLOW_HEADERS);
}

/**
 * Run once from the Apps Script editor: creates a long random WEBHOOK_SECRET (if none exists) and shows it
 * in the execution log, so you can copy it into Cloudflare as DONATION_LEDGER_SECRET. Only editors of this
 * script can see the log. Run it again after deleting the property to rotate the secret.
 */
function generateSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('WEBHOOK_SECRET');
  if (!secret) {
    secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('WEBHOOK_SECRET', secret);
  }
  Logger.log('Copy this into Cloudflare as DONATION_LEDGER_SECRET: ' + secret);
}
