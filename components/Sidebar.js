"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/AppContext";
import { Icon } from "@/components/Icons";

const STUDENT_NAV_ITEMS = [
  { href: "/chat", label: "Ask AI", icon: "chat" },
  { href: "/analyzer", label: "PYQ Analyzer", icon: "analytics" },
  { href: "/library", label: "PYQ Library", icon: "library" },
  { href: "/resources", label: "Notes & Videos", icon: "notes" },
  { href: "/planner", label: "Target Planner", icon: "target" },
  { href: "/plan", label: "Study Plan", icon: "calendar" },
];

const ADMIN_NAV_ITEMS = [
  { href: "/admin", label: "Admin Content", icon: "shield" },
  { href: "/analyzer", label: "PYQ Analyzer", icon: "analytics" },
  { href: "/library", label: "PYQ Library", icon: "library" },
];

function groupChatsByDate(chats, nowMs) {
  if (!nowMs) {
    return chats.length > 0 ? [["Recent", chats]] : [];
  }
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const startOfWeek = new Date(startOfToday);
  startOfWeek.setDate(startOfWeek.getDate() - 7);

  const groups = {
    Today: [],
    Yesterday: [],
    "Last 7 days": [],
    Older: [],
  };

  for (const chat of chats) {
    const d = new Date(chat.updated_at || chat.created_at);
    if (d >= startOfToday) groups.Today.push(chat);
    else if (d >= startOfYesterday) groups.Yesterday.push(chat);
    else if (d >= startOfWeek) groups["Last 7 days"].push(chat);
    else groups.Older.push(chat);
  }

  return Object.entries(groups).filter(([, items]) => items.length > 0);
}

export function Sidebar({ mobileOpen, onClose }) {
  const pathname = usePathname();
  const { profile, chats, selectedSubject } = useApp();
  const [nowMs, setNowMs] = useState(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNowMs(Date.now());
  }, []);

  const groupedChats = useMemo(
    () => groupChatsByDate(chats, nowMs),
    [chats, nowMs]
  );

  const isAdmin = profile?.role === "admin";
  const navItems = isAdmin ? ADMIN_NAV_ITEMS : STUDENT_NAV_ITEMS;
  const activeScheme = selectedSubject?.scheme || profile?.scheme || "2022";
  const displayName = profile?.full_name || (isAdmin ? "Admin" : "Student");
  const subtitleParts = isAdmin
    ? ["Administrator"]
    : [
        profile?.semester ? `Sem ${profile.semester}` : null,
        profile?.branch || null,
      ].filter(Boolean);

  const content = (
    <div className="flex flex-col justify-between h-full p-4 bg-[var(--surface)] border-r border-[var(--border)]">
      {/* Top: Brand + Primary CTA + Primary Nav */}
      <div className="flex flex-col gap-4 shrink-0">
        <div className="flex items-center justify-between px-1 pt-0.5">
          <Link
            href={isAdmin ? "/admin" : "/home"}
            onClick={onClose}
            className="flex items-center gap-2.5 min-w-0"
          >
            <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)] shrink-0">
              <Icon name="school" className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-[var(--text)] leading-tight truncate">
                VTU Study Coach
              </div>
              <div className="text-[11px] font-medium text-[var(--muted)]">
                {isAdmin ? "Admin Console" : `${activeScheme} Scheme`}
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="lg:hidden w-8 h-8 rounded-lg flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--surface-elevated)] cursor-pointer"
          >
            <Icon name="close" className="w-5 h-5" />
          </button>
        </div>

        {!isAdmin && (
          <Link
            href="/home"
            onClick={onClose}
            className="w-full flex items-center justify-center gap-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors duration-150 rounded-lg py-2.5 px-4 text-sm font-medium"
          >
            <Icon name="plus" className="w-[18px] h-[18px]" />
            <span>New chat</span>
          </Link>
        )}

        <nav aria-label="Main Navigation" className="flex flex-col gap-1">
          {navItems.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-150 ${
                  active
                    ? "bg-[var(--surface-elevated)] text-[var(--accent)] border border-[var(--border)]"
                    : "text-[var(--muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text)] border border-transparent"
                }`}
              >
                <Icon name={item.icon} className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Middle: Recent Chats Grouped by Date (Students only) */}
      <div className="flex-1 overflow-y-auto sidebar-scroll my-4 pr-1 border-t border-[var(--border)] pt-4">
        {isAdmin ? (
          <div className="px-2 text-xs text-[var(--muted)] leading-relaxed">
            Upload notes PDFs to auto-index RAG chunks, crop diagrams, and generate AI YouTube topic links for students.
          </div>
        ) : groupedChats.length === 0 ? (
          <div className="px-2 text-xs text-[var(--muted)]">
            No recent chats yet. Start a question to save your study history.
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {groupedChats.map(([label, items]) => (
              <div key={label}>
                <div className="px-2 pb-1.5 text-[11px] font-medium text-[var(--muted)] uppercase tracking-wider">
                  {label}
                </div>
                <div className="flex flex-col gap-1">
                  {items.map((chat) => (
                    <Link
                      key={chat.id}
                      href={`/chat?id=${chat.id}`}
                      onClick={onClose}
                      className="w-full text-left px-3 py-2 rounded-lg text-sm text-[var(--muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text)] transition-colors truncate"
                    >
                      {chat.title}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer: Student Profile */}
      <div className="shrink-0 pt-3 border-t border-[var(--border)]">
        <Link
          href="/profile"
          onClick={onClose}
          className={`flex items-center justify-between px-2.5 py-2 rounded-lg transition-colors duration-150 ${
            pathname === "/profile"
              ? "bg-[var(--surface-elevated)] border border-[var(--border)]"
              : "hover:bg-[var(--surface-elevated)] border border-transparent"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Icon name="person" className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text)] truncate">
                {displayName}
              </div>
              <div className="text-[11px] text-[var(--muted)] truncate">
                {subtitleParts.length > 0 ? subtitleParts.join(" · ") : "Profile & Settings"}
              </div>
            </div>
          </div>
          <Icon name="chevronRight" className="w-4 h-4 text-[var(--muted)] shrink-0" />
        </Link>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block fixed left-0 top-0 h-screen w-[260px] z-30">
        {content}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={onClose}
            aria-hidden="true"
          />
          <aside className="relative w-[280px] max-w-[85vw] h-full z-10">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
