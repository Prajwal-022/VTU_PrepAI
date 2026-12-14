"use client";

import { useState } from "react";
import Link from "next/link";
import { useApp } from "@/components/AppContext";
import { Sidebar } from "@/components/Sidebar";
import { SubjectSelect } from "@/components/SubjectSelect";
import { Icon } from "@/components/Icons";

export function AppShell({ children }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { theme, toggleTheme } = useApp();

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

      <div className="lg:pl-[260px] min-h-screen flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-[var(--bg)]/95 backdrop-blur border-b border-[var(--border)]">
          <div className="flex items-center justify-between gap-2 px-3 sm:px-6 h-14">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden w-9 h-9 rounded-lg flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--surface)] shrink-0 cursor-pointer"
              >
                <Icon name="menu" className="w-5 h-5" />
              </button>
              <SubjectSelect />
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                title={theme === "dark" ? "Light mode" : "Dark mode"}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                <Icon
                  name={theme === "dark" ? "sun" : "moon"}
                  className="w-[18px] h-[18px]"
                />
              </button>
              <Link
                href="/profile"
                aria-label="Profile and settings"
                title="Profile & Settings"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)] transition-colors"
              >
                <Icon name="person" className="w-[18px] h-[18px]" />
              </Link>
            </div>
          </div>
        </header>

        <div className="flex-1 flex flex-col min-w-0">{children}</div>
      </div>
    </div>
  );
}
