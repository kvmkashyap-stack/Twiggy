// ==============================================================================
// frontend/src/components/OrdersView.tsx
// Purpose: Live Zomato-style order history & horizontal status tracker:
//          PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
//          Auto-polls GET /api/orders every 5s when active orders exist.
// ==============================================================================

"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  FastForward,
  MapPin,
  Package,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { advanceOrderSimulator, cancelOrder, fetchOrders } from "@/lib/api";
import type { OrderRecord } from "@/lib/types";

const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
const CANCELLABLE = new Set(["PLACED", "ACCEPTED", "PREPARING"]);

interface OrdersViewProps {
  refreshSignal: number;
}

export default function OrdersView({ refreshSignal }: OrdersViewProps) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [stepping, setStepping] = useState(false);

  async function load() {
    try {
      const res = await fetchOrders();
      setOrders(res.orders);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch orders.");
    } finally {
      setLoading(false);
    }
  }

  // Load on mount and whenever parent signals a new order was placed.
  useEffect(() => {
    load();
  }, [refreshSignal]);

  // Auto-poll every 5 seconds while any order is still progressing.
  useEffect(() => {
    const hasActive = orders.some(
      (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
    );
    if (!hasActive) return;
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [orders]);

  async function handleCancel(orderId: string) {
    setBusyId(orderId);
    setError(null);
    try {
      await cancelOrder(orderId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel order.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleStepSimulator() {
    setStepping(true);
    try {
      await advanceOrderSimulator();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulator step failed.");
    } finally {
      setStepping(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        {[1, 2].map((i) => (
          <div key={i} className="h-40 animate-pulse rounded-2xl bg-white" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-[#1c1c1c]">Your Orders</h2>
          <p className="text-xs text-[#696969]">
            Live order progress updates automatically as your meal moves from kitchen to doorstep.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={load}
            className="flex items-center gap-1.5 rounded-xl border border-[#ddd] bg-white px-3.5 py-2 text-xs font-semibold text-[#333] hover:border-[#1c1c1c]"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <button
            onClick={handleStepSimulator}
            disabled={stepping}
            className="flex items-center gap-1.5 rounded-xl bg-[#1c1c1c] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#333] disabled:opacity-60"
          >
            <FastForward className="h-3.5 w-3.5" />
            {stepping ? "Updating..." : "Update Status"}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-[#ececec] bg-white py-16 text-center">
          <Package className="mx-auto mb-3 h-10 w-10 text-[#ccc]" />
          <h3 className="text-base font-bold text-[#1c1c1c]">No orders yet</h3>
          <p className="mt-1 text-xs text-[#696969]">
            Place an order from Discovery or Genie to watch live status tracking here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const currentIdx = LIFECYCLE.indexOf(
              order.status as (typeof LIFECYCLE)[number]
            );
            const isCancelled = order.status === "CANCELLED";
            return (
              <div
                key={order.order_id}
                className="rounded-2xl border border-[#ececec] bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-extrabold text-[#1c1c1c]">
                        {order.restaurant_name}
                      </h3>
                      <span className="rounded-md bg-[#f3f3f3] px-2 py-0.5 font-mono text-[11px] font-bold text-[#555]">
                        {order.order_id}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-3 text-xs text-[#696969]">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-[#e23744]" />
                        ETA: {order.eta_minutes} mins
                      </span>
                      <span className="flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-[#24963f]" />
                        {order.delivery_address}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-lg font-extrabold text-[#1c1c1c]">
                      ₹{order.total_inr}
                    </span>
                    <div className="mt-1">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isCancelled
                            ? "bg-red-100 text-red-700"
                            : order.status === "DELIVERED"
                              ? "bg-green-100 text-[#24963f]"
                              : "bg-[#fff1f2] text-[#e23744]"
                        }`}
                      >
                        {order.status.replaceAll("_", " ")}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Horizontal Zomato-style Progress Stepper */}
                {!isCancelled ? (
                  <div className="mt-5 grid grid-cols-5 gap-2">
                    {LIFECYCLE.map((step, idx) => {
                      const done = idx <= currentIdx;
                      return (
                        <div key={step} className="flex flex-col items-center gap-1.5">
                          <div
                            className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition ${
                              done
                                ? "bg-[#24963f] text-white"
                                : "bg-[#f0f0f0] text-[#999]"
                            }`}
                          >
                            {done ? <CheckCircle2 className="h-4 w-4" /> : idx + 1}
                          </div>
                          <span
                            className={`text-center text-[10px] font-bold ${
                              done ? "text-[#1c1c1c]" : "text-[#999]"
                            }`}
                          >
                            {step.replaceAll("_", " ")}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-4 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    <XCircle className="h-4 w-4" /> This order was cancelled.
                  </div>
                )}

                {/* Items + Cancel Button */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#f0f0f0] pt-3.5">
                  <div className="flex flex-wrap gap-2">
                    {order.items.map((item) => (
                      <span
                        key={item.dish_id}
                        className="rounded-lg bg-[#f8f8f8] px-2.5 py-1 text-xs font-medium text-[#333]"
                      >
                        {item.quantity}× {item.name}
                      </span>
                    ))}
                  </div>
                  {CANCELLABLE.has(order.status) && (
                    <button
                      onClick={() => handleCancel(order.order_id)}
                      disabled={busyId === order.order_id}
                      className="rounded-xl border border-red-200 px-3.5 py-1.5 text-xs font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-60"
                    >
                      {busyId === order.order_id ? "Cancelling..." : "Cancel Order"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
