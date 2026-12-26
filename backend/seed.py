# ==============================================================================
# backend/seed.py
# Purpose: Idempotently load the 120 restaurants, 3,000 dishes, and 3 demo users
#          into PostgreSQL on startup — preserving exact dataset IDs (R001, D0001).
# Why: Re-running this script or restarting the server never duplicates rows.
# ==============================================================================

# json reads restaurants.json and dishes.json from the data/ folder.
import json

# Session lets us insert or skip rows safely in one transaction.
from sqlalchemy.orm import Session

# Import DATA_DIR so paths work identically on Windows and Linux.
from backend.config import DATA_DIR

# Import ORM models and password hashing helper.
from backend.models import Dish, Restaurant, User
from backend.security import hash_password
from backend.utils import normalize_allergens

# Pre-configured demo accounts for easy manual testing and README documentation.
DEMO_USERS = [
    {
        # Fixed ID keeps demo accounts consistent even across ephemeral serverless containers.
        "id": "demo-veg-user",
        # Demo user 1: vegetarian with peanut allergy in Bengaluru.
        "email": "veg.demo@twiggy.app",
        "name": "Aarav (Veg, Peanut Allergy)",
        "password": "password123",
        "city": "Bengaluru",
        "address": "MG Road, Indiranagar, Bengaluru",
        "diet": "veg",
        "allergens": ["peanut"],
        "default_budget": 500,
    },
    {
        "id": "demo-jain-user",
        # Demo user 2: Jain user with gluten allergy in Mumbai.
        "email": "jain.demo@twiggy.app",
        "name": "Diya (Jain, Gluten Allergy)",
        "password": "password123",
        "city": "Mumbai",
        "address": "Bandra West, Mumbai",
        "diet": "jain",
        "allergens": ["gluten"],
        "default_budget": 600,
    },
    {
        "id": "demo-nonveg-user",
        # Demo user 3: non-veg user with shellfish allergy in Chennai.
        "email": "nonveg.demo@twiggy.app",
        "name": "Karthik (Non-Veg, Shellfish Allergy)",
        "password": "password123",
        "city": "Chennai",
        "address": "T. Nagar, Chennai",
        "diet": "nonveg",
        "allergens": ["shellfish"],
        "default_budget": 800,
    },
]


# Seed restaurants, dishes, and demo users only if they are missing.
def seed_database(db: Session) -> dict[str, int]:
    # Track how many rows we inserted for helpful startup logs.
    counts = {"restaurants_added": 0, "dishes_added": 0, "users_added": 0}

    # Only load restaurants if the table does not already contain all 120 rows.
    existing_restaurant_count = db.query(Restaurant).count()
    if existing_restaurant_count == 0:
        # Read restaurants.json from disk with UTF-8 encoding.
        with open(DATA_DIR / "restaurants.json", encoding="utf-8") as fh:
            restaurants_data = json.load(fh)
        # Insert every restaurant keeping its original ID (R001..R120).
        for row in restaurants_data:
            db.add(
                Restaurant(
                    id=row["id"],
                    name=row["name"],
                    city=row["city"],
                    cuisine=row["cuisine"],
                    # Store raw description in DB; sanitize when returning to LLMs/clients.
                    description=row.get("description", ""),
                    lat=float(row["lat"]),
                    lng=float(row["lng"]),
                    rating=float(row["rating"]),
                    open_hours=row.get("open_hours", "10:00-23:00"),
                    is_open=bool(row.get("is_open", True)),
                    price_band=int(row.get("price_band", 2)),
                )
            )
            counts["restaurants_added"] += 1
        # Commit restaurants before dishes so foreign key checks always succeed.
        db.commit()

    # Only load dishes if the table is empty (keeps startup instant on restarts).
    existing_dish_count = db.query(Dish).count()
    if existing_dish_count == 0:
        # Read dishes.json from disk with UTF-8 encoding.
        with open(DATA_DIR / "dishes.json", encoding="utf-8") as fh:
            dishes_data = json.load(fh)
        # Insert every dish keeping its original ID (D0001..D3000).
        for row in dishes_data:
            # Preserve None if allergens key is explicitly missing/null (triggers fail-safe block).
            raw_allergens = row.get("allergens")
            safe_allergens = None if raw_allergens is None else normalize_allergens(raw_allergens)
            db.add(
                Dish(
                    id=row["id"],
                    restaurant_id=row["restaurant_id"],
                    name=row["name"],
                    veg_type=row["veg_type"],
                    jain_friendly=bool(row.get("jain_friendly", False)),
                    # Note: dataset spice_level ranges 0..5 (not just 1..5).
                    spice_level=int(row.get("spice_level", 1)),
                    allergens=safe_allergens,
                    price=int(row["price"]),
                    prep_minutes=int(row.get("prep_minutes", 15)),
                    rating=float(row.get("rating", 4.0)),
                    is_available=True,
                )
            )
            counts["dishes_added"] += 1
        # Commit all 3,000 dishes in one batch transaction.
        db.commit()

    # Ensure the 3 demo users exist so anyone cloning the repo can test immediately.
    for demo in DEMO_USERS:
        exists = db.query(User).filter(User.email == demo["email"]).first()
        if exists is None:
            db.add(
                User(
                    id=demo["id"],
                    email=demo["email"],
                    name=demo["name"],
                    password_hash=hash_password(demo["password"]),
                    city=demo["city"],
                    address=demo["address"],
                    diet=demo["diet"],
                    allergens=normalize_allergens(demo["allergens"]),
                    default_budget=demo["default_budget"],
                    is_eval_user=False,
                )
            )
            counts["users_added"] += 1
    # Commit demo users if any were added.
    db.commit()

    # Return summary counts for startup logging.
    return counts
