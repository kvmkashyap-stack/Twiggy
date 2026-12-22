// ==============================================================================
// frontend/src/components/GeniePanel.tsx
// Purpose: Clean consumer-facing Twiggy Genie dining concierge drawer.
//          Streams responses live with expandable human-readable activity steps,
//          multi-turn conversation memory, quick prompts, and live cart sync.
// ==============================================================================

"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ListChecks,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { streamGenieChat } from "@/lib/api";
import type { CartSnapshot, GenieChatMessage, ToolTraceItem } from "@/lib/types";

// Friendly starter suggestions shown as quick chips.
const QUICK_PROMPTS = [
  "Order something spicy under ₹300 arriving in 30 mins",
  "Suggest a light Jain lunch",
  "I want something delicious",
  "Order 10 paneer dishes for the office",
  "Track my latest order",
];

// Map internal action names to clean, everyday customer-facing labels.
const FRIENDLY_ACTION_LABELS: Record<string, string> = {
  search_restaurants: "Searched restaurants",
  get_menu: "Checked menu",
  add_to_cart: "Added item to cart",
  view_cart: "Reviewed cart",
  preview_order: "Prepared order summary",
  place_order: "Placed order",
  track_order: "Checked order status",
  cancel_order: "Cancelled order",
};

interface GeniePanelProps {
  open: boolean;
  onClose: () => void;
  onCartUpdated: (cart: CartSnapshot) => void;
  onOrderLikelyPlaced: () => void;
}

export default function GeniePanel({
  open,
  onClose,
  onCartUpdated,
  onOrderLikelyPlaced,
}: GeniePanelProps) {
  const [threadId, setThreadId] = useState<string>(() => `thread-${Date.now()}`);
  const [messages, setMessages] = useState<GenieChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi! I'm Genie, your Twiggy dining concierge. Tell me what you're craving, your budget, or delivery time — I'll respect your food preferences and always let you review your order before placing it.",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveTools, setLiveTools] = useState<ToolTraceItem[]>([]);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveTools, streaming]);

  if (!open) return null;

  async function sendMessage(text: string, confirmOrder = false) {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;

    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", content: trimmed, timestamp: now },
    ]);
    setInput("");
    setStreaming(true);
    setLiveTools([]);

    const collectedTools: ToolTraceItem[] = [];
    let pendingReply = "";

    await streamGenieChat(trimmed, threadId, confirmOrder, {
      onToolCall: (trace) => {
        collectedTools.push(trace);
        setLiveTools([...collectedTools]);
        if (trace.tool === "place_order" && trace.result?.ok) {
          onOrderLikelyPlaced();
        }
      },
      onAssistantMessage: (payload) => {
        setThreadId(payload.thread_id);
        pendingReply = payload.reply;
      },
      onCartUpdate: (cart) => {
        onCartUpdated(cart);
      },
      onDone: (metrics) => {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: pendingReply || "Done!",
            toolTrace: [...collectedTools],
            latencyMs: metrics.latency_ms,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
        setLiveTools([]);
        setStreaming(false);
      },
      onError: (errMsg) => {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: "error",
            content: errMsg,
            toolTrace: collectedTools.length ? [...collectedTools] : undefined,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
        setLiveTools([]);
        setStreaming(false);
      },
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-sm">
      <div className="animate-slide-in-right flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
        {/* Clean Consumer Header (zero technical stack labels) */}
        <div className="flex items-center justify-between bg-gradient-to-r from-[#e23744] to-[#ff5a5f] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold leading-tight">Twiggy Genie</h2>
              <p className="text-[11px] text-white/90">Your personal dining concierge</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setThreadId(`thread-${Date.now()}`);
                setMessages(messages.slice(0, 1));
              }}
              className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold hover:bg-white/25"
            >
              New chat
            </button>
            <button
              onClick={onClose}
              className="rounded-full p-1.5 hover:bg-white/20"
              aria-label="Close Genie"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Messages Area */}
        <div className="flex-1 space-y-3 overflow-y-auto bg-[#f8f8f8] p-4">
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            const isError = msg.role === "error";
            const traceOpen = expandedTraceId === msg.id;
            return (
              <div key={msg.id} className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}>
                {/* Expandable Consumer-Friendly Activity Trace */}
                {msg.toolTrace && msg.toolTrace.length > 0 && (
                  <div className="mb-1.5 w-full max-w-[92%]">
                    <button
                      onClick={() => setExpandedTraceId(traceOpen ? null : msg.id)}
                      className="flex items-center gap-1.5 rounded-lg border border-[#e2e2e2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#555] hover:border-[#e23744]"
                    >
                      <ListChecks className="h-3 w-3 text-[#e23744]" />
                      <span>
                        {msg.toolTrace.length} action
                        {msg.toolTrace.length > 1 ? "s" : ""} completed
                      </span>
                      {traceOpen ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                    </button>
                    {traceOpen && (
                      <div className="mt-1 space-y-1.5 rounded-xl border border-[#e5e5e5] bg-white p-2.5 text-[11px]">
                        {msg.toolTrace.map((t, idx) => (
                          <div key={idx} className="rounded-lg bg-[#f6f6f6] p-2">
                            <p className="font-semibold text-[#1c1c1c]">
                              {idx + 1}. {FRIENDLY_ACTION_LABELS[t.tool] || t.tool}
                            </p>
                            <p className="mt-0.5 text-[10px] text-[#666]">
                              {t.result?.ok === false
                                ? String(t.result.error || "Action blocked")
                                : "Completed successfully"}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div
                  className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                    isUser
                      ? "bg-[#e23744] text-white"
                      : isError
                        ? "border border-red-200 bg-red-50 text-red-700"
                        : "border border-[#ececec] bg-white text-[#1c1c1c]"
                  }`}
                >
                  {msg.content}
                </div>
                <span className="mt-1 px-1 text-[10px] text-[#999]">{msg.timestamp}</span>
              </div>
            );
          })}

          {streaming && (
            <div className="space-y-1.5 rounded-xl border border-[#ececec] bg-white p-3 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[#e23744]">
                <span className="h-2 w-2 animate-ping rounded-full bg-[#e23744]" />
                Finding the best options for you...
              </div>
              {liveTools.map((t, idx) => (
                <p key={idx} className="text-[11px] text-[#555]">
                  • {FRIENDLY_ACTION_LABELS[t.tool] || t.tool}
                </p>
              ))}
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Quick Prompts + One-Click Confirm */}
        <div className="border-t border-[#ececec] bg-white px-4 pt-3">
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-2">
            <button
              onClick={() => sendMessage("yes", true)}
              disabled={streaming}
              className="flex shrink-0 items-center gap-1 rounded-full border border-green-300 bg-green-50 px-3 py-1 text-[11px] font-bold text-[#24963f] hover:bg-green-100 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3 w-3" /> Yes, confirm order
            </button>
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                onClick={() => sendMessage(prompt)}
                disabled={streaming}
                className="shrink-0 rounded-full border border-[#e0e0e0] bg-[#fafafa] px-3 py-1 text-[11px] font-medium text-[#444] hover:border-[#e23744] hover:text-[#e23744] disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="flex items-center gap-2 border-t border-[#f0f0f0] bg-white p-3.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Genie: 'make it two' or 'spicy veg under ₹300'..."
            className="flex-1 rounded-xl border border-[#ddd] px-3.5 py-2.5 text-sm outline-none focus:border-[#e23744]"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e23744] text-white transition hover:bg-[#c92533] disabled:opacity-50"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
