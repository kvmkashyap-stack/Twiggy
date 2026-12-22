// ==============================================================================
// frontend/src/components/AllDishesView.tsx
// Purpose: Browses, searches, and filters ALL 3,000 dishes across all 120
//          restaurants and 6 cities using live paginated GET /api/dishes.
//          Displays every dataset attribute cleanly with real photography.
// ==============================================================================

"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Clock,
  Flame,
  MapPin,
  Plus,
  ShieldCheck,
  Star,
} from "lucide-react";
import { addDishToCart, fetchAllDishes } from "@/lib/api";
import { getRestaurantPhoto } from "@/lib/images";
import type { CartSnapshot, CatalogDishItem, SearchFilters } from "@/lib/types";

const PAGE_SIZE = 60;

// FSSAI-style colored diet indicator dot (veg / egg / nonveg).
function DietDot({ vegType }: { vegType: "veg" | "egg" | "nonveg" }) {
  const border =
    vegType === "veg"
      ? "border-green-600"
      : vegType === "egg"
        ? "border-amber-500"
        : "border-red-600";
  const dot =
    vegType === "veg"
      ? "bg-green-600"
      : vegType === "egg"
        ? "bg-amber-500"
        : "bg-red-600";
  return (
    <span
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border ${border}`}
      title={vegType}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
    </span>
  );
}

interface AllDishesViewProps {
  filters: SearchFilters;
  onSelectRestaurant: (restaurantId: string) => void;
  onCartUpdated: (cart: CartSnapshot) => void;
}

export default function AllDishesView({
  filters,
  onSelectRestaurant,
  onCartUpdated,
}: AllDishesViewProps) {
  const [dishes, setDishes] = useState<CatalogDishItem[]>([]);
  const [totalDishes, setTotalDishes] = useState(0);
  const [safeOnly, setSafeOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadFirstPage = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetchAllDishes(filters, 0, PAGE_SIZE, safeOnly);
      setDishes(res.dishes);
      setTotalDishes(res.total_dishes);
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Could not load dishes.",
      });
    } finally {
      setLoading(false);
    }
  }, [filters, safeOnly]);

  useEffect(() => {
    const timer = setTimeout(loadFirstPage, 200);
    return () => clearTimeout(timer);
  }, [loadFirstPage]);

  async function handleLoadMore() {
    setLoadingMore(true);
    try {
      const res = await fetchAllDishes(filters, dishes.length, PAGE_SIZE, safeOnly);
      setDishes((prev) => [...prev, ...res.dishes]);
      setTotalDishes(res.total_dishes);
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Could not load more dishes.",
      });
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleAdd(dish: CatalogDishItem) {
    setAddingId(dish.id);
    setFeedback(null);
    try {
      const res = await addDishToCart(dish.id, 1);
      onCartUpdated(res.cart);
      setFeedback({
        type: "ok",
        text: `Added ${dish.name} from ${dish.restaurant_name} to your cart.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "This dish cannot be added.",
      });
    } finally {
      setAddingId(null);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1c1c1c]">
            All Dishes Menu
          </h2>
          <p className="text-xs text-[#696969]">
            Showing {dishes.length.toLocaleString()} of {totalDishes.toLocaleString()} dishes
          </p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#e0e0e0] bg-white px-3.5 py-2 text-xs font-semibold text-[#333]">
          <input
            type="checkbox"
            checked={safeOnly}
            onChange={(e) => setSafeOnly(e.target.checked)}
            className="h-4 w-4 accent-[#24963f]"
          />
          Only show dishes matching my diet &amp; allergies
        </label>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold ${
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

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      ) : dishes.length === 0 ? (
        <div className="rounded-2xl border border-[#ececec] bg-white py-14 text-center text-sm text-[#696969]">
          No dishes match your active filters.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {dishes.map((dish) => {
              const photo = getRestaurantPhoto(dish.cuisine, dish.restaurant_id);
              return (
                <div
                  key={dish.id}
                  className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#ececec] bg-white shadow-sm transition hover:shadow-md"
                >
                  <div className="flex gap-3 p-4">
                    <img
                      src={photo}
                      alt={dish.name}
                      className="h-20 w-20 shrink-0 rounded-xl object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <DietDot vegType={dish.veg_type} />
                          <h3 className="truncate text-sm font-bold text-[#1c1c1c]">
                            {dish.name}
                          </h3>
                        </div>
                        <span className="shrink-0 text-[10px] font-bold text-[#888]">
                          {dish.id}
                        </span>
                      </div>

                      <button
                        onClick={() => onSelectRestaurant(dish.restaurant_id)}
                        className="mt-0.5 flex items-center gap-1 text-left text-[11px] font-semibold text-[#e23744] hover:underline"
                      >
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {dish.restaurant_name} · {dish.city}
                        </span>
                      </button>

                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#555]">
                        <span className="font-extrabold text-[#1c1c1c]">₹{dish.price}</span>
                        <span className="flex items-center gap-0.5 font-semibold text-amber-600">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          {dish.rating.toFixed(1)}
                        </span>
                        <span className="flex items-center gap-0.5">
                          <Clock className="h-3 w-3 text-[#888]" />
                          {dish.eta_minutes}m ({dish.prep_minutes}m prep)
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {dish.jain_friendly && (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            Jain
                          </span>
                        )}
                        {!dish.restaurant_is_open && (
                          <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                            Closed
                          </span>
                        )}
                        <span className="inline-flex items-center gap-0.5 rounded bg-[#f5f5f5] px-1.5 py-0.5 text-[10px] font-medium text-[#555]">
                          {dish.spice_level === 0 ? (
                            "Mild"
                          ) : (
                            <>
                              <Flame className="h-2.5 w-2.5 fill-[#e23744] text-[#e23744]" />
                              {dish.spice_level}/5
                            </>
                          )}
                        </span>
                        {(dish.allergens || []).map((alg) => (
                          <span
                            key={alg}
                            className="rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-orange-700"
                          >
                            {alg.replace("_", " ")}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-[#f3f3f3] bg-[#fafafa] px-4 py-2.5">
                    <span className="truncate pr-2 text-[11px] font-medium text-[#696969]">
                      {dish.safe_for_user
                        ? dish.restaurant_is_open
                          ? `Ready to order · ${dish.cuisine}`
                          : "Currently closed"
                        : dish.safety_note}
                    </span>
                    <button
                      onClick={() => handleAdd(dish)}
                      disabled={addingId === dish.id}
                      className={`flex shrink-0 items-center gap-1 rounded-lg border px-3 py-1 text-[11px] font-extrabold transition ${
                        dish.safe_for_user && dish.restaurant_is_open
                          ? "border-[#e23744] bg-[#fff1f2] text-[#e23744] hover:bg-[#e23744] hover:text-white"
                          : "border-[#ddd] bg-white text-[#888] hover:border-red-400 hover:text-red-600"
                      }`}
                    >
                      <Plus className="h-3 w-3" />
                      {addingId === dish.id ? "..." : "ADD"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {dishes.length < totalDishes && (
            <div className="pt-4 text-center">
              <button
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="rounded-xl border border-[#e23744] bg-white px-7 py-2.5 text-sm font-bold text-[#e23744] shadow-sm transition hover:bg-[#e23744] hover:text-white disabled:opacity-60"
              >
                {loadingMore
                  ? "Loading more dishes..."
                  : `Load more dishes (${(totalDishes - dishes.length).toLocaleString()} remaining)`}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
