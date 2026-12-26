// ==============================================================================
// frontend/src/components/CartDrawer.tsx
// Purpose: Live Zomato-style cart slide-over wired to:
//          GET /api/cart, PATCH /api/cart/items/{id}, DELETE /api/cart,
//          POST /api/orders/preview, and POST /api/orders.
//          Visibly shows the server confirmation_id, expiry timer, and the
//          mandatory SECOND confirmation when total > ₹2,000!
// ==============================================================================

"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MapPin,
  Minus,
  Plus,
  ReceiptText,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import {
  clearCart,
  placeOrder,
  previewOrder,
  updateCartQuantity,
} from "@/lib/api";
import type { BillBreakdown, CartSnapshot, OrderPreviewResponse, OrderRecord } from "@/lib/types";

interface CartDrawerProps {
  open: boolean;
  cart: CartSnapshot | null;
  customerName?: string;
  onClose: () => void;
  onCartUpdated: (cart: CartSnapshot) => void;
  onOrderPlaced: (order: OrderRecord) => void;
}

export default function CartDrawer({
  open,
  cart,
  customerName = "Guest",
  onClose,
  onCartUpdated,
  onOrderPlaced,
}: CartDrawerProps) {
  const [preview, setPreview] = useState<OrderPreviewResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Clear preview token whenever the drawer opens with a different cart total/items.
  useEffect(() => {
    setPreview(null);
    setHighValueChecked(false);
    setError(null);
  }, [cart?.total_inr, cart?.total_items, cart?.restaurant_id]);

  // Live countdown timer showing the confirmation token's real 5-minute TTL.
  useEffect(() => {
    if (!preview) return;
    const expiryMs = new Date(preview.expires_at).getTime();
    const tick = () => {
      const remaining = Math.max(0, Math.floor((expiryMs - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [preview]);

  if (!open) return null;

  // Update quantity (+1 / -1) directly against FastAPI.
  async function changeQty(dishId: string, newQty: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await updateCartQuantity(dishId, newQty);
      onCartUpdated(res.cart);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update quantity.");
    } finally {
      setBusy(false);
    }
  }

  // Clear all items in the authenticated user's cart.
  async function handleClear() {
    setBusy(true);
    setError(null);
    try {
      const res = await clearCart();
      onCartUpdated(res.cart);
      setPreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear cart.");
    } finally {
      setBusy(false);
    }
  }

  // Step 1: Ask backend for a real server-side confirmation_id + cart hash.
  async function handlePreview() {
    setBusy(true);
    setError(null);
    setHighValueChecked(false);
    try {
      const p = await previewOrder();
      setPreview(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview failed.");
    } finally {
      setBusy(false);
    }
  }

  // Step 2: Place the order using the real server-issued confirmation_id.
  async function handlePlaceOrder() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const res = await placeOrder(preview.confirmation_id, highValueChecked);
      setPreview(null);
      setHighValueChecked(false);
      onOrderPlaced(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Order placement blocked.");
    } finally {
      setBusy(false);
    }
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");

  // Use server-computed bill breakdown when present; fall back seamlessly during deploys.
  const activeBill: BillBreakdown | null =
    cart && !cart.empty
      ? preview?.bill || {
          restaurant_name: cart.restaurant_name || "Restaurant",
          customer_name: customerName,
          delivery_address: cart.delivery_address,
          subtotal_inr: cart.total_inr,
          gst_rate_pct: 5,
          gst_inr: Math.round(cart.total_inr * 0.05),
          delivery_fee_inr: cart.total_inr >= 499 ? 0 : 35,
          payable_total_inr:
            cart.total_inr +
            Math.round(cart.total_inr * 0.05) +
            (cart.total_inr >= 499 ? 0 : 35),
        }
      : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
      <div className="animate-slide-in-right flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#e8e8e8] px-5 py-4">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-[#e23744]" />
            <h2 className="text-lg font-extrabold text-[#1c1c1c]">Your Cart</h2>
          </div>
          <div className="flex items-center gap-1">
            {cart && !cart.empty && (
              <button
                onClick={handleClear}
                disabled={busy}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#696969] hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear
              </button>
            )}
            <button
              onClick={onClose}
              className="rounded-full p-1.5 text-[#696969] hover:bg-[#f3f3f3]"
              aria-label="Close cart"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {!cart || cart.empty ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#fff1f2]">
                <ShoppingBag className="h-8 w-8 text-[#e23744]" />
              </div>
              <h3 className="text-base font-bold text-[#1c1c1c]">Your cart is empty</h3>
              <p className="mt-1 max-w-xs text-xs text-[#696969]">
                Pick dishes from any open restaurant or ask Genie to build a safe meal for you.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Restaurant summary */}
              <div className="rounded-xl border border-[#ececec] bg-[#fafafa] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[#1c1c1c]">
                    {cart.restaurant_name}
                  </span>
                  <span className="text-[11px] font-bold text-[#696969]">
                    {cart.restaurant_id}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-3 text-xs text-[#696969]">
                  <span className="flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-[#e23744]" />
                    ETA: {cart.eta_minutes} mins
                  </span>
                  <span className="flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-[#24963f]" />
                    {cart.delivery_address}
                  </span>
                </div>
              </div>

              {/* Cart Items */}
              <div className="divide-y divide-[#f0f0f0] rounded-xl border border-[#ececec] px-3.5">
                {cart.items.map((item) => (
                  <div key={item.dish_id} className="flex items-center justify-between gap-3 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-[#1c1c1c]">{item.name}</p>
                      <p className="text-xs text-[#696969]">
                        ₹{item.unit_price} each · {item.dish_id}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center overflow-hidden rounded-lg border border-[#e23744] bg-[#fff1f2]">
                        <button
                          onClick={() => changeQty(item.dish_id, item.quantity - 1)}
                          disabled={busy}
                          className="px-2 py-1 text-[#e23744] hover:bg-[#e23744] hover:text-white"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="min-w-6 text-center text-xs font-extrabold text-[#e23744]">
                          {item.quantity}
                        </span>
                        <button
                          onClick={() => changeQty(item.dish_id, item.quantity + 1)}
                          disabled={busy}
                          className="px-2 py-1 text-[#e23744] hover:bg-[#e23744] hover:text-white"
                          aria-label="Increase quantity"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                      <span className="w-14 text-right text-sm font-bold text-[#1c1c1c]">
                        ₹{item.line_total}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Warnings from backend (soft budget / > ₹2,000 rule) */}
              {cart.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>{w}</span>
                </div>
              ))}

              {/* Realistic Itemized Bill Receipt (shown before confirming payment) */}
              {preview && activeBill && (
                <div className="rounded-2xl border border-dashed border-[#c7c7c7] bg-[#fffdf9] p-4 text-xs text-[#1c1c1c] shadow-sm">
                  <div className="flex items-center justify-between border-b border-dashed border-[#d8d8d8] pb-2.5">
                    <span className="flex items-center gap-1.5 text-sm font-extrabold text-[#1c1c1c]">
                      <ReceiptText className="h-4 w-4 text-[#e23744]" />
                      Bill Summary
                    </span>
                    <span className="rounded-full bg-green-50 px-2 py-0.5 font-mono text-[11px] font-bold text-[#24963f]">
                      Expires {mm}:{ss}
                    </span>
                  </div>

                  {/* Restaurant & Customer Details */}
                  <div className="mt-2.5 space-y-1 text-[11px] text-[#555]">
                    <div className="flex items-center justify-between gap-2">
                      <span>Restaurant</span>
                      <span className="truncate font-bold text-[#1c1c1c]">
                        {activeBill.restaurant_name}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>Customer</span>
                      <span className="truncate font-bold text-[#1c1c1c]">
                        {activeBill.customer_name}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>Deliver to</span>
                      <span className="max-w-[65%] truncate text-right font-medium text-[#333]">
                        {activeBill.delivery_address}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>Bill Ref</span>
                      <span className="truncate font-mono text-[10px] text-[#666]">
                        {preview.confirmation_id}
                      </span>
                    </div>
                  </div>

                  {/* Ordered Items */}
                  <div className="my-2.5 space-y-1 border-y border-dashed border-[#d8d8d8] py-2.5 text-[11px]">
                    {cart.items.map((it) => (
                      <div key={it.dish_id} className="flex items-center justify-between gap-2">
                        <span className="truncate text-[#333]">
                          {it.quantity} × {it.name}
                        </span>
                        <span className="shrink-0 font-semibold text-[#1c1c1c]">
                          ₹{it.line_total}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Taxes & Charges */}
                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between text-[#555]">
                      <span>Item Subtotal</span>
                      <span className="font-semibold text-[#1c1c1c]">
                        ₹{activeBill.subtotal_inr}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[#555]">
                      <span>GST ({activeBill.gst_rate_pct}%)</span>
                      <span className="font-semibold text-[#1c1c1c]">₹{activeBill.gst_inr}</span>
                    </div>
                    <div className="flex items-center justify-between text-[#555]">
                      <span>Delivery Charges</span>
                      {activeBill.delivery_fee_inr === 0 ? (
                        <span className="font-bold text-[#24963f]">FREE</span>
                      ) : (
                        <span className="font-semibold text-[#1c1c1c]">
                          ₹{activeBill.delivery_fee_inr}
                        </span>
                      )}
                    </div>
                    {activeBill.delivery_fee_inr > 0 && activeBill.subtotal_inr < 499 && (
                      <p className="text-[10px] text-[#24963f]">
                        Add ₹{499 - activeBill.subtotal_inr} more for free delivery.
                      </p>
                    )}
                    <div className="flex items-center justify-between border-t border-[#e5e5e5] pt-2 text-sm font-extrabold text-[#1c1c1c]">
                      <span>To Pay</span>
                      <span>₹{activeBill.payable_total_inr}</span>
                    </div>
                  </div>

                  {/* Mandatory SECOND confirmation checkbox when total > ₹2,000 */}
                  {preview.requires_high_value_confirm && (
                    <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] font-semibold text-amber-900">
                      <input
                        type="checkbox"
                        checked={highValueChecked}
                        onChange={(e) => setHighValueChecked(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#e23744]"
                      />
                      <span>
                        Yes, I confirm placing this high-value order of ₹{cart.total_inr} (above ₹
                        {preview.high_value_threshold_inr}).
                      </span>
                    </label>
                  )}
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                  {error}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer Totals & Checkout Buttons */}
        {cart && !cart.empty && (
          <div className="border-t border-[#e8e8e8] bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-[#696969]">
                {preview ? "To Pay (incl. GST & delivery)" : `Items (${cart.total_items})`}
              </span>
              <span className="text-xl font-extrabold text-[#1c1c1c]">
                ₹{preview && activeBill ? activeBill.payable_total_inr : cart.total_inr}
              </span>
            </div>

            {!preview ? (
              <button
                onClick={handlePreview}
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#e23744] py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#c92533] disabled:opacity-60"
              >
                <ReceiptText className="h-4 w-4" />
                {busy ? "Generating bill..." : "Review Bill & Checkout"}
              </button>
            ) : (
              <div className="space-y-2">
                <button
                  onClick={handlePlaceOrder}
                  disabled={
                    busy ||
                    secondsLeft === 0 ||
                    (preview.requires_high_value_confirm && !highValueChecked)
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#24963f] py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#1e7e34] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {busy
                    ? "Placing order..."
                    : secondsLeft === 0
                      ? "Expired — Regenerate Bill"
                      : `Confirm & Pay · ₹${activeBill ? activeBill.payable_total_inr : cart.total_inr}`}
                </button>
                <button
                  onClick={handlePreview}
                  disabled={busy}
                  className="w-full rounded-xl border border-[#ddd] py-2 text-xs font-semibold text-[#555] hover:bg-[#f5f5f5]"
                >
                  Refresh Bill Summary
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
