"use client";

import { useEffect, useState } from "react";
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
  if (reveal === undefined) return <p>Loading the reveal…</p>;
  if (!reveal || reveal.phase === "idle") return <p>Waiting for the reveal.</p>;
  return <section className={`reveal reveal--${reveal.phase}`} data-phase={reveal.phase} aria-label="Reveal">
    {reveal.phase === "countdown" && <p className="countdown">{remaining === null ? "Get ready…" : remaining || "Here we go!"}</p>}
    {reveal.phase === "drumroll" && <p className="drumroll" key={reveal.step} role="status">Drumroll… Place {reveal.placing}!</p>}
    {reveal.phase === "finished" && <h2>{reveal.tiers.length ? "Final podium" : "No votes were cast."}</h2>}
    {[...reveal.tiers].reverse().map(tier => <section key={tier.placing} className="tier">
      <h2>Place {tier.placing}{tier.soups.length > 1 ? " · Tie" : ""}</h2>
      <div className="grid">
        {tier.soups.map(soup => <article key={soup.number}>
          <img className="soup-photo" src={soup.photoUrl} alt={soup.soupName} />
          <h3>#{soup.number} {soup.soupName}</h3>
          <p>Cooked by {soup.cookName} · {soup.spoons} {soup.spoons === 1 ? "spoon" : "spoons"}</p>
        </article>)}
      </div>
    </section>)}
  </section>;
}
