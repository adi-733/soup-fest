"use client";

import { spoonCount } from "../lib/labels";
import type { Reveal } from "../lib/types";

export function RevealView({ reveal }: { reveal: Reveal | null | undefined }) {
  if (reveal === undefined) return <p>התוצאות נטענות…</p>;
  if (!reveal || reveal.phase === "idle") return <p>ממתינים לחשיפת התוצאות.</p>;
  return <section className={`reveal reveal--${reveal.phase}`} data-phase={reveal.phase} aria-label="חשיפת תוצאות">
    <h2>{reveal.tiers.length ? "המרקים הזוכים" : "לא התקבלו הצבעות."}</h2>
    {[...reveal.tiers].reverse().map(tier => <section key={tier.placing} className="tier">
      <h2>
        <svg className="award-ladle" data-place={tier.placing} aria-hidden="true" viewBox="0 0 48 48">
          <g fill="currentColor" stroke="#533420" strokeWidth="2" strokeLinejoin="round">
            <path d="M23 31 37 5c3-6 11-1 7 4L27 34Z" />
            <path d="M3 29c0 20 28 20 28 0Z" />
            <ellipse cx="17" cy="29" rx="14" ry="4" />
          </g>
          <path d="M10 36q2 3 6 3M40 7l-7 11" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" />
          <path fill="currentColor" d="M13 4Q14 13 21 14Q14 15 13 24Q12 15 5 14Q12 13 13 4" />
        </svg>
        מקום {tier.placing}{tier.soups.length > 1 ? " · תיקו" : ""}
      </h2>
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
