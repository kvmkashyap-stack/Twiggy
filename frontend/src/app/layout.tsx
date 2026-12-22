// ==============================================================================
// frontend/src/app/layout.tsx
// Purpose: Root Next.js App Router layout loading clean Plus Jakarta Sans font
//          and setting page title/metadata for Twiggy Genie.
// ==============================================================================

import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

// Load crisp modern geometric sans font matching premium food delivery apps.
const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-plus-jakarta",
});

// Page metadata displayed in browser tabs and bookmarks.
export const metadata: Metadata = {
  title: "Twiggy — Food Delivery & Dining Across India",
  description:
    "Discover top restaurants and hotels across 6 Indian cities with personalized allergy, diet, and instant ordering.",
};

// Root layout wrapper shared by all routes.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={plusJakarta.variable}>
      <body className="min-h-screen bg-[#f8f8f8] text-[#1c1c1c]">{children}</body>
    </html>
  );
}
