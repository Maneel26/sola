// Sola Gmail reader: a Google Apps Script that runs free in your own Google account.
// Every 5 minutes it finds Mercor payout emails in your Gmail (read-only access) and
// sends each new one to the Supabase inbound-email function, which stores it and
// creates the payout. Only emails matching SEARCH ever leave your Gmail.
//
// Setup: the Sola app (Connect Gmail) copies this script with SOLA below filled in.
//   1. Paste it and appsscript.json into a new project at script.google.com.
//   2. Run setup() once and allow access when Google asks.
// Script properties SOLA_URL and SOLA_SECRET, if set, win over SOLA (the first
// script was set up that way; see server/SETUP-email.md).

var SOLA = { url: "", key: "" }; // filled in by the Sola app when you copy the script

var SEARCH = 'from:mercor.com subject:"Payout Notification"'; // every Mercor payout email so far has this subject
var RECENT = " newer_than:30d"; // after the first run, only look back 30 days
var DONE_PREFIX = "done_"; // one script property per message already sent

/** Run once: checks settings, sends past payouts, then runs every 5 minutes. */
function setup() {
  config_(); // throws early if the script properties are missing
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === "checkMail"; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("checkMail").timeBased().everyMinutes(5).create();
  return checkMail();
}

function config_() {
  var props = PropertiesService.getScriptProperties();
  // trim(): a pasted value can carry a stray newline or space.
  var url = (props.getProperty("SOLA_URL") || SOLA.url || "").trim();
  var secret = (props.getProperty("SOLA_SECRET") || SOLA.key || "").trim();
  if (!url || !secret) throw new Error("Copy the script again from the Sola app (Connect Gmail): it fills in your key");
  return { url: url, secret: secret, props: props };
}

/** Bytes or web-safe base64 (the Gmail service has returned both) → UTF-8 string. */
function decode_(data) {
  var bytes = typeof data === "string" ? Utilities.base64DecodeWebSafe(data) : data;
  return Utilities.newBlob(bytes).getDataAsString("UTF-8");
}

/** First text/plain and text/html bodies in a message, skipping attachments. */
function bodies_(part, out) {
  out = out || { text: "", html: "" };
  if (!part.filename && part.body && part.body.data) {
    if (part.mimeType === "text/plain" && !out.text) out.text = decode_(part.body.data);
    if (part.mimeType === "text/html" && !out.html) out.html = decode_(part.body.data);
  }
  (part.parts || []).forEach(function (p) { bodies_(p, out); });
  return out;
}

/** Sends every Mercor payout email not sent yet. Returns counts for the log. */
function checkMail() {
  var cfg = config_();
  var props = cfg.props;
  var firstRun = props.getProperty("backfilled") !== "yes";
  var query = SEARCH + (firstRun ? "" : RECENT);
  var me = Gmail.Users.getProfile("me").emailAddress;

  var ids = [];
  var pageToken;
  do {
    var page = Gmail.Users.Messages.list("me", { q: query, maxResults: 100, pageToken: pageToken });
    (page.messages || []).forEach(function (m) { ids.push(m.id); });
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < 500);

  var counts = { sent: 0, skipped: 0, retryLater: 0 };
  ids.forEach(function (id) {
    if (props.getProperty(DONE_PREFIX + id)) { counts.skipped++; return; }

    var msg = Gmail.Users.Messages.get("me", id, { format: "full" });
    var headers = {};
    (msg.payload.headers || []).forEach(function (h) { headers[h.name.toLowerCase()] = h.value; });
    var body = bodies_(msg.payload);

    var res = UrlFetchApp.fetch(cfg.url, {
      method: "post",
      contentType: "application/json",
      headers: { "x-sola-secret": cfg.secret },
      muteHttpExceptions: true,
      payload: JSON.stringify({
        to: me,
        from: headers["from"] || "",
        subject: headers["subject"] || "",
        date: headers["date"] || new Date(Number(msg.internalDate)).toUTCString(),
        messageId: headers["message-id"] || id,
        text: body.text,
        html: body.html,
      }),
    });
    var code = res.getResponseCode();
    // 2xx: stored. 400: this email can never be stored, so don't retry it forever.
    // Anything else (401 wrong secret, 404 no user row yet, 5xx): try again next run.
    if ((code >= 200 && code < 300) || code === 400) {
      props.setProperty(DONE_PREFIX + id, String(code));
      counts.sent++;
    } else {
      counts.retryLater++;
    }
    console.log(code, headers["subject"], res.getContentText().slice(0, 200));
  });

  if (firstRun && counts.retryLater === 0) props.setProperty("backfilled", "yes");
  console.log(JSON.stringify(counts));
  return counts;
}
