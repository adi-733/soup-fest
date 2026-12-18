"use client";

import { useRef, useState } from "react";
import { ApiError, errorMessage, post, useResource, useVersion } from "../lib/client";
import type { Reveal, Soup } from "../lib/types";
import { RevealView } from "./reveal";

export function Guest({ screen = false }: { screen?: boolean }) {
  const live = useVersion();
  const results = useResource<Reveal | null>("results", live.version?.version);
  const reveal = results.current ? results.data : undefined;
  return <>
    <h1>{screen ? "Soup Fest Reveal" : "Soup Fest"}</h1>
    {(live.problem || results.problem) && <p role="alert">{live.problem || results.problem}</p>}
    {screen || reveal ? <RevealView reveal={reveal} offset={live.offset} /> : null}
    {!screen && <Gallery key={live.version?.generation} live={live} />}
  </>;
}

function Gallery({ live }: { live: ReturnType<typeof useVersion> }) {
  const { version } = live;
  const soups = useResource<Soup[]>("soups", version?.version);
  const [votes, setVotes] = useState<Record<number, number>>({});
  const [code, setCode] = useState("");
  const [review, setReview] = useState<{ id: string; generation: string; code: string; selections: { soup: Soup; spoons: number }[] }>();
  const [thankYou, setThankYou] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const pending = useRef(false);
  const selections = (soups.data ?? []).filter(soup => votes[soup.number] > 0)
    .map(soup => ({ soup, spoons: votes[soup.number] }));
  const total = selections.reduce((sum, entry) => sum + entry.spoons, 0);
  const voting = version?.votingOpen && thankYou !== version.generation;

  async function submit() {
    if (!review || pending.current) return;
    pending.current = true;
    setBusy(true);
    setProblem("");
    try {
      await post("ballots", {
        requestId: review.id, generation: review.generation, code: review.code,
        allocations: review.selections.map(({ soup, spoons }) => ({ number: soup.number, spoons })),
      });
      setThankYou(review.generation);
      setReview(undefined);
      setVotes({});
      setCode("");
      live.refresh();
    } catch (error) {
      setProblem(errorMessage(error));
      if (error instanceof ApiError && ["unknown_soup", "stale_state", "ballot_voided", "used_code", "invalid_code", "voting_closed"].includes(error.kind)) {
        setReview(undefined);
        live.refresh();
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <section aria-label="Gallery and voting">
    <h2>Soups</h2>
    {version?.submissionsOpen && <p><a href="/submit">Submit a soup</a></p>}
    {soups.problem && <p role="alert">{soups.problem}</p>}
    {version && !version.votingOpen && <p>Voting is closed.</p>}
    {voting && <p>Give out exactly 3 spoons. You can give all 3 to one soup.</p>}
    {thankYou && thankYou === version?.generation && <div role="status">
      <h2>Thanks for voting!</h2>
      {version.votingOpen && <button onClick={() => setThankYou(undefined)}>Enter another code</button>}
    </div>}
    {!soups.data && <p>Loading soups…</p>}
    {soups.data?.length === 0 && <p>No soups have been submitted yet.</p>}
    <form onSubmit={event => {
      event.preventDefault();
      if (total !== 3 || !version || !voting) return;
      setProblem("");
      setReview({ id: crypto.randomUUID(), generation: version.generation, selections, code });
    }}>
      <div className="grid">
        {soups.data?.map(soup => <article key={soup.number}>
          <a href={soup.photoUrl} target="_blank" rel="noreferrer">
            <img className="soup-photo" src={soup.thumbnailUrl} alt={soup.soupName} loading="lazy" />
          </a>
          <h3>#{soup.number} {soup.soupName}</h3>
          {voting && !review && <label>Spoons for #{soup.number}
            <select value={votes[soup.number] ?? 0} onChange={event => setVotes({ ...votes, [soup.number]: Number(event.target.value) })}>
              {[0, 1, 2, 3].map(value => <option key={value}>{value}</option>)}
            </select>
          </label>}
        </article>)}
      </div>
      {voting && !review && !!soups.data?.length && <fieldset>
        <legend>{total} of 3 spoons allocated</legend>
        <label>Voting code <input required maxLength={40} value={code} autoComplete="off" autoCapitalize="characters" onChange={event => setCode(event.target.value)} /></label>
        <button disabled={total !== 3 || !code.trim()}>Review ballot</button>
      </fieldset>}
    </form>
    {review && <section className="panel" aria-label="Confirm ballot">
      <h2>You’re about to place</h2>
      <ul>{review.selections.map(({ soup, spoons }) =>
        <li key={soup.number}>{spoons} on #{soup.number} {soup.soupName}</li>
      )}</ul>
      <p>This can’t be undone.</p>
      <button disabled={busy || !voting || review.generation !== version?.generation} onClick={() => void submit()}>{busy ? "Casting…" : "Cast ballot"}</button>{" "}
      <button disabled={busy} onClick={() => setReview(undefined)}>Back to ballot</button>
    </section>}
    {problem && <p role="alert">{problem}</p>}
  </section>;
}
