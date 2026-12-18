import type { Metadata } from "next";
import "./styles.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Soup Fest", robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en">
    <body>
      <nav className="no-print" aria-label="Main">
        <a href="/">Gallery</a>
        <a href="/submit">Submit</a>
        <a href="/host">Host</a>
      </nav>
      <main>{children}</main>
    </body>
  </html>;
}
