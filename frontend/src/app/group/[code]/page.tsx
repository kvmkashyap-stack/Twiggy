// ==============================================================================
// frontend/src/app/group/[code]/page.tsx
// Purpose: Public shared link page (/group/GRP-XXXXXX) where friends add dishes
//          to a group order using just their name — NO login required!
// ==============================================================================

"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Flame,
  Plus,
  Star,
  Trash2,
  Users,
} from "lucide-react";
import {
  addGroupOrderItem,
  fetchGroupOrderByCode,
  removeGroupOrderItem,
} from "@/lib/api";
import { getRestaurantPhoto } from "@/lib/images";
import type { GroupOrderRecord } from "@/lib/types";

export default function SharedGroupOrderPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = use(params);
  const [group, setGroup] = useState<GroupOrderRecord | null>(null);
  const [participantName, setParticipantName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadGroup = useCallback(async () => {
    try {
      const res = await fetchGroupOrderByCode(code);
      setGroup(res.group);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Group order not found.");
    } finally {
      setLoading(false);
    }
  }, [code]);

  // Auto-refresh every 4 seconds so everyone sees friends' dishes in real time.
  useEffect(() => {
    loadGroup();
    const id = setInterval(loadGroup, 4000);
    return () => clearInterval(id);
  }, [loadGroup]);

  async function handleAdd(dishId: string, dishName: string) {
    if (!participantName.trim()) {
      setNotice("Please enter your name at the top first so your friends know what you picked!");
      return;
    }
    setBusyId(dishId);
    setNotice(null);
    try {
      const res = await addGroupOrderItem(code, participantName.trim(), dishId, 1);
      setGroup(res.group);
      setNotice(`Added ${dishName} for ${participantName.trim()}!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add dish.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(itemId: number) {
    try {
      const res = await removeGroupOrderItem(code, itemId);
      setGroup(res.group);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove item.");
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored.
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f8f8f8]">
        <p className="text-sm font-semibold text-[#696969]">Loading group order...</p>
      </div>
    );
  }

  if (!group || !group.restaurant) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#f8f8f8] p-6 text-center">
        <h1 className="text-2xl font-extrabold text-[#1c1c1c]">Group order not found</h1>
        <p className="mt-2 text-sm text-[#696969]">{error || "This link may be invalid."}</p>
        <Link
          href="/"
          className="mt-5 rounded-xl bg-[#e23744] px-5 py-2.5 text-sm font-bold text-white"
        >
          Back to Twiggy
        </Link>
      </div>
    );
  }

  const banner = getRestaurantPhoto(group.restaurant.cuisine, group.restaurant.id);

  return (
    <div className="min-h-screen bg-[#f8f8f8] pb-20">
      {/* Real Restaurant Hero Banner */}
      <div className="relative h-56 overflow-hidden">
        <img src={banner} alt={group.restaurant.name} className="h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/35" />
        <div className="relative z-10 mx-auto flex h-full max-w-6xl flex-col justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center justify-between">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/90 px-3 py-1.5 text-xs font-bold text-[#1c1c1c]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Twiggy
            </Link>
            <button
              onClick={copyLink}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#e23744] px-3.5 py-1.5 text-xs font-bold text-white shadow"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Link Copied!" : "Share Link"}
            </button>
          </div>
          <div className="text-white">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-[11px] font-semibold backdrop-blur-sm">
              <Users className="h-3.5 w-3.5" />
              {group.title} · Hosted by {group.host_name} · {group.code}
            </div>
            <h1 className="mt-1.5 text-2xl font-extrabold sm:text-3xl">
              {group.restaurant.name}
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-white/85">
              <span>{group.restaurant.cuisine} · {group.restaurant.city}</span>
              <span className="flex items-center gap-1">
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                {group.restaurant.rating.toFixed(1)}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" /> {group.restaurant.eta_minutes} mins
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Main Content: Left Menu / Right Live Group Basket */}
      <div className="mx-auto mt-6 grid max-w-6xl grid-cols-1 gap-6 px-4 sm:px-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {/* Participant Name Box */}
          <div className="rounded-2xl border border-[#ececec] bg-white p-4 shadow-sm">
            <label className="mb-1.5 block text-xs font-bold text-[#1c1c1c]">
              Your name (shown next to items you add):
            </label>
            <input
              type="text"
              value={participantName}
              onChange={(e) => setParticipantName(e.target.value)}
              placeholder="e.g. Rohan, Priya, Aarav..."
              className="w-full rounded-xl border border-[#ddd] px-3.5 py-2.5 text-sm outline-none focus:border-[#e23744]"
            />
          </div>

          {notice && (
            <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-xs font-semibold text-[#24963f]">
              {notice}
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {/* Full Restaurant Menu */}
          <div className="rounded-2xl border border-[#ececec] bg-white p-4 shadow-sm sm:p-5">
            <h2 className="mb-3 text-lg font-extrabold text-[#1c1c1c]">
              Add your dishes ({group.menu?.length || 0})
            </h2>
            <div className="divide-y divide-[#f0f0f0]">
              {(group.menu || []).map((dish) => (
                <div key={dish.id} className="flex items-center justify-between gap-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-block h-2.5 w-2.5 rounded-full ${
                          dish.veg_type === "veg"
                            ? "bg-green-600"
                            : dish.veg_type === "egg"
                              ? "bg-amber-500"
                              : "bg-red-600"
                        }`}
                      />
                      <h3 className="text-sm font-bold text-[#1c1c1c]">{dish.name}</h3>
                      {dish.jain_friendly && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          Jain
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#696969]">
                      <span className="font-bold text-[#1c1c1c]">₹{dish.price}</span>
                      <span>★ {dish.rating.toFixed(1)}</span>
                      {dish.spice_level >= 3 && (
                        <span className="inline-flex items-center gap-0.5 text-[#e23744]">
                          <Flame className="h-3 w-3" /> {dish.spice_level}/5
                        </span>
                      )}
                      {dish.allergens.length > 0 && (
                        <span className="text-[10px] text-orange-700">
                          Contains: {dish.allergens.join(", ")}
                        </span>
                      )}
                    </div>
                    {!dish.safe_for_host && dish.host_note && (
                      <p className="mt-0.5 text-[10px] font-semibold text-amber-700">
                        Note: {dish.host_note}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => handleAdd(dish.id, dish.name)}
                    disabled={busyId === dish.id || group.status !== "OPEN"}
                    className="flex shrink-0 items-center gap-1 rounded-xl border border-[#e23744] bg-[#fff1f2] px-4 py-2 text-xs font-extrabold text-[#e23744] transition hover:bg-[#e23744] hover:text-white disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {busyId === dish.id ? "..." : "ADD"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Live Shared Group Basket */}
        <aside className="h-fit rounded-2xl border border-[#ececec] bg-white p-5 shadow-sm lg:sticky lg:top-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-[#1c1c1c]">Group Basket</h2>
            <span className="rounded-full bg-[#fff1f2] px-2.5 py-0.5 text-[11px] font-bold text-[#e23744]">
              {group.status}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#696969]">
            Updates live as everyone adds items.
          </p>

          {group.items.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#888]">
              No dishes added yet. Be the first!
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {group.items.map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-[#e23744]">{item.participant_name}</p>
                    <p className="truncate font-medium text-[#1c1c1c]">
                      {item.quantity}× {item.dish_name}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-bold text-[#1c1c1c]">₹{item.line_total}</span>
                    {group.status === "OPEN" && (
                      <button
                        onClick={() => handleRemove(item.id)}
                        className="rounded p-1 text-[#999] hover:bg-red-50 hover:text-red-600"
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {/* Per-friend split summary */}
              <div className="border-t border-[#f0f0f0] pt-3">
                <p className="mb-1.5 text-[11px] font-bold uppercase text-[#888]">Split by friend</p>
                {group.participant_totals.map((pt) => (
                  <div key={pt.name} className="flex justify-between text-xs text-[#444]">
                    <span>{pt.name}</span>
                    <span className="font-bold">₹{pt.subtotal_inr}</span>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between border-t border-[#e8e8e8] pt-3 text-base font-extrabold text-[#1c1c1c]">
                <span>Total ({group.total_items})</span>
                <span>₹{group.total_inr}</span>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
