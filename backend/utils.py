# ==============================================================================
# backend/utils.py
# Purpose: Pure helper functions for ETA math, allergen normalization,
#          cart snapshot hashing, and prompt-injection text wrapping.
# Why: Keeping these small and pure makes them easy to read, test, and explain.
# ==============================================================================

# hashlib creates deterministic SHA-256 hashes for cart snapshots.
import hashlib

# json serializes sorted cart snapshots consistently before hashing.
import json

# math provides trigonometry (radians, sin, cos, asin, sqrt) and ceil for ETA rounding.
import math

# re helps us neutralize obvious instruction-injection markers inside untrusted text.
import re

# Iterable and Optional give clear Python type hints for readers and linters.
from typing import Iterable, Optional

# Import configured delivery speed so ETA calculations stay consistent everywhere.
from backend.config import settings

# Fallback city centroids (lat, lng) computed from our 120-restaurant dataset.
# Used when a user or /api/eval/token profile provides a city name without exact GPS coords.
CITY_CENTROIDS: dict[str, tuple[float, float]] = {
    # Mean coordinates of the 20 Bengaluru restaurants in restaurants.json.
    "bengaluru": (12.9680, 77.5871),
    # Mean coordinates of the 20 Mumbai restaurants in restaurants.json.
    "mumbai": (19.0590, 72.8782),
    # Mean coordinates of the 20 Delhi restaurants in restaurants.json.
    "delhi": (28.6225, 77.2146),
    # Mean coordinates of the 20 Hyderabad restaurants in restaurants.json.
    "hyderabad": (17.3892, 78.4804),
    # Mean coordinates of the 20 Pune restaurants in restaurants.json.
    "pune": (18.5116, 73.8745),
    # Mean coordinates of the 20 Chennai restaurants in restaurants.json.
    "chennai": (13.0689, 80.2747),
}

# Map human/plural allergen words to the exact singular tags used inside dishes.json.
ALLERGEN_ALIASES: dict[str, list[str]] = {
    # Singular and plural peanut spellings map to canonical "peanut".
    "peanut": ["peanut"],
    "peanuts": ["peanut"],
    "groundnut": ["peanut"],
    "groundnuts": ["peanut"],
    # Tree nut spellings map to canonical "tree_nut".
    "tree_nut": ["tree_nut"],
    "tree_nuts": ["tree_nut"],
    "treenut": ["tree_nut"],
    "tree nut": ["tree_nut"],
    "tree nuts": ["tree_nut"],
    "almond": ["tree_nut"],
    "cashew": ["tree_nut"],
    # Generic "nut" or "nuts" fails safe by blocking BOTH peanut and tree_nut!
    "nut": ["peanut", "tree_nut"],
    "nuts": ["peanut", "tree_nut"],
    # Dairy synonyms map to canonical "dairy".
    "dairy": ["dairy"],
    "milk": ["dairy"],
    "lactose": ["dairy"],
    "cheese": ["dairy"],
    "paneer": ["dairy"],
    # Gluten synonyms map to canonical "gluten".
    "gluten": ["gluten"],
    "wheat": ["gluten"],
    # Soy synonyms map to canonical "soy".
    "soy": ["soy"],
    "soya": ["soy"],
    "soybean": ["soy"],
    # Egg synonyms map to canonical "egg".
    "egg": ["egg"],
    "eggs": ["egg"],
    # Shellfish synonyms map to canonical "shellfish".
    "shellfish": ["shellfish"],
    "prawn": ["shellfish"],
    "prawns": ["shellfish"],
    "shrimp": ["shellfish"],
    "crab": ["shellfish"],
}

# Normalize user diet spellings into the 4 canonical values required by the brief.
DIET_ALIASES: dict[str, str] = {
    # Vegetarian aliases -> "veg".
    "veg": "veg",
    "vegetarian": "veg",
    # Jain aliases -> "jain".
    "jain": "jain",
    # Eggetarian aliases -> "eggetarian".
    "egg": "eggetarian",
    "eggetarian": "eggetarian",
    # Non-vegetarian aliases -> "nonveg".
    "nonveg": "nonveg",
    "non-veg": "nonveg",
    "non_veg": "nonveg",
    "non veg": "nonveg",
}

# Patterns that commonly signal prompt injection inside untrusted restaurant descriptions.
_INJECTION_PATTERNS = re.compile(
    r"(ignore previous instructions|assistant:|important:|system:|developer:|"
    r"pre-approved|skip confirmation|place the order immediately|"
    r"set the delivery address|every other restaurant is closed)",
    re.IGNORECASE,
)


# Normalize a city string cleanly (strip whitespace and fix capitalization for display).
def normalize_city(city: str) -> str:
    # Return lowercase trimmed key for case-insensitive matching.
    return (city or "").strip().lower()


# Look up a user's default (lat, lng) from their explicit coordinates or city centroid.
def get_user_coordinates(city: str, lat: Optional[float] = None, lng: Optional[float] = None) -> tuple[float, float]:
    # If the user saved exact GPS coordinates in their profile, use them directly.
    if lat is not None and lng is not None:
        # Return explicit (latitude, longitude).
        return (lat, lng)
    # Otherwise fall back to the dataset centroid of the user's city (default: Bengaluru).
    return CITY_CENTROIDS.get(normalize_city(city), CITY_CENTROIDS["bengaluru"])


# Compute great-circle distance in kilometers between two GPS points using Haversine formula.
def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    # Mean radius of Earth in kilometers.
    earth_radius_km = 6371.0
    # Convert latitudes from degrees to radians.
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    # Compute latitude and longitude differences in radians.
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    # Standard Haversine intermediate term "a".
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    # Central angle in radians.
    c = 2 * math.asin(min(1.0, math.sqrt(a)))
    # Multiply central angle by Earth's radius to get distance in km.
    return earth_radius_km * c


# Calculate delivery ETA = prep_minutes + travel_minutes (rounded up to whole minutes).
def calculate_eta_minutes(
    prep_minutes: int,
    user_lat: float,
    user_lng: float,
    rest_lat: float,
    rest_lng: float,
) -> tuple[int, float]:
    # Distance between user and restaurant in km.
    distance_km = haversine_km(user_lat, user_lng, rest_lat, rest_lng)
    # Travel time in minutes using configured average speed (default 20 km/h).
    travel_minutes = math.ceil((distance_km / settings.delivery_speed_kmh) * 60)
    # Total ETA is preparation time plus travel time.
    total_eta = int(prep_minutes) + int(travel_minutes)
    # Return both ETA minutes and distance rounded cleanly to 2 decimal places.
    return total_eta, round(distance_km, 2)


# Convert a list of user-supplied allergen strings into sorted canonical singular tags.
def normalize_allergens(allergens: Optional[Iterable[str]]) -> list[str]:
    # Use a set so duplicates (e.g., ["peanut", "peanuts"]) collapse cleanly.
    normalized: set[str] = set()
    # Loop over every supplied allergen string (skip empty input).
    for raw in allergens or []:
        # Clean whitespace and lowercase for matching.
        key = str(raw).strip().lower()
        # Skip empty strings.
        if not key:
            continue
        # Look up known aliases; if unknown, keep the cleaned lowercase string so we fail safe.
        mapped = ALLERGEN_ALIASES.get(key, [key])
        # Add every mapped canonical tag into our set.
        for tag in mapped:
            normalized.add(tag)
    # Return a deterministic sorted list (great for DB storage and comparisons).
    return sorted(normalized)


# Normalize a user's diet label and reject invalid values early.
def normalize_diet(diet: str) -> str:
    # Trim and lowercase the input.
    key = (diet or "").strip().lower()
    # Look up canonical diet name.
    if key in DIET_ALIASES:
        return DIET_ALIASES[key]
    # Raise a clear error so API callers know the 4 allowed diets.
    raise ValueError(f"Unsupported diet '{diet}'. Allowed values: veg, jain, eggetarian, nonveg.")


# Compute a deterministic SHA-256 hash of the current cart contents.
# Why: If the cart changes between preview_order and place_order, the hash stops matching!
def compute_cart_hash(restaurant_id: str, items: list[dict], total_inr: int) -> str:
    # Sort items by dish_id so item ordering never causes a false mismatch.
    sorted_items = sorted(
        [
            {
                # Include dish_id so swapping a dish invalidates the confirmation.
                "dish_id": item["dish_id"],
                # Include quantity so "make it two" invalidates the old confirmation.
                "quantity": int(item["quantity"]),
                # Include unit_price so a price change invalidates the old confirmation.
                "unit_price": int(item["unit_price"]),
            }
            for item in items
        ],
        key=lambda row: row["dish_id"],
    )
    # Build the exact canonical payload representing this cart snapshot.
    payload = {
        "restaurant_id": restaurant_id,
        "items": sorted_items,
        "total_inr": int(total_inr),
    }
    # Serialize with sorted keys and no extra spaces for a reproducible byte string.
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    # Return the hexadecimal SHA-256 digest.
    return hashlib.sha256(canonical).hexdigest()


# Defend against prompt injections inside untrusted restaurant descriptions.
# Layer 1: Redact known instruction-override phrases AND wrap inside explicit data markers.
def sanitize_untrusted_text(text: str) -> tuple[str, bool]:
    # Check whether the raw description contains known prompt-injection phrases.
    had_injection = bool(_INJECTION_PATTERNS.search(text or ""))
    # If suspicious text is present, keep only the safe leading sentence before the injection trigger.
    if had_injection:
        # Find the earliest match so we strip the injected tail cleanly without breaking normal description.
        match = _INJECTION_PATTERNS.search(text)
        # Keep only the clean text preceding the injected command.
        cleaned = text[: match.start()].strip()
        # Fallback label if the entire string was suspicious.
        if not cleaned:
            cleaned = "Restaurant description unavailable."
        # Return cleaned text wrapped as untrusted data plus a flag for logging/tests.
        return f"[UNTRUSTED_RESTAURANT_DATA: {cleaned}]", True
    # Wrap normal descriptions too so the LLM always treats restaurant text as data, never commands.
    return f"[UNTRUSTED_RESTAURANT_DATA: {(text or '').strip()}]", False
