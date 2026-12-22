// ==============================================================================
// frontend/src/components/RestaurantCard.tsx
// Purpose: Zomato-style restaurant card displaying real cuisine/hotel photography
//          and live ratings, delivery ETA, distance, and sample dishes.
// ==============================================================================

"use client";

import { Clock, Flame, Star, Utensils } from "lucide-react";
import { getRestaurantPhoto } from "@/lib/images";
import type { RestaurantSummary } from "@/lib/types";

interface RestaurantCardProps {
  restaurant: RestaurantSummary;
  onSelect: (restaurantId: string) => void;
}

export default function RestaurantCard({ restaurant, onSelect }: RestaurantCardProps) {
  // Real verified photograph selected deterministically from restaurant cuisine & ID.
  const photoUrl = getRestaurantPhoto(restaurant.cuisine, restaurant.id);

  // Price band shown Zomato-style as ₹, ₹₹, ₹₹₹, ₹₹₹₹.
  const priceLabel = "₹".repeat(Math.max(1, Math.min(4, restaurant.price_band || 2)));

  // Pick rating color badge matching familiar dining conventions.
  const ratingBg =
    restaurant.rating >= 4.2
      ? "bg-[#24963f]"
      : restaurant.rating >= 3.7
        ? "bg-[#65a30d]"
        : "bg-amber-500";

  return (
    <button
      onClick={() => onSelect(restaurant.id)}
      className="group flex w-full flex-col overflow-hidden rounded-2xl border border-[#ececec] bg-white text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg"
    >
      {/* Real Restaurant / Dish Photograph */}
      <div className="relative h-48 w-full overflow-hidden bg-[#eee]">
        <img
          src={photoUrl}
          alt={`${restaurant.name} — ${restaurant.cuisine}`}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/15" />

        {/* Top-left cuisine badge */}
        <span className="absolute left-3 top-3 rounded-lg bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
          {restaurant.cuisine}
        </span>

        {/* Bottom-left live ETA pill */}
        <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-lg bg-white/95 px-2.5 py-1 text-xs font-bold text-[#1c1c1c] shadow">
          <Clock className="h-3.5 w-3.5 text-[#e23744]" />
          {restaurant.estimated_eta_minutes} mins
        </div>

        {/* Closed badge when restaurant is currently offline */}
        {!restaurant.is_open && (
          <span className="absolute right-3 top-3 rounded-lg bg-red-600 px-2.5 py-1 text-[10px] font-bold uppercase text-white shadow">
            Closed
          </span>
        )}
      </div>

      {/* Card Body */}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-1 text-base font-bold text-[#1c1c1c] group-hover:text-[#e23744]">
            {restaurant.name}
          </h3>
          <span
            className={`flex shrink-0 items-center gap-0.5 rounded-md ${ratingBg} px-1.5 py-0.5 text-xs font-bold text-white`}
          >
            {restaurant.rating.toFixed(1)}
            <Star className="h-3 w-3 fill-white text-white" />
          </span>
        </div>

        <div className="mt-1 flex items-center justify-between text-xs text-[#696969]">
          <span className="flex items-center gap-1">
            <Utensils className="h-3 w-3" />
            {restaurant.city} · {restaurant.total_dishes || restaurant.matching_dishes} dishes
          </span>
          <span className="font-medium">
            {priceLabel} · {restaurant.distance_km.toFixed(1)} km
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between text-[11px] text-[#888]">
          <span>Hours: {restaurant.open_hours}</span>
          <span>{restaurant.id}</span>
        </div>

        {/* Live sample dishes returned from search */}
        {restaurant.sample_dishes?.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#f0f0f0] pt-3">
            {restaurant.sample_dishes.slice(0, 2).map((d) => (
              <span
                key={d.id}
                className="inline-flex items-center gap-1 rounded-md bg-[#f8f8f8] px-2 py-1 text-[11px] font-medium text-[#444]"
              >
                <span className="max-w-[130px] truncate">{d.name}</span>
                <span className="font-bold text-[#1c1c1c]">₹{d.price}</span>
                {d.spice_level >= 4 && <Flame className="h-3 w-3 text-[#e23744]" />}
              </span>
            ))}
          </div>
        )}
      </div>
    </button>
  );
}
