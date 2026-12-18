import type { Metadata } from "next";
import "./styles.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "פסטיבל המרקים תשפ״ז",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body>
        <nav className="no-print" aria-label="ניווט ראשי">
          <a href="/">הצבעה</a>
          <a href="/submit">העלאת מרק</a>
          <a href="/host">ניהול</a>
        </nav>
        <main>{children}</main>
      </body>
    </html>
  );
}
