// ==============================================================================
// frontend/src/components/MenuModal.tsx
// Purpose: Zomato-style slide-over restaurant menu drawer with a real restaurant
//          header photograph, veg/egg/nonveg dots, Jain tags, spice indicators,
//          allergen tags, delivery ETA, and live safety checks on every dish.
// ==============================================================================

"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Clock,
  Flame,
  Plus,
  ShieldCheck,
  Star,
  X,
} from "lucide-react";
import { addDishToCart, fetchRestaurantMenu } from "@/lib/api";
import { getRestaurantPhoto } from "@/lib/images";
import type { CartSnapshot, DishItem, MenuResponse } from "@/lib/types";

// Authentic Indian FSSAI-style colored dot indicator for veg / egg / nonveg.
function DietDot({ vegType }: { vegType: "veg" | "egg" | "nonveg" }) {
  const color =
    vegType === "veg"
      ? "border-green-600 text-green-600"
      : vegType === "egg"
        ? "border-amber-500 text-amber-500"
        : "border-red-600 text-red-600";
  const fill =
    vegType === "veg"
      ? "bg-green-600"
      : vegType === "egg"
        ? "bg-amber-500"
        : "bg-red-600";
  return (
    <span
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border ${color}`}
      title={vegType}
    >
      <span className={`h-2 w-2 rounded-full ${fill}`} />
    </span>
  );
}

// Strip internal data markers so diners always see clean restaurant descriptions.
function formatDescription(raw: string): string {
  return (raw || "")
    .replace(/^\[UNTRUSTED_RESTAURANT_DATA:\s*/i, "")
    .replace(/\]$/, "")
    .trim();
}

interface MenuModalProps {
  restaurantId: string | null;
  onClose: () => void;
  onCartUpdated: (cart: CartSnapshot) => void;
}

export default function MenuModal({
  restaurantId,
  onClose,
  onCartUpdated,
}: MenuModalProps) {
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [safeOnly, setSafeOnly] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (!restaurantId) return;
    let cancelled = false;
    setLoading(true);
    setFeedback(null);
    fetchRestaurantMenu(restaurantId, safeOnly)
      .then((data) => {
        if (!cancelled) setMenu(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            type: "err",
            text: err instanceof Error ? err.message : "Could not load menu right now.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, safeOnly]);

  if (!restaurantId) return null;

  async function handleAdd(dish: DishItem) {
    setAddingId(dish.id);
    setFeedback(null);
    try {
      const res = await addDishToCart(dish.id, 1);
      onCartUpdated(res.cart);
      setFeedback({ type: "ok", text: `Added ${dish.name} to your cart.` });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "This dish does not match your preferences.",
      });
    } finally {
      setAddingId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
      <div className="animate-slide-in-right flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Real Restaurant Photography Banner */}
        <div className="relative h-48 shrink-0 overflow-hidden bg-[#222]">
          {menu && (
            <img
              src={getRestaurantPhoto(menu.restaurant.cuisine, menu.restaurant.id)}
              alt={menu.restaurant.name}
              className="h-full w-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/30" />

          <button
            onClick={onClose}
            className="absolute right-4 top-4 rounded-full bg-white/90 p-2 text-[#1c1c1c] shadow hover:bg-white"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>

          {menu && (
            <div className="absolute bottom-4 left-5 right-5 text-white">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-2xl font-extrabold">{menu.restaurant.name}</h2>
                <span className="flex items-center gap-0.5 rounded-md bg-[#24963f] px-1.5 py-0.5 text-xs font-bold text-white">
                  {menu.restaurant.rating.toFixed(1)}
                  <Star className="h-3 w-3 fill-white" />
                </span>
                {!menu.restaurant.is_open && (
                  <span className="rounded-md bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
                    Closed
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-white/85">
                {menu.restaurant.cuisine} · {menu.restaurant.city} · Open {menu.restaurant.open_hours} · {"₹".repeat(Math.max(1, menu.restaurant.price_band || 2))}
                {menu.restaurant.lat !== undefined && menu.restaurant.lng !== undefined
                  ? ` · (${menu.restaurant.lat.toFixed(3)}, ${menu.restaurant.lng.toFixed(3)})`
                  : ""}
              </p>
              <p className="mt-1 line-clamp-1 text-xs text-white/75">
                {formatDescription(menu.restaurant.description)}
              </p>
            </div>
          )}
        </div>

        {/* Filter Bar & Feedback Toast */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] bg-[#fafafa] px-5 py-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#333]">
            <input
              type="checkbox"
              checked={safeOnly}
              onChange={(e) => setSafeOnly(e.target.checked)}
              className="h-4 w-4 accent-[#24963f]"
            />
            Show only dishes matching my preferences
          </label>
          {menu && (
            <span className="text-xs font-medium text-[#696969]">
              {menu.total_dishes} items
            </span>
          )}
        </div>

        {feedback && (
          <div
            className={`mx-5 mt-3 flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
              feedback.type === "ok"
                ? "border border-green-200 bg-green-50 text-[#24963f]"
                : "border border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {feedback.type === "ok" ? (
              <ShieldCheck className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Scrollable Dish List */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-xl bg-[#f1f1f1]" />
              ))}
            </div>
          ) : menu?.dishes.length ? (
            <div className="divide-y divide-[#f0f0f0]">
              {menu.dishes.map((dish) => (
                <div key={dish.id} className="flex items-start justify-between gap-4 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <DietDot vegType={dish.veg_type} />
                      <h4 className="font-bold text-[#1c1c1c]">{dish.name}</h4>
                      {dish.jain_friendly && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          Jain
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#555]">
                      <span className="text-sm font-bold text-[#1c1c1c]">₹{dish.price}</span>
                      <span className="flex items-center gap-0.5 font-semibold text-amber-600">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {dish.rating.toFixed(1)}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3 text-[#888]" />
                        {dish.eta_minutes} mins
                      </span>
                      <span className="flex items-center gap-0.5" title={`Spice ${dish.spice_level}/5`}>
                        {dish.spice_level === 0 ? (
                          <span className="text-[11px] text-[#888]">Mild</span>
                        ) : (
                          Array.from({ length: Math.min(5, dish.spice_level) }).map((_, i) => (
                            <Flame key={i} className="h-3 w-3 fill-[#e23744] text-[#e23744]" />
                          ))
                        )}
                      </span>
                    </div>

                    {dish.allergens && dish.allergens.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {dish.allergens.map((alg) => (
                          <span
                            key={alg}
                            className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold capitalize text-orange-700"
                          >
                            Contains {alg.replace("_", " ")}
                          </span>
                        ))}
                      </div>
                    )}

                    {!dish.safe_for_user && dish.safety_note && (
                      <p className="mt-1.5 text-[11px] font-semibold text-red-600">
                        {dish.safety_note}
                      </p>
                    )}
                  </div>

                  <button
                    onClick={() => handleAdd(dish)}
                    disabled={addingId === dish.id}
                    className={`flex shrink-0 items-center gap-1 rounded-xl border px-4 py-2 text-xs font-extrabold transition ${
                      dish.safe_for_user && menu.restaurant.is_open
                        ? "border-[#e23744] bg-[#fff1f2] text-[#e23744] hover:bg-[#e23744] hover:text-white"
                        : "border-[#ddd] bg-[#f8f8f8] text-[#888] hover:border-red-400 hover:text-red-600"
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {addingId === dish.id ? "..." : "ADD"}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-[#696969]">
              No dishes match this filter.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
