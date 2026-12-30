/**
 * Pocket Backup: job intake backend.
 * Runs free in Google Apps Script, inside the Pocket Backup Google account
 * (qld.pocketbackup@gmail.com). Never install it in a personal or EPP account.
 *
 * What it does
 *   - Electricians log in on the website (/app/) with their email and a 6-digit
 *     code this script emails them. No passwords. Only emails listed in the
 *     "Clients" sheet can log in; a session lasts 90 days on that phone.
 *   - The electrician app (/app/) sends new work here (doPost).
 *   - Each request becomes a row in the "Requests" sheet, photos go to Drive,
 *     and a notification email (with the photos attached) lands in this Gmail
 *     with the label "PB/1 New".
 *   - Claude checks those emails, then moves each one to another PB label and
 *     leaves Gmail drafts for Eva. Eva lodges and presses Send.
 *   - Every 5 minutes syncFromGmail() copies the label back to the sheet, so
 *     the electrician sees the new status in the app (doGet).
 *
 * Status = the PB label on the request's email thread:
 *   PB/1 New  ->  PB/2 Need info  ->  PB/3 Ready to lodge  ->  PB/4 Lodged  ->  PB/5 Done
 * When a thread is in "PB/2 Need info", the latest email Eva sent in that thread
 * is shown to the electrician in the app as "our question".
 */

/* Free trial rules. Change them here only; the app reads them from the back end. */
var TRIAL = {
  days: 14,                         // trial length, counted from the first login
  jobs: 3,                          // requests a trial client can send
  services: ['quote', 'invoice'],   // grid and STC stay paid-only
  maxActive: 3,                     // trials running at once; extra sign-ups go on a waitlist
  autoApprove: false                // false = Eva sets active to "yes" in Clients before they can log in
};

var STATUS = ['new', 'needinfo', 'ready', 'lodged', 'done'];
var LABELS = {
  'new': 'PB/1 New',
  'needinfo': 'PB/2 Need info',
  'ready': 'PB/3 Ready to lodge',
  'lodged': 'PB/4 Lodged',
  'done': 'PB/5 Done'
};
var SVC = {
  grid: 'Grid application', stc: 'STC paperwork', quote: 'Quote',
  invoice: 'Invoice and follow-up', website: 'Website', crm: 'CRM'
};
var REQ_HEAD = ['id', 'created', 'token', 'svc', 'customer', 'suburb', 'job_type', 'install_date',
  'note', 'photo_links', 'status', 'question', 'answer', 'thread_id', 'updated'];
var MAX_PHOTOS = 8, MAX_ATTACH_BYTES = 18 * 1024 * 1024;

/* ---------- one-time setup: run this once from the editor ---------- */

function setup() {
  var ss = SpreadsheetApp.getActive();
  sheet_(ss, 'Clients', ['token', 'business', 'contact_name', 'email', 'active', 'plan', 'trial_start', 'phone', 'signed_up']);
  sheet_(ss, 'Requests', REQ_HEAD);
  sheet_(ss, 'Log', ['time', 'token', 'text']);
  sheet_(ss, 'Feedback', ['time', 'business', 'email', 'helped', 'not_working', 'would_pay', 'note']);
  sheet_(ss, 'Sessions', ['session_hash', 'token', 'created', 'expires']);
  var c = ss.getSheetByName('Clients');
  if (c.getLastRow() < 2) {
    c.appendRow([newToken_(), 'Harbour Line Electrical (TEST)', 'Dan', me_(), 'yes', 'trial', '', '', new Date()]);
  }
  Object.keys(LABELS).forEach(function (k) {
    if (!GmailApp.getUserLabelByName(LABELS[k])) GmailApp.createLabel(LABELS[k]);
  });
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncFromGmail').timeBased().everyMinutes(5).create();
  folder_();
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Pocket Backup')
    .addItem('Sync status from Gmail now', 'syncFromGmail')
    .addToUi();
}

/* ---------- web app ---------- */

var SIGNED_OUT = { error: 'Please log in again.', signedOut: true };

function doGet(e) {
  var client = session_(e && e.parameter && e.parameter.s);
  if (!client) return json_(SIGNED_OUT);
  return json_(state_(client));
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var data = JSON.parse(e.postData.contents);
    if (data.action === 'code') return json_(sendCode_(data.email));
    if (data.action === 'verify') return json_(verify_(data.email, data.code));
    if (data.action === 'logout') { endSession_(data.s); return json_({ ok: true }); }
    if (data.action === 'signup') return json_(signup_(data));
    var client = session_(data.s);
    if (!client) return json_(SIGNED_OUT);
    if (data.action === 'submit') submit_(client, data);
    else if (data.action === 'answer') answer_(client, data);
    else if (data.action === 'feedback') feedback_(client, data);
    else return json_({ error: 'Unknown action' });
    return json_(state_(client));
  } catch (err) {
    var m = String(err && err.message || '');
    return json_({ error: m.indexOf('USER:') === 0 ? m.slice(5) : 'Could not save. Please try again in a minute.' });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- login: emailed 6-digit code, no passwords ---------- */

function sendCode_(email) {
  email = String(email || '').trim().toLowerCase();
  var ok = { ok: true }; // same answer whether or not the email is a client, so nobody can test addresses
  var client = rows_('Clients').filter(function (r) { return r.email.trim().toLowerCase() === email && r.active !== 'no'; })[0];
  if (!client) return ok;
  var cache = CacheService.getScriptCache(), rk = 'r:' + email, sent = +(cache.get(rk) || 0);
  if (sent >= 5) return ok; // at most 5 codes an hour per email
  cache.put(rk, String(sent + 1), 3600);
  var code = String(Math.floor(100000 + Math.random() * 900000));
  cache.put('c:' + email, JSON.stringify({ h: hash_(code), n: 0 }), 600);
  MailApp.sendEmail(email, 'Your Pocket Backup code: ' + code,
    'Your login code is ' + code + '\n\nIt works for 10 minutes. If you did not ask for it, ignore this email.\n\nPocket Backup',
    { name: 'Pocket Backup' });
  return ok;
}

function verify_(email, code) {
  email = String(email || '').trim().toLowerCase();
  var cache = CacheService.getScriptCache(), key = 'c:' + email, rec = JSON.parse(cache.get(key) || 'null');
  var bad = { error: 'That code is wrong or has expired. Ask for a new one.' };
  if (!rec) return bad;
  if (rec.h !== hash_(String(code || '').trim())) {
    rec.n++;
    if (rec.n >= 5) cache.remove(key); else cache.put(key, JSON.stringify(rec), 600);
    return bad;
  }
  cache.remove(key);
  var client = rows_('Clients').filter(function (r) { return r.email.trim().toLowerCase() === email && r.active !== 'no'; })[0];
  if (!client) return bad;
  if (client.plan === 'trial' && !client.trial_start) { setClient_(client.token, 'trial_start', new Date()); client.trial_start = new Date(); }
  var s = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var now = new Date();
  SpreadsheetApp.getActive().getSheetByName('Sessions').appendRow([hash_(s), client.token, now, new Date(now.getTime() + 90 * 86400000)]);
  var out = state_(client);
  out.session = s;
  return out;
}

function session_(s) {
  if (!s) return null;
  var h = hash_(s), now = Date.now();
  var r = rows_('Sessions').filter(function (x) { return x.session_hash === h && new Date(x.expires).getTime() > now; })[0];
  return r ? client_(r.token) : null;
}

function endSession_(s) {
  if (!s) return;
  var sh = SpreadsheetApp.getActive().getSheetByName('Sessions'), h = hash_(s);
  var v = sh.getDataRange().getValues();
  for (var i = v.length - 1; i >= 1; i--) if (v[i][0] === h) sh.deleteRow(i + 1);
}

function hash_(x) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(x)).map(function (b) {
    return ('0' + (b & 255).toString(16)).slice(-2);
  }).join('');
}

/* ---------- actions ---------- */

function submit_(client, d) {
  if (!SVC[d.svc]) throw new Error('bad service');
  var t = trial_(client);
  if (t) {
    if (t.services.indexOf(d.svc) < 0) throw new Error('USER:' + SVC[d.svc] + ' is not part of the free trial.');
    if (t.daysLeft <= 0) throw new Error('USER:Your free trial has ended. Reply to our email to keep going.');
    if (t.jobsLeft <= 0) throw new Error('USER:You have used all ' + TRIAL.jobs + ' free trial jobs. Reply to our email to keep going.');
  }
  var sh = SpreadsheetApp.getActive().getSheetByName('Requests');
  var id = 'R-' + (1000 + sh.getLastRow());
  var blobs = [], links = [], size = 0;
  var photos = (d.photos || []).slice(0, MAX_PHOTOS);
  if (photos.length) {
    var dir = sub_(sub_(folder_(), client.business), id + ' ' + clean_(d.cust));
    photos.forEach(function (p, i) {
      var blob = Utilities.newBlob(Utilities.base64Decode(p.data), p.type || 'image/jpeg',
        (i + 1) + ' ' + clean_(p.name || 'photo') + '.jpg');
      links.push(dir.createFile(blob).getUrl());
      size += blob.getBytes().length;
      if (size < MAX_ATTACH_BYTES) blobs.push(blob);
    });
  }
  var now = new Date();
  var row = {
    id: id, created: now, token: client.token, svc: d.svc, customer: clean_(d.cust), suburb: clean_(d.sub),
    job_type: clean_(d.type), install_date: clean_(d.date), note: clean_(d.note, 2000),
    photo_links: links.join('\n'), status: 'new', question: '', answer: '', thread_id: '', updated: now
  };
  sh.appendRow(REQ_HEAD.map(function (h) { return row[h]; }));

  var subject = '[' + id + '] ' + SVC[d.svc] + ' · ' + client.business + (row.customer ? ' · ' + row.customer : '');
  var body = [
    'PB-SUBMISSION',
    'Request: ' + id,
    'Service: ' + SVC[d.svc],
    'Client: ' + client.business + ' (' + client.contact_name + ', ' + client.email + ')',
    'Customer: ' + row.customer,
    'Suburb: ' + row.suburb,
    'Job: ' + row.job_type,
    'Install date: ' + row.install_date,
    'Notes: ' + row.note,
    'Photos: ' + (links.length ? '\n' + links.join('\n') : 'none'),
    '',
    'Status lives in the PB label on this thread.'
  ].join('\n');
  GmailApp.sendEmail(me_(), subject, body, { attachments: blobs, name: 'Pocket Backup app' });
  var thread = findThread_(id, 5);
  if (thread) {
    setLabel_(thread, 'new');
    update_(id, { thread_id: thread.getId() });
  }
  log_(client.token, 'Got your request: ' + SVC[d.svc].toLowerCase() + (row.customer ? ' for <b>' + esc_(row.customer) + '</b>' : ''));
}

function answer_(client, d) {
  var r = rows_('Requests').filter(function (x) { return x.id === d.id && x.token === client.token; })[0];
  if (!r) throw new Error('not found');
  var text = clean_(d.text, 2000);
  if (!text) throw new Error('empty');
  update_(r.id, { answer: text, status: 'new', updated: new Date() });
  var thread = r.thread_id ? GmailApp.getThreadById(r.thread_id) : findThread_(r.id, 1);
  if (thread) {
    // Reply to the first message (sent from this account to itself) so it never goes to anyone else.
    thread.getMessages()[0].reply('PB-ANSWER\nFrom ' + client.business + ':\n\n' + text);
    setLabel_(thread, 'new');
  }
  log_(client.token, 'Got your answer for <b>' + esc_(r.customer || SVC[r.svc]) + '</b>. Working on it');
}

/* ---------- free trial ---------- */

function trial_(client) {
  if (client.plan !== 'trial') return null;
  var start = client.trial_start ? new Date(client.trial_start).getTime() : Date.now();
  var used = rows_('Requests').filter(function (r) { return r.token === client.token; }).length;
  return {
    days: TRIAL.days, jobs: TRIAL.jobs, services: TRIAL.services,
    daysLeft: Math.max(0, Math.ceil((start + TRIAL.days * 86400000 - Date.now()) / 86400000)),
    jobsLeft: Math.max(0, TRIAL.jobs - used)
  };
}

function signup_(d) {
  var email = clean_(d.email).toLowerCase(), name = clean_(d.name), biz = clean_(d.business), phone = clean_(d.phone, 30);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name || !biz) return { error: 'Please fill in your name, business and email.' };
  if (!d.privacy) return { error: 'Please tick that you have read the privacy note.' };
  var all = rows_('Clients');
  if (all.some(function (r) { return r.email.trim().toLowerCase() === email; })) return { ok: true, status: 'exists' };
  var running = all.filter(function (r) { return r.plan === 'trial' && r.active === 'yes' && (!r.trial_start || Date.now() - new Date(r.trial_start).getTime() < TRIAL.days * 86400000); }).length;
  var status = running >= TRIAL.maxActive ? 'waitlist' : (TRIAL.autoApprove ? 'yes' : 'pending');
  SpreadsheetApp.getActive().getSheetByName('Clients').appendRow([newToken_(), biz, name, email, status, 'trial', '', phone, new Date()]);
  MailApp.sendEmail(me_(), 'Free trial sign-up: ' + biz + ' (' + status + ')',
    name + '\n' + biz + '\n' + email + '\n' + phone + '\n\nStatus: ' + status +
    (status === 'pending' ? '\nTo let them in, set active to "yes" in the Clients sheet, then email them.' : ''), { name: 'Pocket Backup app' });
  return { ok: true, status: status === 'yes' ? 'active' : status };
}

function feedback_(client, d) {
  SpreadsheetApp.getActive().getSheetByName('Feedback').appendRow([new Date(), client.business, client.email,
    clean_(d.helped, 40), clean_(d.notWorking, 2000), clean_(d.pay, 60), clean_(d.note, 2000)]);
  log_(client.token, 'Got your feedback. Thank you');
}

function setClient_(token, field, value) {
  var sh = SpreadsheetApp.getActive().getSheetByName('Clients');
  var v = sh.getDataRange().getValues(), col = v[0].indexOf(field);
  for (var i = 1; i < v.length; i++) if (v[i][0] === token && col >= 0) { sh.getRange(i + 1, col + 1).setValue(value); return; }
}

/* ---------- Gmail label -> sheet, every 5 minutes ---------- */

function syncFromGmail() {
  var LOGTEXT = {
    needinfo: function (r) { return 'Asked you a question about ' + who_(r); },
    ready: function (r) { return 'Checked everything for ' + who_(r) + '. Preparing the paperwork'; },
    lodged: function (r) { return 'Lodged ' + SVC[r.svc].toLowerCase() + ' for ' + who_(r); },
    done: function (r) { return 'Finished ' + SVC[r.svc].toLowerCase() + ' for ' + who_(r); }
  };
  rows_('Requests').forEach(function (r) {
    if (r.status === 'done' && r.thread_id) return;
    var thread = r.thread_id ? GmailApp.getThreadById(r.thread_id) : findThread_(r.id, 1);
    if (!thread) return;
    var patch = {};
    if (!r.thread_id) { patch.thread_id = thread.getId(); setLabel_(thread, r.status || 'new'); }
    var st = labelStatus_(thread) || r.status;
    if (st === 'needinfo') {
      var q = latestQuestion_(thread);
      if (q && q !== r.question) patch.question = q;
    }
    if (st !== r.status) {
      patch.status = st;
      if (LOGTEXT[st]) log_(r.token, LOGTEXT[st](r));
    }
    if (Object.keys(patch).length) { patch.updated = new Date(); update_(r.id, patch); }
  });
}

/* ---------- state for the app ---------- */

function state_(client) {
  var now = Date.now(), DAY = 86400000;
  var RS = { 'new': 'new', needinfo: 'wait', ready: 'prog', lodged: 'prog', done: 'done' };
  var mine = rows_('Requests').filter(function (r) { return r.token === client.token; });
  var reqs = mine.map(function (r) {
    return {
      id: r.id, svc: r.svc, cust: r.customer, sub: r.suburb, status: RS[r.status] || 'new',
      t: Math.round((new Date(r.created).getTime() - now) / DAY), note: [r.job_type, r.note].filter(String).join('. '),
      q: r.status === 'needinfo' ? (r.question || 'We need a bit more information. Check your email.') : '',
      ans: r.answer, photos: r.photo_links ? r.photo_links.split('\n').map(function (_, i) { return 'Photo ' + (i + 1); }) : undefined
    };
  });
  var jobs = mine.filter(function (r) { return r.svc === 'grid' || r.svc === 'stc'; }).map(function (r) {
    var i = Math.max(0, STATUS.indexOf(r.status));
    var grid = r.svc === 'grid';
    // Step numbers follow the 11 steps in the app: 1 = grid lodged, 2 = approval, 7 = STC lodged, 8 = STC paid.
    var step = grid ? (i < 3 ? 1 : i === 3 ? 2 : 3) : (i < 3 ? 7 : i === 3 ? 8 : 9);
    return { id: r.id.replace('R-', ''), name: r.customer || 'Customer', sub: r.suburb, type: r.job_type || SVC[r.svc],
      value: 0, stage: grid ? (i === 4 ? 2 : 1) : 4, step: step };
  });
  var log = rows_('Log').filter(function (l) { return l.token === client.token; }).slice(-20).reverse().map(function (l) {
    return { t: Math.round((new Date(l.time).getTime() - now) / DAY), x: l.text };
  });
  return { ok: true, client: { business: client.business, contact: client.contact_name }, trial: trial_(client), jobs: jobs, reqs: reqs, log: log };
}

/* ---------- helpers ---------- */

function me_() { return Session.getEffectiveUser().getEmail(); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function newToken_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 24); }
function esc_(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function clean_(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max || 200); }
function who_(r) { return r.customer ? '<b>' + esc_(r.customer) + '</b>' : SVC[r.svc].toLowerCase(); }

function sheet_(ss, name, head) {
  var s = ss.getSheetByName(name) || ss.insertSheet(name);
  if (s.getLastRow() === 0) { s.appendRow(head); s.setFrozenRows(1); }
  return s;
}

function rows_(name) {
  var v = SpreadsheetApp.getActive().getSheetByName(name).getDataRange().getValues();
  var head = v.shift();
  return v.map(function (row) {
    var o = {};
    head.forEach(function (h, i) { o[h] = row[i] instanceof Date ? row[i] : String(row[i]); });
    return o;
  });
}

function update_(id, patch) {
  var sh = SpreadsheetApp.getActive().getSheetByName('Requests');
  var ids = sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (ids[i][0] === id) {
      Object.keys(patch).forEach(function (k) { sh.getRange(i + 2, REQ_HEAD.indexOf(k) + 1).setValue(patch[k]); });
      return;
    }
  }
}

function client_(token) {
  if (!token) return null;
  return rows_('Clients').filter(function (r) { return r.token === String(token) && r.active !== 'no'; })[0] || null;
}

function log_(token, text) {
  SpreadsheetApp.getActive().getSheetByName('Log').appendRow([new Date(), token, text]);
}

function folder_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('FOLDER');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = DriveApp.createFolder('Pocket Backup jobs');
  p.setProperty('FOLDER', f.getId());
  return f;
}

function sub_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function findThread_(id, tries) {
  for (var i = 0; i < tries; i++) {
    var t = GmailApp.search('subject:"[' + id + ']" in:anywhere', 0, 1);
    if (t.length) return t[0];
    if (i < tries - 1) Utilities.sleep(2000);
  }
  return null;
}

function setLabel_(thread, status) {
  Object.keys(LABELS).forEach(function (k) {
    var l = GmailApp.getUserLabelByName(LABELS[k]);
    if (!l) return;
    if (k === status) thread.addLabel(l); else thread.removeLabel(l);
  });
}

function labelStatus_(thread) {
  var names = thread.getLabels().map(function (l) { return l.getName(); });
  var best = null;
  STATUS.forEach(function (s) { if (names.indexOf(LABELS[s]) >= 0) best = s; });
  return best;
}

/** Latest email Eva actually sent in the thread (not drafts, not app notifications), quoted text removed. */
function latestQuestion_(thread) {
  var mine = me_().toLowerCase();
  var msgs = thread.getMessages().filter(function (m) {
    var body = m.getPlainBody();
    return !m.isDraft() && m.getFrom().toLowerCase().indexOf(mine) >= 0 && !/^\s*PB-(SUBMISSION|ANSWER)/.test(body);
  });
  if (!msgs.length) return '';
  var text = msgs[msgs.length - 1].getPlainBody().split(/\r?\n(On .+wrote:|>)/)[0];
  return text.replace(/\s+\n/g, '\n').trim().slice(0, 600);
}
