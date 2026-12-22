// ==============================================================================
// frontend/src/lib/images.ts
// Purpose: Maps every cuisine and restaurant ID to our verified real restaurant,
//          hotel dining, and Indian cuisine photographs stored in /public/images/.
// Why: Uses genuine photography with varied visuals per card and zero broken links.
// ==============================================================================

// Real food & hotel photo pools organized by cuisine category.
const CUISINE_PHOTO_POOLS: Record<string, string[]> = {
  "South Indian": ["/images/south-indian-1.jpg", "/images/south-indian-2.jpg", "/images/hotel-dining.jpg"],
  "North Indian": ["/images/north-indian-1.jpg", "/images/north-indian-2.jpg", "/images/hotel-lounge.jpg"],
  Biryani: ["/images/biryani-1.jpg", "/images/north-indian-2.jpg", "/images/hotel-table.jpg"],
  Chinese: ["/images/chinese-1.jpg", "/images/chinese-2.jpg", "/images/chinese-3.jpg"],
  "Street Food": ["/images/street-food-1.jpg", "/images/north-indian-1.jpg", "/images/hotel-lounge.jpg"],
  Healthy: ["/images/healthy-1.jpg", "/images/healthy-2.jpg", "/images/hotel-dining.jpg"],
  Desserts: ["/images/desserts-1.jpg", "/images/hotel-table.jpg", "/images/hotel-lounge.jpg"],
  Seafood: ["/images/seafood-1.jpg", "/images/seafood-2.jpg", "/images/hotel-dining.jpg"],
};

// Primary real thumbnail image shown in circular cuisine inspiration filters.
export const CUISINE_THUMBNAILS: Record<string, string> = {
  All: "/images/hero-dining.jpg",
  "South Indian": "/images/south-indian-1.jpg",
  "North Indian": "/images/north-indian-1.jpg",
  Biryani: "/images/biryani-1.jpg",
  Chinese: "/images/chinese-1.jpg",
  "Street Food": "/images/street-food-1.jpg",
  Healthy: "/images/healthy-1.jpg",
  Desserts: "/images/desserts-1.jpg",
  Seafood: "/images/seafood-1.jpg",
};

// Convert a restaurant ID (e.g. "R007") into a stable index so cards show varied real photos.
function stableIndex(id: string, poolLength: number): number {
  let sum = 0;
  for (let i = 0; i < id.length; i++) {
    sum += id.charCodeAt(i);
  }
  return sum % poolLength;
}

// Pick a real photograph URL for any restaurant card or menu header banner.
export function getRestaurantPhoto(cuisine: string, restaurantId: string): string {
  const pool = CUISINE_PHOTO_POOLS[cuisine] || [
    "/images/hotel-lounge.jpg",
    "/images/hotel-dining.jpg",
    "/images/hotel-table.jpg",
  ];
  return pool[stableIndex(restaurantId, pool.length)];
}
