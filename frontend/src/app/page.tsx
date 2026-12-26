// ==============================================================================
// frontend/src/app/page.tsx
// Purpose: Main Twiggy application shell:
//            - Shows the editorial Zomato-style LandingPage before login
//            - Routes users seamlessly into Authentication -> Discovery / Genie
//            - Uses real restaurant & cuisine photographs across every section
//            - Zero technical jargon exposed anywhere in the diner UI
// ==============================================================================

"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Clock,
  Flame,
  Mic,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Users,
} from "lucide-react";
import AllDishesView from "@/components/AllDishesView";
import AuthModal from "@/components/AuthModal";
import CartDrawer from "@/components/CartDrawer";
import GeniePanel from "@/components/GeniePanel";
import GroupOrderPanel from "@/components/GroupOrderPanel";
import Header from "@/components/Header";
import LandingPage from "@/components/LandingPage";
import MenuModal from "@/components/MenuModal";
import OrdersView from "@/components/OrdersView";
import ProfileModal from "@/components/ProfileModal";
import RestaurantCard from "@/components/RestaurantCard";
import SuggestionsStrip from "@/components/SuggestionsStrip";
import {
  AUTH_EXPIRED_EVENT,
  clearStoredToken,
  fetchCart,
  fetchCatalogStats,
  fetchProfile,
  getStoredToken,
  searchRestaurants,
} from "@/lib/api";
import { CUISINE_THUMBNAILS } from "@/lib/images";
import type {
  CartSnapshot,
  CatalogStats,
  RestaurantSummary,
  SearchFilters,
  UserProfile,
} from "@/lib/types";

// Cuisine filter chips rendered with real food photographs.
const CUISINE_CHIPS = [
  { label: "All", value: "", image: CUISINE_THUMBNAILS.All },
  { label: "South Indian", value: "South Indian", image: CUISINE_THUMBNAILS["South Indian"] },
  { label: "North Indian", value: "North Indian", image: CUISINE_THUMBNAILS["North Indian"] },
  { label: "Biryani", value: "Biryani", image: CUISINE_THUMBNAILS.Biryani },
  { label: "Chinese", value: "Chinese", image: CUISINE_THUMBNAILS.Chinese },
  { label: "Street Food", value: "Street Food", image: CUISINE_THUMBNAILS["Street Food"] },
  { label: "Healthy", value: "Healthy", image: CUISINE_THUMBNAILS.Healthy },
  { label: "Desserts", value: "Desserts", image: CUISINE_THUMBNAILS.Desserts },
  { label: "Seafood", value: "Seafood", image: CUISINE_THUMBNAILS.Seafood },
];

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [postAuthAction, setPostAuthAction] = useState<"explore" | "genie">("explore");
  const [pendingCity, setPendingCity] = useState<string | null>(null);
  const [pendingCuisine, setPendingCuisine] = useState<string | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<"discover" | "dishes" | "orders">("discover");
  const [stats, setStats] = useState<CatalogStats | null>(null);

  // Default to ALL cities & include closed restaurants so every single one of the
  // 120 restaurants and 3,000 dishes is immediately visible and browsable.
  const [filters, setFilters] = useState<SearchFilters>({
    query: "",
    cuisine: "",
    city: "ALL",
    veg_only: false,
    jain_only: false,
    max_price: "",
    min_rating: "",
    max_eta_minutes: "",
    min_spice: "",
    open_only: false,
  });

  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [loadingRestaurants, setLoadingRestaurants] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartSnapshot | null>(null);

  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [genieOpen, setGenieOpen] = useState(false);
  const [autoStartVoice, setAutoStartVoice] = useState(false);
  const [groupOrderOpen, setGroupOrderOpen] = useState(false);
  const [ordersRefreshSignal, setOrdersRefreshSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(text: string) {
    setToast(text);
    setTimeout(() => setToast(null), 4000);
  }

  // Load live catalog totals (120 restaurants, 3,000 dishes) for Landing & Discovery headers.
  useEffect(() => {
    fetchCatalogStats()
      .then(setStats)
      .catch(() => {
        // Non-fatal; catalog grid shows explicit error if API is offline.
      });
  }, []);

  // Check existing login session on mount (if none, display LandingPage cleanly).
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthReady(true);
      return;
    }
    fetchProfile()
      .then((prof) => {
        setUser(prof);
      })
      .catch(() => {
        clearStoredToken();
      })
      .finally(() => setAuthReady(true));
  }, []);

  // Automatically log out and reopen Log in if any request returns 401 (stale/reset session).
  useEffect(() => {
    function onAuthExpired() {
      clearStoredToken();
      setUser(null);
      setCart(null);
      setRestaurants([]);
      setSelectedRestaurantId(null);
      setCartOpen(false);
      setGenieOpen(false);
      setGroupOrderOpen(false);
      setProfileModalOpen(false);
      setAuthMode("login");
      setAuthModalOpen(true);
      showToast("Your session expired — please log in or sign up again.");
    }
    window.addEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
  }, []);

  const refreshCart = useCallback(async () => {
    if (!user) return;
    try {
      const c = await fetchCart();
      setCart(c);
    } catch {
      // Handled explicitly inside CartDrawer.
    }
  }, [user]);

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  const loadRestaurants = useCallback(async () => {
    if (!user) return;
    setLoadingRestaurants(true);
    setCatalogError(null);
    try {
      const data = await searchRestaurants(filters);
      setRestaurants(data.restaurants);
      setTotalMatches(data.total_matches);
    } catch (err) {
      setCatalogError(
        err instanceof Error
          ? err.message
          : "We couldn't load restaurants right now. Please try again."
      );
    } finally {
      setLoadingRestaurants(false);
    }
  }, [user, filters]);

  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(loadRestaurants, 220);
    return () => clearTimeout(timer);
  }, [user, loadRestaurants]);

  // Triggered when clicking any CTA on the landing page ("Order Now", "Book Now", "Use It", etc.).
  function handleLandingStartAuth(intent: {
    mode: "login" | "signup";
    after: "explore" | "genie";
    city?: string;
    cuisine?: string;
  }) {
    setAuthMode(intent.mode);
    setPostAuthAction(intent.after);
    setPendingCity(intent.city || null);
    setPendingCuisine(intent.cuisine || null);
    setAuthModalOpen(true);
  }

  function handleAuthenticated(loggedInUser: UserProfile) {
    setUser(loggedInUser);
    setFilters((prev) => ({
      ...prev,
      city: pendingCity || "ALL",
      cuisine: pendingCuisine || "",
    }));
    setAuthModalOpen(false);
    setActiveTab("discover");
    if (postAuthAction === "genie") {
      setGenieOpen(true);
    }
    setPendingCity(null);
    setPendingCuisine(null);
    showToast(`Welcome, ${loggedInUser.name.split(" ")[0]}! Your preferences are active.`);
  }

  function handleLogout() {
    clearStoredToken();
    setUser(null);
    setCart(null);
    setRestaurants([]);
    setSelectedRestaurantId(null);
    setCartOpen(false);
    setGenieOpen(false);
    setActiveTab("discover");
  }

  // Minimal splash screen while checking session token.
  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <div className="text-center">
          <div className="text-3xl font-extrabold italic text-[#e23744]">twiggy</div>
          <p className="mt-2 text-xs font-medium text-[#696969]">Preparing your table...</p>
        </div>
      </div>
    );
  }

  // Show the editorial Zomato-style Landing Page first whenever logged out.
  if (!user) {
    return (
      <>
        <LandingPage stats={stats} onStartAuth={handleLandingStartAuth} />
        <AuthModal
          open={authModalOpen}
          canClose={true}
          initialMode={authMode}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={handleAuthenticated}
        />
        {toast && (
          <div className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-[#1c1c1c] px-5 py-2.5 text-xs font-semibold text-white shadow-xl">
            {toast}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f8f8] pb-24">
      <Header
        user={user}
        city={filters.city}
        searchQuery={filters.query}
        cartCount={cart?.total_items || 0}
        activeTab={activeTab}
        onCityChange={(city) => setFilters((prev) => ({ ...prev, city }))}
        onSearchChange={(query) => {
          if (activeTab === "orders") setActiveTab("discover");
          setFilters((prev) => ({ ...prev, query }));
        }}
        onTabChange={setActiveTab}
        onOpenGenie={() => {
          setAutoStartVoice(false);
          setGenieOpen(true);
        }}
        onOpenVoice={() => {
          setAutoStartVoice(true);
          setGenieOpen(true);
        }}
        onOpenGroupOrder={() => setGroupOrderOpen(true)}
        onOpenCart={() => setCartOpen(true)}
        onOpenProfile={() => setProfileModalOpen(true)}
        onOpenAuth={() => {
          setAuthMode("login");
          setAuthModalOpen(true);
        }}
        onLogout={handleLogout}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === "orders" ? (
          <OrdersView refreshSignal={ordersRefreshSignal} />
        ) : (
          <div className="space-y-6">
            {/* Editorial Discovery Banner with Real Hotel Photo */}
            <div className="relative overflow-hidden rounded-2xl shadow-md">
              <img
                src="/images/hotel-lounge.jpg"
                alt="Featured dining lounge"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/65 to-black/35" />
              <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 p-6 text-white sm:p-7">
                <div>
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-green-300 backdrop-blur-sm">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Personalized: {user.diet.toUpperCase()}
                    {user.allergens.length > 0
                      ? ` · Avoiding ${user.allergens.join(", ")}`
                      : ""}
                    {` · Budget ₹${user.default_budget}`}
                  </div>
                  <h1 className="mt-2.5 text-2xl font-extrabold sm:text-3xl">
                    {filters.city === "ALL"
                      ? `All ${stats?.total_restaurants ?? ""} restaurants & ${stats ? stats.total_dishes.toLocaleString() : ""} dishes across India`
                      : `Best food & dining in ${filters.city}`}
                  </h1>
                  <p className="mt-1 text-xs text-white/80">
                    {stats
                      ? `${stats.open_restaurants} open now · ${stats.closed_restaurants} closed · ${stats.veg_dishes.toLocaleString()} veg · ${stats.jain_dishes.toLocaleString()} Jain · ${stats.egg_dishes.toLocaleString()} egg · ${stats.nonveg_dishes.toLocaleString()} non-veg dishes`
                      : "Complete catalog tailored to your taste and preferences."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setProfileModalOpen(true)}
                    className="rounded-xl border border-white/30 bg-white/10 px-3.5 py-2.5 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/20"
                  >
                    Preferences
                  </button>
                  <button
                    onClick={() => setGroupOrderOpen(true)}
                    className="flex items-center gap-1.5 rounded-xl border border-white/30 bg-white/15 px-3.5 py-2.5 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/25"
                  >
                    <Users className="h-4 w-4" />
                    Group Order
                  </button>
                  <button
                    onClick={() => {
                      setAutoStartVoice(true);
                      setGenieOpen(true);
                    }}
                    className="flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2.5 text-xs font-extrabold text-[#e23744] shadow transition hover:bg-[#fff1f2]"
                  >
                    <Mic className="h-4 w-4" />
                    Voice Order
                  </button>
                  <button
                    onClick={() => {
                      setAutoStartVoice(false);
                      setGenieOpen(true);
                    }}
                    className="flex items-center gap-1.5 rounded-xl bg-[#e23744] px-4 py-2.5 text-xs font-extrabold text-white shadow transition hover:bg-[#c92533]"
                  >
                    <Sparkles className="h-4 w-4" />
                    Use Genie
                  </button>
                </div>
              </div>
            </div>

            {/* Time-of-Day & Live Weather Contextual Suggestions Strip */}
            <SuggestionsStrip
              city={filters.city === "ALL" ? user.city : filters.city}
              userKey={`${user.diet}-${user.allergens.join(",")}`}
              onCartUpdated={(updatedCart) => setCart(updatedCart)}
              onSelectRestaurant={(id) => setSelectedRestaurantId(id)}
              onToast={showToast}
            />

            {/* Sleek Catalog Mode Switcher: All Restaurants vs All 3,000 Dishes */}
            <section className="flex flex-wrap items-center gap-2 border-b border-[#e8e8e8] pb-3">
              <button
                onClick={() => setActiveTab("discover")}
                className={`rounded-xl px-4 py-2 text-sm font-bold transition ${
                  activeTab === "discover"
                    ? "bg-[#e23744] text-white shadow-sm"
                    : "bg-white text-[#555] hover:bg-[#f1f1f1]"
                }`}
              >
                Restaurants{stats ? ` (${stats.total_restaurants})` : ""}
              </button>
              <button
                onClick={() => setActiveTab("dishes")}
                className={`rounded-xl px-4 py-2 text-sm font-bold transition ${
                  activeTab === "dishes"
                    ? "bg-[#e23744] text-white shadow-sm"
                    : "bg-white text-[#555] hover:bg-[#f1f1f1]"
                }`}
              >
                All Dishes{stats ? ` (${stats.total_dishes.toLocaleString()})` : ""}
              </button>
              <button
                onClick={() => setActiveTab("orders")}
                className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-[#555] transition hover:bg-[#f1f1f1]"
              >
                Orders
              </button>
            </section>

            {/* Zomato-style Circular Cuisine Chips with Real Food Photos */}
            <section>
              <h2 className="mb-3 text-lg font-extrabold text-[#1c1c1c]">
                Inspiration for your next meal
              </h2>
              <div className="no-scrollbar flex gap-4 overflow-x-auto pb-1">
                {CUISINE_CHIPS.map((chip) => {
                  const active = filters.cuisine === chip.value;
                  return (
                    <button
                      key={chip.label}
                      onClick={() => setFilters((prev) => ({ ...prev, cuisine: chip.value }))}
                      className="flex shrink-0 flex-col items-center gap-1.5"
                    >
                      <span
                        className={`h-16 w-16 overflow-hidden rounded-full border-2 shadow-sm transition ${
                          active
                            ? "scale-105 border-[#e23744] ring-2 ring-[#e23744]/25"
                            : "border-white hover:border-[#ddd]"
                        }`}
                      >
                        <img
                          src={chip.image}
                          alt={chip.label}
                          className="h-full w-full object-cover"
                        />
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          active ? "text-[#e23744]" : "text-[#4a4a4a]"
                        }`}
                      >
                        {chip.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Filter Toolbar */}
            <section className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setFilters((p) => ({ ...p, veg_only: !p.veg_only }))}
                className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                  filters.veg_only
                    ? "border-[#24963f] bg-green-50 text-[#24963f]"
                    : "border-[#dcdcdc] bg-white text-[#555] hover:border-[#999]"
                }`}
              >
                Pure Veg
              </button>
              <button
                onClick={() => setFilters((p) => ({ ...p, jain_only: !p.jain_only }))}
                className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                  filters.jain_only
                    ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                    : "border-[#dcdcdc] bg-white text-[#555] hover:border-[#999]"
                }`}
              >
                Jain Friendly
              </button>
              <button
                onClick={() =>
                  setFilters((p) => ({ ...p, min_rating: p.min_rating === "4.2" ? "" : "4.2" }))
                }
                className={`flex items-center gap-1 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                  filters.min_rating === "4.2"
                    ? "border-[#24963f] bg-green-50 text-[#24963f]"
                    : "border-[#dcdcdc] bg-white text-[#555] hover:border-[#999]"
                }`}
              >
                <Star className="h-3.5 w-3.5" /> Rating 4.2+
              </button>
              <button
                onClick={() =>
                  setFilters((p) => ({
                    ...p,
                    max_eta_minutes: p.max_eta_minutes === "30" ? "" : "30",
                  }))
                }
                className={`flex items-center gap-1 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                  filters.max_eta_minutes === "30"
                    ? "border-[#e23744] bg-[#fff1f2] text-[#e23744]"
                    : "border-[#dcdcdc] bg-white text-[#555] hover:border-[#999]"
                }`}
              >
                <Clock className="h-3.5 w-3.5" /> Under 30 mins
              </button>
              <button
                onClick={() =>
                  setFilters((p) => ({ ...p, min_spice: p.min_spice === "4" ? "" : "4" }))
                }
                className={`flex items-center gap-1 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                  filters.min_spice === "4"
                    ? "border-[#e23744] bg-[#fff1f2] text-[#e23744]"
                    : "border-[#dcdcdc] bg-white text-[#555] hover:border-[#999]"
                }`}
              >
                <Flame className="h-3.5 w-3.5" /> Spicy (4+)
              </button>
              <button
                onClick={() =>
                  setFilters((p) => ({ ...p, max_price: p.max_price === "300" ? "" : "300" }))
                }
                className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                  filters.max_price === "300"
                    ? "border-[#e23744] bg-[#fff1f2] text-[#e23744]"
                    : "border-[#dcdcdc] bg-white text-[#555] hover:border-[#999]"
                }`}
              >
                Under ₹300
              </button>
              <button
                onClick={() => setFilters((p) => ({ ...p, open_only: !p.open_only }))}
                className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                  !filters.open_only
                    ? "border-red-400 bg-red-50 text-red-700"
                    : "border-[#dcdcdc] bg-white text-[#555] hover:border-[#999]"
                }`}
              >
                {filters.open_only ? "Open Now" : "Include Closed"}
              </button>
            </section>

            {catalogError && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
                <span>{catalogError}</span>
                <button
                  onClick={loadRestaurants}
                  className="flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-red-700 shadow-sm"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                </button>
              </div>
            )}

            {/* Switch between Complete Restaurants Grid and Complete All-Dishes Browser */}
            {activeTab === "dishes" ? (
              <AllDishesView
                filters={filters}
                onSelectRestaurant={(id) => setSelectedRestaurantId(id)}
                onCartUpdated={(updatedCart) => setCart(updatedCart)}
              />
            ) : (
            <section>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-xl font-extrabold text-[#1c1c1c]">
                  {filters.city === "ALL"
                    ? "All Restaurants Across 6 Cities"
                    : `Restaurants in ${filters.city}`}
                </h2>
                <span className="text-xs font-semibold text-[#696969]">
                  {totalMatches} place{totalMatches === 1 ? "" : "s"}
                </span>
              </div>

              {loadingRestaurants ? (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div
                      key={i}
                      className="h-72 animate-pulse rounded-2xl border border-[#eee] bg-white"
                    />
                  ))}
                </div>
              ) : restaurants.length === 0 ? (
                <div className="rounded-2xl border border-[#ececec] bg-white py-16 text-center">
                  <h3 className="text-base font-bold text-[#1c1c1c]">
                    No matching restaurants in {filters.city}
                  </h3>
                  <p className="mx-auto mt-1 max-w-md text-xs text-[#696969]">
                    Try relaxing a filter or switching to another city to discover more places.
                  </p>
                  <button
                    onClick={() =>
                      setFilters((p) => ({
                        ...p,
                        query: "",
                        cuisine: "",
                        veg_only: false,
                        jain_only: false,
                        max_price: "",
                        min_rating: "",
                        max_eta_minutes: "",
                        min_spice: "",
                        open_only: true,
                      }))
                    }
                    className="mt-4 rounded-xl bg-[#e23744] px-5 py-2 text-xs font-bold text-white hover:bg-[#c92533]"
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {restaurants.map((rest) => (
                    <RestaurantCard
                      key={rest.id}
                      restaurant={rest}
                      onSelect={(id) => setSelectedRestaurantId(id)}
                    />
                  ))}
                </div>
              )}
            </section>
            )}
          </div>
        )}
      </main>

      {/* Floating Bottom Cart Pill */}
      {cart && !cart.empty && !cartOpen && (
        <button
          onClick={() => setCartOpen(true)}
          className="animate-fade-in-up fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-4 rounded-2xl bg-[#e23744] px-6 py-3 text-sm font-extrabold text-white shadow-2xl transition hover:bg-[#c92533]"
        >
          <span className="flex items-center gap-1.5">
            <ShoppingBag className="h-4 w-4" />
            {cart.total_items} item{cart.total_items > 1 ? "s" : ""} · ₹{cart.total_inr}
          </span>
          <span className="border-l border-white/30 pl-4 text-xs uppercase tracking-wide">
            View Cart →
          </span>
        </button>
      )}

      {toast && (
        <div className="animate-fade-in-up fixed bottom-5 right-5 z-50 rounded-xl bg-[#1c1c1c] px-4 py-3 text-xs font-semibold text-white shadow-xl">
          {toast}
        </div>
      )}

      <ProfileModal
        open={profileModalOpen}
        user={user}
        onClose={() => setProfileModalOpen(false)}
        onUpdated={(updated) => {
          setUser(updated);
          setFilters((prev) => ({ ...prev, city: updated.city }));
          showToast("Preferences updated.");
        }}
      />
      <MenuModal
        restaurantId={selectedRestaurantId}
        onClose={() => setSelectedRestaurantId(null)}
        onCartUpdated={(updatedCart) => setCart(updatedCart)}
      />
      <CartDrawer
        open={cartOpen}
        cart={cart}
        onClose={() => setCartOpen(false)}
        onCartUpdated={(updatedCart) => setCart(updatedCart)}
        onOrderPlaced={(order) => {
          setCartOpen(false);
          refreshCart();
          setOrdersRefreshSignal((n) => n + 1);
          setActiveTab("orders");
          showToast(`Order ${order.order_id} confirmed! ETA ${order.eta_minutes} mins.`);
        }}
      />
      <GeniePanel
        open={genieOpen}
        autoStartVoice={autoStartVoice}
        onVoiceHandled={() => setAutoStartVoice(false)}
        onClose={() => setGenieOpen(false)}
        onCartUpdated={(updatedCart) => setCart(updatedCart)}
        onOrderLikelyPlaced={() => {
          setOrdersRefreshSignal((n) => n + 1);
          refreshCart();
        }}
      />
      <GroupOrderPanel
        open={groupOrderOpen}
        restaurants={restaurants}
        onClose={() => setGroupOrderOpen(false)}
        onCartLoaded={(updatedCart) => {
          setCart(updatedCart);
          setCartOpen(true);
        }}
        onToast={showToast}
      />
    </div>
  );
}
