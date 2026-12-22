"use client";

import { useEffect, useRef, useState } from "react";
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
  const results = useResource<Reveal | null>(
    screen ? "screen/results" : "results",
    live.version?.version
  );
  const reveal = results.current ? results.data : undefined;
  return (
    <>
      <h1 className={screen ? undefined : "festival-title"}>
        {screen ? "חשיפת תוצאות פסטיבל המרקים תשפ״ז" : "פסטיבל המרקים תשפ״ז"}
      </h1>
      {!screen && reveal?.phase === "public" && (
        <p className="festival-closing">
          פסטיבל המרקים הסתיים. תודה שבאתם, ניפגש בחורף הבא!
        </p>
      )}
      {(live.problem || results.problem) && (
        <p role="alert" dir="auto">
          {live.problem || results.problem}
        </p>
      )}
      {screen || reveal ? <RevealView reveal={reveal} /> : null}
      {!screen && (
        <Gallery key={live.version?.generation} live={live} reveal={reveal} />
      )}
    </>
  );
}

function Gallery({
  live,
  reveal,
}: {
  live: ReturnType<typeof useVersion>;
  reveal: Reveal | null | undefined;
}) {
  const { version } = live;
  const published = reveal?.phase === "public";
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
  const [problem, setProblem] = useState<{ message: string; kind?: string }>();
  const pending = useRef(false);
  const receipt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (thankYou) receipt.current?.scrollIntoView({ block: "center" });
  }, [thankYou]);

  const codeAlert = useRef<HTMLDivElement>(null);
  const selections = (soups.data ?? [])
    .filter((soup) => votes[soup.number] > 0)
    .map((soup) => ({ soup, spoons: votes[soup.number] }));
  const total = selections.reduce((sum, entry) => sum + entry.spoons, 0);
  const voting = version?.votingOpen && thankYou !== version.generation;
  const showCodeForm = Boolean(voting && !review && soups.data?.length);
  const codeProblem =
    problem?.kind === "used_code" || problem?.kind === "invalid_code";

  useEffect(() => {
    if (codeProblem && showCodeForm) codeAlert.current?.focus();
  }, [codeProblem, showCodeForm]);

  async function prepareReview() {
    if (pending.current || total !== 3 || !code.trim() || !version || !voting)
      return;
    const { generation } = version;
    pending.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      await post("ballots/check", { code, generation });
      setReview({ id: crypto.randomUUID(), generation, selections, code });
    } catch (error) {
      setProblem(
        error instanceof ApiError ? error : { message: errorMessage(error) }
      );
      if (
        error instanceof ApiError &&
        ["stale_state", "voting_closed"].includes(error.kind)
      ) {
        live.refresh();
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function submit() {
    if (!review || pending.current) return;
    pending.current = true;
    setBusy(true);
    setProblem(undefined);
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
      setProblem(
        error instanceof ApiError ? error : { message: errorMessage(error) }
      );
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
    <section
      className="gallery"
      aria-label={published ? "המרקים שהיו לנו" : "גלריה והצבעה"}
    >
      {published && <h2>המרקים שהיו לנו</h2>}
      {soups.problem && (
        <p role="alert" dir="auto">
          {soups.problem}
        </p>
      )}
      {reveal === null && version?.submissionsOpen && !version.votingOpen && (
        <p>ההצבעה עוד לא התחילה</p>
      )}
      {voting && <p>ברשותך שלוש כפות לחלק למרקים שאהבת!</p>}
      {!published && thankYou && thankYou === version?.generation && (
        <div role="status" ref={receipt} className="vote-receipt">
          <div className="vote-burst" aria-hidden="true">
            <span>✦</span>
            <Spoon />
            <Spoon />
            <Spoon />
            <span>✦</span>
          </div>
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
          void prepareReview();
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
                <bdi>{soup.soupName}</bdi>
              </h3>
              {voting && !review && (
                <SpoonPicker
                  soupName={soup.soupName}
                  selected={votes[soup.number] ?? 0}
                  remaining={3 - total}
                  disabled={busy}
                  onChange={(value) =>
                    setVotes((previous) => ({
                      ...previous,
                      [soup.number]:
                        previous[soup.number] === value ? 0 : value,
                    }))
                  }
                />
              )}
            </article>
          ))}
        </div>
        {showCodeForm && (
          <fieldset>
            <legend>חולקו {total} מתוך 3 כפות</legend>
            <label className="voting-code">
              קוד הצבעה
              <input
                dir="auto"
                spellCheck={false}
                required
                disabled={busy}
                maxLength={40}
                value={code}
                autoComplete="off"
                autoCapitalize="characters"
                aria-invalid={codeProblem || undefined}
                aria-describedby={codeProblem ? "voting-code-error" : undefined}
                onChange={(event) => {
                  setCode(event.target.value);
                  setProblem(undefined);
                }}
              />
            </label>
            {codeProblem && (
              <div
                id="voting-code-error"
                className="voting-code-error"
                role="alert"
                tabIndex={-1}
                ref={codeAlert}
              >
                <strong dir="auto">{problem.message}</strong>
                <p>יש להזין קוד אחר כדי להמשיך.</p>
              </div>
            )}
            <button disabled={busy || total !== 3 || !code.trim()}>
              {busy ? "בודקים את הקוד…" : "המשך"}
            </button>
          </fieldset>
        )}
      </form>
      {!published && review && (
        <section className="panel" aria-label="אישור הצבעה">
          <h2>חלוקת הכפות שבחרת</h2>
          <ul>
            {review.selections.map(({ soup, spoons }) => (
              <li key={soup.number}>
                {spoonCount(spoons)} עבור <bdi>{soup.soupName}</bdi>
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
      {!published && problem && (!codeProblem || !showCodeForm) && (
        <p role="alert" dir="auto">
          {problem.message}
        </p>
      )}
    </section>
  );
}

function SpoonPicker({
  soupName,
  selected,
  remaining,
  disabled,
  onChange,
}: {
  soupName: string;
  selected: number;
  remaining: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div
      className="spoon-picker"
      role="group"
      aria-label={`בחירת כפות עבור ${soupName}`}
    >
      {[1, 2, 3].map((value) => (
        <button
          key={value}
          type="button"
          className="spoon-button"
          data-filled={value <= selected}
          aria-label={spoonCount(value)}
          aria-pressed={value === selected}
          disabled={disabled || value > selected + remaining}
          onClick={() => onChange(value)}
        >
          <Spoon />
        </button>
      ))}
    </div>
  );
}

function Spoon() {
  return (
    <svg
      className="spoon-drawing"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      width="1em"
      height="1em"
      viewBox="0 0 64 64"
    >
      <path
        fill="currentColor"
        d="M56.745 49.696c-9.055-6.69-10.482-6.958-14.822-11.298c-3.314-3.314-5.576-5.575-10.414-10.416c-3.139-3.137-.436-11.009-8.596-19.173C17.114 3.012 7.606-.18 3.712 3.71C-.183 7.605 3.013 17.117 8.81 22.915c8.163 8.159 16.035 5.455 19.174 8.595c4.84 4.838 7.101 7.1 10.414 10.415c4.34 4.34 4.608 5.768 11.297 14.821c3.306 4.482 6.474 7.332 10.429 3.377c3.952-3.952 1.102-7.12-3.379-10.427M25.341 24.391c-1.201 1.203-2.884 1.754-4.791 1.738c-.182-.045-.359-.084-.544-.129c2.753-5.176 1.013-13.155-4.378-20.103a22 22 0 0 1 6.267 4.363c3.313 3.313 4.829 6.461 5.185 9.31c.237 1.911-.532 3.614-1.739 4.821"
      />
    </svg>
  );
}
