import "@fontsource/atkinson-hyperlegible-mono/latin-700.css";
import Image from "next/image";
import { redirect } from "next/navigation";
import { PrintButton } from "../../../components/host";
import { isHost } from "../../../lib/server/auth";
import { listCodes } from "../../../lib/server/host";

const domain = "soupfest.vercel.app";

export default async function CodesPage() {
  if (!(await isHost())) redirect("/host");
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
                <strong>הצבעה לפסטיבל המרקים</strong>
                <p className="code" dir="auto">
                  {parts ? (
                    <>
                      {parts[1]}
                      {parts[2]}
                    </>
                  ) : (
                    code
                  )}
                </p>
                <Image
                  className="slip-qr"
                  src="/qrcode-soupfest.png"
                  alt="קוד לסריקה לפתיחת אתר ההצבעה"
                  width={450}
                  height={450}
                  loading="eager"
                  unoptimized
                />
                <p dir="ltr">
                  <a href={`https://${domain}`}>{domain}</a>
                </p>
              </article>
            );
          })}
      </div>
    </>
  );
}
