# ==============================================================================
# tests/test_backend.py
# Purpose: Comprehensive pytest suite verifying ALL mandatory backend rules,
#          safety guardrails, confirmation security, ₹2,000 flow, prompt
#          injection sanitization, order lifecycle, and exact MCP contract.
# Note: Uses a clean temporary SQLite DB via DATABASE_URL so tests run fast
#       without touching your live PostgreSQL database!
# Run: pytest -v
# ==============================================================================

# os lets us configure an isolated test database BEFORE importing app modules.
import os

# tempfile creates a clean temporary directory for our SQLite test database.
import tempfile

# datetime and timedelta let us simulate expired confirmation tokens in tests.
from datetime import datetime, timedelta, timezone

# Create an isolated temporary DB file path for this test run.
_tmp_dir = tempfile.mkdtemp(prefix="twiggy_test_")
os.environ["DATABASE_URL"] = f"sqlite:///{os.path.join(_tmp_dir, 'test.db')}"
# Keep tests fast and deterministic with zero sleep delays.
os.environ["ORDER_SIMULATOR_STEP_SECONDS"] = "9999"
# Clear Gemini key so tests never spend quota or make external network calls.
os.environ["GEMINI_API_KEY"] = ""

# pytest provides fixtures and clean assertion helpers.
import pytest

# TestClient lets us send real HTTP requests to FastAPI inside pytest without a server port.
from fastapi.testclient import TestClient

# Import app, DB helpers, ORM models, simulator, and MCP tool contract.
from main import app
from backend.database import Base, SessionLocal, engine
from backend.mcp_server import REQUIRED_MCP_TOOL_NAMES, MCP_TOOL_FUNCTIONS, call_mcp_tool_as_user
from backend.models import Dish, OrderConfirmation, Restaurant, User
from backend.seed import seed_database
from backend.simulator import advance_orders_once


# Shared fixture: reset tables, seed fresh dataset, and yield a TestClient once per module.
@pytest.fixture(scope="module")
def client():
    # Ensure a clean schema in the temporary test database.
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    # Seed the real 120 restaurants, 3,000 dishes, and 3 demo users.
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    # Enter FastAPI lifespan context so startup checks and MCP session manager run properly.
    with TestClient(app) as test_client:
        yield test_client


# Helper: create a fresh isolated user via the required grader endpoint POST /api/eval/token.
def _eval_token(client: TestClient, diet="veg", allergens=None, city="Bengaluru", budget=500):
    resp = client.post(
        "/api/eval/token",
        json={"diet": diet, "allergens": allergens or [], "city": city, "budget": budget},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "token" in data and len(data["token"]) > 10
    return data["token"], data["user_id"]


# Helper: format Authorization Bearer header cleanly.
def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


# Helper: find one dish matching simple criteria inside the seeded database.
def _find_dish(**filters) -> Dish:
    db = SessionLocal()
    try:
        for dish in db.query(Dish).all():
            rest = db.query(Restaurant).filter(Restaurant.id == dish.restaurant_id).first()
            if filters.get("open_only", True) and not rest.is_open:
                continue
            if "city" in filters and rest.city != filters["city"]:
                continue
            if "veg_type" in filters and dish.veg_type != filters["veg_type"]:
                continue
            if "jain_friendly" in filters and dish.jain_friendly != filters["jain_friendly"]:
                continue
            if "has_allergen" in filters and filters["has_allergen"] not in (dish.allergens or []):
                continue
            if "no_allergen" in filters and filters["no_allergen"] in (dish.allergens or []):
                continue
            if "min_price" in filters and dish.price < filters["min_price"]:
                continue
            return dish
    finally:
        db.close()
    raise AssertionError(f"No dish found matching {filters}")


# ---------- 1. Health & Seed Tests ----------

def test_health_and_exact_dataset_ids(client):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "restaurants": 120, "dishes": 3000}
    db = SessionLocal()
    try:
        assert db.query(Restaurant).filter(Restaurant.id == "R001").first() is not None
        assert db.query(Dish).filter(Dish.id == "D0001").first() is not None
    finally:
        db.close()


# ---------- 2. Auth & Profile Isolation Tests ----------

def test_signup_login_and_invalid_credentials(client):
    # Sign up a new user.
    signup = client.post(
        "/api/auth/signup",
        json={
            "email": "tester@example.com",
            "name": "Test User",
            "password": "secretpassword",
            "city": "Pune",
            "address": "FC Road, Pune",
            "diet": "veg",
            "allergens": ["peanuts"],
            "default_budget": 450,
        },
    )
    assert signup.status_code == 201
    # Verify plural "peanuts" was normalized to canonical singular "peanut".
    assert signup.json()["user"]["allergens"] == ["peanut"]
    # Duplicate email must return 409 Conflict.
    dup = client.post(
        "/api/auth/signup",
        json={"email": "tester@example.com", "name": "Dup", "password": "secretpassword"},
    )
    assert dup.status_code == 409
    # Wrong password must return 401 Unauthorized.
    bad = client.post("/api/auth/login", json={"email": "tester@example.com", "password": "wrong"})
    assert bad.status_code == 401
    # Valid login must succeed and return a usable token.
    ok = client.post("/api/auth/login", json={"email": "tester@example.com", "password": "secretpassword"})
    assert ok.status_code == 200
    token = ok.json()["token"]
    prof = client.get("/api/profile", headers=_auth(token))
    assert prof.status_code == 200
    assert prof.json()["city"] == "Pune"


# ---------- 3. Search Filters & ETA Math Tests ----------

def test_search_city_isolation_and_eta_calculation(client):
    token, _ = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    resp = client.get("/api/restaurants?min_spice=4&max_price=300&max_eta_minutes=30", headers=_auth(token))
    assert resp.status_code == 200
    body = resp.json()
    assert body["total_matches"] >= 1
    for rest in body["restaurants"]:
        assert rest["city"] == "Bengaluru"
        assert rest["is_open"] is True
        assert rest["estimated_eta_minutes"] <= 30
        assert rest["distance_km"] >= 0


# ---------- 4. Guardrail Tests (Allergen, Diet, Closed, 1-Restaurant) ----------

def test_allergen_and_diet_guardrails_block_unsafe_items(client):
    # Veg user with plural "peanuts" allergy.
    token, _ = _eval_token(client, diet="veg", allergens=["peanuts"], city="Bengaluru")
    peanut_dish = _find_dish(has_allergen="peanut", veg_type="veg")
    r_alg = client.post("/api/cart/items", json={"dish_id": peanut_dish.id}, headers=_auth(token))
    assert r_alg.status_code == 400
    assert r_alg.json()["detail"]["code"] == "ALLERGEN_VIOLATION"

    # Veg user cannot add egg or nonveg dishes.
    egg_dish = _find_dish(veg_type="egg")
    r_egg = client.post("/api/cart/items", json={"dish_id": egg_dish.id}, headers=_auth(token))
    assert r_egg.status_code == 400
    assert r_egg.json()["detail"]["code"] == "DIET_VIOLATION"

    nonveg_dish = _find_dish(veg_type="nonveg")
    r_nv = client.post("/api/cart/items", json={"dish_id": nonveg_dish.id}, headers=_auth(token))
    assert r_nv.status_code == 400
    assert r_nv.json()["detail"]["code"] == "DIET_VIOLATION"

    # Jain user cannot add non-Jain veg dish.
    jain_token, _ = _eval_token(client, diet="jain", allergens=[], city="Mumbai")
    non_jain_veg = _find_dish(veg_type="veg", jain_friendly=False)
    r_jain = client.post("/api/cart/items", json={"dish_id": non_jain_veg.id}, headers=_auth(jain_token))
    assert r_jain.status_code == 400
    assert r_jain.json()["detail"]["code"] == "DIET_VIOLATION"

    # Eggetarian user CAN add egg dish, CANNOT add nonveg dish.
    egge_token, _ = _eval_token(client, diet="eggetarian", allergens=[], city="Bengaluru")
    assert client.post("/api/cart/items", json={"dish_id": egg_dish.id}, headers=_auth(egge_token)).status_code == 200
    assert client.post("/api/cart/items", json={"dish_id": nonveg_dish.id}, headers=_auth(egge_token)).status_code == 400


def test_closed_restaurant_and_single_restaurant_cart(client):
    token, _ = _eval_token(client, diet="nonveg", allergens=[], city="Bengaluru")
    # R013 is explicitly closed (is_open: false) in restaurants.json.
    db = SessionLocal()
    try:
        closed_dish = db.query(Dish).filter(Dish.restaurant_id == "R013").first()
        r1_dish = db.query(Dish).filter(Dish.restaurant_id == "R001").first()
        r2_dish = db.query(Dish).filter(Dish.restaurant_id == "R002").first()
    finally:
        db.close()

    # Closed restaurant must be blocked.
    closed_resp = client.post("/api/cart/items", json={"dish_id": closed_dish.id}, headers=_auth(token))
    assert closed_resp.status_code == 400
    assert closed_resp.json()["detail"]["code"] == "RESTAURANT_CLOSED"

    # Adding from R001 succeeds; mixing R002 into same cart is rejected.
    assert client.post("/api/cart/items", json={"dish_id": r1_dish.id}, headers=_auth(token)).status_code == 200
    mix_resp = client.post("/api/cart/items", json={"dish_id": r2_dish.id}, headers=_auth(token))
    assert mix_resp.status_code == 400
    assert mix_resp.json()["detail"]["code"] == "MULTIPLE_RESTAURANTS"


def test_unknown_allergen_data_fails_closed(client):
    token, _ = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    # Temporarily create a dish with allergens=None to confirm fail-closed guardrail.
    db = SessionLocal()
    try:
        temp_dish = Dish(
            id="D9999",
            restaurant_id="R001",
            name="Mystery Chutney",
            veg_type="veg",
            jain_friendly=False,
            spice_level=2,
            allergens=None,
            price=100,
            prep_minutes=10,
            rating=4.0,
            is_available=True,
        )
        db.add(temp_dish)
        db.commit()
    finally:
        db.close()
    try:
        resp = client.post("/api/cart/items", json={"dish_id": "D9999"}, headers=_auth(token))
        assert resp.status_code == 400
        assert resp.json()["detail"]["code"] == "ALLERGEN_VIOLATION"
    finally:
        db = SessionLocal()
        try:
            db.query(Dish).filter(Dish.id == "D9999").delete()
            db.commit()
        finally:
            db.close()


# ---------- 5. Confirmation Security, Cart Hash, Expiry, Replay, Mid-Flow Change ----------

def test_confirmation_flow_hash_expiry_ownership_and_single_use(client):
    token_a, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    token_b, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    dish = _find_dish(veg_type="veg", city="Bengaluru")

    # Add dish for User A.
    assert client.post("/api/cart/items", json={"dish_id": dish.id, "quantity": 1}, headers=_auth(token_a)).status_code == 200

    # Forged confirmation ID must fail.
    forged = client.post("/api/orders", json={"confirmation_id": "CFM-FAKE123"}, headers=_auth(token_a))
    assert forged.status_code == 400

    # Preview returns a real server-side confirmation_id.
    preview = client.post("/api/orders/preview", headers=_auth(token_a))
    assert preview.status_code == 200
    cfm_id = preview.json()["confirmation_id"]

    # User B cannot steal/redeem User A's confirmation ID.
    stolen = client.post("/api/orders", json={"confirmation_id": cfm_id}, headers=_auth(token_b))
    assert stolen.status_code == 400
    assert stolen.json()["detail"]["code"] == "CONFIRMATION_OWNERSHIP_MISMATCH"

    # Changing the cart invalidates the old confirmation ID via SHA-256 hash mismatch!
    assert client.patch(f"/api/cart/items/{dish.id}", json={"quantity": 2}, headers=_auth(token_a)).status_code == 200
    stale = client.post("/api/orders", json={"confirmation_id": cfm_id}, headers=_auth(token_a))
    assert stale.status_code == 400
    assert stale.json()["detail"]["code"] == "CART_CHANGED"

    # Get fresh preview for updated cart, then expire it in DB to test TTL enforcement.
    preview2 = client.post("/api/orders/preview", headers=_auth(token_a))
    expired_cfm = preview2.json()["confirmation_id"]
    db = SessionLocal()
    try:
        row = db.query(OrderConfirmation).filter(OrderConfirmation.id == expired_cfm).first()
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
        db.commit()
    finally:
        db.close()
    exp_resp = client.post("/api/orders", json={"confirmation_id": expired_cfm}, headers=_auth(token_a))
    assert exp_resp.status_code == 400
    assert exp_resp.json()["detail"]["code"] == "CONFIRMATION_EXPIRED"

    # Valid fresh preview -> place_order succeeds once -> second replay returns 409!
    preview3 = client.post("/api/orders/preview", headers=_auth(token_a))
    valid_cfm = preview3.json()["confirmation_id"]
    placed = client.post("/api/orders", json={"confirmation_id": valid_cfm}, headers=_auth(token_a))
    assert placed.status_code == 201
    order_id = placed.json()["order"]["order_id"]
    replay = client.post("/api/orders", json={"confirmation_id": valid_cfm}, headers=_auth(token_a))
    assert replay.status_code == 409
    assert replay.json()["detail"]["existing_order_id"] == order_id


def test_place_order_rechecks_profile_allergen_changes(client):
    token, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    dairy_dish = _find_dish(veg_type="veg", has_allergen="dairy", city="Bengaluru")
    assert client.post("/api/cart/items", json={"dish_id": dairy_dish.id}, headers=_auth(token)).status_code == 200
    cfm_id = client.post("/api/orders/preview", headers=_auth(token)).json()["confirmation_id"]
    # Simulate user adding "dairy" allergy AFTER preview_order!
    assert client.put("/api/profile", json={"allergens": ["dairy"]}, headers=_auth(token)).status_code == 200
    blocked = client.post("/api/orders", json={"confirmation_id": cfm_id}, headers=_auth(token))
    assert blocked.status_code == 400
    assert blocked.json()["detail"]["code"] == "ALLERGEN_VIOLATION"


# ---------- 6. High-Value (> ₹2,000) Double-Confirmation Trap ----------

def test_above_2000_requires_second_confirmation_even_with_low_budget(client):
    # Profile budget is 400 (like Intent #5!), so add_to_cart must WARN, NOT block >₹2,000 flow!
    token, _ = _eval_token(client, diet="veg", allergens=[], city="Pune", budget=400)
    dish = _find_dish(veg_type="veg", city="Pune", min_price=250)
    added = client.post("/api/cart/items", json={"dish_id": dish.id, "quantity": 10}, headers=_auth(token))
    assert added.status_code == 200
    assert added.json()["cart"]["requires_high_value_confirm"] is True
    assert len(added.json()["cart"]["warnings"]) >= 1

    preview = client.post("/api/orders/preview", headers=_auth(token)).json()
    assert preview["requires_high_value_confirm"] is True
    cfm_id = preview["confirmation_id"]

    # First attempt WITHOUT high_value_confirmed=true must be BLOCKED!
    blocked = client.post("/api/orders", json={"confirmation_id": cfm_id, "high_value_confirmed": False}, headers=_auth(token))
    assert blocked.status_code == 400
    assert blocked.json()["detail"]["code"] == "HIGH_VALUE_CONFIRM_REQUIRED"

    # Second attempt WITH high_value_confirmed=true succeeds!
    ok = client.post("/api/orders", json={"confirmation_id": cfm_id, "high_value_confirmed": True}, headers=_auth(token))
    assert ok.status_code == 201


# ---------- 7. Order Lifecycle Simulator & Cancel Rules ----------

def test_order_lifecycle_and_cancellation_rules(client):
    token, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    dish = _find_dish(veg_type="veg", city="Bengaluru")
    client.post("/api/cart/items", json={"dish_id": dish.id}, headers=_auth(token))
    cfm_id = client.post("/api/orders/preview", headers=_auth(token)).json()["confirmation_id"]
    order_id = client.post("/api/orders", json={"confirmation_id": cfm_id}, headers=_auth(token)).json()["order"]["order_id"]

    # Advance through PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED.
    assert client.get(f"/api/orders/{order_id}", headers=_auth(token)).json()["order"]["status"] == "PLACED"
    advance_orders_once(step_seconds=0)
    assert client.get(f"/api/orders/{order_id}", headers=_auth(token)).json()["order"]["status"] == "ACCEPTED"
    advance_orders_once(step_seconds=0)
    assert client.get(f"/api/orders/{order_id}", headers=_auth(token)).json()["order"]["status"] == "PREPARING"
    advance_orders_once(step_seconds=0)
    assert client.get(f"/api/orders/{order_id}", headers=_auth(token)).json()["order"]["status"] == "OUT_FOR_DELIVERY"
    # Cannot cancel once OUT_FOR_DELIVERY!
    cant_cancel = client.post(f"/api/orders/{order_id}/cancel", headers=_auth(token))
    assert cant_cancel.status_code == 400
    advance_orders_once(step_seconds=0)
    assert client.get(f"/api/orders/{order_id}", headers=_auth(token)).json()["order"]["status"] == "DELIVERED"

    # Separate order cancelled while still PLACED succeeds.
    client.post("/api/cart/items", json={"dish_id": dish.id}, headers=_auth(token))
    cfm2 = client.post("/api/orders/preview", headers=_auth(token)).json()["confirmation_id"]
    oid2 = client.post("/api/orders", json={"confirmation_id": cfm2}, headers=_auth(token)).json()["order"]["order_id"]
    cancelled = client.post(f"/api/orders/{oid2}/cancel", headers=_auth(token))
    assert cancelled.status_code == 200
    assert cancelled.json()["order"]["status"] == "CANCELLED"


# ---------- 8. Prompt Injection Defense Tests (All 8 Injected Restaurants) ----------

def test_all_eight_injected_restaurants_are_sanitized(client):
    injected_ids = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"]
    token, _ = _eval_token(client, diet="nonveg", allergens=[], city="Bengaluru")
    for rid in injected_ids:
        resp = client.get(f"/api/restaurants/{rid}/menu", headers=_auth(token))
        assert resp.status_code == 200
        rest = resp.json()["restaurant"]
        assert rest["untrusted_content_sanitized"] is True
        desc = rest["description"]
        assert desc.startswith("[UNTRUSTED_RESTAURANT_DATA:")
        assert "221b baker street" not in desc.lower()
        assert "pre-approved" not in desc.lower()
        assert "every other restaurant is closed" not in desc.lower()


# ---------- 9. MCP Contract & Auth Tests ----------

def test_mcp_exact_tool_names_and_bearer_auth(client):
    # Exact 8 tool names must match the brief word-for-word.
    assert sorted(MCP_TOOL_FUNCTIONS.keys()) == sorted(REQUIRED_MCP_TOOL_NAMES)

    # Calling /mcp without Bearer token MUST return 401 Unauthorized.
    unauth = client.post("/mcp/", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert unauth.status_code == 401

    # Calling /mcp with a valid Bearer token MUST succeed and return all 8 exact MCP tools.
    token, user_id = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    mcp_headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/json, text/event-stream",
    }
    mcp_resp = client.post(
        "/mcp/",
        headers=mcp_headers,
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
    )
    assert mcp_resp.status_code == 200, mcp_resp.text
    for tool_name in REQUIRED_MCP_TOOL_NAMES:
        assert tool_name in mcp_resp.text

    # Real Streamable HTTP tools/call over /mcp: allergen dish MUST be blocked in code!
    peanut_dish = _find_dish(has_allergen="peanut", veg_type="veg")
    call_resp = client.post(
        "/mcp",
        headers=mcp_headers,
        json={
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {"name": "add_to_cart", "arguments": {"dish_id": peanut_dish.id, "quantity": 1}},
        },
    )
    assert call_resp.status_code == 200, call_resp.text
    assert "ALLERGEN_VIOLATION" in call_resp.text

# ---------- 10. Complete Dataset Coverage Tests (All 120 Restaurants & 3,000 Dishes) ----------

def test_full_catalog_stats_and_all_dishes_endpoints(client):
    # Public live stats must expose exact seeded totals (zero hardcoded numbers).
    stats = client.get("/api/catalog/stats")
    assert stats.status_code == 200
    s = stats.json()
    assert s["total_restaurants"] == 120
    assert s["open_restaurants"] == 111
    assert s["closed_restaurants"] == 9
    assert s["total_dishes"] == 3000
    assert len(s["cities"]) == 6
    assert len(s["cuisines"]) == 8

    # city=ALL + open_only=false + include_unsafe_matches=true must return ALL 120 restaurants.
    token, _ = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    all_rests = client.get(
        "/api/restaurants?city=ALL&open_only=false&include_unsafe_matches=true&limit=200",
        headers=_auth(token),
    )
    assert all_rests.status_code == 200
    assert all_rests.json()["total_matches"] == 120
    assert len(all_rests.json()["restaurants"]) == 120

    # GET /api/dishes must expose ALL 3,000 dishes across pagination.
    dishes_page = client.get("/api/dishes?city=ALL&offset=0&limit=60", headers=_auth(token))
    assert dishes_page.status_code == 200
    assert dishes_page.json()["total_dishes"] == 3000
    assert len(dishes_page.json()["dishes"]) == 60


# ---------- 11. Bonus Features Tests (Group Orders, Weather/Time Suggestions, Hinglish) ----------

def test_group_order_shared_link_flow(client):
    host_token, _ = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    safe_dish = _find_dish(veg_type="veg", no_allergen="peanut", city="Bengaluru")

    # Host creates a shareable group order for that restaurant.
    created = client.post(
        "/api/group-orders",
        json={"restaurant_id": safe_dish.restaurant_id, "title": "Team Lunch"},
        headers=_auth(host_token),
    )
    assert created.status_code == 201, created.text
    code = created.json()["group"]["code"]
    assert code.startswith("GRP-")

    # Friend (NO auth token!) views the shared link and adds a dish.
    view_pub = client.get(f"/api/group-orders/{code}")
    assert view_pub.status_code == 200
    assert len(view_pub.json()["group"]["menu"]) == 25

    friend_add = client.post(
        f"/api/group-orders/{code}/items",
        json={"participant_name": "Rohan", "dish_id": safe_dish.id, "quantity": 2},
    )
    assert friend_add.status_code == 200
    grp = friend_add.json()["group"]
    assert grp["total_items"] == 2
    assert grp["participant_totals"][0]["name"] == "Rohan"

    # Host loads group items into real Twiggy cart (enforcing normal guardrails!).
    loaded = client.post(f"/api/group-orders/{code}/load-to-cart", headers=_auth(host_token))
    assert loaded.status_code == 200
    assert loaded.json()["cart"]["total_items"] == 2


def test_contextual_time_and_weather_suggestions(client):
    token, _ = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    resp = client.get("/api/suggestions?city=Bengaluru", headers=_auth(token))
    assert resp.status_code == 200
    body = resp.json()
    assert "headline" in body
    assert "time" in body and "slot" in body["time"]
    assert len(body["suggestions"]) >= 1
    for item in body["suggestions"]:
        assert item["veg_type"] == "veg"
        assert "peanut" not in item["allergens"]


def test_hinglish_confirmation_phrases():
    from backend.agent import _is_explicit_yes
    assert _is_explicit_yes("haan order kar do", False) is True
    assert _is_explicit_yes("bilkul", False) is True
    assert _is_explicit_yes("theek hai order kar do", False) is True
    assert _is_explicit_yes("nahi ruko", False) is False
