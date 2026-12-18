"use client";

import { useEffect, useState } from "react";
import { spoonCount } from "../lib/labels";
import type { Reveal } from "../lib/types";

export function useRemaining(deadline: number | null | undefined, offset: number | undefined) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!deadline || offset === undefined) return;
    const update = () => setNow(performance.now() + offset);
    update();
    const timer = setInterval(update, 100);
    return () => clearInterval(timer);
  }, [deadline, offset]);
  return deadline && now ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
}

export function RevealView({ reveal, offset }: { reveal: Reveal | null | undefined; offset?: number }) {
  const remaining = useRemaining(reveal?.countdownUntil, offset);
  if (reveal === undefined) return <p>התוצאות נטענות…</p>;
  if (!reveal || reveal.phase === "idle") return <p>ממתינים לחשיפת התוצאות.</p>;
  return <section className={`reveal reveal--${reveal.phase}`} data-phase={reveal.phase} aria-label="חשיפת תוצאות">
    {reveal.phase === "countdown" && <p className="countdown">{remaining === null ? "מתכוננים…" : remaining || "מתחילים!"}</p>}
    {reveal.phase === "drumroll" && <p className="drumroll" key={reveal.step} role="status">תופים בבקשה… מקום {reveal.placing}!</p>}
    {reveal.phase === "finished" && <h2>{reveal.tiers.length ? "המרקים הזוכים" : "לא התקבלו הצבעות."}</h2>}
    {[...reveal.tiers].reverse().map(tier => <section key={tier.placing} className="tier">
      <h2>מקום {tier.placing}{tier.soups.length > 1 ? " · תיקו" : ""}</h2>
      <div className="grid">
        {tier.soups.map(soup => <article key={soup.number}>
          <img className="soup-photo" src={soup.photoUrl} alt={soup.soupName} />
          <h3>מרק {soup.number} · <bdi>{soup.soupName}</bdi></h3>
          <p>הכנה: <bdi>{soup.cookName}</bdi> · {spoonCount(soup.spoons)}</p>
        </article>)}
      </div>
    </section>)}
  </section>;
}
