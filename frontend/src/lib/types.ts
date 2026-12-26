// ==============================================================================
// frontend/src/lib/types.ts
// Purpose: TypeScript types matching our FastAPI Pydantic schemas 1-to-1.
// Why: Keeps every API call and component strictly typed with zero guesswork.
// ==============================================================================

// The 4 canonical dietary options supported by Twiggy backend guardrails.
export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

// Safe public user profile returned by /api/auth/* and /api/profile.
export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: DietType;
  allergens: string[];
  default_budget: number;
}

// Response returned by /api/auth/login and /api/auth/signup.
export interface AuthResponse {
  token: string;
  token_type: string;
  user: UserProfile;
}

// Minimal dish preview embedded inside search_restaurants results.
export interface SampleDish {
  id: string;
  name: string;
  price: number;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
}

// Live catalog statistics returned by GET /api/catalog/stats.
export interface CatalogStats {
  total_restaurants: number;
  open_restaurants: number;
  closed_restaurants: number;
  total_dishes: number;
  veg_dishes: number;
  egg_dishes: number;
  nonveg_dishes: number;
  jain_dishes: number;
  cities: string[];
  cuisines: string[];
}

// Restaurant summary card returned by GET /api/restaurants.
export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  untrusted_content_sanitized: boolean;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  estimated_eta_minutes: number;
  total_dishes: number;
  matching_dishes: number;
  sample_dishes: SampleDish[];
}

// Dish record returned across all 3,000 dishes by GET /api/dishes.
export interface CatalogDishItem {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_is_open: boolean;
  city: string;
  cuisine: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null;
  price: number;
  prep_minutes: number;
  eta_minutes: number;
  distance_km: number;
  rating: number;
  safe_for_user: boolean;
  safety_note: string | null;
}

// Paginated response returned by GET /api/dishes.
export interface AllDishesResponse {
  total_dishes: number;
  offset: number;
  limit: number;
  dishes: CatalogDishItem[];
}

// Response wrapper returned by GET /api/restaurants.
export interface SearchRestaurantsResponse {
  city: string;
  applied_user_safety: {
    diet: string;
    blocked_allergens: string[];
  };
  total_matches: number;
  restaurants: RestaurantSummary[];
}

// Full menu dish item returned by GET /api/restaurants/{id}/menu.
export interface DishItem {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null;
  price: number;
  prep_minutes: number;
  eta_minutes: number;
  distance_km: number;
  rating: number;
  is_available: boolean;
  safe_for_user: boolean;
  safety_note: string | null;
}

// Response wrapper returned by GET /api/restaurants/{id}/menu.
export interface MenuResponse {
  ok: boolean;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    untrusted_content_sanitized: boolean;
    rating: number;
    open_hours: string;
    is_open: boolean;
    price_band: number;
    lat?: number;
    lng?: number;
  };
  total_dishes: number;
  dishes: DishItem[];
}

// Single line item inside the user's live cart.
export interface CartLineItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
}

// Full live cart snapshot returned by GET /api/cart and cart mutations.
export interface CartSnapshot {
  empty: boolean;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open?: boolean;
  distance_km?: number;
  items: CartLineItem[];
  total_items: number;
  total_inr: number;
  eta_minutes: number;
  delivery_address: string;
  warnings: string[];
  requires_high_value_confirm: boolean;
}

// Itemized realistic bill breakdown shown before payment confirmation.
export interface BillBreakdown {
  restaurant_name: string;
  customer_name: string;
  delivery_address: string;
  subtotal_inr: number;
  gst_rate_pct: number;
  gst_inr: number;
  delivery_fee_inr: number;
  payable_total_inr: number;
}

// Response returned by POST /api/orders/preview with a real server confirmation ID.
export interface OrderPreviewResponse {
  ok: boolean;
  confirmation_id: string;
  expires_at: string;
  expires_in_seconds: number;
  requires_high_value_confirm: boolean;
  high_value_threshold_inr: number;
  summary: CartSnapshot;
  bill?: BillBreakdown;
  next_step: string;
}

// Line item preserved permanently inside a placed order.
export interface OrderLineItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

// Placed order object returned by /api/orders and /api/orders/{id}.
export interface OrderRecord {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  total_inr: number;
  eta_minutes: number;
  delivery_address: string;
  created_at: string;
  updated_at: string;
  items: OrderLineItem[];
}

// Single readable tool call trace item emitted by Genie SSE streaming (G1).
export interface ToolTraceItem {
  tool: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

// Chat message stored in the Genie panel UI state.
export interface GenieChatMessage {
  id: string;
  role: "user" | "assistant" | "error";
  content: string;
  toolTrace?: ToolTraceItem[];
  latencyMs?: number;
  timestamp: string;
}

// Search filter state controlled by the Zomato discovery toolbar.
export interface SearchFilters {
  query: string;
  cuisine: string;
  city: string;
  veg_only: boolean;
  jain_only: boolean;
  max_price: string;
  min_rating: string;
  max_eta_minutes: string;
  min_spice: string;
  open_only: boolean;
}

// ---------- Time & Weather Suggestions Types ----------

export interface SuggestionItem {
  id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  cuisine: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  eta_minutes: number;
  distance_km: number;
  rating: number;
  reason: string;
}

export interface ContextualSuggestionsResponse {
  headline: string;
  time: { slot: string; label: string; time: string };
  weather: {
    city: string;
    temp_c: number | null;
    condition: string;
    mood: string;
    is_live: boolean;
  };
  suggestions: SuggestionItem[];
}

// ---------- Group Orders Types ----------

export interface GroupOrderItemRecord {
  id: number;
  participant_name: string;
  dish_id: string;
  dish_name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
  safe_for_host: boolean;
  host_note: string | null;
}

export interface GroupOrderMenuDish {
  id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  safe_for_host: boolean;
  host_note: string | null;
}

export interface GroupOrderRecord {
  code: string;
  share_path: string;
  title: string;
  status: string;
  host_name: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    open_hours: string;
    is_open: boolean;
    price_band: number;
    description: string;
    eta_minutes: number;
    distance_km: number;
  } | null;
  items: GroupOrderItemRecord[];
  participant_totals: { name: string; subtotal_inr: number }[];
  total_items: number;
  total_inr: number;
  menu?: GroupOrderMenuDish[];
}
