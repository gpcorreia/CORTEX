# Product Research agent integration

The candidate ingestion endpoint is public. It does not require an admin session, API key, Authorization header or browser Origin. Payload validation and idempotency still apply. Listing candidates and sending them to the coach require an admin session.

The agent reads existing competitor URLs with:

```text
GET /api/product-research/competitors-urls
```

It submits at most five candidates with:

```text
POST /api/product-research/candidates
Content-Type: application/json
```

The endpoint accepts `runId`, `researchedAt` and `products`. `reach` is either `null` or an object containing a non-negative integer `value`, `sourceUrl`, `observedAt`, optional period dates, `scope` (`ad` or `advertiser`) and optional `adId`. Missing reach is never represented as zero.

Each product should include `adStartedOn`: the verified date when the specific ad started publication, as `YYYY-MM-DD` (example: `"adStartedOn": "2026-01-07"`). Send `null` or omit it when unavailable. The date must be real and no later than the research date. Put its source in `evidence` as well; mentioning it only in free text does not populate Live Since. The server stores it in `ad_started_on` at midnight UTC; the coach export formats it as `DD/MM/YYYY`. Never substitute `researchedAt`, `reach.observedAt` or a reach period boundary for the ad's start date. Unknown dates remain empty. This also supplies the start date/runtime in the Product Research card. No AI extraction or inference from evidence text occurs.

Example with fictitious data:

```bash
curl -X POST "$APP_URL/api/product-research/candidates" \
  -H "Content-Type: application/json" \
  -d '{"runId":"research-2026-12-13","researchedAt":"2026-12-13T08:00:00Z","products":[]}'
```

Run `scripts/product_research_candidates_migration.sql` in Supabase before enabling the endpoint. The migration keeps one table only: `product_research`. It adds the agent fields and removes the abandoned two-table/RPC draft. Reusing a `runId` with the same payload returns the existing rows; changing its content returns `409`. A repeated competitor URL is skipped by its normalized URL.

The authenticated application list is:

```text
GET /api/product-research/candidates?sort=recent|reach_asc|reach_desc
```

The Product Research page displays daily candidates, reach, links and details. `Send to Coach` posts `{candidateIds: [...]}` to the admin-only `/api/product-research/send-to-coach` endpoint. The server loads those records from the database, maps only the seven product columns and uses the first row with empty product fields. Coach checkboxes and comments do not occupy a product row. It does not mark a candidate as coach-approved.

## Coach spreadsheet

Preferred transport: configure `GOOGLE_SHEETS_SCRIPT_URL` with the deployed Apps Script `/exec` URL and `GOOGLE_SHEETS_SCRIPT_TOKEN` with the same value as the script's `SECRET_TOKEN` property. The server sends `{token, products}`; each product contains only the eight sheet column names below. Apps Script handles row selection, duplicate detection and its own script lock. HTTP 200 alone is not success: the server requires `ok: true` and valid sent/skipped counts. No automatic POST retries are performed. The deployment must execute as its owner and accept requests from Anyone. `SPREADSHEET_ID` and `SHEET_NAME` are configured in the script properties. No Google private key is needed for this transport.

Direct Sheets API remains available only when no Apps Script URL is configured:

Configuration and authenticated Google requests: `backend/configs/spreadsheets.ts`. Uses the existing spreadsheet ID by default; `GOOGLE_SHEETS_SPREADSHEET_ID` and `GOOGLE_SHEETS_TAB_NAME` override the destination. An empty tab name selects the first tab, matching the old CSV export. Enable Google Sheets API, set `GOOGLE_SHEETS_CLIENT_EMAIL` and `GOOGLE_SHEETS_PRIVATE_KEY` on the server, and share the sheet with this service account as Editor. Existing Gmail credentials do not authorize this writer.

| Sheet column | Source |
| --- | --- |
| Product name | name |
| Competitor store link | competitor_url |
| Competitor ad link | meta_ads_library_url |
| Live Since | verified ad_started_on, otherwise blank |
| Reach \| AdSpend | reach_value; null stays blank, zero stays zero |
| Country | market |
| Competitor Ad Page | verified advertiser page URL when available; otherwise blank |

The current candidate payload has no advertiser page field, so that last column stays blank. This is different from the individual ad link. Comments, approval, TESTED and other coach columns are never sent or written. Formulas in product columns count as occupied even when they render empty. The Apps Script source is `scripts/google-apps-script-coach.gs`; after replacing Code.gs, deploy a new version of the existing deployment to preserve the URL. The script ignores Comments even if an older server sends that field, and writes individual product cells only.

The writer serializes requests within one server process and checks competitor URLs already on the sheet before writing. There are no automatic write retries. An uncertain timeout can be retried manually: URLs already written will be skipped. This is not a distributed lock: simultaneous human edits or multiple server replicas can race between the read and write. Google Sheets does not provide a conditional cell write for this flow.
