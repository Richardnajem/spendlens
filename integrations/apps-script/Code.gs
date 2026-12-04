/**
 * SpendLens private endpoint.
 *
 * One bound script gives the app three things the public CSV cannot:
 *   • a read that works while the sheet stays unshared (a token gates it),
 *   • appending captured rows to the ledger tab,
 *   • your categories, merges and rules stored next to the data so every
 *     device reads the same profile.
 *
 * Setup is in README.md next to this file. Change TOKEN before deploying.
 */

const TOKEN = 'CHANGE-ME-TO-A-LONG-RANDOM-STRING';

/** The tab that holds Date / Source / Amount (and an optional Note). */
const LEDGER_SHEET = 'Ledger';
/** Where the profile lives; created and hidden on first push. */
const PROFILE_SHEET = '_spendlens_profile';
/** The grocery price log: Date | Item | Store | Price | Category, no header row. */
const PRICING_SHEET = 'Grocery_Items';

function doGet(e) {
  const params = (e && e.parameter) || {};
  if (params.token !== TOKEN) return json({ ok: false, error: 'Bad token.' });

  try {
    const action = params.action || 'ledger';
    if (action === 'ledger') {
      const sheet = SpreadsheetApp.getActive().getSheetByName(LEDGER_SHEET);
      if (!sheet) return json({ ok: false, error: 'No tab named "' + LEDGER_SHEET + '".' });

      const values = sheet.getDataRange().getDisplayValues();
      if (params.format === 'json') {
        return json({ ok: true, rows: values.slice(1) });
      }
      return ContentService.createTextOutput(toCsv(values)).setMimeType(ContentService.MimeType.CSV);
    }

    if (action === 'ping') return json({ ok: true, sheet: LEDGER_SHEET });
    return json({ ok: false, error: 'Unknown action "' + action + '".' });
  } catch (error) {
    return json({ ok: false, error: String(error) });
  }
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (error) {
    return json({ ok: false, error: 'The body was not JSON.' });
  }
  if (body.token !== TOKEN) return json({ ok: false, error: 'Bad token.' });

  try {
    if (body.action === 'append') return appendRows(body.rows || []);
    if (body.action === 'pricingAppend') return appendPrices(body.rows || []);
    if (body.action === 'profilePut') return putProfile(body.profile || {});
    if (body.action === 'profileGet') return getProfile();
    return json({ ok: false, error: 'Unknown action "' + body.action + '".' });
  } catch (error) {
    return json({ ok: false, error: String(error) });
  }
}

/** Rows arrive as { date: "YYYY-MM-DD HH:MM", source, amount, note }. */
function appendRows(rows) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(LEDGER_SHEET);
  if (!sheet) return json({ ok: false, error: 'No tab named "' + LEDGER_SHEET + '".' });
  if (!rows.length) return json({ ok: true, appended: 0 });

  const values = rows.map(function (row) {
    return [row.date || '', row.source || '', row.amount === 0 ? 0 : Number(row.amount), row.note || ''];
  });

  // Newest first, like the rest of the tab: insert right under the header.
  sheet.insertRowsAfter(1, values.length);
  sheet.getRange(2, 1, values.length, 4).setValues(values);
  return json({ ok: true, appended: values.length });
}

/**
 * Receipt lines the user confirmed in the app. Each becomes one row at the
 * bottom of the price log, in the tab's own five columns.
 */
function appendPrices(rows) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(PRICING_SHEET);
  if (!sheet) return json({ ok: false, error: 'No tab named "' + PRICING_SHEET + '".' });
  if (!rows.length) return json({ ok: true, appended: 0 });

  const values = rows.map(function (row) {
    const price = Number(row.price);
    return [row.date || '', row.item || '', row.store || '', isFinite(price) ? price : '', row.category || ''];
  });

  sheet.getRange(sheet.getLastRow() + 1, 1, values.length, 5).setValues(values);
  return json({ ok: true, appended: values.length });
}

function putProfile(profile) {
  const sheet = profileSheet();
  sheet.getRange(1, 1, 2, 1).setValues([['json'], [JSON.stringify(profile)]]);
  return json({ ok: true });
}

function getProfile() {
  const sheet = profileSheet();
  const raw = sheet.getRange(2, 1).getValue();
  if (!raw) return json({ ok: true, profile: {} });
  return json({ ok: true, profile: JSON.parse(String(raw)) });
}

function profileSheet() {
  const book = SpreadsheetApp.getActive();
  let sheet = book.getSheetByName(PROFILE_SHEET);
  if (!sheet) {
    sheet = book.insertSheet(PROFILE_SHEET);
    sheet.hideSheet();
  }
  return sheet;
}

function toCsv(values) {
  return values
    .map(function (row) {
      return row
        .map(function (cell) {
          const text = String(cell == null ? '' : cell);
          return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
        })
        .join(',');
    })
    .join('\r\n');
}

function json(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}
