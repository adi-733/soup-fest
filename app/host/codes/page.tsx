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
  return <>
    <div className="no-print">
      <h1>Voting slips</h1>
      {codes.some(code => !code.used) ? <PrintButton /> : <p>Generate or free codes in the host view first.</p>}
      {codes.some(code => code.used) && <p>Spent codes are omitted from the printout.</p>}
    </div>
    <div className="slips">
      {codes.filter(code => !code.used).map(({ code }) => <article key={code} className="slip">
        <strong>Soup Fest voting</strong>
        <p className="code">{code}</p>
        <p>{site}</p>
        <p>One ballot · 3 spoons</p>
      </article>)}
    </div>
  </>;
}
