import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { PrintButton } from "../../../components/host";
import { isHost } from "../../../lib/server/auth";
import { listCodes } from "../../../lib/server/host";

export default async function CodesPage() {
  if (!(await isHost())) redirect("/host");
  const request = await headers();
  const host = request.get("host") ?? "localhost:3000";
  const site = `${process.env.VERCEL ? "https" : "http"}://${host}`;
  const codes = await listCodes();
  return (
    <>
      <div className="no-print">
        <h1>פתקי הצבעה</h1>
        {codes.some((code) => !code.used) ? (
          <PrintButton />
        ) : (
          <p>
            כדי להדפיס פתקים, יש ליצור קודים או לשחרר קודים קיימים במסך הניהול.
          </p>
        )}
        {codes.some((code) => code.used) && (
          <p>רק קודים פנויים מופיעים בהדפסה.</p>
        )}
      </div>
      <div className="slips">
        {codes
          .filter((code) => !code.used)
          .map(({ code }) => {
            const parts = /^([A-Z]+)([0-9]+)$/.exec(code);
            return (
              <article key={code} className="slip">
                <strong>הצבעה לפסטיבל המרקים תשפ״ז</strong>
                <p className="code" dir="auto">
                  {parts ? (
                    <>
                      {parts[1]}<span className="code-digits">{parts[2]}</span>
                    </>
                  ) : (
                    code
                  )}
                </p>
                <p dir="ltr">{site}</p>
                <p>הצבעה אחת · 3 כפות</p>
              </article>
            );
          })}
      </div>
    </>
  );
}
