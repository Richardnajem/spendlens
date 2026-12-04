# Private endpoint (optional)

SpendLens works with no backend: it reads the sheet's public CSV, keeps captures and
categories in the device's storage, and reads bank statements that are already
verified in the app itself.

This Apps Script adds three things on top:

- **Read without sharing.** The sheet can stay unshared; the app reads through the
  script with a token instead of the public CSV link.
- **Append captures.** A bank alert you capture can be written into the ledger tab.
- **Follow your categories.** Categories, merchant merges, rules and budgets are
  stored next to the sheet, so the desktop app and the phone agree.

Nothing here is required for the analysis to work. Without it the app simply uses
the public CSV and stores your setup on the device.

## Deploy

1. Open the spreadsheet → **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with the `Code.gs` in this folder.
3. Change `TOKEN` to a long random string. Set `LEDGER_SHEET` if the transactions
   tab is not called `Ledger`.
4. **Deploy → New deployment → Web app**:
   - *Execute as*: **Me**
   - *Who has access*: **Anyone** — the token is what protects it; "Anyone" is what
     lets the app reach it without a Google session.
5. Copy the **Web app URL** (it ends in `/exec`).
6. In SpendLens → **Settings → Private endpoint**, paste the URL and the same token,
   then **Save endpoint**. The next sync reads through it — the status chip says
   `Live` when it worked, and any refusal is written to the in-app log.

### After editing the script

Use **Deploy → Manage deployments → Edit → Version: New version**. Saving the file
alone does not change what the `/exec` URL serves, and the app will keep getting the
old behaviour until a new version is deployed.

## What it answers

| Call | Purpose |
| --- | --- |
| `GET ?action=ledger&format=csv&token=…` | The ledger tab as CSV (what the app reads) |
| `GET ?action=ping&token=…` | Confirms the URL and token |
| `POST {action:"append", rows:[…]}` | Writes captured rows under the header |
| `POST {action:"profilePut", profile:{…}}` | Stores categories, merges, rules, budgets |
| `POST {action:"profileGet"}` | Returns the stored profile |

POSTs are sent as `text/plain` on purpose: that avoids the browser's CORS preflight,
which Apps Script cannot answer. The script parses the JSON body itself.

## Writes touch your sheet

`append` inserts rows directly under the header of the ledger tab. The profile is
kept in a hidden `_spendlens_profile` sheet. Neither is done unless you press the
button — SpendLens never writes to the sheet on its own.
