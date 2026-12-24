# ==============================================================================
# backend/group_orders.py
# Purpose: Shared-link Group Orders so friends can collaboratively add items
#          without logging in, then the host imports them into their real cart
#          (where ALL normal diet, allergen, confirmation & >₹2,000 rules apply!).
# ==============================================================================

# secrets generates short, clean, hard-to-guess share codes like "GRP-7K4M9Q".
import secrets

# Session queries PostgreSQL / SQLite safely.
from sqlalchemy.orm import Session

# Reuse existing models and safety/cart services so zero logic is duplicated.
from backend.guardrails import evaluate_dish_safety
from backend.models import Dish, GroupOrder, GroupOrderItem, Restaurant, User
from backend.services import add_to_cart_service, clear_cart_service, view_cart_service
from backend.utils import calculate_eta_minutes, get_user_coordinates, sanitize_untrusted_text


# Generate a clean 6-character uppercase share code prefixed with "GRP-".
def _new_group_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    suffix = "".join(secrets.choice(alphabet) for _ in range(6))
    return f"GRP-{suffix}"


# Serialize a GroupOrder with participant subtotals, menu dishes, and host safety flags.
def serialize_group_order(db: Session, group: GroupOrder, include_menu: bool = True) -> dict:
    rest = db.query(Restaurant).filter(Restaurant.id == group.restaurant_id).first()
    host = db.query(User).filter(User.id == group.host_user_id).first()
    user_lat, user_lng = get_user_coordinates(rest.city if rest else "Bengaluru")

    items_out: list[dict] = []
    participant_totals: dict[str, int] = {}
    total_inr = 0
    total_items = 0
    max_prep = 10

    for row in db.query(GroupOrderItem).filter(GroupOrderItem.group_id == group.id).order_by(GroupOrderItem.id.asc()).all():
        dish = db.query(Dish).filter(Dish.id == row.dish_id).first()
        if dish is None:
            continue
        line_total = int(dish.price) * int(row.quantity)
        total_inr += line_total
        total_items += int(row.quantity)
        if dish.prep_minutes > max_prep:
            max_prep = dish.prep_minutes
        participant_totals[row.participant_name] = participant_totals.get(row.participant_name, 0) + line_total
        host_safe, host_note = evaluate_dish_safety(host, dish) if host else (True, None)
        items_out.append(
            {
                "id": row.id,
                "participant_name": row.participant_name,
                "dish_id": dish.id,
                "dish_name": dish.name,
                "veg_type": dish.veg_type,
                "jain_friendly": dish.jain_friendly,
                "spice_level": dish.spice_level,
                "allergens": list(dish.allergens or []),
                "quantity": row.quantity,
                "unit_price": dish.price,
                "line_total": line_total,
                "safe_for_host": host_safe,
                "host_note": host_note,
            }
        )

    eta_min, dist_km = (
        calculate_eta_minutes(max_prep, user_lat, user_lng, rest.lat, rest.lng) if rest else (25, 2.0)
    )
    safe_desc, _ = sanitize_untrusted_text(rest.description) if rest else ("", False)

    payload: dict = {
        "code": group.id,
        "share_path": f"/group/{group.id}",
        "title": group.title,
        "status": group.status,
        "host_name": host.name if host else "Host",
        "restaurant": {
            "id": rest.id,
            "name": rest.name,
            "city": rest.city,
            "cuisine": rest.cuisine,
            "rating": rest.rating,
            "open_hours": rest.open_hours,
            "is_open": rest.is_open,
            "price_band": rest.price_band,
            "description": safe_desc,
            "eta_minutes": eta_min,
            "distance_km": dist_km,
        }
        if rest
        else None,
        "items": items_out,
        "participant_totals": [
            {"name": name, "subtotal_inr": subtotal}
            for name, subtotal in sorted(participant_totals.items())
        ],
        "total_items": total_items,
        "total_inr": total_inr,
    }

    # Include the restaurant's menu so friends opening the shared link can add dishes immediately.
    if include_menu and rest:
        dishes = db.query(Dish).filter(Dish.restaurant_id == rest.id, Dish.is_available.is_(True)).order_by(Dish.rating.desc()).all()
        menu_list: list[dict] = []
        for d in dishes:
            host_safe, host_note = evaluate_dish_safety(host, d) if host else (True, None)
            menu_list.append(
                {
                    "id": d.id,
                    "name": d.name,
                    "veg_type": d.veg_type,
                    "jain_friendly": d.jain_friendly,
                    "spice_level": d.spice_level,
                    "allergens": list(d.allergens or []),
                    "price": d.price,
                    "prep_minutes": d.prep_minutes,
                    "rating": d.rating,
                    "safe_for_host": host_safe,
                    "host_note": host_note,
                }
            )
        payload["menu"] = menu_list

    return payload


# Create a new open shared group order for an open restaurant.
def create_group_order_service(db: Session, host: User, restaurant_id: str, title: str) -> dict:
    rest = db.query(Restaurant).filter(Restaurant.id == restaurant_id.strip().upper()).first()
    if rest is None:
        return {"ok": False, "error": f"Restaurant '{restaurant_id}' not found."}
    if not rest.is_open:
        return {"ok": False, "error": f"'{rest.name}' is currently closed and cannot accept group orders."}

    code = _new_group_code()
    while db.query(GroupOrder).filter(GroupOrder.id == code).first() is not None:
        code = _new_group_code()

    group = GroupOrder(
        id=code,
        host_user_id=host.id,
        title=title.strip() or "Group Feast",
        restaurant_id=rest.id,
        status="OPEN",
    )
    db.add(group)
    db.commit()
    db.refresh(group)
    return {"ok": True, "group": serialize_group_order(db, group)}


# List all group orders hosted by the authenticated user (most recent first).
def list_host_group_orders_service(db: Session, host: User) -> list[dict]:
    groups = (
        db.query(GroupOrder)
        .filter(GroupOrder.host_user_id == host.id)
        .order_by(GroupOrder.created_at.desc())
        .all()
    )
    return [serialize_group_order(db, g, include_menu=False) for g in groups]


# Public lookup so any friend opening /group/{code} sees the live order immediately.
def get_group_order_service(db: Session, code: str) -> dict:
    group = db.query(GroupOrder).filter(GroupOrder.id == code.strip().upper()).first()
    if group is None:
        return {"ok": False, "error": f"Group order '{code}' not found."}
    return {"ok": True, "group": serialize_group_order(db, group, include_menu=True)}


# Allow a friend (no login needed) to add a dish from this group's restaurant.
def add_group_order_item_service(
    db: Session, code: str, participant_name: str, dish_id: str, quantity: int = 1
) -> dict:
    group = db.query(GroupOrder).filter(GroupOrder.id == code.strip().upper()).first()
    if group is None:
        return {"ok": False, "error": f"Group order '{code}' not found."}
    if group.status != "OPEN":
        return {"ok": False, "error": "This group order is no longer accepting new items."}

    rest = db.query(Restaurant).filter(Restaurant.id == group.restaurant_id).first()
    if rest is None or not rest.is_open:
        return {"ok": False, "error": "This restaurant is currently closed."}

    dish = db.query(Dish).filter(Dish.id == dish_id.strip().upper()).first()
    if dish is None or dish.restaurant_id != group.restaurant_id or not dish.is_available:
        return {"ok": False, "error": f"Dish '{dish_id}' is not available in this group order's menu."}

    qty = max(1, min(int(quantity), 25))
    db.add(
        GroupOrderItem(
            group_id=group.id,
            participant_name=participant_name.strip(),
            dish_id=dish.id,
            quantity=qty,
        )
    )
    db.commit()
    return {"ok": True, "group": serialize_group_order(db, group, include_menu=True)}


# Remove a single participant line item from an open group order.
def remove_group_order_item_service(db: Session, code: str, item_id: int) -> dict:
    group = db.query(GroupOrder).filter(GroupOrder.id == code.strip().upper()).first()
    if group is None:
        return {"ok": False, "error": f"Group order '{code}' not found."}
    if group.status != "OPEN":
        return {"ok": False, "error": "This group order is locked."}
    row = (
        db.query(GroupOrderItem)
        .filter(GroupOrderItem.group_id == group.id, GroupOrderItem.id == int(item_id))
        .first()
    )
    if row is None:
        return {"ok": False, "error": "Item not found in this group order."}
    db.delete(row)
    db.commit()
    return {"ok": True, "group": serialize_group_order(db, group, include_menu=True)}


# Move group order items into the host's REAL cart, enforcing EVERY normal guardrail!
def load_group_order_to_cart_service(db: Session, host: User, code: str) -> dict:
    group = db.query(GroupOrder).filter(GroupOrder.id == code.strip().upper()).first()
    if group is None or group.host_user_id != host.id:
        return {"ok": False, "error": "Group order not found for your account."}

    rows = db.query(GroupOrderItem).filter(GroupOrderItem.group_id == group.id).all()
    if not rows:
        return {"ok": False, "error": "No items have been added to this group order yet."}

    # Combine identical dish_ids across friends so cart rows stay clean.
    merged: dict[str, int] = {}
    for row in rows:
        merged[row.dish_id] = merged.get(row.dish_id, 0) + int(row.quantity)

    # Clear host's previous cart before importing the group order.
    clear_cart_service(db, host)

    added: list[str] = []
    skipped: list[dict] = []
    for dish_id, qty in merged.items():
        res = add_to_cart_service(db, host, dish_id=dish_id, quantity=qty)
        if res.get("ok"):
            added.append(dish_id)
        else:
            skipped.append({"dish_id": dish_id, "reason": res.get("error")})

    if not added:
        return {
            "ok": False,
            "error": "All items in the group order were blocked by your diet/allergen preferences or restaurant status.",
            "skipped": skipped,
        }

    group.status = "IMPORTED"
    db.commit()
    return {
        "ok": True,
        "added_count": len(added),
        "skipped": skipped,
        "cart": view_cart_service(db, host),
    }
