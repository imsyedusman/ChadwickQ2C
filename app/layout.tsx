import type { Metadata } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import { getServerSession } from "next-auth";
import Navbar from "@/components/Shared/Navbar";
import { NextAuthProvider } from "@/components/Shared/NextAuthProvider";
import { ThemeProvider } from "@/components/Shared/ThemeProvider";
import { ThemedToaster } from "@/components/Shared/ThemedToaster";
import { CommandPalette } from "@/components/Shared/CommandPalette";
import { authOptions } from "@/lib/auth";
import { getUserThemePreference } from "@/lib/user-preferences-service";
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_INIT_SCRIPT,
  type ThemePreference,
} from "@/lib/theme-preference";
import "./globals.css";
import "react-day-picker/style.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Chadwick Quotes",
  description: "Modern quoting system for Chadwick Switchboards",
  icons: {
    icon: '/chadwick-favicon.png',
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const headersList = await headers();
  const pathname = headersList.get("x-invoke-path") || "";
  const isLoginPage = pathname === "/login";
  const isSharedPage = pathname.startsWith("/shared-quote");
  const hideNavbar = isLoginPage || isSharedPage;

  let initialThemePreference: ThemePreference = DEFAULT_THEME_PREFERENCE;
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (userId) {
      initialThemePreference = await getUserThemePreference(userId);
    }
  } catch {
    initialThemePreference = DEFAULT_THEME_PREFERENCE;
  }

  const initialHtmlClass = initialThemePreference === "dark" ? "dark" : undefined;

  return (
    <html
      lang="en"
      className={initialHtmlClass}
      data-theme-preference={initialThemePreference}
      suppressHydrationWarning
    >
      <head>
        {/* Static, zero-interpolation early theme script prevents flash on system theme before hydration */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body
        suppressHydrationWarning
        className={`${inter.variable} ${geistMono.variable} antialiased min-h-screen bg-background text-foreground`}
      >
        <NextAuthProvider>
          <ThemeProvider initialThemePreference={initialThemePreference}>
            {!hideNavbar && <Navbar />}
            <CommandPalette />
            {children}
            <ThemedToaster />
          </ThemeProvider>
        </NextAuthProvider>
      </body>
    </html>
  );
}
