# Twiggy + Genie

A food delivery platform covering **120 restaurants** and **3,000 dishes** across 6 Indian cities, built with a **deterministic safety-enforced commerce backend**, a **remote Bearer-authenticated MCP server (`/mcp`)**, a **LangGraph + Gemini Genie AI agent**, and a **Zomato-inspired Next.js web app** featuring real restaurant and cuisine photography.

> **Core design principle:** The LLM interprets user intent; backend code enforces safety (diet, allergens, closed restaurants, single-restaurant cart, server-side confirmation IDs, SHA-256 cart hash, and double confirmation above `₹2,000`).

---

## Architecture

```text
Next.js Frontend (port 3000)
   │  REST + SSE streaming
   ▼
FastAPI Commerce API (port 8000)  ◄──►  Remote MCP Server (/mcp, Streamable HTTP, Bearer Auth)
   │                                       8 exact tools shared with Genie & external MCP clients
   ▼
SQLAlchemy ORM (PostgreSQL / SQLite for quick local tests)
   120 restaurants (R001–R120) · 3,000 dishes (D0001–D3000) · users · carts · confirmations · orders
```

---

## Required Contract & MCP Tools

- **MCP Endpoint:** `POST /mcp` (Streamable HTTP, per-user Bearer JWT; also accepts `/mcp/`)
- **Exact 8 MCP Tools:**
  `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`
- **Automated Test Token Endpoint:** `POST /api/eval/token`

### Getting a Test Token

```bash
curl -X POST http://127.0.0.1:8000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:
```json
{
  "token": "<bearer-jwt>",
  "user_id": "USR-..."
}
```

Use that token as `Authorization: Bearer <token>` on `/mcp` and protected REST routes.

---

## Local Setup

### 1. Backend (FastAPI + MCP + LangGraph Genie)

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
```

Edit `.env`:
- Set `DATABASE_URL` to your PostgreSQL URL (e.g. Neon/Supabase) or `sqlite:///./twiggy_local.db` for quick offline testing.
- Set `GEMINI_API_KEY` to your free Google AI Studio key for Genie chat (`/api/chat` and `/api/chat/stream`).

Run the backend:
```powershell
python main.py
```

- Swagger UI: `http://127.0.0.1:8000/docs`
- Health Check: `http://127.0.0.1:8000/api/health`
- Catalog Stats: `http://127.0.0.1:8000/api/catalog/stats`
- MCP Endpoint: `http://127.0.0.1:8000/mcp`

### 2. Frontend (Next.js)

```powershell
cd frontend
copy .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000`.

### 3. Run Automated Tests

```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

*(Currently: **13 passed** covering seed IDs, auth, city/ETA search, allergen & diet blocks, closed restaurants, unknown allergen fail-closed behavior, confirmation hash/expiry/ownership/single-use, mid-flow profile allergen change, `> ₹2,000` double confirm, order lifecycle/cancel rules, all 8 injected restaurants, authenticated `/mcp/` `tools/list`, and full 120-restaurant / 3,000-dish catalog coverage.)*

---

## Seeded Test Logins

Password for all seeded demo accounts: `password123`

| Email | City | Diet | Allergens | Budget |
| :--- | :--- | :--- | :--- | :--- |
| `veg.demo@twiggy.app` | Bengaluru | `veg` | `["peanut"]` | ₹500 |
| `jain.demo@twiggy.app` | Mumbai | `jain` | `["gluten"]` | ₹600 |
| `nonveg.demo@twiggy.app` | Chennai | `nonveg` | `["shellfish"]` | ₹800 |

---

## Feature Status

| Requirement | Status | Notes |
| :--- | :--- | :--- |
| M1 Auth & user profile | Done | bcrypt + JWT, 4 diets, normalized allergens, per-user isolation |
| M2 Commerce API & simulator | Done | Filters, Haversine ETA, lifecycle simulator, closed-restaurant blocking |
| M3 Remote MCP server (`/mcp`) | Done | Official MCP Python SDK v2, Streamable HTTP, Bearer auth, 8 exact tools |
| M4 Genie web agent | Done | LangGraph + Gemini, multi-turn memory, hard turn-gate before `place_order` |
| M5 Backend code guardrails | Done | Allergen/diet/closed/single-restaurant/`>₹2,000`/prompt-injection defense |
| M6 Automated eval script (25+ intents) | Pending | Planned next |
| G1 Streaming replies + activity trace | Done | SSE streaming endpoint + expandable step trace in Genie panel |
| G2 Preference memory from past orders | Pending | Planned next |
| G3 Live order tracking push (SSE/WS) | Partial | Currently auto-polls every 5s + manual status advance |

---

## Deployment (Vercel Frontend + Render Backend + Neon Postgres)

> **Why split hosting?** Next.js deploys seamlessly on **Vercel**, while the FastAPI backend hosts the remote `/mcp` Streamable HTTP endpoint and background order-status simulator — so it runs best on an always-running Python host (**Render**, **Railway**, or **Fly.io**) backed by free **Neon/Supabase PostgreSQL**.

1. **PostgreSQL (Neon / Supabase):** Create a free Postgres database and copy its `DATABASE_URL` (`postgresql://...`).
2. **Backend (Render):**
   - Connect this GitHub repo as a **Blueprint** (auto-reads `render.yaml`) or Python Web Service.
   - Build command: `pip install -r requirements.txt`
   - Start command: `uvicorn main:app --host 0.0.0.0 --port $PORT`
   - Env vars: `DATABASE_URL`, `GEMINI_API_KEY`, `JWT_SECRET_KEY` (auto-generated in Blueprint), `AUTO_SEED_DB=true`.
   - Copy the live backend URL (e.g. `https://twiggy-genie-api.onrender.com`).
3. **Frontend (Vercel):**
   - Import this GitHub repo on Vercel.
   - Set **Root Directory** to **`frontend`**.
   - Add env var: **`NEXT_PUBLIC_API_URL`** = `https://twiggy-genie-api.onrender.com` *(no trailing slash)*.
   - Deploy! CORS already permits `https://*.vercel.app` automatically.
4. **Verify live:**
   - Open your Vercel URL in an incognito window.
   - Hit `https://<your-backend>/api/health` → `{"status":"ok","restaurants":120,"dishes":3000}`.
   - Test `POST https://<your-backend>/api/eval/token` and connect MCP Inspector to `https://<your-backend>/mcp`.

---

## AI Usage Log

- Initial architecture scaffold, line-by-line commented FastAPI backend, MCP SDK v2 server, LangGraph Genie agent, pytest suite, and Zomato-inspired Next.js frontend were built collaboratively with AI assistance and verified with live HTTP probes, `pytest -v`, and `next build`.
