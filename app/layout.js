import "./globals.css";

export const metadata = {
  title: "VTU Study Coach",
  description: "Exam-focused study coach, PYQ analyzer, and study planner for VTU students",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className="dark h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full bg-[var(--bg)] text-[var(--text)] font-sans selection:bg-[var(--accent-soft)] selection:text-[var(--accent)]">
        {children}
      </body>
    </html>
  );
}
