# External API Audit: AlAdhan, UmmahAPI, Quran Foundation, Qaf & PayGood

> **Ticket:** [Aidonis/Caravanserai#3](https://github.com/Aidonis/Caravanserai/issues/3) (child of [Map #1](https://github.com/Aidonis/Caravanserai/issues/1))  
> **Audit date:** 2026-12-08  
> **Method:** Primary-source documentation review + live unauthenticated `curl.exe` HTTP/CORS probes (no accounts created, no credentials used).

---

## Summary Comparison

| API | Base URL(s) | Browser-Direct or Proxy? | Auth | Rate Limit | CORS (`Origin: https://example.com`) | Verification Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **AlAdhan** | `https://api.aladhan.com/v1` | **Browser-direct** (with client/edge caching) | None | **12 req/sec per IP** (live header verified) | `Access-Control-Allow-Origin: *` | **Live-verified** (headers, CORS, JSON payloads) |
| **LaunchGood UmmahAPI** | `https://ummahapi.com/api/campaign` | **Browser-direct** | None (`app` query param for attribution) | **5,000 req / 15 min** (`5000;w=900`, live header verified) | `access-control-allow-origin: *` (JSON & images) | **Live-verified** (headers, CORS, JSON payloads) |
| **Quran Foundation (Content API v4)** | `https://apis.quran.foundation/content/api/v4` | **Backend proxy required** (hides `client_secret`) | OAuth2 Client Credentials (`x-client-id` + `x-auth-token`, 1h TTL) | Unspecified soft limit (`429` + `Retry-After`) | `Access-Control-Allow-Origin: *` on API; **no CORS** on `/oauth2/token` | **Partially live-verified** (gateway CORS/400, OIDC discovery, v4 schema via deprecated `api.quran.com`; authenticated call not run) |
| **Quran Foundation (Quran ID / User APIs)** | `https://oauth2.quran.foundation` / `https://apis.quran.foundation` | **Backend token exchange recommended** (Authorization Code + PKCE) | OAuth2/OIDC (manual Production approval required for User APIs) | Unspecified soft limit (`429` + `Retry-After`) | **No CORS** on `/oauth2/token` or OIDC discovery | **Partially live-verified** (OIDC discovery + preflight verified; authenticated flow not run) |
| **Qaf** | `https://api.qaf.ai/v1` | **Backend proxy required** (hides `qaf_sk_...` key) | Bearer API key (`Authorization: Bearer qaf_sk_...`) | **60 req/min per account** + weekly search quota (doc-sourced) | `access-control-allow-origin: *` | **Partially live-verified** (CORS preflight + `401` verified; authenticated search payload doc-sourced) |
| **PayGood** | `https://api.paygood.co` / `https://api-sandbox.paygood.co` | **Backend proxy required** (plus frontend Collect SDK for card/ACH tokenization) | Bearer API key (`Authorization: Bearer ...`) + `Idempotency-Key` on writes | **100 req / 15 min** documented for MCP; general REST limit **unverified** | **No CORS headers** (`OPTIONS /payments` → `404`) | **Partially live-verified** (`401`/`404` & absent CORS verified; request/response shapes doc-sourced) |

---

## 1. AlAdhan Prayer Times API

- **Primary sources:** [AlAdhan API Docs](https://aladhan.com/prayer-times-api), [Islamic Network API Docs](https://islamic.network/api)
- **Role in Caravanserai:** Supply local Fajr (Suhoor) and Maghrib (Iftar) times for a user's **Station** region or coarse location so twilight lighting and Suhoor/Iftar windows align with local time without requiring GPS permission.

### Key Endpoints & Request Shapes

| Endpoint | Purpose | Required Parameters |
| :--- | :--- | :--- |
| `GET https://api.aladhan.com/v1/timings/{DD-MM-YYYY}` | Prayer times by coordinates | `latitude`, `longitude`; optional `method` (e.g. `2` = ISNA, `3` = MWL), `school` (`0` = Shafi, `1` = Hanafi), `timezonestring`, `tune` |
| `GET https://api.aladhan.com/v1/timingsByCity/{DD-MM-YYYY}` | Prayer times by city & country | `city`, `country`; optional `state`, `method`, `school` |
| `GET https://api.aladhan.com/v1/timingsByAddress/{DD-MM-YYYY}` | Prayer times by free-form address | `address`; optional `method`, `school` |

> **Verified gotchas:**
> 1. **Pass the date explicitly (`DD-MM-YYYY`).** Calling `/v1/timings?latitude=...` without a date returns `302 Found` redirecting to `/v1/timings/07-12-2026?...`.
> 2. **IANA timezone alone is NOT accepted.** Live probe `GET /v1/timings/08-12-2026?timezonestring=America/Toronto` returned `400 BAD_REQUEST`: `"Please specify a latitude and longitude."` To avoid browser geolocation prompts, map `Intl.DateTimeFormat().resolvedOptions().timeZone` (or the user's chosen **Station** region) to representative coordinates or city/country on the client.
> 3. **`timingsByCity` / `timingsByAddress` `meta.latitude`/`longitude` quirk:** Cached city/address responses returned placeholder coordinates (`8.8888888`, `7.7777777`) in `data.meta` even though `data.timings` and `data.meta.timezone` (`America/Toronto`) were accurate. Do not rely on `meta.latitude`/`longitude` from city/address endpoints.

### Live-Verified Headers, Auth, Rate Limit & CORS
- **Auth:** None (free, public).
- **Rate limit (live headers):** `X-RateLimit-Limit-Second: 12`, `RateLimit-Limit: 12`, `RateLimit-Reset: 1` (12 req/sec per source IP via Kong).
- **Caching (live headers):** `Cache-Control: public,max-age=3600`, `Etag` supported.
- **CORS (live headers):** `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, POST, PUT, DELETE, PATCH, OPTIONS`, `Access-Control-Expose-Headers: *`.
- **Browser-direct verdict:** **Yes.** Calling directly from the browser distributes the 12 req/sec per-IP limit across users' own IPs; cache the daily result in `localStorage` keyed by `(date, region/coords, method)`.

### Live-Verified Sample Response (`GET /v1/timings/08-12-2026?latitude=43.6532&longitude=-79.3832&method=2`)

```json
{
  "code": 200,
  "status": "OK",
  "data": {
    "timings": {
      "Fajr": "06:12",
      "Sunrise": "07:38",
      "Dhuhr": "12:10",
      "Asr": "14:23",
      "Sunset": "16:41",
      "Maghrib": "16:41",
      "Isha": "18:07",
      "Imsak": "06:02",
      "Midnight": "00:09",
      "Firstthird": "21:40",
      "Lastthird": "02:39"
    },
    "date": {
      "readable": "08 Dec 2026",
      "timestamp": "1796731200",
      "hijri": {
        "date": "28-06-1448",
        "format": "DD-MM-YYYY",
        "day": "28",
        "weekday": { "en": "Al Thalaata", "ar": "الثلاثاء" },
        "month": { "number": 6, "en": "Jumādá al-ākhirah", "ar": "جُمادى الآخرة", "days": 29 },
        "year": "1448",
        "designation": { "abbreviated": "AH", "expanded": "Anno Hegirae" },
        "holidays": [],
        "adjustedHolidays": [],
        "method": "HJCoSA"
      },
      "gregorian": {
        "date": "08-12-2026",
        "format": "DD-MM-YYYY",
        "day": "08",
        "weekday": { "en": "Tuesday" },
        "month": { "number": 12, "en": "December" },
        "year": "2026",
        "designation": { "abbreviated": "AD", "expanded": "Anno Domini" },
        "lunarSighting": false
      }
    },
    "meta": {
      "latitude": 43.6532,
      "longitude": -79.3832,
      "timezone": "America/Toronto",
      "method": {
        "id": 2,
        "name": "Islamic Society of North America (ISNA)",
        "params": { "Fajr": 15, "Isha": 15 },
        "location": { "latitude": 39.70421229999999, "longitude": -86.39943869999999 }
      },
      "latitudeAdjustmentMethod": "ANGLE_BASED",
      "midnightMode": "STANDARD",
      "school": "STANDARD",
      "offset": { "Imsak": 0, "Fajr": 0, "Sunrise": 0, "Dhuhr": 0, "Asr": 0, "Maghrib": 0, "Sunset": 0, "Isha": 0, "Midnight": 0 }
    }
  }
}
```

---

## 2. LaunchGood UmmahAPI

- **Primary source:** [UmmahAPI (`https://ummahapi.com`)](https://ummahapi.com)
- **Role in Caravanserai:** Surface live LaunchGood Ramadan giving campaigns in a **Station** or **Campsite** charity board / lantern card with zero checkout friction (links out to LaunchGood with attribution).

### Key Endpoints & Request Shapes

| Endpoint | Purpose | Query Parameters |
| :--- | :--- | :--- |
| `GET https://ummahapi.com/api/campaign` | Fetch active LaunchGood campaign(s) | `app` (string, recommended for attribution), `track=0` (optional: returns full active list without logging an impression) |
| `GET https://ummahapi.com/api/campaign/impression` | Log a campaign view (deduplicated/bot-filtered) | `id`, `app` (also pre-built in `impression_url`) |
| `GET https://ummahapi.com/api/campaign/click` | Log a click & redirect to LaunchGood | `id`, `app` (also pre-built in `click_url`) |

> **Verified behavior:** Calling `GET https://ummahapi.com/api/campaign` without `track=0` returned **1** weighted campaign (`"total": 1`); calling with `?app=caravanserai-audit&track=0` returned all **4** active campaigns (`"total": 4`) and automatically appended `&app=caravanserai-audit` to each `click_url` and `impression_url`. Also available as a drop-in widget: `<script src="https://ummahapi.com/campaign-widget.js" data-app="your-app-name"></script>`.

### Live-Verified Headers, Auth, Rate Limit & CORS
- **Auth:** None (no API key or signup).
- **Rate limit (live headers):** `ratelimit-limit: 5000`, `ratelimit-policy: 5000;w=900` (5,000 requests per 15-minute window).
- **Caching (live headers):** `Cache-Control: no-store` on JSON; images are CDN-cached (`x-vercel-cache: HIT`).
- **CORS (live headers):** `access-control-allow-origin: *` on both the JSON API and the hosted campaign images (`https://ummahapi.com/ads/*.jpg`). Note: the JSON response sets `cross-origin-resource-policy: same-origin`, which does **not** block `fetch()` (governed by CORS `access-control-allow-origin: *`), and the image responses omit that header so cross-origin `<img>` rendering works cleanly.
- **Browser-direct verdict:** **Yes.** Ideal for direct browser calls (and keeps impression/click attribution tied to real user browsers).

### Live-Verified Sample Response (`GET https://ummahapi.com/api/campaign?app=caravanserai-audit&track=0`, truncated to 1 of 4 campaigns)

```json
{
  "success": true,
  "service": "campaign",
  "data": {
    "campaigns": [
      {
        "id": "lg-gaza-winter-w6",
        "title": "Help Keep Gaza's Families Warm This Winter",
        "description": "Families in Gaza are facing bitter cold. Your kindness can help bring warmth, comfort and hope.",
        "image": "https://ummahapi.com/ads/lg-gaza-winter-w6-main-landscape.jpg",
        "images": {
          "landscape": "https://ummahapi.com/ads/lg-gaza-winter-w6-main-landscape.jpg",
          "square": "https://ummahapi.com/ads/lg-gaza-winter-w6-main-square.jpg"
        },
        "variants": [
          {
            "id": "main",
            "images": {
              "landscape": "https://ummahapi.com/ads/lg-gaza-winter-w6-main-landscape.jpg",
              "square": "https://ummahapi.com/ads/lg-gaza-winter-w6-main-square.jpg"
            }
          }
        ],
        "weight": 3,
        "qr": "https://ummahapi.com/ads/lg-gaza-winter-w6-qr.svg",
        "cta": "Give Warmth Today",
        "text_in_image": true,
        "category": "emergency",
        "url": "https://www.launchgood.com/v4/campaign/warmth_for_gaza_help_families_survive_this_winter?src=uapi6&utm_source=ummahapi&utm_medium=campaign_card&utm_campaign=lg-gaza-winter-w6&utm_content=api",
        "click_url": "https://ummahapi.com/api/campaign/click?id=lg-gaza-winter-w6&app=caravanserai-audit",
        "impression_url": "https://ummahapi.com/api/campaign/impression?id=lg-gaza-winter-w6&app=caravanserai-audit"
      }
    ],
    "total": 4,
    "categories": ["emergency", "relief", "education", "recurring-giving"],
    "card_styles": { "photo": 0.201, "story": 0.194, "compact": 0.438, "moment": 0.168 },
    "creative_variants": {}
  },
  "timestamp": "2026-12-08T02:39:33.496Z",
  "api_info": {
    "sadaqah_jariah": "This API is provided as sadaqah jariah for the Muslim ummah. Campaigns powered by LaunchGood."
  }
}
```

---

## 3. Quran Foundation Content API & Quran ID (OAuth2/OIDC)

- **Primary sources:** [Quran Foundation API Docs](https://api-docs.quran.foundation/), [`llms.txt` Index](https://api-docs.quran.foundation/llms.txt), [OpenAPI Content v4](https://api-docs.quran.foundation/openAPI/content/v4.json), [OIDC Discovery](https://oauth2.quran.foundation/.well-known/openid-configuration)
- **Role in Caravanserai:**
  - **Content API:** Ayah/translation/audio recitation during a **Caravan** **Sit Together** session or ambient reflection.
  - **Quran ID:** Candidate for optional sign-in (evaluated under Map #1's auth/identity friction fog).

### Environments & Legacy Deprecation
- **Production Content API:** `https://apis.quran.foundation/content/api/v4` (full 114 surahs; default read permissions are granted **immediately** upon creating a Backend/server app in `https://dev-console.quran.foundation`, with no manual approval wait).
- **Pre-live Content API:** `https://apis-prelive.quran.foundation/content/api/v4` (**restricted to Surahs 1 & 2 only**).
- **Legacy hosts deprecated (live-verified):** `https://api.quran.com/api/v4/...` and `https://api.qurancdn.com/api/v4/...` still respond `200 OK` with `Access-Control-Allow-Origin: *`, **but** emit `Deprecation: @1796083200` and `Link: <https://apis.quran.foundation/content/api/v4>; rel="successor-version"`. Do not depend on unauthenticated legacy hosts for new builds.

### Auth Requirements
1. **Content API (OAuth2 Client Credentials):**
   - `POST https://oauth2.quran.foundation/oauth2/token` with `grant_type=client_credentials`, `scope=content` (or granular `content.*.read`), and your `client_id` / `client_secret`. Access tokens expire after **1 hour**.
   - Every Content API call requires two custom headers (verified via live `400` error payload):
     - `x-client-id: <CLIENT_ID>`
     - `x-auth-token: <ACCESS_TOKEN>`
2. **Quran ID / User APIs (OAuth2 Authorization Code + PKCE / OIDC):**
   - Discovery (live-verified): `https://oauth2.quran.foundation/.well-known/openid-configuration`
     - `authorization_endpoint`: `https://oauth2.quran.com/oauth2/auth`
     - `token_endpoint`: `https://oauth2.quran.foundation/oauth2/token`
     - `userinfo_endpoint`: `https://oauth2.quran.foundation/userinfo`
     - `code_challenge_methods_supported`: `["plain", "S256"]`
   - **Hackathon risk:** Per `llms.txt`, **manual Quran Foundation approval is required** for Production User APIs (profiles, bookmarks, rooms, etc.). That approval queue makes Quran ID risky as a primary auth path for a time-boxed BuildGood vertical slice.

### Rate Limits & CORS
- **Rate limits (doc-sourced):** Free to use; no fixed published RPM, but excessive traffic triggers `429 Too Many Requests` with `Retry-After` (and `Access-Control-Expose-Headers` includes `retry-after`). Cache static Quran content aggressively.
- **CORS (live-verified):**
  - `https://apis.quran.foundation/content/api/v4/chapters/1` returns `Access-Control-Allow-Origin: *` (even on `400`).
  - `OPTIONS https://oauth2.quran.foundation/oauth2/token` and `GET /.well-known/openid-configuration` return **no `Access-Control-Allow-Origin` header**.
- **Browser-direct verdict:** **Backend proxy required** for Content API (cannot ship `client_secret` to browsers, and `/oauth2/token` has no CORS headers). Official JS SDK (`@quranjs/api`) explicitly splits server vs. public runtimes for this reason.

### Sample Payloads

**Live-verified unauthenticated error (`GET https://apis.quran.foundation/content/api/v4/chapters/1`):**
```json
{
  "message": "Missing required authentication headers: x-client-id and x-auth-token",
  "type": "invalid_request",
  "success": false,
  "how_to_authenticate": {
    "required_headers": ["x-client-id", "x-auth-token"],
    "oauth_token_url": "https://oauth2.quran.foundation/oauth2/token",
    "developer_console": "https://dev-console.quran.foundation",
    "quickstart_docs": "https://api-docs.quran.foundation/docs/quickstart/",
    "llms_txt": "https://api-docs.quran.foundation/llms.txt",
    "sdks": {
      "javascript": "@quranjs/api",
      "python": "quran-foundation-api",
      "scaffold": "npx @quranjs/create-app@latest"
    }
  }
}
```

**Content API v4 response shapes (live-verified against `api.quran.com/api/v4`, same v4 schema; authenticated `apis.quran.foundation` call not run):**

- `GET /content/api/v4/chapters/1`:
```json
{
  "chapter": {
    "id": 1,
    "revelation_place": "makkah",
    "revelation_order": 5,
    "bismillah_pre": false,
    "name_simple": "Al-Fatihah",
    "name_complex": "Al-Fātiĥah",
    "name_arabic": "الفاتحة",
    "verses_count": 7,
    "pages": [1, 1],
    "translated_name": { "language_name": "english", "name": "The Opener" }
  }
}
```

- `GET /content/api/v4/verses/by_key/2:186?language=en&words=false&fields=text_uthmani&audio=7`:
```json
{
  "verse": {
    "id": 193,
    "verse_number": 186,
    "verse_key": "2:186",
    "hizb_number": 3,
    "rub_el_hizb_number": 11,
    "ruku_number": 24,
    "manzil_number": 1,
    "sajdah_number": null,
    "text_uthmani": "وَإِذَا سَأَلَكَ عِبَادِى عَنِّى فَإِنِّى قَرِيبٌ ۖ أُجِيبُ دَعْوَةَ ٱلدَّاعِ إِذَا دَعَانِ ۖ فَلْيَسْتَجِيبُوا۟ لِى وَلْيُؤْمِنُوا۟ بِى لَعَلَّهُمْ يَرْشُدُونَ",
    "page_number": 28,
    "juz_number": 2,
    "audio": {
      "url": "Alafasy/mp3/002186.mp3",
      "segments": [[0, 1, 140, 860], [1, 2, 870, 1660]]
    }
  }
}
```

---

## 4. Qaf API (`qaf.ai`)

- **Primary sources:** [Qaf Developer Docs (`qaf.ai/docs`)](https://qaf.ai/docs), [Qaf API (`https://api.qaf.ai`)](https://api.qaf.ai/)
- **What it is:** Hybrid semantic + keyword search API (and remote MCP server at `https://api.qaf.ai/mcp`) over classical Arabic Islamic-heritage texts (Tafsir, Hadith, Fiqh, history, language), built by the teams behind Tarteel, Quran.com, and Usul.
- **Role in Caravanserai:** Optional source for curated Ramadan reflections or scholarly quotes with Turath/Qaf citations (not required for core **Caravan** / **Station** presence).

### Key Endpoints & Request Shapes (Doc-Sourced)

| Endpoint | Purpose | Notes |
| :--- | :--- | :--- |
| `POST https://api.qaf.ai/v1/search` | Hybrid semantic/keyword search across classical texts | JSON body: `query` (required), `limit` (optional), plus optional author/book UUID/death-year/genre filters |
| `GET https://api.qaf.ai/v1/passages/{id}` | Fetch a specific passage & neighboring context | Uses passage UUID returned by `/v1/search` |
| `GET https://api.qaf.ai/v1/catalog/lookup` | Resolve author or book names to filter IDs | Query string lookup |

### Auth, Rate Limits & CORS
- **Auth:** Secret Bearer API key (`Authorization: Bearer qaf_sk_...`) created in `qaf.ai` Settings → API.
- **Live-verified `401` (`GET https://api.qaf.ai/v1/catalog/lookup?q=ramadan`):**
  - Header: `www-authenticate: Bearer realm="api.qaf.ai"`
  - Body: `{"code":"UNAUTHORIZED","status":401,"message":"Send an API key in the Authorization header, as Bearer <key>."}`
- **Rate limits (doc-sourced; not live-tested without key):** **60 requests/minute per account** (shared across all keys) + a **weekly search allowance** tied to the account plan (shared with the Qaf MCP server). Returns `429 Too Many Requests` with `Retry-After` and `data.reason`.
- **CORS (live-verified via `OPTIONS /v1/search` → `204 No Content`):**
  - `access-control-allow-origin: *`
  - `access-control-allow-methods: GET,POST,OPTIONS`
  - `access-control-allow-headers: Content-Type,Authorization,Accept-Language`
  - `access-control-expose-headers: Retry-After,X-RateLimit-Limit,X-RateLimit-Remaining,X-RateLimit-Reset,X-Request-Id,WWW-Authenticate`
- **Browser-direct verdict:** **Backend proxy required.** Even though Qaf sends `access-control-allow-origin: *`, `qaf_sk_...` is a secret account key tied to your weekly search quota and must never be exposed in client-side JS.

### Sample Request & Response (Doc-Sourced; Authenticated Call Not Run)

**Request (`POST https://api.qaf.ai/v1/search`):**
```json
{
  "query": "الصبر عند المصيبة",
  "limit": 3
}
```

**Response (`200 OK`):**
```json
{
  "results": [
    {
      "id": "d9335f69-e54b-59ae-a78c-50db734b8d50",
      "title": "Fayd al-Qadir — Abd al-Rauf al-Munawi, vol. 4, p. 233",
      "url": "https://qaf.ai/passages/d9335f69-e54b-59ae-a78c-50db734b8d50",
      "turathUrl": "https://app.turath.io/book/21660?print_page=4%2C233",
      "text": "…"
    }
  ]
}
```

---

## 5. PayGood API (LaunchGood's Payment Processor)

- **Primary sources:** [PayGood (`paygood.com` / `paygood.co`)](https://paygood.com)
- **What it is:** A merchant payment-processing REST API built by the LaunchGood team for Card and ACH Direct Debit payments (US & Canada): Customers, Payment Instruments (tokenized via frontend Collect SDK), Payments (one-time / auth-and-capture / refunds), Invoices, Subscriptions, Webhooks, and an MCP server.
- **Critical product distinction for Caravanserai:** PayGood is **merchant payment infrastructure** (like Stripe for a merchant's own checkout), **not** an API for donating to third-party LaunchGood crowdfunding campaigns.
  - If Caravanserai wants users to give to **LaunchGood Ramadan campaigns**, **UmmahAPI** (linking out to LaunchGood) requires zero PCI/merchant setup.
  - Integrating **PayGood** only makes sense if Caravanserai itself acts as a merchant (e.g., accepting direct tips/sadaqah/supporter contributions or a sandbox hackathon demo flow) — which requires a merchant account (`merchantId`), backend API routes, frontend Collect tokenization, and webhook handling.

### Environments & Base URLs
- **Production:** `https://api.paygood.co` (Dashboard: `https://dashboard.paygood.com`)
- **Sandbox:** `https://api-sandbox.paygood.co` (Dashboard: `https://dashboard-sandbox.paygood.com`)
- Note: Live probes on both hosts returned `x-api-version: 1448-03-01` (Hijri-dated API versioning). Sandbox and production keys are strictly isolated.

### Key Endpoints & Integration Flow (Doc-Sourced)

| Step | Endpoint / Package | Purpose |
| :--- | :--- | :--- |
| 1. Tokenize in browser | `collect-core` (TS) or `collect-react` (React) | Collects card/ACH safely in browser via token vault (e.g. Basis Theory) → returns `vaultToken` (`id`, `provider`, `kind`) |
| 2. Create customer | `POST /merchants/{merchantId}/customers` | Registers `individual` or `organization` customer → returns `customerId` |
| 3. Register instrument | `POST /payment-instruments` | Attaches `vaultToken` to `customerId` → returns `paymentInstrumentId` |
| 4. Charge payment | `POST /payments` | Processes payment using `merchantId`, `customerId`, `paymentInstrumentId`, and `priceId` (or amount); supports optional `Prefer: wait=<seconds>` |
| 5. Webhooks | `POST /merchants/{merchantId}/webhook-endpoints` | Subscribes HTTPS endpoint to events (e.g. `payments.PaymentCreated`, `payments.PaymentDeclined`) |

### Auth, Rate Limits & CORS
- **Auth:** `Authorization: Bearer $PAYGOOD_API_KEY` (secret backend key). All mutating requests expect an `Idempotency-Key` header.
- **Live-verified `401` (`GET https://api.paygood.co/merchants/test/customers` & `GET https://api-sandbox.paygood.co/payments`):**
  ```json
  {
    "statusCode": 401,
    "message": "Unauthorized",
    "code": "unauthenticated",
    "field": null,
    "correlationId": "a9003d54-1809-44c2-bdfd-be197d73f1bf"
  }
  ```
- **Rate limits:** Documented as **100 requests per API key / 15 minutes** for the PayGood MCP server (`429 Too Many Requests`). **Unverified:** General REST API numeric rate limits are not published in public docs.
- **CORS (live-verified):** **No `Access-Control-Allow-Origin` headers** on either `https://api.paygood.co` or `https://api-sandbox.paygood.co`; `OPTIONS /payments` returned `404` (`Cannot OPTIONS /payments`).
- **Browser-direct verdict:** **Backend proxy/server required** (secret Bearer key + no CORS). Only the `collect-core` / `collect-react` tokenization widget runs in the browser.

### Sample Request & Response (Doc-Sourced; Authenticated Call Not Run)

**Request (`POST https://api-sandbox.paygood.co/payments`):**
```json
{
  "merchantId": "mer_01hxy8m1nqk9g3x3y3p0azq2bg",
  "customerId": "cust_01hxy4m2nqk9g3x3y3p0azq1cf",
  "paymentInstrumentId": "pi_01hxy5n...",
  "priceId": "price_01hxy8m1nqk9g3x3y3p0azq2cc"
}
```

**Response (`200 OK` / `201 Created`):**
```json
{
  "paymentId": "pay_01hxy9abc...",
  "merchantId": "mer_01hxy8m1nqk9g3x3y3p0azq2bg",
  "customerId": "cust_01hxy4m2nqk9g3x3y3p0azq1cf",
  "paymentInstrumentId": "pi_01hxy5n...",
  "amount": {
    "amount": 500,
    "currency": "USD"
  },
  "status": "captured",
  "createdAt": "2026-06-01T12:00:00Z"
}
```

### What to Ask LaunchGood / BuildGood Organizers (Unverified Items)
1. **PayGood hackathon benefits:** What exact perk is included (sandbox `merchantId` + test keys, fee waiver, or fast-track merchant onboarding)?
2. **PayGood REST rate limits & hosted checkout:** What are the general REST API rate limits, and does PayGood offer a hosted checkout link (to avoid building custom `collect-react` UI in a vertical slice)?
3. **Quran Foundation / Qaf hackathon perks:** Whether BuildGood provides pre-approved Quran ID User API scopes or boosted Qaf API weekly search quotas if we decide to include them.
