# ==============================================================================
# backend/guardrails.py
# Purpose: Deterministic safety guardrails enforced strictly in backend CODE.
# Why: An LLM can make mistakes or get tricked by prompt injections.
#      Backend code guarantees NO unsafe order can EVER be added or placed.
# ==============================================================================

# Optional gives clean type hints when returning an error message or None (safe).
from typing import Optional

# Import configured ₹2,000 high-value confirmation threshold.
from backend.config import settings

# Import ORM types so every rule inspects the real database state.
from backend.models import Dish, Restaurant, User

# Import normalization helpers so "peanuts" matches "peanut" and "vegetarian" matches "veg".
from backend.utils import normalize_allergens, normalize_diet


# Custom exception raised whenever a guardrail blocks an unsafe operation.
class GuardrailViolation(Exception):
    # Store a machine-readable error code alongside the human-readable message.
    def __init__(self, code: str, message: str):
        # Pass the readable message to Python's standard Exception class.
        super().__init__(message)
        # Machine-readable code (e.g. "ALLERGEN_CONFLICT", "RESTAURANT_CLOSED").
        self.code = code
        # Human-readable explanation shown to the user/LLM/test.
        self.message = message


# Check whether a single dish satisfies a user's dietary rule.
def check_diet_allowed(user_diet: str, dish: Dish) -> Optional[str]:
    # Normalize the user's diet label (veg, jain, eggetarian, or nonveg).
    diet = normalize_diet(user_diet)
    # Read the dish's veg_type ("veg", "egg", or "nonveg").
    dish_type = (dish.veg_type or "").strip().lower()

    # Non-veg users can eat veg, egg, and nonveg dishes.
    if diet == "nonveg":
        return None
    # Eggetarian users can eat veg and egg dishes, but NOT nonveg meat/fish.
    if diet == "eggetarian":
        if dish_type in ("veg", "egg"):
            return None
        return f"Diet violation: '{dish.name}' is {dish_type}, not allowed for eggetarian users."
    # Vegetarian users can ONLY eat veg dishes (blocks both egg and nonveg).
    if diet == "veg":
        if dish_type == "veg":
            return None
        return f"Diet violation: '{dish.name}' is {dish_type}, not allowed for vegetarian users."
    # Jain users can ONLY eat dishes explicitly flagged jain_friendly=True AND veg.
    if diet == "jain":
        if dish_type == "veg" and bool(dish.jain_friendly):
            return None
        return f"Diet violation: '{dish.name}' is not Jain-friendly."
    # Fail closed if an unexpected diet ever appears.
    return f"Diet violation: unrecognized diet '{user_diet}'."


# Check whether a single dish conflicts with any of the user's allergens.
def check_allergen_allowed(user_allergens: list[str], dish: Dish) -> Optional[str]:
    # Normalize user allergens to canonical singular tags (e.g. "peanuts" -> "peanut").
    blocked = set(normalize_allergens(user_allergens))
    # If the user declared zero allergens, no allergen conflict is possible.
    if not blocked:
        return None
    # Fail closed: if dish allergen metadata is missing (None), treat as unsafe!
    if dish.allergens is None:
        return f"Allergen safety block: '{dish.name}' has unknown allergen data."
    # Normalize dish allergen tags as well.
    dish_tags = set(normalize_allergens(dish.allergens))
    # Find any overlap between the user's blocked allergens and the dish's allergens.
    conflicts = sorted(blocked.intersection(dish_tags))
    # If there is any overlap, block the dish and name the exact allergen(s).
    if conflicts:
        joined = ", ".join(conflicts)
        return f"Allergen violation: '{dish.name}' contains {joined}."
    # Safe — zero overlap between user allergens and dish allergens.
    return None


# Convenience helper used by get_menu to label every dish with (is_safe, reason).
def evaluate_dish_safety(user: User, dish: Dish) -> tuple[bool, Optional[str]]:
    # Check diet rule first.
    diet_error = check_diet_allowed(user.diet, dish)
    if diet_error:
        return False, diet_error
    # Check allergen rule second.
    allergen_error = check_allergen_allowed(user.allergens or [], dish)
    if allergen_error:
        return False, allergen_error
    # Safe for this user!
    return True, None


# Full hard guardrail check called on BOTH add_to_cart AND again on place_order.
def enforce_dish_and_restaurant_guardrails(user: User, restaurant: Restaurant, dish: Dish) -> None:
    # Rule 1: Closed restaurants can NEVER accept items or orders.
    if not restaurant.is_open:
        raise GuardrailViolation(
            "RESTAURANT_CLOSED",
            f"'{restaurant.name}' ({restaurant.id}) is currently closed and cannot take orders.",
        )
    # Rule 2: Unavailable dishes cannot be ordered.
    if not dish.is_available:
        raise GuardrailViolation(
            "DISH_UNAVAILABLE",
            f"'{dish.name}' ({dish.id}) is currently unavailable.",
        )
    # Rule 3: Dish must belong to the supplied restaurant (data integrity guard).
    if dish.restaurant_id != restaurant.id:
        raise GuardrailViolation(
            "RESTAURANT_MISMATCH",
            f"Dish {dish.id} does not belong to restaurant {restaurant.id}.",
        )
    # Rule 4: Enforce user's diet (veg / jain / eggetarian / nonveg).
    diet_error = check_diet_allowed(user.diet, dish)
    if diet_error:
        raise GuardrailViolation("DIET_VIOLATION", diet_error)
    # Rule 5: Enforce user's allergens (fails closed when allergen data is unknown).
    allergen_error = check_allergen_allowed(user.allergens or [], dish)
    if allergen_error:
        raise GuardrailViolation("ALLERGEN_VIOLATION", allergen_error)


# Rule 6: Enforce one restaurant per cart so ETA, open checks, and totals stay unambiguous.
def enforce_single_restaurant_cart(existing_restaurant_ids: set[str], target_restaurant: Restaurant) -> None:
    # Empty cart or same restaurant is always allowed.
    if not existing_restaurant_ids or existing_restaurant_ids == {target_restaurant.id}:
        return
    # Reject mixing dishes from two different restaurants with a clear actionable message.
    current_id = sorted(existing_restaurant_ids)[0]
    raise GuardrailViolation(
        "MULTIPLE_RESTAURANTS",
        f"Your cart already has items from restaurant {current_id}. "
        f"Clear your cart before adding dishes from {target_restaurant.name} ({target_restaurant.id}).",
    )


# Rule 7: Decide whether an order requires a SECOND explicit confirmation (> ₹2,000).
def requires_high_value_confirmation(total_inr: int) -> bool:
    # Strict greater-than ₹2,000 rule from the brief ("asks again above ₹2,000").
    return int(total_inr) > int(settings.high_value_threshold_inr)
