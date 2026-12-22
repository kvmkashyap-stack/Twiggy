// ==============================================================================
// frontend/src/components/ProfileModal.tsx
// Purpose: Edit the user's live diet, allergens, city, address, and budget.
//          Calls PUT /api/profile so backend guardrails update immediately.
// ==============================================================================

"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, X } from "lucide-react";
import { updateProfile } from "@/lib/api";
import type { DietType, UserProfile } from "@/lib/types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const ALLERGEN_OPTIONS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

interface ProfileModalProps {
  open: boolean;
  user: UserProfile;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
}

export default function ProfileModal({
  open,
  user,
  onClose,
  onUpdated,
}: ProfileModalProps) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens || []);
  const [budget, setBudget] = useState(String(user.default_budget));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync form fields whenever the modal opens with fresh user data.
  useEffect(() => {
    if (open) {
      setName(user.name);
      setCity(user.city);
      setAddress(user.address);
      setDiet(user.diet);
      setAllergens(user.allergens || []);
      setBudget(String(user.default_budget));
      setError(null);
    }
  }, [open, user]);

  if (!open) return null;

  function toggleAllergen(tag: string) {
    setAllergens((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await updateProfile({
        name: name.trim(),
        city,
        address: address.trim(),
        diet,
        allergens,
        default_budget: Math.max(50, Number(budget) || 500),
      });
      onUpdated(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="animate-fade-in-up relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-1.5 text-[#696969] hover:bg-[#f3f3f3]"
          aria-label="Close profile"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#fff1f2] text-base font-extrabold text-[#e23744]">
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#1c1c1c]">Safety & Dining Profile</h2>
            <p className="text-xs text-[#696969]">{user.email}</p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#555]">Display name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[#ddd] px-3.5 py-2 text-sm outline-none focus:border-[#e23744]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#555]">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-[#ddd] px-3 py-2 text-sm outline-none focus:border-[#e23744]"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#555]">Diet rule</label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietType)}
                className="w-full rounded-xl border border-[#ddd] px-3 py-2 text-sm outline-none focus:border-[#e23744]"
              >
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-Veg</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#555]">
              Delivery address
            </label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-xl border border-[#ddd] px-3.5 py-2 text-sm outline-none focus:border-[#e23744]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#555]">
              Preferred meal budget (INR)
            </label>
            <input
              type="number"
              min={50}
              required
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="w-full rounded-xl border border-[#ddd] px-3.5 py-2 text-sm outline-none focus:border-[#e23744]"
            />
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-[#555]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#24963f]" />
              Allergens to avoid (automatically blocked)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGEN_OPTIONS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleAllergen(tag)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize transition ${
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

          {error && (
            <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#ddd] px-4 py-2 text-sm font-semibold text-[#555] hover:bg-[#f3f3f3]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#e23744] px-5 py-2 text-sm font-bold text-white hover:bg-[#c92533] disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save profile"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
