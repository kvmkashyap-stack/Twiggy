// ==============================================================================
// frontend/src/lib/api.ts
// Purpose: Centralized API client talking directly to our live FastAPI backend.
// Why: Zero hardcoded mock data — every screen reads/writes real backend state
//      using the user's JWT Bearer token stored safely in localStorage.
// ==============================================================================

import type {
  AllDishesResponse,
  AuthResponse,
  CartSnapshot,
  CatalogStats,
  ContextualSuggestionsResponse,
  DietType,
  GroupOrderRecord,
  MenuResponse,
  OrderPreviewResponse,
  OrderRecord,
  SearchFilters,
  SearchRestaurantsResponse,
  ToolTraceItem,
  UserProfile,
} from "./types";

// Read the backend base URL from env vars (local .env.local uses http://127.0.0.1:8000;
// production builds default safely to the live deployed backend URL if unset).
const DEFAULT_API_URL =
  process.env.NODE_ENV === "production"
    ? "https://twiggy-azure.vercel.app"
    : "http://127.0.0.1:8000";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL
).replace(/\/$/, "");

// localStorage key used to persist the user's JWT token across browser refreshes.
const TOKEN_STORAGE_KEY = "twiggy_auth_token";

// Read the saved JWT token (returns null safely during Next.js server rendering).
export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

// Save a newly issued JWT token into localStorage.
export function setStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

// Clear the saved JWT token on logout.
export function clearStoredToken(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
}

// Broadcast a clean auth-expired event whenever an authenticated API call returns 401
// (e.g. after a serverless cold start resets ephemeral storage) so the UI prompts re-login.
export const AUTH_EXPIRED_EVENT = "twiggy:auth-expired";

function handleUnauthorized(path: string, hadToken: boolean, serverMessage: string): void {
  if (!hadToken || path.startsWith("/api/auth/")) return;
  clearStoredToken();
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(AUTH_EXPIRED_EVENT, {
        detail: {
          message:
            serverMessage ||
            "Your session expired. Please log in again to keep ordering.",
        },
      })
    );
  }
}

// Build a clean human-readable error message from any FastAPI error JSON payload.
function extractErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object") return fallback;
  const record = payload as Record<string, unknown>;
  const detail = record.detail ?? record.error;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object") {
    const nested = detail as Record<string, unknown>;
    if (typeof nested.error === "string") return nested.error;
    if (typeof nested.message === "string") return nested.message;
  }
  return fallback;
}

// Shared fetch helper that attaches JSON headers, Bearer auth, and throws clean errors.
async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  tokenOverride?: string | null
): Promise<T> {
  // Use explicit token override (e.g. right after login) or read from localStorage.
  const token = tokenOverride !== undefined ? tokenOverride : getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };
  // Attach Bearer token automatically whenever the user is authenticated.
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      // Disable browser caching so carts, menus, and orders are always 100% live.
      cache: "no-store",
    });
  } catch {
    throw new Error(
      `Unable to reach the Twiggy server at ${API_BASE_URL}. Please make sure the backend is running and try again.`
    );
  }

  // Parse JSON safely (some error responses may have empty bodies).
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const msg = extractErrorMessage(data, `Request failed (${response.status})`);
    if (response.status === 401) {
      handleUnauthorized(path, Boolean(token), msg);
    }
    throw new Error(msg);
  }
  return data as T;
}

// ---------- Auth & Profile API ----------

export function signupUser(payload: {
  email: string;
  name: string;
  password: string;
  city: string;
  address: string;
  diet: DietType;
  allergens: string[];
  default_budget: number;
}): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify(payload),
  }, null);
}

export function loginUser(email: string, password: string): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  }, null);
}

export function fetchProfile(): Promise<UserProfile> {
  return apiFetch<UserProfile>("/api/profile");
}

export function updateProfile(payload: {
  name?: string;
  city?: string;
  address?: string;
  diet?: DietType;
  allergens?: string[];
  default_budget?: number;
}): Promise<UserProfile> {
  return apiFetch<UserProfile>("/api/profile", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

// ---------- Restaurants, All Dishes & Live Stats API ----------

export function fetchCatalogStats(): Promise<CatalogStats> {
  return apiFetch<CatalogStats>("/api/catalog/stats", {}, null);
}

export function searchRestaurants(
  filters: SearchFilters
): Promise<SearchRestaurantsResponse> {
  // Build URL query parameters dynamically from the active UI filter toolbar.
  const params = new URLSearchParams();
  if (filters.query.trim()) params.set("query", filters.query.trim());
  if (filters.cuisine) params.set("cuisine", filters.cuisine);
  if (filters.city) params.set("city", filters.city);
  if (filters.veg_only) params.set("veg_only", "true");
  if (filters.jain_only) params.set("jain_only", "true");
  if (filters.max_price) params.set("max_price", filters.max_price);
  if (filters.min_rating) params.set("min_rating", filters.min_rating);
  if (filters.max_eta_minutes) params.set("max_eta_minutes", filters.max_eta_minutes);
  if (filters.min_spice) params.set("min_spice", filters.min_spice);
  params.set("open_only", filters.open_only ? "true" : "false");
  // Load up to 200 so ALL 120 restaurants across ALL 6 cities can appear in the app!
  params.set("include_unsafe_matches", "true");
  params.set("limit", "200");

  return apiFetch<SearchRestaurantsResponse>(`/api/restaurants?${params.toString()}`);
}

export function fetchAllDishes(
  filters: SearchFilters,
  offset = 0,
  limit = 60,
  safeOnly = false
): Promise<AllDishesResponse> {
  const params = new URLSearchParams();
  if (filters.query.trim()) params.set("query", filters.query.trim());
  if (filters.cuisine) params.set("cuisine", filters.cuisine);
  if (filters.city) params.set("city", filters.city);
  if (filters.veg_only) params.set("veg_only", "true");
  if (filters.jain_only) params.set("jain_only", "true");
  if (filters.max_price) params.set("max_price", filters.max_price);
  if (filters.min_rating) params.set("min_rating", filters.min_rating);
  if (filters.min_spice) params.set("min_spice", filters.min_spice);
  if (filters.max_eta_minutes) params.set("max_eta_minutes", filters.max_eta_minutes);
  params.set("open_only", filters.open_only ? "true" : "false");
  if (safeOnly) params.set("safe_only", "true");
  params.set("offset", String(offset));
  params.set("limit", String(limit));

  return apiFetch<AllDishesResponse>(`/api/dishes?${params.toString()}`);
}

export function fetchRestaurantMenu(
  restaurantId: string,
  safeOnly = false
): Promise<MenuResponse> {
  const qs = safeOnly ? "?safe_only=true" : "";
  return apiFetch<MenuResponse>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu${qs}`);
}

// ---------- Cart API ----------

export function fetchCart(): Promise<CartSnapshot> {
  return apiFetch<CartSnapshot>("/api/cart");
}

export function addDishToCart(
  dishId: string,
  quantity = 1
): Promise<{ ok: boolean; message: string; cart: CartSnapshot }> {
  return apiFetch("/api/cart/items", {
    method: "POST",
    body: JSON.stringify({ dish_id: dishId, quantity }),
  });
}

export function updateCartQuantity(
  dishId: string,
  quantity: number
): Promise<{ ok: boolean; message: string; cart: CartSnapshot }> {
  return apiFetch(`/api/cart/items/${encodeURIComponent(dishId)}`, {
    method: "PATCH",
    body: JSON.stringify({ quantity }),
  });
}

export function clearCart(): Promise<{ ok: boolean; message: string; cart: CartSnapshot }> {
  return apiFetch("/api/cart", { method: "DELETE" });
}

// ---------- Orders & Confirmation API ----------

export function previewOrder(): Promise<OrderPreviewResponse> {
  return apiFetch<OrderPreviewResponse>("/api/orders/preview", { method: "POST" });
}

export function placeOrder(
  confirmationId: string,
  highValueConfirmed: boolean
): Promise<{ ok: boolean; order: OrderRecord; message: string }> {
  return apiFetch("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      confirmation_id: confirmationId,
      high_value_confirmed: highValueConfirmed,
    }),
  });
}

export function fetchOrders(): Promise<{ orders: OrderRecord[] }> {
  return apiFetch<{ orders: OrderRecord[] }>("/api/orders");
}

export function cancelOrder(
  orderId: string
): Promise<{ ok: boolean; message: string; order: OrderRecord }> {
  return apiFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: "POST",
  });
}

export function advanceOrderSimulator(): Promise<{ ok: boolean; orders_advanced: number }> {
  return apiFetch("/api/orders/simulate-step", { method: "POST" });
}

// ---------- Contextual Time & Weather Suggestions API ----------

export function fetchSuggestions(city?: string): Promise<ContextualSuggestionsResponse> {
  const qs = city && city !== "ALL" ? `?city=${encodeURIComponent(city)}` : "";
  return apiFetch<ContextualSuggestionsResponse>(`/api/suggestions${qs}`);
}

// ---------- Group Orders (Shared Link) API ----------

export function createGroupOrder(
  restaurantId: string,
  title: string
): Promise<{ ok: boolean; group: GroupOrderRecord }> {
  return apiFetch("/api/group-orders", {
    method: "POST",
    body: JSON.stringify({ restaurant_id: restaurantId, title }),
  });
}

export function fetchHostGroupOrders(): Promise<{ group_orders: GroupOrderRecord[] }> {
  return apiFetch("/api/group-orders");
}

export function fetchGroupOrderByCode(
  code: string
): Promise<{ ok: boolean; group: GroupOrderRecord }> {
  return apiFetch(`/api/group-orders/${encodeURIComponent(code)}`, {}, null);
}

export function addGroupOrderItem(
  code: string,
  participantName: string,
  dishId: string,
  quantity = 1
): Promise<{ ok: boolean; group: GroupOrderRecord }> {
  return apiFetch(
    `/api/group-orders/${encodeURIComponent(code)}/items`,
    {
      method: "POST",
      body: JSON.stringify({
        participant_name: participantName,
        dish_id: dishId,
        quantity,
      }),
    },
    null
  );
}

export function removeGroupOrderItem(
  code: string,
  itemId: number
): Promise<{ ok: boolean; group: GroupOrderRecord }> {
  return apiFetch(
    `/api/group-orders/${encodeURIComponent(code)}/items/${itemId}`,
    { method: "DELETE" },
    null
  );
}

export function loadGroupOrderToCart(
  code: string
): Promise<{ ok: boolean; added_count: number; skipped: { dish_id: string; reason: string }[]; cart: CartSnapshot }> {
  return apiFetch(`/api/group-orders/${encodeURIComponent(code)}/load-to-cart`, {
    method: "POST",
  });
}

// ---------- Genie Agent SSE Streaming API (G1) ----------

// Callbacks fired live as each Server-Sent Event arrives from POST /api/chat/stream.
export interface GenieStreamCallbacks {
  onToolCall: (trace: ToolTraceItem) => void;
  onToken?: (delta: string) => void;
  onAssistantMessage: (payload: { thread_id: string; reply: string }) => void;
  onCartUpdate: (cart: CartSnapshot) => void;
  onDone: (metrics: { latency_ms: number; tool_call_count: number }) => void;
  onError: (message: string) => void;
}

// Stream a Genie conversation turn over SSE and emit tool calls, reply, and live cart.
export async function streamGenieChat(
  message: string,
  threadId: string,
  confirmOrder: boolean,
  callbacks: GenieStreamCallbacks,
  language: "auto" | "en" | "hinglish" = "auto"
): Promise<void> {
  const token = getStoredToken();
  const response = await fetch(`${API_BASE_URL}/api/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      message,
      thread_id: threadId,
      confirm_order: confirmOrder,
      language,
    }),
  });

  if (!response.ok || !response.body) {
    let errText = `Chat request failed (${response.status})`;
    try {
      const json = await response.json();
      errText = extractErrorMessage(json, errText);
    } catch {
      // Ignore parse errors and keep default status message.
    }
    if (response.status === 401) {
      handleUnauthorized("/api/chat/stream", Boolean(token), errText);
    }
    callbacks.onError(errText);
    return;
  }

  // Decode the SSE byte stream line-by-line cleanly across chunks.
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // SSE frames are separated by a blank line ("\n\n").
    const frames = buffer.split("\n\n");
    buffer = frames.pop() || "";

    for (const frame of frames) {
      let eventName = "message";
      let dataLine = "";
      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLine += line.slice(5).trim();
        }
      }
      if (!dataLine) continue;

      try {
        const parsed = JSON.parse(dataLine);
        if (eventName === "tool_call") {
          callbacks.onToolCall(parsed as ToolTraceItem);
        } else if (eventName === "token") {
          if (typeof parsed?.delta === "string") {
            callbacks.onToken?.(parsed.delta);
          }
        } else if (eventName === "assistant_message") {
          callbacks.onAssistantMessage(parsed as { thread_id: string; reply: string });
        } else if (eventName === "cart_update") {
          callbacks.onCartUpdate(parsed as CartSnapshot);
        } else if (eventName === "done") {
          callbacks.onDone(parsed as { latency_ms: number; tool_call_count: number });
        } else if (eventName === "error") {
          callbacks.onError(extractErrorMessage(parsed, "Genie encountered an error."));
        }
      } catch {
        callbacks.onError("Received malformed stream event from server.");
      }
    }
  }
}
