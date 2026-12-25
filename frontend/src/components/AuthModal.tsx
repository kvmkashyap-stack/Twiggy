// ==============================================================================
// frontend/src/components/AuthModal.tsx
// Purpose: Clean Zomato-style Sign Up / Log In modal wired directly to
//          POST /api/auth/login and POST /api/auth/signup.
//          Includes quick-fill buttons for the 3 real seeded backend accounts.
// ==============================================================================

"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, X } from "lucide-react";
import { loginUser, signupUser, setStoredToken } from "@/lib/api";
import type { DietType, UserProfile } from "@/lib/types";

// Available cities & allergens for new account creation.
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const ALLERGEN_OPTIONS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

// Ready-to-try sample diner profiles.
const SAMPLE_ACCOUNTS = [
  { label: "Veg · Peanut-free (Bengaluru)", email: "veg.demo@twiggy.app" },
  { label: "Jain · Gluten-free (Mumbai)", email: "jain.demo@twiggy.app" },
  { label: "Non-Veg · Shellfish-free (Chennai)", email: "nonveg.demo@twiggy.app" },
];

interface AuthModalProps {
  open: boolean;
  canClose: boolean;
  initialMode?: "login" | "signup";
  onClose: () => void;
  onAuthenticated: (user: UserProfile) => void;
}

export default function AuthModal({
  open,
  canClose,
  initialMode = "login",
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [email, setEmail] = useState("veg.demo@twiggy.app");
  const [password, setPassword] = useState("password123");
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("MG Road, Bengaluru");
  const [diet, setDiet] = useState<DietType>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("500");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync login/signup tab when opened from different landing page CTAs.
  // Clear prefilled demo credentials when entering Sign up so new users type fresh details.
  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
      if (initialMode === "signup" && email === "veg.demo@twiggy.app") {
        setEmail("");
        setPassword("");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialMode]);

  if (!open) return null;

  // Switch tabs cleanly and clear demo credentials when switching to Sign up.
  function switchMode(nextMode: "login" | "signup") {
    setMode(nextMode);
    setError(null);
    if (nextMode === "signup" && email === "veg.demo@twiggy.app") {
      setEmail("");
      setPassword("");
    }
  }

  // Toggle an allergen checkbox cleanly.
  function toggleAllergen(tag: string) {
    setAllergens((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  }

  // Submit real login or signup request to FastAPI.
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const auth =
        mode === "login"
          ? await loginUser(email, password)
          : await signupUser({
              email,
              password,
              name: name || "Twiggy Diner",
              city,
              address,
              diet,
              allergens,
              default_budget: Math.max(50, Number(budget) || 500),
            });
      // Save real JWT token and notify parent app to load live data.
      setStoredToken(auth.token);
      onAuthenticated(auth.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="animate-fade-in-up relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        {canClose && (
          <button
            onClick={onClose}
            className="absolute right-4 top-4 rounded-full p-1.5 text-[#696969] hover:bg-[#f3f3f3]"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        )}

        {/* Header */}
        <div className="mb-5">
          <div className="flex items-center gap-2">
            <span className="text-2xl font-extrabold italic text-[#e23744]">twiggy</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#24963f]">
              <ShieldCheck className="h-3.5 w-3.5" /> Safe Ordering
            </span>
          </div>
          <h2 className="mt-2 text-xl font-bold text-[#1c1c1c]">
            {mode === "login" ? "Welcome back" : "Create your dining profile"}
          </h2>
          <p className="text-sm text-[#696969]">
            Every cart, allergen rule, and confirmation belongs strictly to your account.
          </p>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="mb-4 grid grid-cols-2 rounded-xl bg-[#f3f3f3] p-1">
          <button
            type="button"
            onClick={() => switchMode("login")}
            className={`rounded-lg py-2 text-sm font-semibold transition ${
              mode === "login" ? "bg-white text-[#1c1c1c] shadow-sm" : "text-[#696969]"
            }`}
          >
            Log in
          </button>
          <button
            type="button"
            onClick={() => switchMode("signup")}
            className={`rounded-lg py-2 text-sm font-semibold transition ${
              mode === "signup" ? "bg-white text-[#1c1c1c] shadow-sm" : "text-[#696969]"
            }`}
          >
            Sign up
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "signup" && (
            <input
              type="text"
              required
              placeholder="Full name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[#ddd] px-3.5 py-2.5 text-sm outline-none focus:border-[#e23744]"
            />
          )}

          <input
            type="email"
            required
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-[#ddd] px-3.5 py-2.5 text-sm outline-none focus:border-[#e23744]"
          />

          <input
            type="password"
            required
            minLength={mode === "signup" ? 6 : 1}
            placeholder={mode === "signup" ? "Password (min 6 chars)" : "Password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-[#ddd] px-3.5 py-2.5 text-sm outline-none focus:border-[#e23744]"
          />

          {mode === "signup" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="rounded-xl border border-[#ddd] px-3 py-2.5 text-sm outline-none focus:border-[#e23744]"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value as DietType)}
                  className="rounded-xl border border-[#ddd] px-3 py-2.5 text-sm outline-none focus:border-[#e23744]"
                >
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Delivery address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="col-span-2 rounded-xl border border-[#ddd] px-3.5 py-2.5 text-sm outline-none focus:border-[#e23744]"
                />
                <input
                  type="number"
                  min={50}
                  placeholder="Budget ₹"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="rounded-xl border border-[#ddd] px-3 py-2.5 text-sm outline-none focus:border-[#e23744]"
                />
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold text-[#555]">Allergens to block:</p>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGEN_OPTIONS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleAllergen(tag)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium capitalize transition ${
                        allergens.includes(tag)
                          ? "border-[#e23744] bg-[#fff1f2] text-[#e23744]"
                          : "border-[#ddd] text-[#696969] hover:border-[#999]"
                      }`}
                    >
                      {tag.replace("_", " ")}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#e23744] py-2.5 text-sm font-bold text-white transition hover:bg-[#c92533] disabled:opacity-60"
          >
            {loading
              ? "Connecting..."
              : mode === "login"
                ? "Log in to Twiggy"
                : "Create account & start ordering"}
          </button>
        </form>

        {/* Toggle hint + Quick-fill sample diner accounts */}
        <p className="mt-4 text-center text-xs text-[#696969]">
          {mode === "login" ? (
            <>
              New to Twiggy?{" "}
              <button
                type="button"
                onClick={() => switchMode("signup")}
                className="font-semibold text-[#e23744] hover:underline"
              >
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => switchMode("login")}
                className="font-semibold text-[#e23744] hover:underline"
              >
                Log in
              </button>
            </>
          )}
        </p>

        {mode === "login" && (
          <div className="mt-5 border-t border-[#eee] pt-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#888]">
              Try a sample diner account
            </p>
            <div className="space-y-1.5">
              {SAMPLE_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  onClick={() => {
                    setEmail(acct.email);
                    setPassword("password123");
                  }}
                  className="flex w-full items-center justify-between rounded-lg border border-[#ececec] px-3 py-2 text-left text-xs font-medium text-[#333] transition hover:border-[#e23744] hover:bg-[#fff8f8]"
                >
                  <span>{acct.label}</span>
                  <span className="text-[11px] text-[#e23744]">Use</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
