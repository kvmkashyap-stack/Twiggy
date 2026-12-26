// ==============================================================================
// frontend/src/components/GeniePanel.tsx
// Purpose: Consumer-facing Twiggy Genie dining concierge drawer featuring:
//            - Voice Ordering: live Mic speech-to-text (en-IN) + spoken replies (TTS)
//            - Hinglish + English support (Auto / EN / Hinglish switcher)
//            - Multi-turn conversation memory & live cart sync
//            - Expandable human-readable activity steps
// ==============================================================================

"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Globe2,
  ListChecks,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { streamGenieChat } from "@/lib/api";
import type { CartSnapshot, GenieChatMessage, ToolTraceItem } from "@/lib/types";

// Minimal browser SpeechRecognition typing so strict TypeScript builds cleanly.
interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => BrowserSpeechRecognition;
  webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
};

// Starter suggestions in English and Hinglish for instant testing.
const QUICK_PROMPTS_EN = [
  "Order something spicy under ₹300 arriving in 30 mins",
  "Suggest a light Jain lunch",
  "I want something delicious",
  "Order 10 paneer dishes for the office",
];

const QUICK_PROMPTS_HINGLISH = [
  "Bhai kuch spicy veg ₹300 ke neeche bhej do",
  "Do kar do aur order summary dikhao",
  "Haan order kar do",
  "Mera order kahan hai?",
];

// Immediate welcome and language-switch messages spoken & shown by Genie.
const LANGUAGE_WELCOME: Record<"auto" | "en" | "hinglish", string> = {
  auto: "Hi! Tap the mic or type in English or Hinglish. Tell me what you're craving, your budget, or spice level — I'll check your preferences and wait for your \"yes\" (or \"haan\") before placing any order.",
  en: "Hi! I'll speak with you in English. Tap the mic or type what you're craving — I'll check your preferences and always wait for your \"yes\" before placing an order.",
  hinglish:
    "Namaste! Ab main aapse Hinglish mein baat karunga. Mic dabayein ya type karein ki aapko kya khane ka mann hai — order se pehle main hamesha aapka \"haan\" loonga.",
};

const LANGUAGE_SWITCH_REPLY: Record<"auto" | "en" | "hinglish", string> = {
  auto: "Auto mode is on! I'll match English or Hinglish automatically based on what you say or type.",
  en: "Switched to English! From now on I'll reply and speak only in English. What would you like to order?",
  hinglish:
    "Bilkul! Ab hum sirf Hinglish mein baat karenge. Boliye ya likhiye, aaj kya mangwana hai?",
};

// Clean everyday customer-facing labels for activity trace.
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

// Strip simple markdown symbols so spoken replies sound smooth and natural.
function toSpeechText(raw: string): string {
  return raw
    .replace(/\*\*/g, "")
    .replace(/[#*_`]/g, "")
    .replace(/₹/g, "rupees ")
    .replace(/\s+/g, " ")
    .trim();
}

interface GeniePanelProps {
  open: boolean;
  autoStartVoice?: boolean;
  onVoiceHandled?: () => void;
  onClose: () => void;
  onCartUpdated: (cart: CartSnapshot) => void;
  onOrderLikelyPlaced: () => void;
}

export default function GeniePanel({
  open,
  autoStartVoice = false,
  onVoiceHandled,
  onClose,
  onCartUpdated,
  onOrderLikelyPlaced,
}: GeniePanelProps) {
  const [threadId, setThreadId] = useState<string>(() => `thread-${Date.now()}`);
  const [language, setLanguage] = useState<"auto" | "en" | "hinglish">("auto");
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(true);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const transcriptRef = useRef<string>("");
  const sendMessageRef = useRef<(text: string, confirmOrder?: boolean) => Promise<void>>(
    async () => {}
  );

  const [messages, setMessages] = useState<GenieChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi! Tap the mic or type in English or Hinglish. Tell me what you're craving, your budget, or spice level — I'll check your preferences and wait for your \"yes\" (or \"haan\") before placing any order.",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveTools, setLiveTools] = useState<ToolTraceItem[]>([]);
  const [liveDraft, setLiveDraft] = useState("");
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveTools, streaming, listening]);

  // Stop any active mic or speech cleanly when closing the drawer.
  useEffect(() => {
    if (!open) {
      recognitionRef.current?.stop();
      setListening(false);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setSpeakingMsgId(null);
    }
  }, [open]);

  // Read text aloud using built-in browser Text-to-Speech (free, zero keys needed).
  function speakText(text: string, msgId: string, langOverride?: "auto" | "en" | "hinglish") {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const clean = toSpeechText(text);
    if (!clean) return;
    const activeLang = langOverride || language;
    const utterance = new SpeechSynthesisUtterance(clean);
    // Prefer Indian voice for natural ₹ and Hinglish pronunciation.
    const voices = window.speechSynthesis.getVoices();
    const indianVoice = voices.find((v) => v.lang.toLowerCase().includes("en-in"));
    const hindiVoice = voices.find((v) => v.lang.toLowerCase().includes("hi-in"));
    const englishVoice = voices.find((v) => v.lang.toLowerCase().startsWith("en"));

    if (activeLang === "hinglish") {
      utterance.lang = hindiVoice ? "hi-IN" : "en-IN";
      if (hindiVoice) utterance.voice = hindiVoice;
      else if (indianVoice) utterance.voice = indianVoice;
    } else {
      utterance.lang = "en-IN";
      if (indianVoice) utterance.voice = indianVoice;
      else if (englishVoice) utterance.voice = englishVoice;
    }
    utterance.rate = 1.02;
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utterance);
  }

  // Switch active language AND immediately confirm in chat + voice in that language.
  function handleLanguageSwitch(nextLang: "auto" | "en" | "hinglish") {
    if (nextLang === language) return;
    stopSpeaking();
    setLanguage(nextLang);
    const reply = LANGUAGE_SWITCH_REPLY[nextLang];
    const msgId = `lang-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: msgId,
        role: "assistant",
        content: reply,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
    if (voiceOutputEnabled) {
      speakText(reply, msgId, nextLang);
    }
  }

  function stopSpeaking() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
  }

  // Send a typed OR spoken message into Genie and optionally speak the reply aloud.
  async function sendMessage(text: string, confirmOrder = false) {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;

    stopSpeaking();
    setVoiceNote(null);
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", content: trimmed, timestamp: now },
    ]);
    setInput("");
    setStreaming(true);
    setLiveTools([]);
    setLiveDraft("");

    const collectedTools: ToolTraceItem[] = [];
    let pendingReply = "";

    await streamGenieChat(
      trimmed,
      threadId,
      confirmOrder,
      {
        onToolCall: (trace) => {
          collectedTools.push(trace);
          setLiveTools([...collectedTools]);
          if (trace.tool === "place_order" && trace.result?.ok) {
            onOrderLikelyPlaced();
          }
        },
        onToken: (delta) => {
          setLiveDraft((prev) => prev + delta);
        },
        onAssistantMessage: (payload) => {
          setThreadId(payload.thread_id);
          pendingReply = payload.reply;
        },
        onCartUpdate: (cart) => {
          onCartUpdated(cart);
        },
        onDone: (metrics) => {
          const msgId = `a-${Date.now()}`;
          const finalReply = pendingReply || "Done!";
          setMessages((prev) => [
            ...prev,
            {
              id: msgId,
              role: "assistant",
              content: finalReply,
              toolTrace: [...collectedTools],
              latencyMs: metrics.latency_ms,
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            },
          ]);
          setLiveTools([]);
          setLiveDraft("");
          setStreaming(false);
          if (voiceOutputEnabled) {
            speakText(finalReply, msgId);
          }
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
          setLiveDraft("");
          setStreaming(false);
        },
      },
      language
    );
  }

  // Keep ref pointed at the latest sendMessage so voice callbacks never use stale state.
  sendMessageRef.current = sendMessage;

  // Toggle live microphone recording using the browser's Web Speech API.
  function toggleMic() {
    if (typeof window === "undefined") return;
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if recognition already ended.
      }
      setListening(false);
      return;
    }

    const win = window as SpeechWindow;
    const RecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecognitionCtor) {
      setVoiceNote(
        "Voice input works best in Chrome or Edge. Please switch browsers or type your order below."
      );
      return;
    }

    stopSpeaking();
    setVoiceNote(null);
    transcriptRef.current = "";
    const recognition = new RecognitionCtor();
    // Indian English recognizes both English & Hinglish phrases well.
    recognition.lang = "en-IN";
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i++) {
        const piece = (event.results[i][0]?.transcript || "").trim();
        if (piece) parts.push(piece);
      }
      const combined = parts.join(" ").trim();
      transcriptRef.current = combined;
      setInput(combined);
    };

    recognition.onerror = (event) => {
      setListening(false);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceNote(
          "Microphone permission was blocked. Allow mic access in your browser address bar and try again."
        );
      } else if (event.error === "audio-capture") {
        setVoiceNote("No working microphone found. Check your mic settings or type your order below.");
      } else if (event.error === "no-speech") {
        setVoiceNote("No speech detected — tap the mic and speak clearly.");
      } else if (event.error === "network") {
        setVoiceNote("Voice recognition needs an internet connection — please try again.");
      } else if (event.error !== "aborted") {
        setVoiceNote("Didn't catch that clearly — tap the mic and try speaking again.");
      }
    };

    recognition.onend = () => {
      setListening(false);
      const spoken = transcriptRef.current.trim();
      transcriptRef.current = "";
      // Automatically send the spoken command straight into Genie using latest state!
      if (spoken) {
        void sendMessageRef.current(spoken);
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
      setVoiceNote("Listening... speak naturally in English or Hinglish.");
    } catch {
      setListening(false);
      setVoiceNote("Could not start the microphone. Tap the mic button to try again.");
    }
  }

  // Trigger mic immediately if user tapped the Header voice shortcut button.
  useEffect(() => {
    if (open && autoStartVoice) {
      onVoiceHandled?.();
      setTimeout(() => {
        if (!listening && !streaming) toggleMic();
      }, 250);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoStartVoice]);

  if (!open) return null;

  const activePrompts = language === "hinglish" ? QUICK_PROMPTS_HINGLISH : QUICK_PROMPTS_EN;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-sm">
      <div className="animate-slide-in-right flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
        {/* Header with Voice Output Toggle & Language Selector */}
        <div className="bg-gradient-to-r from-[#e23744] to-[#ff5a5f] px-5 py-4 text-white">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold leading-tight">Twiggy Genie</h2>
                <p className="text-[11px] text-white/90">Voice &amp; Hinglish dining concierge</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {/* Toggle spoken voice replies on/off */}
              <button
                onClick={() => {
                  if (voiceOutputEnabled) stopSpeaking();
                  setVoiceOutputEnabled((v) => !v);
                }}
                className="rounded-lg bg-white/15 p-1.5 hover:bg-white/25"
                title={voiceOutputEnabled ? "Mute voice replies" : "Read replies aloud"}
                aria-label="Toggle voice output"
              >
                {voiceOutputEnabled ? (
                  <Volume2 className="h-4 w-4" />
                ) : (
                  <VolumeX className="h-4 w-4 opacity-70" />
                )}
              </button>
              <button
                onClick={() => {
                  stopSpeaking();
                  setThreadId(`thread-${Date.now()}`);
                  setMessages([
                    {
                      id: `welcome-${Date.now()}`,
                      role: "assistant",
                      content: LANGUAGE_WELCOME[language],
                      timestamp: new Date().toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      }),
                    },
                  ]);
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

          {/* Compact Language Switcher: Auto / English / Hinglish */}
          <div className="mt-3 flex items-center gap-1.5">
            <Globe2 className="h-3.5 w-3.5 text-white/80" />
            {(
              [
                { id: "auto", label: "Auto" },
                { id: "en", label: "English" },
                { id: "hinglish", label: "Hinglish" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => handleLanguageSwitch(opt.id)}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                  language === opt.id
                    ? "bg-white text-[#e23744]"
                    : "bg-white/15 text-white hover:bg-white/25"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Messages Area */}
        <div className="flex-1 space-y-3 overflow-y-auto bg-[#f8f8f8] p-4">
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            const isError = msg.role === "error";
            const traceOpen = expandedTraceId === msg.id;
            const isSpeakingThis = speakingMsgId === msg.id;
            return (
              <div key={msg.id} className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}>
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

                <div className="mt-1 flex items-center gap-2 px-1 text-[10px] text-[#999]">
                  <span>{msg.timestamp}</span>
                  {msg.role === "assistant" && (
                    <button
                      onClick={() =>
                        isSpeakingThis ? stopSpeaking() : speakText(msg.content, msg.id)
                      }
                      className="inline-flex items-center gap-0.5 font-semibold text-[#e23744] hover:underline"
                    >
                      {isSpeakingThis ? (
                        <>
                          <VolumeX className="h-3 w-3" /> Stop
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3 w-3" /> Listen
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {streaming && (
            <div className="space-y-2">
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
              {liveDraft && (
                <div className="max-w-[90%] whitespace-pre-wrap rounded-2xl border border-[#ececec] bg-white px-4 py-2.5 text-sm text-[#1c1c1c] shadow-sm">
                  {liveDraft}
                </div>
              )}
            </div>
          )}

          {listening && (
            <div className="flex items-center gap-3 rounded-2xl border border-[#e23744]/30 bg-[#fff1f2] p-3 text-xs font-bold text-[#e23744]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e23744] text-white animate-pulse">
                <Mic className="h-4 w-4" />
              </span>
              <div className="flex-1">
                <p>Listening... speak your order now</p>
                {input && <p className="mt-0.5 font-medium text-[#333]">&ldquo;{input}&rdquo;</p>}
              </div>
              <button
                onClick={toggleMic}
                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-[#e23744] shadow-sm"
              >
                Stop
              </button>
            </div>
          )}

          {voiceNote && !listening && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
              {voiceNote}
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Quick Prompts + One-Click Confirm */}
        <div className="border-t border-[#ececec] bg-white px-4 pt-3">
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-2">
            <button
              onClick={() => sendMessage(language === "hinglish" ? "haan order kar do" : "yes", true)}
              disabled={streaming}
              className="flex shrink-0 items-center gap-1 rounded-full border border-green-300 bg-green-50 px-3 py-1 text-[11px] font-bold text-[#24963f] hover:bg-green-100 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3 w-3" />{" "}
              {language === "hinglish" ? "Haan, confirm karo" : "Yes, confirm order"}
            </button>
            {activePrompts.map((prompt) => (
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

        {/* Input Form with Prominent Mic Button */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="flex items-center gap-2 border-t border-[#f0f0f0] bg-white p-3.5"
        >
          <button
            type="button"
            onClick={toggleMic}
            disabled={streaming}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition ${
              listening
                ? "bg-[#e23744] text-white ring-4 ring-[#e23744]/25"
                : "border border-[#e23744]/40 bg-[#fff1f2] text-[#e23744] hover:bg-[#e23744] hover:text-white"
            }`}
            title={listening ? "Stop recording" : "Speak to order (English / Hinglish)"}
            aria-label="Voice order microphone"
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              language === "hinglish"
                ? "Boliye ya likhiye: 'spicy veg 300 ke neeche'..."
                : "Tap mic or type: 'spicy veg under ₹300'..."
            }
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
