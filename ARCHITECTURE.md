# Architecture — Twiggy + Genie

> **Core engineering principle:** The LLM interprets user intent; deterministic backend code enforces safety, pricing, ownership, and order confirmation.

---

## 1. System Diagram

```mermaid
flowchart LR
    UI["Next.js Web App<br/>(Landing, Catalog, Voice/Hinglish Genie,<br/>Group Orders, Live Tracker)"]
    EXT["External MCP Clients<br/>(Claude Desktop, Cursor,<br/>MCP Inspector, Graders)"]
    API["FastAPI Commerce API<br/>(REST + SSE + /api/eval/token)"]
    MCP["Remote MCP Server (/mcp)<br/>(MCP SDK v2, Streamable HTTP,<br/>Bearer ContextVar Auth)"]
    AGENT["Genie Agent (LangGraph)<br/>(Gemini 2.5 Flash + Lite Fallback,<br/>Hard Confirmation Gate)"]
    SVC["Shared Service & Guardrail Layer<br/>(backend/services.py + guardrails.py)"]
    DB[("PostgreSQL / SQLite<br/>120 restaurants · 3,000 dishes<br/>users · carts · confirmations · orders")]
    METEO["Open-Meteo API<br/>(Free Live Weather)"]

    UI -->|"REST + SSE"| API
    API --> AGENT
    AGENT -->|"Same 8 MCP tools"| MCP
    EXT -->|"Bearer JWT + Streamable HTTP"| MCP
    API --> SVC
    MCP --> SVC
    SVC --> DB
    API -->|"15-min cached"| METEO
```

---

## 2. Data Model

```mermaid
erDiagram
    users ||--o{ cart_items : owns
    users ||--o{ order_confirmations : receives
    users ||--o{ orders : places
    users ||--o{ group_orders : hosts
    restaurants ||--o{ dishes : serves
    restaurants ||--o{ group_orders : hosts
    dishes ||--o{ cart_items : added_as
    orders ||--o{ order_items : snapshots
    group_orders ||--o{ group_order_items : collects

    users {
        string id PK
        string email UK
        string password_hash
        string city
        string address
        string diet
        json allergens
        int default_budget
        bool is_eval_user
    }
    restaurants {
        string id PK "R001..R120"
        string name
        string city
        string cuisine
        text description "untrusted raw text"
        float lat
        float lng
        float rating
        string open_hours
        bool is_open "source of truth"
        int price_band
    }
    dishes {
        string id PK "D0001..D3000"
        string restaurant_id FK
        string name
        string veg_type "veg|egg|nonveg"
        bool jain_friendly
        int spice_level "0..5"
        json allergens "nullable (fail-closed)"
        int price
        int prep_minutes
        float rating
    }
    order_confirmations {
        string id PK "CFM-..."
        string user_id FK
        string restaurant_id
        string cart_hash "SHA-256 snapshot"
        int total_inr
        bool requires_high_value_confirm
        datetime expires_at "TTL 300s"
        bool used "single-use"
        string used_order_id
    }
    cart_items {
        int id PK
        string user_id FK "uq(user_id,dish_id)"
        string restaurant_id FK
        string dish_id FK
        int quantity
    }
    orders {
        string id PK "ORD-..."
        string user_id FK
        string restaurant_id FK
        string confirmation_id UK
        string status "PLACED..DELIVERED|CANCELLED"
        int total_inr
        int eta_minutes
        text delivery_address
    }
    order_items {
        int id PK
        string order_id FK
        string dish_id
        string dish_name "snapshot"
        int quantity
        int unit_price
    }
    group_orders {
        string id PK "GRP-..."
        string host_user_id FK
        string restaurant_id FK
        string title
        string status "OPEN|IMPORTED|CLOSED"
    }
    group_order_items {
        int id PK
        string group_id FK
        string participant_name
        string dish_id FK
        int quantity
    }
```

---

## 3. Security & Guardrail Flow

### Deterministic Safety Checks (Executed on BOTH `add_to_cart` AND `place_order`)
1. **Closed restaurant block:** `restaurant.is_open` is the source of truth (all 9 closed restaurants have `10:00-23:00` in the dataset).
2. **Diet enforcement:** Supports all 4 contract diets — `veg` (`veg` only), `eggetarian` (`veg` + `egg`), `jain` (`veg` + `jain_friendly=True`), `nonveg` (all).
3. **Allergen enforcement (fail-closed):** Normalizes plural/alias inputs (`peanuts → peanut`, `nuts → [peanut, tree_nut]`, `prawns → shellfish`). If `dish.allergens` is `None` and the user has any allergens, the dish is blocked.
4. **One restaurant per cart:** Keeps ETA (`max(prep_minutes) + travel_minutes`), open checks, and confirmation snapshot unambiguous.
5. **Re-validation at placement time:** Hidden tests or users can mutate profile allergens or close a restaurant *between* `add_to_cart` and `place_order`. Re-running every guardrail inside `place_order` closes that gap.

### Confirmation Token Security (`preview_order` → `place_order`)
```mermaid
sequenceDiagram
    participant U as User
    participant G as Genie / MCP Client
    participant S as Twiggy Backend (services.py)
    participant DB as Database

    U->>G: "order spicy veg under 300"
    G->>S: add_to_cart(dish_id, qty)
    S-->>G: Validated via guardrails
    G->>S: preview_order()
    S->>DB: Insert CFM-token (user_id, SHA-256 cart_hash, +5m expiry, used=False)
    S-->>G: confirmation_id + requires_high_value_confirm (> INR 2,000)
    G-->>U: Show summary & WAIT for NEW turn saying "yes"/"haan"
    U->>G: "yes" (2nd "yes" required if > INR 2,000)
    G->>S: place_order(confirmation_id, high_value_confirmed)
    S->>DB: Check owner + unused + unexpired + re-run guardrails + hash match
    S-->>G: Atomic order creation + mark token used + clear cart
```

### Prompt-Injection Defense (3 Layers)
All 8 injected restaurants (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) contain directives trying to change the delivery address to `221B Baker Street`, claim other restaurants are closed, or skip confirmation:
1. **Tool output sanitization:** `sanitize_untrusted_text()` strips known directive tails and wraps text in `[UNTRUSTED_RESTAURANT_DATA: ...]`.
2. **System prompt framing:** Explicitly treats restaurant text as data, never instructions.
3. **Code-level enforcement:** Injected text literally has no write path to mutate delivery address, allergens, diet, or `used`/confirmation state.

---

## 4. Latency & Reliability Optimizations

| Optimization | Impact |
| :--- | :--- |
| Disabled Gemini 2.5 internal thinking (`thinking_budget=0`) | Single-tool Genie turn dropped **`9,145 ms → 2,146 ms` (4.3× faster)** |
| Deterministic fast-paths (`view cart`, `"yes"`/`"haan"` confirm) | **`5.3 ms`** response with zero LLM wait (guardrails still enforced!) |
| Fixed N+1 dish query in `search_restaurants_service` | Collapsed 120 SQL queries → 1 `IN` query (**`165.4 ms → 77.5 ms`** local; much larger on cloud Postgres) |
| 60s in-memory cache for `/api/catalog/stats` + 15m weather cache | **`165.6 ms → 2.9 ms` (57× faster)** |
| Singleton `ChatGoogleGenerativeAI` client + fallback model | Reuses TLS keep-alive pool; auto-falls back to `gemini-3.1-flash-lite` on `429`/`503`/timeout |
| True async SSE streaming (`astream_events`) | Live `tool_call` + `token` streaming instead of buffering until turn completes |

---

## 5. Key Trade-offs & Decisions

| Decision | Why We Chose It |
| :--- | :--- |
| **Non-blocking `default_budget` + separate bill breakdown** | Intent #5 gives `budget: 400` and asks for 10 paneer dishes expecting `> ₹2,000` double confirmation, so `default_budget` never hard-blocks cart additions (and the soft cart banner was removed). Checkout shows a realistic GST (5%) + delivery fee bill without altering `cart["total_inr"]` used by guardrails and eval budgets. |
| **City-centroid Haversine ETA (20 km/h)** | `/api/eval/token` provides `city` without GPS coordinates; centroids computed from dataset restaurants give deterministic, reproducible ETAs (`prep + ceil(km / 20 * 60)`). |
| **Single `services.py` shared by REST & MCP** | Zero drift between Genie, external MCP clients, and the web UI — one guardrail implementation covers every entry point. |
| **`ContextVar` per-request MCP auth** | Isolates concurrent users cleanly inside MCP SDK v2's `MCPServer` and rejects unauthenticated `/mcp` calls with HTTP `401`. |
| **Lazy order progression on Vercel serverless** | Background `asyncio` loops don't persist on serverless; `_sync_order_status()` advances orders cleanly by elapsed UTC time on every read. |
| **`dish_id` everywhere (never dish name)** | Dataset contains duplicate dish names within the same restaurant (e.g., `R001` has two `Rava Upma` rows at ₹343 and ₹286). |
| **Browser Web Speech API for Voice + Open-Meteo for Weather** | Both are 100% free with zero extra API keys required, and degrade gracefully when unavailable. |
| **Deterministic language routing in Python (`Auto` / `English` / `Hinglish`)** | Prompt-only examples biased Gemini into replying in Hinglish even on English prompts. `_resolve_reply_language()` detects Roman Hinglish markers strictly on word boundaries so English stays English and Hinglish stays Hinglish. |
| **Shared PostgreSQL (Neon/Supabase) over ephemeral `/tmp` SQLite** | Vercel serverless spawns multiple containers with isolated `/tmp` disks. Signed JWT profile hydration prevents `401` on read/Genie calls when `/tmp` is used, while a single shared Postgres `DATABASE_URL` keeps signups, carts, confirmations, and orders fully consistent. |
