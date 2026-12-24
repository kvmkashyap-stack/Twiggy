// ==============================================================================
// frontend/src/components/SuggestionsStrip.tsx
// Purpose: Smart contextual dish recommendations based on current IST time of
//          day and live city weather (served from GET /api/suggestions).
// ==============================================================================

"use client";

import { useEffect, useState } from "react";
import {
  Clock,
  CloudRain,
  Flame,
  Plus,
  Star,
  Sun,
  Thermometer,
} from "lucide-react";
import { addDishToCart, fetchSuggestions } from "@/lib/api";
import { getRestaurantPhoto } from "@/lib/images";
import type {
  CartSnapshot,
  ContextualSuggestionsResponse,
  SuggestionItem,
} from "@/lib/types";

interface SuggestionsStripProps {
  city: string;
  userKey: string;
  onCartUpdated: (cart: CartSnapshot) => void;
  onSelectRestaurant: (restaurantId: string) => void;
  onToast: (text: string) => void;
}

export default function SuggestionsStrip({
  city,
  userKey,
  onCartUpdated,
  onSelectRestaurant,
  onToast,
}: SuggestionsStripProps) {
  const [data, setData] = useState<ContextualSuggestionsResponse | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchSuggestions(city)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [city, userKey]);

  if (!data || data.suggestions.length === 0) return null;

  async function handleQuickAdd(item: SuggestionItem) {
    setAddingId(item.id);
    try {
      const res = await addDishToCart(item.id, 1);
      onCartUpdated(res.cart);
      onToast(`Added ${item.name} from ${item.restaurant_name} to your cart.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not add dish right now.");
    } finally {
      setAddingId(null);
    }
  }

  const WeatherIcon = data.weather.mood === "rainy" ? CloudRain : Sun;

  return (
    <section className="rounded-2xl border border-[#ececec] bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#fff1f2] px-3 py-1 text-[11px] font-bold text-[#e23744]">
            <WeatherIcon className="h-3.5 w-3.5" />
            <span>{data.headline}</span>
          </div>
          <h2 className="mt-1.5 text-lg font-extrabold text-[#1c1c1c]">
            Picked for right now
          </h2>
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-[#696969]">
          <span className="inline-flex items-center gap-1 rounded-lg bg-[#f6f6f6] px-2.5 py-1">
            <Clock className="h-3.5 w-3.5 text-[#e23744]" />
            {data.time.time}
          </span>
          {data.weather.temp_c !== null && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#f6f6f6] px-2.5 py-1">
              <Thermometer className="h-3.5 w-3.5 text-amber-500" />
              {data.weather.temp_c}°C
            </span>
          )}
        </div>
      </div>

      <div className="no-scrollbar flex gap-3.5 overflow-x-auto pb-1">
        {data.suggestions.map((item) => {
          const photo = getRestaurantPhoto(item.cuisine, item.restaurant_id);
          return (
            <div
              key={item.id}
              className="flex w-64 shrink-0 flex-col overflow-hidden rounded-xl border border-[#ececec] bg-[#fafafa] transition hover:border-[#e23744] hover:shadow-md"
            >
              <button
                onClick={() => onSelectRestaurant(item.restaurant_id)}
                className="relative h-28 w-full overflow-hidden text-left"
              >
                <img
                  src={photo}
                  alt={item.name}
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                <span className="absolute bottom-2 left-2 rounded-md bg-white/95 px-2 py-0.5 text-[10px] font-bold text-[#1c1c1c]">
                  {item.reason}
                </span>
              </button>

              <div className="flex flex-1 flex-col justify-between p-3">
                <div>
                  <h3 className="line-clamp-1 text-sm font-bold text-[#1c1c1c]">
                    {item.name}
                  </h3>
                  <p className="line-clamp-1 text-[11px] text-[#696969]">
                    {item.restaurant_name} · {item.eta_minutes}m
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-[11px]">
                    <span className="font-extrabold text-[#1c1c1c]">₹{item.price}</span>
                    <span className="flex items-center gap-0.5 font-semibold text-amber-600">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      {item.rating.toFixed(1)}
                    </span>
                    {item.spice_level >= 4 && (
                      <Flame className="h-3 w-3 fill-[#e23744] text-[#e23744]" />
                    )}
                  </div>
                </div>

                <button
                  onClick={() => handleQuickAdd(item)}
                  disabled={addingId === item.id}
                  className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-lg border border-[#e23744] bg-white py-1.5 text-xs font-extrabold text-[#e23744] transition hover:bg-[#e23744] hover:text-white disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {addingId === item.id ? "Adding..." : "Quick Add"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
