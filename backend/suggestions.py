# ==============================================================================
# backend/suggestions.py
# Purpose: Generate smart dish recommendations based on:
#            1. Current time of day in India (IST)
#            2. Real live weather from Open-Meteo (100% free, NO API key!)
#               with graceful fallback to time-of-day only if offline.
#            3. Strictly safe dishes matching the authenticated user's diet & allergens!
# ==============================================================================

# datetime, timedelta, and timezone compute accurate IST (UTC+05:30) time slot.
from datetime import datetime, timedelta, timezone

# time caches live weather fetches briefly so discovery stays blazing fast.
import time

# Optional gives clean type hints.
from typing import Optional

# httpx fetches free Open-Meteo live weather JSON with a tight timeout.
import httpx

# Session queries our real 120 restaurants & 3,000 dishes.
from sqlalchemy.orm import Session

# Reuse deterministic safety checks and ETA calculation.
from backend.guardrails import evaluate_dish_safety
from backend.models import Dish, Restaurant, User
from backend.utils import calculate_eta_minutes, get_user_coordinates, normalize_city

# In-memory cache mapping city_key -> (fetched_at_epoch, weather_dict).
_WEATHER_CACHE: dict[str, tuple[float, dict]] = {}
_WEATHER_CACHE_TTL_SECONDS = 900  # 15 minutes

# Human-readable labels for standard WMO weather codes returned by Open-Meteo.
_WMO_CODES: dict[int, tuple[str, str]] = {
    0: ("Clear Sky", "clear"),
    1: ("Mostly Clear", "clear"),
    2: ("Partly Cloudy", "cloudy"),
    3: ("Overcast", "cloudy"),
    45: ("Foggy", "cool"),
    48: ("Misty", "cool"),
    51: ("Light Drizzle", "rainy"),
    53: ("Drizzle", "rainy"),
    55: ("Heavy Drizzle", "rainy"),
    61: ("Light Rain", "rainy"),
    63: ("Rainy", "rainy"),
    65: ("Heavy Rain", "rainy"),
    80: ("Rain Showers", "rainy"),
    81: ("Showers", "rainy"),
    82: ("Heavy Showers", "rainy"),
    95: ("Thunderstorm", "rainy"),
}


# Return current time slot in India Standard Time (UTC+05:30).
def get_ist_time_context() -> dict:
    ist = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist)
    hour = now_ist.hour
    if 6 <= hour < 11:
        return {"slot": "breakfast", "label": "Morning Breakfast", "time": now_ist.strftime("%I:%M %p IST")}
    if 11 <= hour < 16:
        return {"slot": "lunch", "label": "Lunch Hour", "time": now_ist.strftime("%I:%M %p IST")}
    if 16 <= hour < 19:
        return {"slot": "snacks", "label": "Evening Cravings", "time": now_ist.strftime("%I:%M %p IST")}
    if 19 <= hour < 23:
        return {"slot": "dinner", "label": "Dinner Time", "time": now_ist.strftime("%I:%M %p IST")}
    return {"slot": "late_night", "label": "Late-Night Bites", "time": now_ist.strftime("%I:%M %p IST")}


# Fetch live current weather for a city centroid from Open-Meteo (free, no key needed).
def fetch_city_weather(city: str) -> dict:
    key = normalize_city(city or "Bengaluru")
    now_ts = time.time()
    # Return cached weather if still fresh.
    cached = _WEATHER_CACHE.get(key)
    if cached and (now_ts - cached[0]) < _WEATHER_CACHE_TTL_SECONDS:
        return cached[1]

    lat, lng = get_user_coordinates(city or "Bengaluru")
    try:
        resp = httpx.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": lat,
                "longitude": lng,
                "current": "temperature_2m,weather_code,is_day",
            },
            timeout=2.5,
        )
        resp.raise_for_status()
        current = resp.json().get("current", {})
        temp_c = round(float(current.get("temperature_2m", 27.0)), 1)
        code = int(current.get("weather_code", 1))
        condition, mood = _WMO_CODES.get(code, ("Pleasant", "clear"))
        # Refine mood by real temperature so hot afternoons suggest cool treats!
        if mood != "rainy":
            if temp_c >= 31:
                mood = "hot"
            elif temp_c <= 20:
                mood = "cool"
        weather = {
            "city": city or "Bengaluru",
            "temp_c": temp_c,
            "condition": condition,
            "mood": mood,
            "is_live": True,
        }
    except Exception:
        # Clean graceful fallback if external weather service is unreachable.
        weather = {
            "city": city or "Bengaluru",
            "temp_c": None,
            "condition": "Pleasant Weather",
            "mood": "clear",
            "is_live": False,
        }

    _WEATHER_CACHE[key] = (now_ts, weather)
    return weather


# Score each safe dish based on real time-of-day + weather mood.
def _score_dish(dish: Dish, rest: Restaurant, slot: str, mood: str) -> tuple[int, str]:
    score = int(round(dish.rating * 10))
    reason = "Popular right now"
    name = dish.name.lower()
    cuisine = rest.cuisine.lower()

    # Weather-first cravings!
    if mood == "rainy":
        if any(k in name for k in ["pakora", "bhature", "sambar", "vada", "pav", "noodle", "manchurian", "masala", "curry", "soup"]):
            score += 45
            reason = "Cozy comfort pick for rainy weather"
        if dish.spice_level >= 3:
            score += 15
    elif mood == "hot":
        if cuisine in ("desserts", "healthy") or any(k in name for k in ["salad", "custard", "rasmalai", "fruit", "sprouts", "quinoa", "lassi"]):
            score += 45
            reason = "Light & refreshing for warm weather"
    elif mood == "cool":
        if any(k in name for k in ["butter", "makhani", "biryani", "paratha", "rogan", "chettinad", "kadai", "khichdi"]):
            score += 40
            reason = "Warm & hearty for cool weather"

    # Time-of-day cravings!
    if slot == "breakfast":
        if any(k in name for k in ["idli", "dosa", "upma", "vada", "paratha", "khichdi", "sprouts", "poha"]):
            score += 40
            reason = "Fresh pick for morning breakfast"
    elif slot == "lunch":
        if any(k in name for k in ["biryani", "thali", "dal", "paneer", "rice", "bowl", "salad"]):
            score += 35
            reason = "Filling favourite for lunch hour"
    elif slot == "snacks":
        if cuisine == "street food" or any(k in name for k in ["chaat", "puri", "pav", "dabeli", "roll", "brownie", "chikki", "vada"]):
            score += 40
            reason = "Crispy bite for evening cravings"
    elif slot == "dinner":
        if any(k in name for k in ["biryani", "butter", "makhani", "kadai", "curry", "fried rice", "noodle", "rogan"]):
            score += 35
            reason = "Chef favourite for dinner tonight"
    elif slot == "late_night":
        if rest.open_hours == "18:00-02:00":
            score += 50
            reason = "Open late for midnight cravings"
        if any(k in name for k in ["biryani", "noodle", "roll", "fried rice", "brownie"]):
            score += 25

    return score, reason


# Build real personalized contextual suggestions for the authenticated user.
def get_contextual_suggestions_service(db: Session, user: User, city: Optional[str] = None) -> dict:
    # Default to user's home city if "ALL" or blank is supplied.
    target_city = user.city if (not city or city.strip().upper() == "ALL") else city.strip()
    time_ctx = get_ist_time_context()
    weather = fetch_city_weather(target_city)
    user_lat, user_lng = get_user_coordinates(target_city, user.lat, user.lng)

    # Search open restaurants in the target city first (fallback to any open restaurant if empty).
    city_key = normalize_city(target_city)
    open_rests = [r for r in db.query(Restaurant).filter(Restaurant.is_open.is_(True)).all() if normalize_city(r.city) == city_key]
    if not open_rests:
        open_rests = db.query(Restaurant).filter(Restaurant.is_open.is_(True)).all()
    rest_map = {r.id: r for r in open_rests}

    scored: list[tuple[int, dict]] = []
    for dish in db.query(Dish).filter(Dish.restaurant_id.in_(list(rest_map.keys())), Dish.is_available.is_(True)).all():
        # Strictly respect user's diet and allergens!
        is_safe, _ = evaluate_dish_safety(user, dish)
        if not is_safe:
            continue
        rest = rest_map[dish.restaurant_id]
        score, reason = _score_dish(dish, rest, time_ctx["slot"], weather["mood"])
        eta_min, dist_km = calculate_eta_minutes(dish.prep_minutes, user_lat, user_lng, rest.lat, rest.lng)
        scored.append(
            (
                score,
                {
                    "id": dish.id,
                    "name": dish.name,
                    "restaurant_id": rest.id,
                    "restaurant_name": rest.name,
                    "city": rest.city,
                    "cuisine": rest.cuisine,
                    "veg_type": dish.veg_type,
                    "jain_friendly": dish.jain_friendly,
                    "spice_level": dish.spice_level,
                    "allergens": list(dish.allergens or []),
                    "price": dish.price,
                    "prep_minutes": dish.prep_minutes,
                    "eta_minutes": eta_min,
                    "distance_km": dist_km,
                    "rating": dish.rating,
                    "reason": reason,
                },
            )
        )

    # Sort best matches first and avoid duplicate dish names so variety feels curated.
    scored.sort(key=lambda pair: (-pair[0], pair[1]["eta_minutes"]))
    picked: list[dict] = []
    seen_names: set[str] = set()
    for _, item in scored:
        base_name = item["name"].split("(")[0].strip().lower()
        if base_name in seen_names:
            continue
        seen_names.add(base_name)
        picked.append(item)
        if len(picked) >= 8:
            break

    # Build warm headline combining time slot & live weather.
    if weather["temp_c"] is not None:
        headline = f"{time_ctx['label']} · {weather['temp_c']}°C & {weather['condition']} in {target_city}"
    else:
        headline = f"{time_ctx['label']} picks in {target_city}"

    return {
        "headline": headline,
        "time": time_ctx,
        "weather": weather,
        "suggestions": picked,
    }
