"use client";

import { useRef, useState } from "react";
import {
  ApiError,
  errorMessage,
  post,
  useResource,
  useVersion,
} from "../lib/client";
import { spoonCount } from "../lib/labels";
import type { Reveal, Soup } from "../lib/types";
import { RevealView } from "./reveal";

export function Guest({ screen = false }: { screen?: boolean }) {
  const live = useVersion();
  const results = useResource<Reveal | null>("results", live.version?.version);
  const reveal = results.current ? results.data : undefined;
  return (
    <>
      <h1>
        {screen ? "חשיפת תוצאות פסטיבל המרקים תשפ״ז" : "פסטיבל המרקים תשפ״ז"}
      </h1>
      {(live.problem || results.problem) && (
        <p role="alert" dir="auto">
          {live.problem || results.problem}
        </p>
      )}
      {screen || reveal ? (
        <RevealView reveal={reveal} offset={live.offset} />
      ) : null}
      {!screen && <Gallery key={live.version?.generation} live={live} />}
    </>
  );
}

function Gallery({ live }: { live: ReturnType<typeof useVersion> }) {
  const { version } = live;
  const soups = useResource<Soup[]>("soups", version?.version);
  const [votes, setVotes] = useState<Record<number, number>>({});
  const [code, setCode] = useState("");
  const [review, setReview] = useState<{
    id: string;
    generation: string;
    code: string;
    selections: { soup: Soup; spoons: number }[];
  }>();
  const [thankYou, setThankYou] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const pending = useRef(false);
  const selections = (soups.data ?? [])
    .filter((soup) => votes[soup.number] > 0)
    .map((soup) => ({ soup, spoons: votes[soup.number] }));
  const total = selections.reduce((sum, entry) => sum + entry.spoons, 0);
  const voting = version?.votingOpen && thankYou !== version.generation;

  async function submit() {
    if (!review || pending.current) return;
    pending.current = true;
    setBusy(true);
    setProblem("");
    try {
      await post("ballots", {
        requestId: review.id,
        generation: review.generation,
        code: review.code,
        allocations: review.selections.map(({ soup, spoons }) => ({
          number: soup.number,
          spoons,
        })),
      });
      setThankYou(review.generation);
      setReview(undefined);
      setVotes({});
      setCode("");
      live.refresh();
    } catch (error) {
      setProblem(errorMessage(error));
      if (
        error instanceof ApiError &&
        [
          "unknown_soup",
          "stale_state",
          "ballot_voided",
          "used_code",
          "invalid_code",
          "voting_closed",
        ].includes(error.kind)
      ) {
        setReview(undefined);
        live.refresh();
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-label="גלריה והצבעה">
      <h2>המרקים</h2>
      {version?.submissionsOpen}
      {soups.problem && (
        <p role="alert" dir="auto">
          {soups.problem}
        </p>
      )}
      {version && !version.votingOpen && <p>ההצבעה עוד לא התחילה</p>}
      {voting && <p>יש לחלק בדיוק 3 כפות. אפשר לתת את כולן למרק אחד.</p>}
      {thankYou && thankYou === version?.generation && (
        <div role="status">
          <h2>תודה על ההצבעה!</h2>
          {version.votingOpen && (
            <button onClick={() => setThankYou(undefined)}>
              הזנת קוד נוסף
            </button>
          )}
        </div>
      )}
      {!soups.data && <p>המרקים נטענים…</p>}
      {soups.data?.length === 0 && <p>עדיין אין פה מרקים.</p>}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (total !== 3 || !version || !voting) return;
          setProblem("");
          setReview({
            id: crypto.randomUUID(),
            generation: version.generation,
            selections,
            code,
          });
        }}
      >
        <div className="grid">
          {soups.data?.map((soup) => (
            <article key={soup.number}>
              <img
                className="soup-photo"
                src={soup.thumbnailUrl}
                alt={soup.soupName}
                loading="lazy"
              />
              <h3>
                מרק {soup.number} · <bdi>{soup.soupName}</bdi>
              </h3>
              {voting && !review && (
                <label>
                  כפות למרק {soup.number}
                  <select
                    value={votes[soup.number] ?? 0}
                    onChange={(event) =>
                      setVotes({
                        ...votes,
                        [soup.number]: Number(event.target.value),
                      })
                    }
                  >
                    {[0, 1, 2, 3].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
              )}
            </article>
          ))}
        </div>
        {voting && !review && !!soups.data?.length && (
          <fieldset>
            <legend>חולקו {total} מתוך 3 כפות</legend>
            <label>
              קוד הצבעה{" "}
              <input
                dir="auto"
                spellCheck={false}
                required
                maxLength={40}
                value={code}
                autoComplete="off"
                autoCapitalize="characters"
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
            <button disabled={total !== 3 || !code.trim()}>בדיקת ההצבעה</button>
          </fieldset>
        )}
      </form>
      {review && (
        <section className="panel" aria-label="אישור הצבעה">
          <h2>חלוקת הכפות שבחרת</h2>
          <ul>
            {review.selections.map(({ soup, spoons }) => (
              <li key={soup.number}>
                {spoonCount(spoons)} למרק {soup.number} ·{" "}
                <bdi>{soup.soupName}</bdi>
              </li>
            ))}
          </ul>
          <p>לאחר השליחה לא ניתן לשנות את ההצבעה.</p>
          <button
            disabled={
              busy || !voting || review.generation !== version?.generation
            }
            onClick={() => void submit()}
          >
            {busy ? "ההצבעה נשלחת…" : "שליחת ההצבעה"}
          </button>{" "}
          <button disabled={busy} onClick={() => setReview(undefined)}>
            חזרה לעריכה
          </button>
        </section>
      )}
      {problem && (
        <p role="alert" dir="auto">
          {problem}
        </p>
      )}
    </section>
  );
}
