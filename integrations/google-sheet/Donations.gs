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
 *      ledger.claim    exclusive, expiring lease for one worker, timed by this script's own clock only (T-103)
 *      ledger.release  end a lease (only its holder can)
 *      ledger.due      unfinished items with work due, oldest first, from a given position and wrapping round
 *      ledger.settled  finished items whose temporary details the website still has to remove (T-096)
 *    Work items are operational metadata only: opaque references, amounts, states, counts and times. The
 *    script refuses any item with fields other than the known ones, so no personal data can be stored in the
 *    "Workflow" tab. One row per work reference; rows are updated in place and never deleted.
 *  - The charity's permanent donation record (T-088), in the "Donations" tab, kept for six years (#160/#162
 *    owner decision, subject to the compliance review in #120); the script never deletes or blanks it:
 *      donation.record  one row per fund line for a server-verified capture (status Completed), or for a failed
 *                       or abandoned payment (status Failed/Abandoned: name, email and phone, never the address).
 *                       Idempotent by capture (or outcome) and line number: a retry, duplicate webhook or a
 *                       timeout-then-retry never appends a second row for the same line. A repeat that differs
 *                       in any immutable field (order, fund, amounts, Gift Aid) is refused as a conflict (#173).
 *                       The donor's details arrive in the signed request and go only into these rows: the website
 *                       holds them encrypted until then (OD-3, #194), and this script keeps no temporary copy.
 *      donation.lookup  what is already recorded for a work reference, so an uncertain write is looked up first
 *    The column layout is PROPOSED and must be reviewed with the Treasurer before production use
 *    (docs/DONATION-WORKFLOW.md). Gift Aid: the association (Yes/No and the GA- reference) is recorded here, and
 *    the recorder also feeds each completed donation to the Gift Aid Sheet's own Donations tab (GiftAid.gs, #173).
 *  - Backup alert claims (T-100, #192), used only while the website's alert history can't be reached:
 *      alert.claim     says yes at most once in each period for one mailbox, given as a one-way hash
 *      alert.release   undoes that claim after a send that definitely failed
 *    Kept in the script property ALERT_CLAIMS: hashes, random ids and times only. No tab and no donor data.
 *  - setup: creates the tabs and headers.
 *  - processDonations (T-096, #188): the one-minute trigger. When its own ledger has work, it asks the website to do it,
 *    one item per signed call. The request holds no donation data, and nothing is logged. Off until startProcessing is
 *    run and both RUN_ properties are set; stopProcessing ends it.
 *  - generateRunSecret: creates RUN_SECRET for Cloudflare (DONATION_RUN_SECRET) and shows it once, never in a log.
 *  - "Donation recovery" menu (T-101, #193): shows failing steps to anyone who can open the menu; only the account in
 *    RECOVERY_OWNER can retry a step or settle it by hand. The same rules as lib/donation/recovery.ts (tested).
 *    "Find a donation" (T-125) in the same menu looks one up and changes nothing.
 *  - generateSecret: creates WEBHOOK_SECRET for Cloudflare (DONATION_LEDGER_SECRET). Shows it once to the signed-in
 *    editor, never in the execution log, and asks before replacing one that exists (T-103).
 *
 * Script properties (Project Settings -> Script properties):
 *   WEBHOOK_SECRET   the same long random value as DONATION_LEDGER_SECRET in Cloudflare (required)
 *   RECOVERY_OWNER   the Google account of the owner, the only one that can act from the recovery menu
 *   RUN_URL          the website's address for due work, ending in /api/donate/run
 *   RUN_SECRET       the same value as DONATION_RUN_SECRET in Cloudflare; never the same as WEBHOOK_SECRET
 *   ALERT_CLAIMS     written by alert.claim; it can be deleted at any time (one alert may then be repeated)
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
var MAX_ALERT_CLAIMS = 60; // backup alert claims kept: three full lists of the 20 mailboxes the website allows. A script property holds at most 9 KB, and these use under 6 KB
var MIN_ALERT_REPEAT_MS = 60 * 1000; // shortest and longest time between two backup alerts to one mailbox
var MAX_ALERT_REPEAT_MS = 31 * 24 * 60 * 60 * 1000;
var LOCK_WAIT_MS = 10000; // bounded wait for the script lock, shorter than the adapter's 25 s timeout, so "busy" arrives first

var WORKFLOW_SHEET = 'Workflow';
var WORKFLOW_HEADERS = ['Work reference', 'Version', 'Created', 'Updated', 'Payment', 'Recording', 'Receipt', 'Lease', 'Item (JSON)'];
var WF = { ref: 0, version: 1, created: 2, updated: 3, payment: 4, recording: 5, receipt: 6, lease: 7, item: 8 };

// The donor's details in a donation.record request: exactly these fields (lib/donation/recording.ts DonorDetails).
// A failed or abandoned payment carries the contact fields only: its address never reaches this script.
var DONOR_CONTACT = ['title', 'firstName', 'surname', 'email', 'phone'];
var DONOR_TEXT = DONOR_CONTACT.concat(['houseNameOrNumber', 'street', 'town', 'postcode', 'country']);
var DONOR_FLAGS = ['emailUpdates', 'noPost']; // checkout: email updates opt-in; "no post about our work" opt-out
var DONOR_LIMITS = {
  title: [0, 20], firstName: [1, 100], surname: [1, 100], email: [3, 254], phone: [0, 30],
  houseNameOrNumber: [1, 100], street: [1, 100], town: [1, 100], postcode: [0, 20], country: [1, 60],
};

// PROPOSED Donations tab layout: must be reviewed with the Treasurer before production use.
var DONATIONS_SHEET = 'Donations';
var DONATION_HEADERS = [
  'Recorded', 'Donation reference', 'Line', 'Lines', 'Record key', 'Payment status', 'Payment date', 'PayPal transaction ID',
  'PayPal order ID', 'Title', 'First name', 'Surname', 'Email', 'Phone', 'House name or number', 'Street', 'Town or city',
  'Postcode', 'Country', 'Email updates', 'No post', 'Fund', 'Fund code', 'Fund slug', 'Amount (£)', 'Currency',
  'Donor fee contribution (£)', 'Donation total (£)', 'PayPal fee (£)', 'Net amount received (£)', 'Gift Aid',
  'Gift Aid declaration', 'Channel', 'Notes', 'Daily rate (£)', 'Days',
  'Provenance', 'Verification',
];
var DN = {
  ref: DONATION_HEADERS.indexOf('Donation reference'),
  line: DONATION_HEADERS.indexOf('Line'),
  lines: DONATION_HEADERS.indexOf('Lines'),
  key: DONATION_HEADERS.indexOf('Record key'),
  status: DONATION_HEADERS.indexOf('Payment status'),
  captureId: DONATION_HEADERS.indexOf('PayPal transaction ID'),
  orderId: DONATION_HEADERS.indexOf('PayPal order ID'),
  fund: DONATION_HEADERS.indexOf('Fund'),
  code: DONATION_HEADERS.indexOf('Fund code'),
  slug: DONATION_HEADERS.indexOf('Fund slug'),
  amount: DONATION_HEADERS.indexOf('Amount (£)'),
  currency: DONATION_HEADERS.indexOf('Currency'),
  contribution: DONATION_HEADERS.indexOf('Donor fee contribution (£)'),
  total: DONATION_HEADERS.indexOf('Donation total (£)'),
  giftAid: DONATION_HEADERS.indexOf('Gift Aid'),
  giftAidRef: DONATION_HEADERS.indexOf('Gift Aid declaration'),
  dailyRate: DONATION_HEADERS.indexOf('Daily rate (£)'),
  days: DONATION_HEADERS.indexOf('Days'),
  email: DONATION_HEADERS.indexOf('Email'),
  surname: DONATION_HEADERS.indexOf('Surname'),
  postcode: DONATION_HEADERS.indexOf('Postcode'),
};
var OUTCOME_STATUS = { completed: 'Completed', failed: 'Failed', abandoned: 'Abandoned' };
var PENDING_RECONCILIATION = '[pending reconciliation]';
var CHANNEL = 'PayPal (website)'; // specs/03 REQ-PAY-001
// T-108: where the record came from and who checked the payment, so a gift typed in by hand can use the same columns.
var PROVENANCE = 'Website checkout';
var VERIFICATION = { completed: 'Verified with PayPal', failed: 'Not paid', abandoned: 'Not paid' };
var MAX_LINES = 20;
var MAX_DAYS = 366; // the most days a daily-rate donation can cover, as at checkout

var WORK_REF_RE = /^DW-[0-9a-f]{16}$/;
var HEX16_RE = /^[0-9a-f]{16}$/;
var GIFT_AID_REF_RE = /^GA-[0-9a-f]{8}$/;
var FUND_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
var FUND_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,19}$/;
var CONTROL_RE = /[\u0000-\u001f\u007f]/;
var REQUEST_ID_RE = /^DR-[0-9a-f]{16}$/;
var OPAQUE_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/; // PayPal order/capture ids, payload and stage references
var WORKER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

var PAYMENT_STATES = ['pending', 'order-unknown', 'order-unresolved', 'order-created', 'capture-pending', 'capture-unknown', 'captured', 'failed', 'cancelled'];
var STAGE_STATES = ['not-started', 'pending', 'in-progress', 'uncertain', 'done', 'manual'];
var FAILURES = ['timeout', 'unavailable', 'rejected', 'invalid-response', 'misconfigured'];
var EVENTS = [
  'order-created', 'capture-requested', 'capture-unknown', 'capture-verified', 'payment-failed', 'payment-cancelled',
  'stage-started', 'stage-uncertain', 'stage-done', 'stage-failed', 'stage-resolved-manually', 'payload-removed',
  // T-091 (#165, PR #169): retry processor and owner recovery events.
  'stage-lookup-failed', 'stage-replay-requested',
  // T-098 (#190): an order whose creation timed out.
  'order-unknown', 'order-check-failed', 'order-unresolved',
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
  'ledger.claim': ['op', 'workRef', 'worker', 'leaseMs'],
  'ledger.release': ['op', 'workRef', 'worker'],
  'ledger.due': ['op', 'now', 'limit', 'start'],
  'ledger.settled': ['op', 'now', 'limit', 'start'],
  'donation.record': ['op', 'workRef', 'outcome', 'captureId', 'orderId', 'paymentDate', 'amountPence', 'contributionPence', 'lines', 'giftAid', 'donor'],
  'donation.lookup': ['op', 'workRef', 'outcome', 'captureId'],
  'alert.claim': ['op', 'mailbox', 'claimId', 'repeatEveryMs'],
  'alert.release': ['op', 'mailbox', 'claimId'],
};
var LINE_KEYS = ['slug', 'name', 'code', 'amountPence', 'dailyRatePence', 'days'];
var GIFT_AID_KEYS = ['claimed', 'reference'];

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

function validHex16_(v) {
  return typeof v === 'string' && HEX16_RE.test(v);
}

function validWorker_(v) {
  return typeof v === 'string' && WORKER_RE.test(v);
}

/**
 * The donor's details for one outcome: exactly the expected fields, text within its limits and free of control
 * characters. A failed or abandoned payment with an address is refused, not trimmed.
 */
function validDonor_(d, outcome) {
  var completed = outcome === 'completed';
  var text = completed ? DONOR_TEXT : DONOR_CONTACT;
  if (!exactKeys_(d, completed ? DONOR_TEXT.concat(DONOR_FLAGS) : DONOR_CONTACT)) return false;
  if (completed) for (var f = 0; f < DONOR_FLAGS.length; f++) if (typeof d[DONOR_FLAGS[f]] !== 'boolean') return false;
  for (var i = 0; i < text.length; i++) {
    var v = d[text[i]];
    var limits = DONOR_LIMITS[text[i]];
    if (typeof v !== 'string' || v.length < limits[0] || v.length > limits[1] || CONTROL_RE.test(v)) return false;
  }
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email);
}

function validLine_(l) {
  return (
    exactKeys_(l, LINE_KEYS) &&
    typeof l.slug === 'string' && l.slug.length <= 60 && FUND_SLUG_RE.test(l.slug) &&
    typeof l.name === 'string' && l.name.length >= 1 && l.name.length <= 120 && !CONTROL_RE.test(l.name) &&
    (l.code === null || (typeof l.code === 'string' && FUND_CODE_RE.test(l.code))) &&
    isWholeNumber_(l.amountPence, 1) &&
    validDailyRate_(l)
  );
}

/** The daily rate and days used at checkout (T-111, #180): both null, or together exactly the line's amount. */
function validDailyRate_(l) {
  if (l.dailyRatePence === null || l.days === null) return l.dailyRatePence === l.days;
  return isWholeNumber_(l.dailyRatePence, 1) && isWholeNumber_(l.days, 1) && l.days <= MAX_DAYS && l.dailyRatePence * l.days === l.amountPence;
}

/** A capture (completed) or a failed/abandoned payment, with fund lines that add up to the amount charged. */
function validRecord_(r) {
  if (!validWorkRef_(r.workRef) || !Object.prototype.hasOwnProperty.call(OUTCOME_STATUS, r.outcome)) return false;
  if (r.outcome === 'completed' ? !(typeof r.captureId === 'string' && OPAQUE_REF_RE.test(r.captureId)) : r.captureId !== null) return false;
  if (!isRefOrNull_(r.orderId)) return false;
  if (!isWholeNumber_(r.paymentDate, 0) || !isWholeNumber_(r.amountPence, 1) || !isWholeNumber_(r.contributionPence, 0)) return false;
  if (!Array.isArray(r.lines) || r.lines.length < 1 || r.lines.length > MAX_LINES) return false;
  var total = r.contributionPence;
  for (var i = 0; i < r.lines.length; i++) {
    if (!validLine_(r.lines[i])) return false;
    total += r.lines[i].amountPence;
  }
  if (total !== r.amountPence) return false;
  var g = r.giftAid;
  if (!exactKeys_(g, GIFT_AID_KEYS) || typeof g.claimed !== 'boolean') return false;
  if (g.claimed ? !(g.reference === null || (typeof g.reference === 'string' && GIFT_AID_REF_RE.test(g.reference))) : g.reference !== null) return false;
  return validDonor_(r.donor, r.outcome);
}

function validLookup_(r) {
  if (!validWorkRef_(r.workRef) || !Object.prototype.hasOwnProperty.call(OUTCOME_STATUS, r.outcome)) return false;
  return r.outcome === 'completed' ? typeof r.captureId === 'string' && OPAQUE_REF_RE.test(r.captureId) : r.captureId === null;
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
      return validWorkRef_(r.workRef) && validWorker_(r.worker) && isWholeNumber_(r.leaseMs, 1) && r.leaseMs <= MAX_LEASE_MS;
    case 'ledger.release':
      return validWorkRef_(r.workRef) && validWorker_(r.worker);
    case 'ledger.due':
    case 'ledger.settled':
      return isWholeNumber_(r.now, 0) && isWholeNumber_(r.limit, 1) && r.limit <= MAX_DUE && isWholeNumber_(r.start, 0);
    case 'donation.record':
      return validRecord_(r);
    case 'donation.lookup':
      return validLookup_(r);
    case 'alert.claim':
      return validHex16_(r.mailbox) && validHex16_(r.claimId) && isWholeNumber_(r.repeatEveryMs, MIN_ALERT_REPEAT_MS) && r.repeatEveryMs <= MAX_ALERT_REPEAT_MS;
    case 'alert.release':
      return validHex16_(r.mailbox) && validHex16_(r.claimId);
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

// T-098: the same times as ORDER_CHECKS_MS and ORDER_SEND_LIMIT_MS in lib/donation/workflow.ts (tested).
var ORDER_CHECKS_MS = [60000, 360000, 1260000, 4860000, 18000000];
var ORDER_SEND_LIMIT_MS = 19800000;

function orderCheckDue_(item, now) {
  if (now - item.createdAt >= ORDER_SEND_LIMIT_MS) return true;
  return ORDER_CHECKS_MS.some(function (ms) {
    return item.createdAt + ms <= now && item.createdAt + ms > item.updatedAt;
  });
}

// T-099: the same time as CHECKOUT_EXPIRY_MS in lib/donation/workflow.ts, and the same rule as checkoutExpired (tested).
var CHECKOUT_EXPIRY_MS = 86400000;

function checkoutExpired_(item, now) {
  var age = now - item.createdAt;
  return age >= CHECKOUT_EXPIRY_MS && age % 3600000 < 300000;
}

function dueStage_(item, now) {
  var p = item.payment.state;
  if (p === 'order-unknown') return orderCheckDue_(item, now) ? 'reconcile-order' : null;
  if (p === 'capture-unknown' || p === 'capture-pending') return 'reconcile-capture';
  if (p === 'pending' || p === 'order-created') return checkoutExpired_(item, now) ? 'close-checkout' : null;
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

// The same rule as removalDue in lib/donation/workflow.ts (checked by the shared contract tests).
function removalDue_(item, now) {
  var age = now - item.updatedAt;
  return item.payloadRef !== null && !item.payloadRemoved && workflowComplete_(item) && (age < 3600000 || age % 3600000 < 300000);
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

// One clock decides leases (T-103, #195): this script's, read under the script lock. The request carries no time of its
// own, so a caller whose clock is wrong can neither take over a live lease nor change when one ends.
function ledgerClaim_(r) {
  var now = Date.now();
  var rows = workflowRows_();
  var at = findRow_(rows, r.workRef);
  if (at === -1) return { ok: false, reason: 'not-found' };
  var lease = storedRow_(rows[at]).lease; // a corrupt row never gets or extends a lease
  if (lease && lease.worker !== r.worker && lease.until > now) return { ok: false, reason: 'held' };
  var until = now + r.leaseMs;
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

// `now` is the caller's time, on purpose (T-103): the retry times it is compared with were written by the website's
// clock. This only lists work. A caller with a wrong clock may list an item early or late, but can't act on one that
// another worker holds: ledgerClaim_ decides that by this script's clock.
function ledgerDue_(r) {
  return listed_(r, function (item) {
    return !workflowComplete_(item) && dueStage_(item, r.now) !== null;
  });
}

function ledgerSettled_(r) {
  return {
    items: listed_(r, function (item) {
      return removalDue_(item, r.now);
    }).items,
  };
}

function listed_(r, wanted) {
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
    if (wanted(item)) due.push(item);
  }
  due.sort(function (a, b) {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.workRef < b.workRef ? -1 : a.workRef > b.workRef ? 1 : 0;
  });
  // From `start`, wrapping round to the oldest: with more than r.limit items, each can still be reached (T-096).
  var from = due.length ? r.start % due.length : 0;
  return { items: due.slice(from).concat(due.slice(0, from)).slice(0, r.limit), unreadable: unreadable };
}

// ---- Permanent donation record (Donations tab) -------------------------------------------------------------

function donationsTab_() {
  return tab_(DONATIONS_SHEET, DONATION_HEADERS);
}

/** Record keys: "<captureId>#<line>" for a capture; "<workRef>#failed#<line>" or "<workRef>#abandoned#<line>" otherwise. */
function keyPrefix_(r) {
  return r.outcome === 'completed' ? r.captureId + '#' : r.workRef + '#' + r.outcome + '#';
}

/** IDs that Sheets could read as numbers (all digits, or "1E5…") are forced to text. */
function idCell_(value) {
  var text = cell_(value);
  return /^[0-9]/.test(text) ? "'" + text : text;
}

/** Strips the apostrophe that idCell_ adds (the Sheet hides it; the stored value may still carry it). */
function unquote_(value) {
  var text = String(value === undefined || value === null ? '' : value);
  return text.charAt(0) === "'" ? text.slice(1) : text;
}

function pounds_(pence) {
  return Math.round(pence) / 100;
}

/**
 * What is recorded for one work reference and outcome, checked for consistency (#173 finding 3). Each line must
 * appear once, with a line number within the recorded line count, and every row must carry the same line count.
 * Anything else (a duplicate record key, inconsistent line counts, extra lines, a row of another capture or outcome
 * under this reference, or this capture under another reference) is a conflict, never reported as recorded.
 * state: none | partial | complete | conflict.
 */
function recordState_(rows, r) {
  var prefix = keyPrefix_(r);
  var byLine = {};
  var count = 0;
  var lines = 0;
  var conflict = false;
  for (var i = 1; i < rows.length; i++) {
    var key = unquote_(rows[i][DN.key]);
    if (rows[i][DN.ref] !== r.workRef) {
      if (key.indexOf(prefix) === 0) conflict = true; // this capture is already recorded under another work reference
      continue;
    }
    if (key.indexOf(prefix) !== 0) {
      conflict = true; // a different capture, or a different outcome
      continue;
    }
    var n = Number(key.slice(prefix.length));
    var total = Number(rows[i][DN.lines]);
    if (!isWholeNumber_(n, 1) || !isWholeNumber_(total, 1) || n > total || Number(rows[i][DN.line]) !== n) conflict = true;
    else if (byLine[n]) conflict = true; // the same record key twice
    else if (lines && total !== lines) conflict = true; // rows disagree about how many lines there are
    lines = lines || total;
    byLine[n] = rows[i];
    count++;
  }
  var state = conflict ? 'conflict' : count === 0 ? 'none' : count === lines ? 'complete' : 'partial';
  return { state: state, byLine: byLine, count: count, lines: conflict ? 0 : lines };
}

function donationLookup_(r) {
  var found = recordState_(donationsTab_().getDataRange().getValues(), r);
  return { state: found.state, recorded: found.count, lines: found.lines };
}

/** The cells of one line that never change once written: column index and expected value (#173 finding 3). */
function immutableCells_(r, line, index) {
  var completed = r.outcome === 'completed';
  var first = index === 0;
  return [
    [DN.ref, r.workRef],
    [DN.line, index + 1],
    [DN.lines, r.lines.length],
    [DN.status, OUTCOME_STATUS[r.outcome]],
    [DN.captureId, completed ? idCell_(r.captureId) : ''],
    [DN.orderId, r.orderId ? idCell_(r.orderId) : ''],
    [DN.fund, cell_(line.name)],
    [DN.code, line.code === null ? '' : cell_(line.code)],
    [DN.slug, cell_(line.slug)],
    [DN.amount, pounds_(line.amountPence)],
    [DN.currency, 'GBP'],
    [DN.contribution, first ? pounds_(r.contributionPence) : ''],
    [DN.total, first ? pounds_(r.amountPence) : ''],
    [DN.giftAid, r.giftAid.claimed ? 'Yes' : 'No'],
    [DN.giftAidRef, r.giftAid.reference ? cell_(r.giftAid.reference) : ''],
    [DN.dailyRate, line.days === null ? '' : pounds_(line.dailyRatePence)],
    [DN.days, line.days === null ? '' : line.days],
  ];
}

/** A stored cell equals the expected one. Numbers compare as numbers; text ignores the apostrophe Sheets hides. */
function sameCell_(stored, expected) {
  if (typeof expected === 'number') return stored !== '' && stored !== null && Number(stored) === expected;
  return unquote_(stored) === unquote_(expected);
}

function donationRow_(r, line, index, donor) {
  var completed = r.outcome === 'completed';
  var first = index === 0;
  // Failed or abandoned: name, email and phone only, never the address (owner decision, 2026-12-06).
  var address = function (v) {
    return completed ? cell_(v) : '';
  };
  return [
    new Date(),
    cell_(r.workRef),
    index + 1,
    r.lines.length,
    idCell_(keyPrefix_(r) + (index + 1)),
    OUTCOME_STATUS[r.outcome],
    new Date(r.paymentDate),
    completed ? idCell_(r.captureId) : '',
    r.orderId ? idCell_(r.orderId) : '',
    cell_(donor.title),
    cell_(donor.firstName),
    cell_(donor.surname),
    cell_(donor.email),
    cell_(donor.phone),
    address(donor.houseNameOrNumber),
    address(donor.street),
    address(donor.town),
    address(donor.postcode),
    address(donor.country),
    // Contact preferences are kept with a completed donation only (failed/abandoned: Treasurer review, #120).
    completed ? (donor.emailUpdates ? 'Yes' : 'No') : '',
    completed ? (donor.noPost ? 'Yes' : 'No') : '',
    cell_(line.name),
    line.code === null ? '' : cell_(line.code),
    cell_(line.slug),
    pounds_(line.amountPence),
    'GBP',
    // Donation-level amounts on line 1 only, so a column total counts them once.
    first ? pounds_(r.contributionPence) : '',
    first ? pounds_(r.amountPence) : '',
    '', // the actual PayPal fee: reconciled separately by the Treasurer, never invented here
    completed ? PENDING_RECONCILIATION : '',
    r.giftAid.claimed ? 'Yes' : 'No',
    r.giftAid.reference ? cell_(r.giftAid.reference) : '',
    CHANNEL,
    '',
    line.days === null ? '' : pounds_(line.dailyRatePence),
    line.days === null ? '' : line.days,
    PROVENANCE,
    VERIFICATION[r.outcome],
  ];
}

/** The same email, or the same surname and postcode: how the Gift Aid Sheet matches a donor to a declaration. */
function sameDonor_(row, donor) {
  var plain = function (v) {
    return String(unquote_(v)).trim().toLowerCase();
  };
  var postcode = function (v) {
    return plain(v).replace(/\s+/g, '');
  };
  if (plain(row[DN.email]) === plain(donor.email)) return true;
  return postcode(donor.postcode) !== '' && plain(row[DN.surname]) === plain(donor.surname) && postcode(row[DN.postcode]) === postcode(donor.postcode);
}

/**
 * Appends the missing fund lines for one capture (or failed/abandoned payment). Lines already recorded are
 * checked and skipped, so a repeat appends nothing, and after a partial failure only the missing lines are added.
 */
function donationRecord_(r) {
  var sheet = donationsTab_();
  var rows = sheet.getDataRange().getValues();
  var found = recordState_(rows, r);
  if (found.state === 'conflict' || (found.count && found.lines !== r.lines.length)) return { ok: false, reason: 'conflict' };
  // A Gift Aid declaration can cover several donations, but only the same donor's (T-110, DD-4).
  if (r.giftAid.reference) {
    for (var g = 1; g < rows.length; g++) {
      if (unquote_(rows[g][DN.giftAidRef]) === r.giftAid.reference && rows[g][DN.ref] !== r.workRef && !sameDonor_(rows[g], r.donor)) return { ok: false, reason: 'conflict' };
    }
  }
  var missing = [];
  for (var i = 0; i < r.lines.length; i++) {
    var existing = found.byLine[i + 1];
    if (!existing) {
      missing.push(i);
      continue;
    }
    // A repeat must match every immutable field; any difference is a conflict, never accepted or overwritten.
    var cells = immutableCells_(r, r.lines[i], i);
    for (var c = 0; c < cells.length; c++) if (!sameCell_(existing[cells[c][0]], cells[c][1])) return { ok: false, reason: 'conflict' };
  }
  if (!missing.length) return { ok: true, recorded: r.lines.length, appended: 0 };
  for (var m = 0; m < missing.length; m++) sheet.appendRow(donationRow_(r, r.lines[missing[m]], missing[m], r.donor));
  return { ok: true, recorded: r.lines.length, appended: missing.length };
}

// ---- Backup alert claims (T-100, #192) --------------------------------------------------------------------
// The website remembers its alerts in Cloudflare. While it can't, it asks here before sending the one alert that says so.
// Every website copy asks this one place, under the script lock and by this script's clock, so the limit holds for all.

/** The stored claims, one per mailbox. Anything unreadable counts as none: one repeated alert is better than none. */
function alertClaims_() {
  var claims = null;
  try {
    claims = JSON.parse(PropertiesService.getScriptProperties().getProperty('ALERT_CLAIMS'));
  } catch (err) {
    // Edited by hand: start again.
  }
  if (!Array.isArray(claims)) return [];
  return claims.filter(function (c) {
    return exactKeys_(c, ['mailbox', 'claimId', 'until']) && validHex16_(c.mailbox) && validHex16_(c.claimId) && isWholeNumber_(c.until, 0);
  });
}

function alertClaimFor_(mailbox) {
  return alertClaims_().filter(function (c) {
    return c.mailbox === mailbox;
  })[0] || null;
}

function saveAlertClaim_(claim) {
  var others = alertClaims_().filter(function (c) {
    return c.mailbox !== claim.mailbox;
  });
  // Over the limit, the claims that ended first go first, so a live one is lost only if all of them are live.
  others.sort(function (a, b) {
    return b.until - a.until;
  });
  PropertiesService.getScriptProperties().setProperty('ALERT_CLAIMS', JSON.stringify([claim].concat(others).slice(0, MAX_ALERT_CLAIMS)));
}

function alertClaim_(r) {
  var now = Date.now();
  var stored = alertClaimFor_(r.mailbox);
  if (stored) {
    if (stored.claimId === r.claimId) return { claimed: false }; // a repeat, or one that arrives after its own release
    // An end later than a claim made now would have can only come from a hand edit; it must not silence alerts.
    if (stored.until > now && stored.until <= now + r.repeatEveryMs) return { claimed: false };
  }
  saveAlertClaim_({ mailbox: r.mailbox, claimId: r.claimId, until: now + r.repeatEveryMs });
  return { claimed: true };
}

/** Ends this claim, also before it arrives: its id is kept with an end in the past, so a late claim is refused. */
function alertRelease_(r) {
  var stored = alertClaimFor_(r.mailbox);
  if (stored && stored.claimId !== r.claimId && stored.until > Date.now()) return {}; // another run's live claim
  saveAlertClaim_({ mailbox: r.mailbox, claimId: r.claimId, until: 0 });
  return {};
}

var HANDLERS = {
  'ledger.create': ledgerCreate_,
  'ledger.get': ledgerGet_,
  'ledger.update': ledgerUpdate_,
  'ledger.claim': ledgerClaim_,
  'ledger.release': ledgerRelease_,
  'ledger.due': ledgerDue_,
  'ledger.settled': ledgerSettled_,
  'donation.record': donationRecord_,
  'donation.lookup': donationLookup_,
  'alert.claim': alertClaim_,
  'alert.release': alertRelease_,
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

// ---- Recovery menu (T-101, #193) --------------------------------------------------------------------------
// The menu shows opaque references, fixed codes, counts, times and PayPal ids: the ledger holds no donor details.

var RECOVERY_MENU = 'Donation recovery';
var MAX_RECOVERY_ROWS = 15; // shown at once, so a dialog stays readable; the rest follow as these are settled
var STEP_NAMES = { order: 'PayPal order', recording: 'recording', receipt: 'receipt' };
// Which step each reason may settle: RESOLUTION_REASONS in lib/donation/workflow.ts (tested). Wording: the runbook.
var REASON_CHOICES = [
  { code: 'recorded-manually', stages: ['recording'], text: 'I added the donation to the Sheet myself' },
  { code: 'duplicate-of-existing-record', stages: ['recording'], text: 'The Sheet already has this donation' },
  { code: 'receipt-sent-manually', stages: ['receipt'], text: 'I sent the receipt myself' },
  { code: 'receipt-not-required', stages: ['receipt'], text: 'No receipt should be sent' },
  { code: 'other', stages: ['recording', 'receipt'], text: 'Another reason, written down in the charity\u2019s own restricted records' },
];
var RECOVERY_ANSWERS = {
  'not-owner': 'Only the owner\u2019s account can do this. Nothing was changed.',
  busy: 'Something else is working on this donation. Nothing was changed. Try again in a few minutes.',
  'corrupt-row': 'This row can\u2019t be read, so nothing was changed.',
};
var RECOVERY_REFUSED = 'This step can\u2019t be changed now. It may have moved on. Nothing was changed. Open the list again.';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu(RECOVERY_MENU)
    .addItem('Find a donation', 'findDonation')
    .addItem('Show what needs attention', 'showRecovery')
    .addItem('Retry a step now', 'retryStep')
    .addItem('Settle a step by hand', 'settleStep')
    .addToUi();
}

/** True only for the account in RECOVERY_OWNER. False when Google doesn't say who is using the menu. */
function isRecoveryOwner_() {
  var owner = PropertiesService.getScriptProperties().getProperty('RECOVERY_OWNER');
  var user = Session.getActiveUser().getEmail();
  if (typeof owner !== 'string' || typeof user !== 'string') return false;
  owner = owner.trim().toLowerCase();
  // Exactly one address: a list, or anything else, lets nobody act.
  return /^[^\s@,;]+@[^\s@,;]+$/.test(owner) && user.trim().toLowerCase() === owner;
}

/** Every failed, unsettled step and every order PayPal never confirmed (T-098), oldest donation first, and the Sheet rows that can't be read. */
function recoveryList_() {
  var rows = workflowRows_();
  var items = [];
  var unreadable = [];
  for (var i = 1; i < rows.length; i++) {
    try {
      items.push(storedRow_(rows[i]).item);
    } catch (err) {
      if (!(err instanceof CorruptRow_)) throw err;
      unreadable.push(i + 1);
    }
  }
  items.sort(function (a, b) {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.workRef < b.workRef ? -1 : a.workRef > b.workRef ? 1 : 0;
  });
  var steps = [];
  items.forEach(function (item) {
    if (item.payment.state === 'order-unresolved') steps.push({ item: item, stage: 'order' });
    ['recording', 'receipt'].forEach(function (stage) {
      if (item[stage].attempts > 0 && !stageSettled_(item[stage])) steps.push({ item: item, stage: stage });
    });
  });
  return { steps: steps, unreadable: unreadable };
}

function when_(ms) {
  return ms === null ? 'none' : Utilities.formatDate(new Date(ms), SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'd MMM yyyy HH:mm');
}

/** An unconfirmed order shown like a step. Its attempts are the checks made, as in recoveryView (recovery.ts). */
function orderStep_(item) {
  var checks = item.audit.filter(function (e) {
    return e.event === 'order-check-failed' || e.event === 'order-unresolved';
  });
  return { state: 'order-unresolved', lastFailure: null, attempts: checks.length, nextAttemptAt: null };
}

function recoveryText_(list) {
  var lines = list.steps.slice(0, MAX_RECOVERY_ROWS).map(function (row, i) {
    var s = row.stage === 'order' ? orderStep_(row.item) : row.item[row.stage];
    var p = row.item.payment;
    return [
      i + 1 + '. ' + row.item.workRef + ': ' + STEP_NAMES[row.stage] + ', ' + s.state,
      '   Failure: ' + (s.lastFailure || 'not known') + '. Attempts: ' + s.attempts + '.',
      '   Last change: ' + when_(row.item.updatedAt) + '. Next attempt: ' + when_(s.nextAttemptAt) + '.',
      '   PayPal: ' + (p.captureId || p.orderId || 'none'),
    ].join('\n');
  });
  if (list.steps.length > MAX_RECOVERY_ROWS) lines.push('And ' + (list.steps.length - MAX_RECOVERY_ROWS) + ' more.');
  if (list.unreadable.length > 0) lines.push('Workflow rows that can\u2019t be read, left as they are: ' + list.unreadable.slice(0, MAX_RECOVERY_ROWS).join(', ') + (list.unreadable.length > MAX_RECOVERY_ROWS ? ' and more' : '') + '.');
  return lines.join('\n\n');
}

/** Menu: the list. It changes nothing, so anyone who can use the menu may look. */
function showRecovery() {
  var ui = SpreadsheetApp.getUi();
  ui.alert(RECOVERY_MENU, recoveryText_(recoveryList_()) || 'Nothing needs attention.', ui.ButtonSet.OK);
}

// ---- Find a donation (T-125) --------------------------------------------------------------------------------
// Looks up and changes nothing. The answer points to the Donations tab's rows; it never shows the donor's details.

var FIND_TITLE = 'Find a donation';
var PAYMENT_WORDS = { captured: 'paid', failed: 'failed, not charged', cancelled: 'cancelled, not charged' };
var RECORDING_WORDS = { done: 'done', manual: 'settled by hand' };
var RECEIPT_WORDS = { done: 'sent', manual: 'settled by hand' };

/** What was typed or stored, as it is compared: capitals, spaces around it and Sheets' apostrophe don't matter. */
function searchable_(value) {
  return unquote_(value).trim().toLowerCase();
}

/**
 * Every donation with this donation reference, PayPal transaction or order ID, Gift Aid reference or donor email,
 * newest first: { ref, item, workflowRow, rows }. `item` is null when the Workflow row is missing or can't be read.
 */
function findDonations_(typed) {
  var wanted = searchable_(typed);
  var inside = /dw-[0-9a-f]{16}/.exec(wanted); // also from "DW-…-receipt", or a sentence copied from an email
  if (inside) wanted = inside[0];
  if (!wanted) return [];
  var found = [];
  var byRef = {};
  var workflow = workflowRows_();
  var donations = donationsTab_().getDataRange().getValues();
  var entry = function (ref, key) {
    if (!byRef[key]) {
      byRef[key] = { ref: ref, item: null, workflowRow: null, rows: [], matched: false };
      found.push(byRef[key]);
    }
    return byRef[key];
  };
  var matches = function (values) {
    return values.some(function (v) {
      return searchable_(v) === wanted;
    });
  };
  for (var i = 1; i < workflow.length; i++) {
    var e = entry(String(workflow[i][WF.ref]), searchable_(workflow[i][WF.ref]));
    e.workflowRow = i + 1;
    try {
      e.item = storedRow_(workflow[i]).item;
    } catch (err) {
      if (!(err instanceof CorruptRow_)) throw err;
    }
    if (matches([e.ref].concat(e.item ? [e.item.payment.captureId, e.item.payment.orderId] : []))) e.matched = true;
  }
  for (var j = 1; j < donations.length; j++) {
    var row = donations[j];
    var ref = unquote_(row[DN.ref]).trim();
    var d = entry(ref || 'No donation reference', ref ? searchable_(ref) : 'row ' + (j + 1)); // a gift typed in by hand may have none
    d.rows.push(j + 1);
    if (matches([ref, row[DN.captureId], row[DN.orderId], row[DN.giftAidRef], row[DN.email]])) d.matched = true;
  }
  return found
    .filter(function (f) {
      return f.matched;
    })
    .reverse();
}

function foundText_(found) {
  var blocks = found.slice(0, MAX_RECOVERY_ROWS).map(function (f) {
    var lines = [f.ref];
    if (f.item) {
      var p = f.item.payment;
      lines.push('   Payment: ' + (PAYMENT_WORDS[p.state] || 'not finished (' + p.state + ')') + ', \u00a3' + pounds_(f.item.amountPence).toFixed(2) + ', started ' + when_(f.item.createdAt));
      lines.push('   Record: ' + (RECORDING_WORDS[f.item.recording.state] || 'not done yet (' + f.item.recording.state + ')'));
      lines.push('   Receipt: ' + (RECEIPT_WORDS[f.item.receipt.state] || 'not sent (' + f.item.receipt.state + ')'));
      lines.push('   PayPal: ' + (p.captureId || p.orderId || 'none'));
    } else if (f.workflowRow) {
      lines.push('   Workflow row ' + f.workflowRow + ' can\u2019t be read.');
    }
    lines.push('   Donations tab: ' + (f.rows.length ? (f.rows.length === 1 ? 'row ' : 'rows ') + f.rows.join(', ') : 'no rows'));
    return lines.join('\n');
  });
  if (found.length > MAX_RECOVERY_ROWS) blocks.push('And ' + (found.length - MAX_RECOVERY_ROWS) + ' older.');
  return blocks.join('\n\n');
}

/** Menu: looks up a donation. It changes nothing, so anyone who can use the menu may look. */
function findDonation() {
  var ui = SpreadsheetApp.getUi();
  var answer = ui.prompt(FIND_TITLE, 'Type or paste one of these: the donation reference (DW-\u2026), the PayPal transaction ID, the Gift Aid reference (GA-\u2026) or the donor\u2019s email address.', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  var text = foundText_(findDonations_(answer.getResponseText()));
  ui.alert(FIND_TITLE, text || 'No donation found. Check for a missing letter or number, or try the donor\u2019s email address. The ID in a donor\u2019s own PayPal account differs from ours: ask for the invoice ID shown there, which is the donation reference.', ui.ButtonSet.OK);
}

// ---- Recovery menu, continued -------------------------------------------------------------------------------

/** Asks for a number from 1 to `count`. Null when cancelled; anything else typed counts as cancelled, after saying so. */
function askNumber_(ui, title, text, count) {
  var answer = ui.prompt(title, text, ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return null;
  var typed = answer.getResponseText().trim();
  if (/^[1-9][0-9]?$/.test(typed) && Number(typed) <= count) return Number(typed);
  ui.alert(title, 'That isn\u2019t a number from the list. Nothing was changed.', ui.ButtonSet.OK);
  return null;
}

function recoveryDialog_(title, action) {
  var ui = SpreadsheetApp.getUi();
  if (!isRecoveryOwner_()) return ui.alert(title, RECOVERY_ANSWERS['not-owner'], ui.ButtonSet.OK);
  var list = recoveryList_();
  if (action === 'replay') {
    // Asking PayPal again could create a second order, so an unconfirmed one can only be settled.
    var retryable = list.steps.filter(function (row) {
      return row.stage !== 'order';
    });
    if (retryable.length === 0 && list.steps.length > 0) return ui.alert(title, 'There is no step to retry. A PayPal order that was never confirmed can only be settled by hand.', ui.ButtonSet.OK);
    list.steps = retryable;
  }
  if (list.steps.length === 0) return ui.alert(title, recoveryText_(list) || 'Nothing needs attention.', ui.ButtonSet.OK);
  var n = askNumber_(ui, title, 'Type the number of the step.\n\n' + recoveryText_(list), Math.min(list.steps.length, MAX_RECOVERY_ROWS));
  if (n === null) return;
  var row = list.steps[n - 1];
  var reason = null;
  var ask = 'Try the ' + STEP_NAMES[row.stage] + ' of ' + row.item.workRef + ' again now?';
  if (row.stage === 'order') {
    action = 'close';
    ask = 'Close the PayPal order of ' + row.item.workRef + '?\n\nPayPal never confirmed it, so the donor had nothing to approve and was not charged. The payment is marked cancelled.\n\nThis can\u2019t be undone.';
  } else if (action === 'resolve') {
    var choices = REASON_CHOICES.filter(function (c) {
      return c.stages.indexOf(row.stage) !== -1;
    });
    var text = choices.map(function (c, i) {
      return i + 1 + '. ' + c.text;
    });
    var r = askNumber_(ui, title, 'Why is the ' + STEP_NAMES[row.stage] + ' of ' + row.item.workRef + ' settled? Type a number.\n\n' + text.join('\n'), choices.length);
    if (r === null) return;
    reason = choices[r - 1];
    ask = 'Settle the ' + STEP_NAMES[row.stage] + ' of ' + row.item.workRef + '?\n\nReason: ' + reason.text + '.\n\nThis can\u2019t be undone, and the system won\u2019t try this step again.';
  }
  if (ui.alert(title, ask, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  var result = recoveryAct_({ action: action, workRef: row.item.workRef, stage: row.stage, reason: reason && reason.code });
  var done = { resolve: 'Settled. The reason is in the donation\u2019s history.', replay: 'Done. It is tried at the next run.', close: 'Closed. The unfinished donation is recorded at the next run.' }[action];
  ui.alert(title, result.ok ? done : RECOVERY_ANSWERS[result.reason] || RECOVERY_REFUSED, ui.ButtonSet.OK);
}

/** Menu: makes one failed step due now. */
function retryStep() {
  recoveryDialog_('Retry a step now', 'replay');
}

/** Menu: settles one step by hand, with a fixed reason. */
function settleStep() {
  recoveryDialog_('Settle a step by hand', 'resolve');
}

/**
 * One owner action. The rules and refusals are those of resolveManually, replayStage and closeUnresolvedOrder in
 * lib/donation/recovery.ts. The account is checked again here, and the row is read again under the script lock, so
 * nothing the dialog showed is trusted.
 */
function recoveryAct_(a) {
  if (!isRecoveryOwner_()) return { ok: false, reason: 'not-owner' };
  var isStage = a.stage === 'recording' || a.stage === 'receipt';
  if (a.action === 'resolve') {
    var fits = REASON_CHOICES.some(function (c) {
      return c.code === a.reason && (!isStage || c.stages.indexOf(a.stage) !== -1);
    });
    if (!fits) return { ok: false, reason: 'invalid-reason' };
  } else if (a.action !== 'replay' && a.action !== 'close') return { ok: false, reason: 'not-allowed' };
  if (!isStage && a.action !== 'close') return { ok: false, reason: 'invalid-stage' };

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) return { ok: false, reason: 'busy' };
  try {
    var now = Date.now();
    var rows = workflowRows_();
    var at = findRow_(rows, a.workRef);
    if (at === -1) return { ok: false, reason: 'not-found' };
    var stored = storedRow_(rows[at]);
    if (stored.lease && stored.lease.until > now) return { ok: false, reason: 'busy' };
    var item = stored.item;
    var entry = a.action === 'close' ? closeOrder_(item, now) : a.action === 'resolve' ? settleItem_(item, a.stage, a.reason, now) : retryItem_(item, a.stage, now);
    if (entry === 'refused') return { ok: false, reason: 'not-allowed' };
    item.version += 1;
    item.updatedAt = now;
    item.audit.push(entry);
    if (!validItem_(item)) return { ok: false, reason: 'not-allowed' }; // for example a full history: nothing is written
    writeRow_(at, workflowRow_(item, null));
    SpreadsheetApp.flush(); // written before the lock is released
    return { ok: true };
  } catch (err) {
    if (err instanceof CorruptRow_) return { ok: false, reason: 'corrupt-row' };
    throw err;
  } finally {
    lock.releaseLock();
  }
}

/** A step may run for a captured payment, or the recording alone for a failed or cancelled one (stageAllowed). */
function stageAllowed_(item, stage) {
  return item.payment.state === 'captured' || (stage === 'recording' && paymentUnsuccessful_(item));
}

/** The audit entry after changing `item`, or 'refused' (manuallyResolvable and stage-resolved-manually in workflow.ts). */
function settleItem_(item, stage, reason, now) {
  var s = item[stage];
  if (!stageAllowed_(item, stage) || stageSettled_(s) || s.state === 'not-started') return 'refused';
  if (s.state === 'pending' && s.attempts === 0) return 'refused'; // never tried: let the system try first
  s.state = 'manual';
  s.nextAttemptAt = null;
  if (stage === 'recording' && item.payment.state === 'captured' && item.receipt.state === 'not-started') {
    item.receipt.state = 'pending';
    item.receipt.nextAttemptAt = now;
  }
  return { at: now, event: 'stage-resolved-manually', actor: 'owner', reason: reason };
}

/** The same for a retry (stage-replay-requested in workflow.ts). A step already due keeps its time; the request is still recorded. */
function retryItem_(item, stage, now) {
  var s = item[stage];
  if (!stageAllowed_(item, stage) || (s.state !== 'pending' && s.state !== 'uncertain') || s.attempts < 1) return 'refused';
  if (s.nextAttemptAt === null || s.nextAttemptAt > now) s.nextAttemptAt = now;
  return { at: now, event: 'stage-replay-requested', actor: 'owner' };
}

/** The same for ending an unconfirmed order (payment-cancelled in workflow.ts): its abandoned record is then due. */
function closeOrder_(item, now) {
  if (item.payment.state !== 'order-unresolved') return 'refused';
  item.payment.state = 'cancelled';
  if (item.payloadRef !== null && !item.payloadRemoved && item.recording.state === 'not-started') {
    item.recording.state = 'pending';
    item.recording.nextAttemptAt = now;
  }
  return { at: now, event: 'payment-cancelled', actor: 'owner' };
}

// ---- The one-minute trigger (T-096, #188) -----------------------------------------------------------------

var RUN_URL_RE = /^https:\/\/[^\/?#@\s]+\/api\/donate\/run$/;
var RUN_FOR_MS = 40 * 1000; // no new call after this, so one run ends before the next minute's in the usual case
var MAX_RUN_CALLS = 10;

/**
 * Asks the website to do the due work, one item per call, while it says there is more. Reads the ledger without the
 * script lock: the website's own calls back to this script need that lock, and the website checks everything again.
 */
function processDonations() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('RUN_URL');
  var secret = props.getProperty('RUN_SECRET');
  if (!url || !RUN_URL_RE.test(url) || !secret) return;
  var started = Date.now();
  var ask = { now: started, limit: 1, start: 0 };
  if (ledgerDue_(ask).items.length === 0 && ledgerSettled_(ask).items.length === 0) return;
  for (var i = 0; i < MAX_RUN_CALLS && Date.now() - started < RUN_FOR_MS; i++) if (!callRun_(url, secret)) return;
}

/** One signed call. True when the website did its part and there may be more to do. */
function callRun_(url, secret) {
  var ts = Date.now();
  var id = 'RN-' + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  var record = { op: 'donation.run' };
  try {
    var res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ v: 1, ts: ts, id: id, record: record, sig: expectedSignature_(secret, ts, id, record) }),
      muteHttpExceptions: true,
      followRedirects: false,
    });
    return res.getResponseCode() === 200 && JSON.parse(res.getContentText()).more === true;
  } catch (err) {
    return false; // the work stays in the ledger for the next minute
  }
}

function runTriggers_() {
  return ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'processDonations';
  });
}

/** Run from the Apps Script editor to start processing every minute. Running it again changes nothing. */
function startProcessing() {
  if (runTriggers_().length === 0) ScriptApp.newTrigger('processDonations').timeBased().everyMinutes(1).create();
}

/** Run from the Apps Script editor to stop. Waiting work stays in the ledger. */
function stopProcessing() {
  runTriggers_().forEach(function (t) {
    ScriptApp.deleteTrigger(t);
  });
}

/**
 * Run from the Apps Script editor with the Sheet open in another tab: creates RUN_SECRET and shows it once, in a dialog
 * on the Sheet, to copy into Cloudflare as DONATION_RUN_SECRET. It asks before replacing one that exists.
 */
function generateRunSecret() {
  var ui = SpreadsheetApp.getUi(); // first, so that with no dialog to show, nothing changes
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('RUN_SECRET')) {
    var answer = ui.alert('Replace the processing secret?', 'If you replace it, donation work waits until Cloudflare has the new one.', ui.ButtonSet.YES_NO);
    if (answer !== ui.Button.YES) return;
  }
  var secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  props.setProperty('RUN_SECRET', secret);
  ui.alert('Copy this into Cloudflare as DONATION_RUN_SECRET. It is shown only once.', secret, ui.ButtonSet.OK);
}

/** Run once from the Apps Script editor after pasting: creates the tabs and headers. */
function setup() {
  tab_(WORKFLOW_SHEET, WORKFLOW_HEADERS);
  donationsTab_();
}

/**
 * Run from the Apps Script editor with the Sheet open in another tab: creates a long random WEBHOOK_SECRET and shows it
 * once, in a dialog on the Sheet, to copy into Cloudflare as DONATION_LEDGER_SECRET. It is never written to the
 * execution log or a cell. If a secret exists it asks first; anything but Yes (also closing the dialog) changes and
 * shows nothing. Where to find the secret again, and what to do if it is exposed: docs/DONATION-WORKFLOW.md.
 */
function generateSecret() {
  var ui = SpreadsheetApp.getUi(); // first, so that with no dialog to show, nothing changes
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('WEBHOOK_SECRET')) {
    var answer = ui.alert(
      'Replace the donation secret?',
      'A secret already exists. If you replace it, donations can\u2019t be recorded until Cloudflare has the new one.',
      ui.ButtonSet.YES_NO
    );
    if (answer !== ui.Button.YES) return;
  }
  var secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  props.setProperty('WEBHOOK_SECRET', secret);
  ui.alert('Copy this into Cloudflare as DONATION_LEDGER_SECRET. It is shown only once.', secret, ui.ButtonSet.OK);
}
