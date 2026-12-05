import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import SiteNav from "@/components/SiteNav";
import OrganiserModeProvider from "@/components/OrganiserModeProvider";
import PlayerAuthProvider from "@/components/PlayerAuthProvider";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Sunday Powerleague",
  description: "Weekly 7-a-side football organiser",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} antialiased`} suppressHydrationWarning>
        <OrganiserModeProvider>
          <PlayerAuthProvider>
            <div className="app-shell">
              <SiteNav />
              <main className="app-main">{children}</main>
            </div>
          </PlayerAuthProvider>
        </OrganiserModeProvider>
      </body>
    </html>
  );
}
