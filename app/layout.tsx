import type { Metadata } from "next";
import { TopBar } from "../components/top-bar";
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
        <TopBar />
        <main>{children}</main>
      </body>
    </html>
  );
}
