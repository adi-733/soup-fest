"use client";

import { usePathname } from "next/navigation";

const pages = [
  { href: "/", label: "הצבעה" },
  { href: "/submit", label: "העלאת מרק" },
  { href: "/host", label: "ניהול" },
];

const secondaryPages: Record<string, string> = {
  "/host/codes": "פתקי הצבעה",
  "/screen": "מסך הקרנה",
};

export function TopBar() {
  const pathname = usePathname();
  const secondaryLabel = secondaryPages[pathname];

  return (
    <nav className="top-bar no-print" aria-label="ניווט ראשי">
      {pages.map(({ href, label }) => (
        <a key={href} href={href} aria-current={pathname === href ? "page" : undefined}>
          {label}
        </a>
      ))}
      {secondaryLabel && <span aria-current="page">{secondaryLabel}</span>}
    </nav>
  );
}
