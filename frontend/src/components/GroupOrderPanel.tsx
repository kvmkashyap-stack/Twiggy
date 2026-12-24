// ==============================================================================
// frontend/src/components/GroupOrderPanel.tsx
// Purpose: Host drawer for creating shareable Group Orders where friends add
//          items from a shared link (/group/GRP-XXXXXX) with zero login required.
//          Watches live friend additions and loads the combined order to cart.
// ==============================================================================

"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  ShoppingBag,
  Users,
  X,
} from "lucide-react";
import {
  createGroupOrder,
  fetchHostGroupOrders,
  loadGroupOrderToCart,
} from "@/lib/api";
import type {
  CartSnapshot,
  GroupOrderRecord,
  RestaurantSummary,
} from "@/lib/types";

interface GroupOrderPanelProps {
  open: boolean;
  restaurants: RestaurantSummary[];
  onClose: () => void;
  onCartLoaded: (cart: CartSnapshot) => void;
  onToast: (text: string) => void;
}

export default function GroupOrderPanel({
  open,
  restaurants,
  onClose,
  onCartLoaded,
  onToast,
}: GroupOrderPanelProps) {
  const [groups, setGroups] = useState<GroupOrderRecord[]>([]);
  const [title, setTitle] = useState("Friday Team Feast");
  const openRests = restaurants.filter((r) => r.is_open);
  const [restaurantId, setRestaurantId] = useState<string>("");
  const [creating, setCreating] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [loadingCartCode, setLoadingCartCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Pick a sensible default open restaurant when opened.
  useEffect(() => {
    if (open && !restaurantId && openRests.length > 0) {
      setRestaurantId(openRests[0].id);
    }
  }, [open, restaurantId, openRests]);

  async function refreshGroups() {
    try {
      const res = await fetchHostGroupOrders();
      setGroups(res.group_orders);
    } catch {
      // Ignore silent poll errors.
    }
  }

  // Auto-poll every 4 seconds while open so friends' items appear live!
  useEffect(() => {
    if (!open) return;
    refreshGroups();
    const id = setInterval(refreshGroups, 4000);
    return () => clearInterval(id);
  }, [open]);

  if (!open) return null;

  function shareUrl(code: string): string {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
    return `${origin}/group/${code}`;
  }

  async function handleCopy(code: string) {
    try {
      await navigator.clipboard.writeText(shareUrl(code));
      setCopiedCode(code);
      onToast("Group order link copied — share it with your friends!");
      setTimeout(() => setCopiedCode(null), 2500);
    } catch {
      onToast(shareUrl(code));
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!restaurantId) return;
    setCreating(true);
    setError(null);
    try {
      const res = await createGroupOrder(restaurantId, title.trim() || "Group Feast");
      setGroups((prev) => [res.group, ...prev]);
      onToast(`Group link ready: ${res.group.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create group order.");
    } finally {
      setCreating(false);
    }
  }

  async function handleImportToCart(code: string) {
    setLoadingCartCode(code);
    setError(null);
    try {
      const res = await loadGroupOrderToCart(code);
      onCartLoaded(res.cart);
      const skipNote =
        res.skipped.length > 0
          ? ` (${res.skipped.length} item(s) skipped due to your preferences)`
          : "";
      onToast(`Imported ${res.added_count} group dish(es) into your cart${skipNote}!`);
      await refreshGroups();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not move items to cart.");
    } finally {
      setLoadingCartCode(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
      <div className="animate-slide-in-right flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#ececec] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#fff1f2] text-[#e23744]">
              <Users className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-[#1c1c1c]">Group Orders</h2>
              <p className="text-[11px] text-[#696969]">
                Share a link so friends can add their dishes live
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-1.5 text-[#696969] hover:bg-[#f3f3f3]"
            aria-label="Close group orders"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Create Form */}
          <form
            onSubmit={handleCreate}
            className="space-y-3 rounded-2xl border border-[#ececec] bg-[#fafafa] p-4"
          >
            <h3 className="text-sm font-bold text-[#1c1c1c]">Start a new group link</h3>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Order title (e.g. Friday Office Lunch)"
              className="w-full rounded-xl border border-[#ddd] bg-white px-3.5 py-2 text-sm outline-none focus:border-[#e23744]"
            />
            <select
              value={restaurantId}
              onChange={(e) => setRestaurantId(e.target.value)}
              className="w-full rounded-xl border border-[#ddd] bg-white px-3 py-2 text-sm outline-none focus:border-[#e23744]"
            >
              {openRests.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} — {r.cuisine} ({r.city})
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={creating || !restaurantId}
              className="w-full rounded-xl bg-[#e23744] py-2.5 text-sm font-bold text-white transition hover:bg-[#c92533] disabled:opacity-60"
            >
              {creating ? "Creating link..." : "Create Shareable Group Link"}
            </button>
          </form>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {/* Active & Past Group Orders */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-[#1c1c1c]">Your group orders</h3>
            {groups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#ddd] py-10 text-center text-xs text-[#696969]">
                No group orders yet. Create one above to get a shareable link!
              </div>
            ) : (
              groups.map((grp) => (
                <div
                  key={grp.code}
                  className="space-y-3 rounded-2xl border border-[#ececec] bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-[#1c1c1c]">{grp.title}</h4>
                        <span className="rounded-full bg-[#fff1f2] px-2 py-0.5 text-[10px] font-bold text-[#e23744]">
                          {grp.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#696969]">
                        {grp.restaurant?.name} · {grp.restaurant?.city}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#333]">{grp.code}</span>
                  </div>

                  {/* Shareable Link Box */}
                  <div className="flex items-center gap-2 rounded-xl bg-[#f6f6f6] px-3 py-2">
                    <span className="flex-1 truncate font-mono text-[11px] text-[#444]">
                      {shareUrl(grp.code)}
                    </span>
                    <button
                      onClick={() => handleCopy(grp.code)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-[#1c1c1c] shadow-sm hover:text-[#e23744]"
                    >
                      {copiedCode === grp.code ? (
                        <>
                          <Check className="h-3 w-3 text-[#24963f]" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy
                        </>
                      )}
                    </button>
                    <a
                      href={grp.share_path}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1c1c1c] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#333]"
                    >
                      Open <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  {/* Participant Summary */}
                  {grp.items.length > 0 ? (
                    <div className="space-y-1.5 border-t border-[#f0f0f0] pt-2.5 text-xs">
                      {grp.items.map((it) => (
                        <div key={it.id} className="flex items-center justify-between gap-2">
                          <span className="truncate text-[#333]">
                            <strong className="text-[#e23744]">{it.participant_name}:</strong>{" "}
                            {it.quantity}× {it.dish_name}
                          </span>
                          <span className="shrink-0 font-bold text-[#1c1c1c]">
                            ₹{it.line_total}
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between border-t border-[#f0f0f0] pt-2 font-extrabold text-[#1c1c1c]">
                        <span>Total ({grp.total_items} items)</span>
                        <span>₹{grp.total_inr}</span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-[#888]">
                      Waiting for friends to add dishes via the link above...
                    </p>
                  )}

                  {grp.items.length > 0 && grp.status === "OPEN" && (
                    <button
                      onClick={() => handleImportToCart(grp.code)}
                      disabled={loadingCartCode === grp.code}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#24963f] py-2.5 text-xs font-extrabold text-white transition hover:bg-[#1e7e34] disabled:opacity-60"
                    >
                      <ShoppingBag className="h-4 w-4" />
                      {loadingCartCode === grp.code
                        ? "Moving to cart..."
                        : `Move to My Cart & Checkout · ₹${grp.total_inr}`}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
