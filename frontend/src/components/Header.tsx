// ==============================================================================
// frontend/src/components/Header.tsx
// Purpose: Sticky Zomato-inspired top navigation bar with brand logo, city
//          selector, live search bar, Genie AI button, orders tab, cart badge,
//          and user profile menu.
// ==============================================================================

"use client";

import {
  ChevronDown,
  MapPin,
  Mic,
  Package,
  Search,
  ShoppingBag,
  Sparkles,
  User as UserIcon,
  Users,
  LogOut,
} from "lucide-react";
import type { UserProfile } from "@/lib/types";

// All 6 real Indian cities plus "ALL" to browse all 120 restaurants at once.
const SUPPORTED_CITIES = [
  { label: "All Cities", value: "ALL" },
  { label: "Bengaluru", value: "Bengaluru" },
  { label: "Mumbai", value: "Mumbai" },
  { label: "Delhi", value: "Delhi" },
  { label: "Hyderabad", value: "Hyderabad" },
  { label: "Pune", value: "Pune" },
  { label: "Chennai", value: "Chennai" },
];

interface HeaderProps {
  user: UserProfile | null;
  city: string;
  searchQuery: string;
  cartCount: number;
  activeTab: "discover" | "dishes" | "orders";
  onCityChange: (city: string) => void;
  onSearchChange: (q: string) => void;
  onTabChange: (tab: "discover" | "dishes" | "orders") => void;
  onOpenGenie: () => void;
  onOpenVoice: () => void;
  onOpenGroupOrder: () => void;
  onOpenCart: () => void;
  onOpenProfile: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export default function Header({
  user,
  city,
  searchQuery,
  cartCount,
  activeTab,
  onCityChange,
  onSearchChange,
  onTabChange,
  onOpenGenie,
  onOpenVoice,
  onOpenGroupOrder,
  onOpenCart,
  onOpenProfile,
  onOpenAuth,
  onLogout,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-[#e8e8e8] bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap sm:px-6">
        {/* Brand wordmark styled after Zomato's bold italic crimson aesthetic. */}
        <button
          onClick={() => onTabChange("discover")}
          className="flex shrink-0 items-center gap-1.5 text-left"
        >
          <span className="text-2xl font-extrabold tracking-tight italic text-[#e23744]">
            twiggy
          </span>
          <span className="hidden rounded-full bg-[#fff1f2] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#e23744] sm:inline">
            + Genie
          </span>
        </button>

        {/* Combined Zomato-style Location + Search Pill */}
        <div className="flex w-full flex-1 items-center overflow-hidden rounded-xl border border-[#e0e0e0] bg-white shadow-sm transition focus-within:border-[#e23744] focus-within:ring-2 focus-within:ring-[#e23744]/15">
          {/* City dropdown switching real backend city filter */}
          <div className="relative flex shrink-0 items-center border-r border-[#e8e8e8] px-3 py-2.5">
            <MapPin className="mr-1.5 h-4 w-4 text-[#e23744]" />
            <select
              aria-label="Select city"
              value={city}
              onChange={(e) => onCityChange(e.target.value)}
              className="appearance-none bg-transparent pr-5 text-sm font-semibold text-[#1c1c1c] outline-none cursor-pointer"
            >
              {SUPPORTED_CITIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[#696969]" />
          </div>

          {/* Live keyword search hitting GET /api/restaurants?query=... */}
          <div className="flex flex-1 items-center px-3 py-2.5">
            <Search className="mr-2 h-4 w-4 shrink-0 text-[#888]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search for biryani, dosa, paneer, or restaurant..."
              className="w-full bg-transparent text-sm text-[#1c1c1c] placeholder:text-[#9c9c9c] outline-none"
            />
            {user && (
              <button
                onClick={onOpenVoice}
                className="ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#fff1f2] text-[#e23744] transition hover:bg-[#e23744] hover:text-white"
                title="Voice Order (English / Hinglish)"
                aria-label="Start voice ordering"
              >
                <Mic className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Right-side primary actions */}
        <div className="flex shrink-0 items-center gap-2">
          {/* Toggle between Restaurant Discovery and Live Orders Tracker */}
          {user && (
            <button
              onClick={() => onTabChange(activeTab === "orders" ? "discover" : "orders")}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition ${
                activeTab === "orders"
                  ? "bg-[#1c1c1c] text-white"
                  : "text-[#4a4a4a] hover:bg-[#f3f3f3]"
              }`}
              title="Track Orders"
            >
              <Package className="h-4 w-4" />
              <span className="hidden lg:inline">Orders</span>
            </button>
          )}

          {/* Group Order shared-link button */}
          {user && (
            <button
              onClick={onOpenGroupOrder}
              className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-[#4a4a4a] transition hover:bg-[#f3f3f3]"
              title="Start or manage a Group Order link"
            >
              <Users className="h-4 w-4 text-[#e23744]" />
              <span className="hidden lg:inline">Group</span>
            </button>
          )}

          {/* Open Genie AI streaming assistant */}
          {user && (
            <button
              onClick={onOpenGenie}
              className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#e23744] to-[#ff5a5f] px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
            >
              <Sparkles className="h-4 w-4" />
              <span>Ask Genie</span>
            </button>
          )}

          {/* Live Cart Drawer Button with real item count badge */}
          {user && (
            <button
              onClick={onOpenCart}
              className="relative flex items-center gap-1.5 rounded-xl border border-[#e0e0e0] bg-white px-3 py-2 text-sm font-semibold text-[#1c1c1c] transition hover:border-[#e23744]"
              title="Open Cart"
            >
              <ShoppingBag className="h-4 w-4 text-[#e23744]" />
              <span className="hidden sm:inline">Cart</span>
              {cartCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#e23744] px-1 text-[11px] font-bold text-white">
                  {cartCount}
                </span>
              )}
            </button>
          )}

          {/* Authenticated User Profile pill OR Sign In button */}
          {user ? (
            <div className="flex items-center gap-1">
              <button
                onClick={onOpenProfile}
                className="flex items-center gap-1.5 rounded-xl border border-[#e0e0e0] bg-white px-2.5 py-2 text-sm font-medium text-[#1c1c1c] transition hover:border-[#1c1c1c]"
                title="Edit Diet & Allergen Profile"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#fff1f2] text-xs font-bold text-[#e23744]">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden max-w-[90px] truncate md:inline">
                  {user.name.split(" ")[0]}
                </span>
              </button>
              <button
                onClick={onLogout}
                className="rounded-xl p-2 text-[#696969] transition hover:bg-[#f3f3f3] hover:text-[#e23744]"
                title="Log out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className="flex items-center gap-1.5 rounded-xl bg-[#e23744] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#c92533]"
            >
              <UserIcon className="h-4 w-4" />
              <span>Log in</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
