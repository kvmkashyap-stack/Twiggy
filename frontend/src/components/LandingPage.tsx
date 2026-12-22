// ==============================================================================
// frontend/src/components/LandingPage.tsx
// Purpose: Consumer-grade Zomato-inspired editorial landing page featuring real
//          restaurant & hotel photography, clear action links (Use It, Book Now,
//          Explore, Order Now), cuisine galleries, and seamless sign-in flow.
// ==============================================================================

"use client";

import {
  ArrowRight,
  Clock,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  Utensils,
} from "lucide-react";
import { CUISINE_THUMBNAILS } from "@/lib/images";

// Real Indian cities available across Twiggy.
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];

// Featured dining experiences rendered with real hotel & restaurant photographs.
const FEATURED_COLLECTIONS = [
  {
    title: "Order Online",
    subtitle: "Fresh meals from top local kitchens, delivered hot to your door.",
    image: "/images/north-indian-1.jpg",
    cta: "Order Now",
    action: "explore" as const,
  },
  {
    title: "Dining & Hotels",
    subtitle: "Discover signature dining rooms, lounges, and weekend favourites.",
    image: "/images/hotel-dining.jpg",
    cta: "Book Now",
    action: "explore" as const,
  },
  {
    title: "Twiggy Genie",
    subtitle: "Tell us what you crave in plain words — we build your perfect cart.",
    image: "/images/hotel-lounge.jpg",
    cta: "Use It",
    action: "genie" as const,
  },
];

// Popular cuisine cards backed by real local food photography.
const CUISINE_GALLERY = [
  { label: "South Indian", image: CUISINE_THUMBNAILS["South Indian"] },
  { label: "North Indian", image: CUISINE_THUMBNAILS["North Indian"] },
  { label: "Biryani", image: CUISINE_THUMBNAILS["Biryani"] },
  { label: "Chinese", image: CUISINE_THUMBNAILS["Chinese"] },
  { label: "Street Food", image: CUISINE_THUMBNAILS["Street Food"] },
  { label: "Healthy", image: CUISINE_THUMBNAILS["Healthy"] },
  { label: "Desserts", image: CUISINE_THUMBNAILS["Desserts"] },
  { label: "Seafood", image: CUISINE_THUMBNAILS["Seafood"] },
];

import type { CatalogStats } from "@/lib/types";

interface LandingPageProps {
  stats: CatalogStats | null;
  onStartAuth: (intent: { mode: "login" | "signup"; after: "explore" | "genie"; city?: string; cuisine?: string }) => void;
}

export default function LandingPage({ stats, onStartAuth }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-white text-[#1c1c1c]">
      {/* ---------- Full-Bleed Real Restaurant Hero ---------- */}
      <section className="relative flex min-h-[82vh] flex-col justify-between overflow-hidden">
        {/* Real high-resolution upscale restaurant interior photo */}
        <img
          src="/images/hero-dining.jpg"
          alt="Warm contemporary restaurant dining interior"
          className="absolute inset-0 h-full w-full object-cover"
        />
        {/* Rich dark gradient scrim so white text stays razor-sharp */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/50 to-black/80" />

        {/* Transparent Editorial Navbar */}
        <nav className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
          <span className="text-3xl font-extrabold tracking-tight italic text-white">
            twiggy
          </span>
          <div className="flex items-center gap-3 sm:gap-6">
            <button
              onClick={() => onStartAuth({ mode: "login", after: "explore" })}
              className="hidden text-sm font-semibold text-white/90 transition hover:text-white sm:inline"
            >
              Explore
            </button>
            <button
              onClick={() => onStartAuth({ mode: "login", after: "genie" })}
              className="hidden text-sm font-semibold text-white/90 transition hover:text-white sm:inline"
            >
              Use Genie
            </button>
            <button
              onClick={() => onStartAuth({ mode: "login", after: "explore" })}
              className="text-sm font-semibold text-white transition hover:text-white/80"
            >
              Log in
            </button>
            <button
              onClick={() => onStartAuth({ mode: "signup", after: "explore" })}
              className="rounded-xl bg-[#e23744] px-4 py-2 text-sm font-bold text-white shadow-lg transition hover:bg-[#c92533]"
            >
              Sign up
            </button>
          </div>
        </nav>

        {/* Center Hero Headline, Search Preview & Primary CTAs */}
        <div className="relative z-10 mx-auto flex w-full max-w-4xl flex-col items-center px-5 pb-20 pt-10 text-center">
          <span className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-xs font-semibold text-white backdrop-blur-md">
            <MapPin className="h-3.5 w-3.5 text-[#ff6b77]" />
            Delivering across 6 major Indian cities
          </span>

          <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-6xl">
            Discover the best food &amp; dining near you
          </h1>

          <p className="mt-4 max-w-2xl text-base text-white/85 sm:text-lg">
            Explore {stats ? stats.total_restaurants : "all"} handpicked restaurants and{" "}
            {stats ? stats.total_dishes.toLocaleString() : "thousands of"} dishes across{" "}
            {stats ? stats.cities.length : "6"} Indian cities — or let Twiggy Genie order for you in seconds.
          </p>

          {/* Interactive Search Teaser Bar (leads cleanly into Sign In -> Discovery) */}
          <button
            onClick={() => onStartAuth({ mode: "login", after: "explore" })}
            className="mt-8 flex w-full max-w-2xl items-center gap-3 rounded-2xl bg-white px-4 py-3.5 text-left shadow-2xl transition hover:scale-[1.01]"
          >
            <MapPin className="h-5 w-5 shrink-0 text-[#e23744]" />
            <span className="border-r border-[#e5e5e5] pr-4 text-sm font-semibold text-[#1c1c1c]">
              Bengaluru
            </span>
            <Search className="h-4 w-4 shrink-0 text-[#888]" />
            <span className="flex-1 truncate text-sm text-[#777]">
              Search for biryani, masala dosa, fine dining, or desserts...
            </span>
            <span className="hidden rounded-xl bg-[#e23744] px-4 py-2 text-xs font-bold text-white sm:inline">
              Explore
            </span>
          </button>

          {/* Clear Action Links: Order Now · Book Now · Use It */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => onStartAuth({ mode: "login", after: "explore" })}
              className="flex items-center gap-2 rounded-xl bg-[#e23744] px-6 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-[#c92533]"
            >
              Order Now <ArrowRight className="h-4 w-4" />
            </button>
            <button
              onClick={() => onStartAuth({ mode: "login", after: "explore" })}
              className="rounded-xl border border-white/40 bg-white/15 px-6 py-3 text-sm font-bold text-white backdrop-blur-md transition hover:bg-white/25"
            >
              Book Now
            </button>
            <button
              onClick={() => onStartAuth({ mode: "login", after: "genie" })}
              className="flex items-center gap-1.5 rounded-xl bg-white px-6 py-3 text-sm font-bold text-[#1c1c1c] shadow-lg transition hover:bg-[#f5f5f5]"
            >
              <Sparkles className="h-4 w-4 text-[#e23744]" />
              Use It — Ask Genie
            </button>
          </div>
        </div>

        {/* Subtle bottom spacer */}
        <div className="relative z-10 h-6" />
      </section>

      {/* ---------- Featured Experience Cards (Real Hotel & Food Photos) ---------- */}
      <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {FEATURED_COLLECTIONS.map((card) => (
            <button
              key={card.title}
              onClick={() => onStartAuth({ mode: "login", after: card.action })}
              className="group overflow-hidden rounded-2xl border border-[#ececec] bg-white text-left shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-xl"
            >
              <div className="relative h-52 w-full overflow-hidden">
                <img
                  src={card.image}
                  alt={card.title}
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
              </div>
              <div className="p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-bold text-[#1c1c1c]">{card.title}</h2>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-[#e23744]">
                    {card.cta} <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
                <p className="mt-1.5 text-sm text-[#696969]">{card.subtitle}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* ---------- Popular Cuisines Photo Grid ---------- */}
      <section className="bg-[#f8f8f8] py-16">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-3xl font-extrabold text-[#1c1c1c]">
                Explore popular cuisines
              </h2>
              <p className="mt-1 text-sm text-[#696969]">
                Pick a cuisine to sign in and browse curated restaurants near you.
              </p>
            </div>
            <button
              onClick={() => onStartAuth({ mode: "login", after: "explore" })}
              className="text-sm font-bold text-[#e23744] hover:underline"
            >
              View all restaurants →
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {CUISINE_GALLERY.map((item) => (
              <button
                key={item.label}
                onClick={() =>
                  onStartAuth({ mode: "login", after: "explore", cuisine: item.label })
                }
                className="group relative h-44 overflow-hidden rounded-2xl shadow-sm"
              >
                <img
                  src={item.image}
                  alt={item.label}
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                <span className="absolute bottom-3.5 left-4 text-base font-bold text-white">
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Explore Iconic Dining Cities ---------- */}
      <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8">
        <h2 className="text-3xl font-extrabold text-[#1c1c1c]">
          Popular cities across India
        </h2>
        <p className="mt-1 text-sm text-[#696969]">
          Select your city to discover open kitchens, ratings, and live delivery times.
        </p>

        <div className="mt-7 grid grid-cols-2 gap-4 sm:grid-cols-3">
          {CITIES.map((city) => (
            <button
              key={city}
              onClick={() => onStartAuth({ mode: "login", after: "explore", city })}
              className="flex items-center justify-between rounded-2xl border border-[#e6e6e6] bg-white px-5 py-4 text-left shadow-sm transition hover:border-[#e23744] hover:shadow-md"
            >
              <div>
                <p className="text-base font-bold text-[#1c1c1c]">{city}</p>
                <p className="text-xs text-[#696969]">Explore restaurants &amp; menus</p>
              </div>
              <ArrowRight className="h-4 w-4 text-[#e23744]" />
            </button>
          ))}
        </div>
      </section>

      {/* ---------- Hotel Gallery & Why Diners Love Twiggy ---------- */}
      <section className="bg-[#1c1c1c] py-16 text-white">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-5 sm:px-8 lg:grid-cols-2">
          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-[#ff6b77]">
              Designed for confident dining
            </span>
            <h2 className="mt-2 text-3xl font-extrabold sm:text-4xl">
              Every order tailored to your taste &amp; safety
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/75">
              Set your preferences once — Vegetarian, Jain, Eggetarian, or Non-Veg — plus any
              food allergies or budget. Every restaurant search, menu, and order is checked
              automatically before checkout.
            </p>

            <div className="mt-7 space-y-4">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
                  <ShieldCheck className="h-5 w-5 text-green-400" />
                </span>
                <div>
                  <h3 className="text-sm font-bold">Automatic Allergy &amp; Diet Protection</h3>
                  <p className="text-xs text-white/70">
                    Dishes containing your listed allergens are flagged and blocked before checkout.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
                  <Clock className="h-5 w-5 text-[#ff6b77]" />
                </span>
                <div>
                  <h3 className="text-sm font-bold">Accurate Delivery Times &amp; Live Tracking</h3>
                  <p className="text-xs text-white/70">
                    Estimated arrival combines kitchen preparation and travel distance with live step updates.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
                  <Utensils className="h-5 w-5 text-amber-400" />
                </span>
                <div>
                  <h3 className="text-sm font-bold">Order Your Way</h3>
                  <p className="text-xs text-white/70">
                    Browse menus directly or chat naturally with Twiggy Genie — and always review before ordering.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap gap-3">
              <button
                onClick={() => onStartAuth({ mode: "signup", after: "explore" })}
                className="rounded-xl bg-[#e23744] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#c92533]"
              >
                Get Started Free
              </button>
              <button
                onClick={() => onStartAuth({ mode: "login", after: "genie" })}
                className="rounded-xl border border-white/25 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
              >
                Use Genie
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <img
              src="/images/hotel-table.jpg"
              alt="Fine dining table setup"
              className="h-64 w-full rounded-2xl object-cover shadow-lg"
            />
            <img
              src="/images/hotel-dining.jpg"
              alt="Bright hotel dining hall"
              className="mt-8 h-64 w-full rounded-2xl object-cover shadow-lg"
            />
          </div>
        </div>
      </section>

      {/* ---------- Clean Consumer Footer ---------- */}
      <footer className="border-t border-[#ececec] bg-white py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-5 sm:flex-row sm:px-8">
          <div className="flex items-center gap-2">
            <span className="text-2xl font-extrabold italic text-[#e23744]">twiggy</span>
            <span className="text-xs text-[#696969]">
              · Fresh food &amp; dining across India
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-[#555]">
            <button
              onClick={() => onStartAuth({ mode: "login", after: "explore" })}
              className="hover:text-[#e23744]"
            >
              Explore
            </button>
            <button
              onClick={() => onStartAuth({ mode: "login", after: "explore" })}
              className="hover:text-[#e23744]"
            >
              Book Now
            </button>
            <button
              onClick={() => onStartAuth({ mode: "login", after: "genie" })}
              className="hover:text-[#e23744]"
            >
              Use It
            </button>
            <button
              onClick={() => onStartAuth({ mode: "signup", after: "explore" })}
              className="hover:text-[#e23744]"
            >
              Create Account
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
