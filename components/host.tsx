"use client";

import { type FormEvent, useRef, useState } from "react";
import { ApiError, errorMessage, post, useResource, useVersion } from "../lib/client";
import type { HostState } from "../lib/types";
import { RevealView, useRemaining } from "./reveal";

export function Host({ initialSession }: { initialSession: boolean }) {
  const [signedIn, setSignedIn] = useState(initialSession);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const live = useVersion();
  const view = useResource<HostState>("host/state", signedIn ? live.version?.version : undefined);
  const state = view.data;
  const remaining = useRemaining(state?.reveal.countdownUntil, live.offset);

  async function run(work: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setProblem("");
    setMessage("");
    try {
      await work();
      live.refresh();
      view.refresh();
    } catch (error) {
      if (error instanceof ApiError && error.kind === "host_required") setSignedIn(false);
      setProblem(errorMessage(error));
      live.refresh();
      view.refresh();
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, work: (form: FormData) => Promise<void>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() => work(form));
  }

  async function action(payload: { action: string } & Record<string, unknown>, expectedVersion = state?.version) {
    if (!expectedVersion) throw new ApiError("Wait for the host view to load.", "host_loading");
    return post<{ voided?: number }>("host/action", { ...payload, expectedVersion });
  }

  async function remove(number: number) {
    if (!window.confirm(`Delete soup #${number}?`)) return;
    const expectedVersion = state?.version;
    try {
      await action({ action: "delete", number }, expectedVersion);
      setMessage(`Soup #${number} was deleted.`);
    } catch (error) {
      if (!(error instanceof ApiError) || error.kind !== "confirm_void") throw error;
      if (!window.confirm(error.message)) return;
      const result = await action({ action: "delete", number, confirmed: true }, expectedVersion);
      setMessage(`Soup #${number} was deleted. ${result.voided} ballot(s) voided and their codes freed.`);
    }
  }

  const idle = state?.reveal.phase === "idle";
  const current = view.current && state?.version === live.version?.version;
  return <>
    <h1>Host</h1>
    {(problem || view.problem || live.problem) && <p role="alert">{problem || view.problem || live.problem}</p>}
    {message && <p role="status">{message}</p>}
    {!signedIn ? <form className="panel" onSubmit={event => submit(event, async form => {
      await post("host/login", { passcode: form.get("passcode") });
      setSignedIn(true);
    })}>
      <label>Host passcode <input name="passcode" type="password" autoComplete="current-password" required maxLength={256} /></label>
      <button disabled={busy}>Sign in</button>
    </form> : <>
      <div className="actions">
        <a href="/host/codes">Printable code slips</a>
        <a href="/api/host/backup" download>Download backup</a>
        <a href="/screen" target="_blank" rel="noreferrer">Open projector screen</a>
        <button disabled={busy} onClick={() => void run(async () => {
          await post("host/logout", {});
          setSignedIn(false);
        })}>Sign out</button>
      </div>
      {!state && <p>Loading event…</p>}
      {state && <>
        <section>
          <h2>Turnout</h2>
          <p>{state.turnout.issued} issued · {state.turnout.used} used · {state.turnout.remaining} remaining</p>
          <form onSubmit={event => submit(event, async form => {
            const result = await post<{ issued: number; added: number }>("host/generate-codes", { count: Number(form.get("count")) });
            setMessage(`${result.added} codes added. ${result.issued} codes issued in total.`);
          })}>
            <label>Total codes to issue <input name="count" type="number" min={1} max={200} defaultValue={35} required /></label>
            <button disabled={busy}>Generate codes</button>
          </form>
          <form onSubmit={event => submit(event, async form => {
            if (!window.confirm("Void the ballot for this code and free it for another vote?")) return;
            const result = await action({ action: "reset-code", code: form.get("code") });
            setMessage(result.voided ? "Ballot voided. That code can vote again." : "No active ballot for that code.");
          })}>
            <label>Code to reset <input name="code" autoComplete="off" autoCapitalize="characters" maxLength={40} required /></label>
            <button disabled={busy || !idle || !current}>Reset code</button>
          </form>
        </section>
        <section>
          <h2>Submissions and voting</h2>
          <div className="actions">
            <button disabled={busy || !idle || !current} onClick={() => void run(async () => {
              await action({ action: "toggle", field: "submissions", open: !state.submissionsOpen });
            })}>{state.submissionsOpen ? "Close submissions" : "Open submissions"}</button>
            <button disabled={busy || !idle || !current} onClick={() => void run(async () => {
              await action({ action: "toggle", field: "voting", open: !state.votingOpen });
            })}>{state.votingOpen ? "Close voting" : "Open voting"}</button>
          </div>
          <ul className="host-soups">{state.soups.map(soup => <li key={soup.number}>
            <a href={soup.photoUrl} target="_blank" rel="noreferrer"><img src={soup.thumbnailUrl} alt={soup.soupName} loading="lazy" /></a>
            <div>
              <strong>#{soup.number} {soup.soupName}</strong>
              <p>{soup.cookName}{state.tallies && ` · ${state.tallies.find(tally => tally.number === soup.number)?.spoons ?? 0} spoons`}</p>
              <form key={soup.revision} onSubmit={event => submit(event, async form => {
                await action({ action: "rename", number: soup.number, soupName: form.get("soupName") });
                setMessage(`Soup #${soup.number} was renamed.`);
              })}>
                <label>Soup name <input name="soupName" defaultValue={soup.soupName} maxLength={80} required /></label>
                <div className="actions">
                  <button disabled={busy || !idle || !current}>Rename</button>
                  <button type="button" disabled={busy || !idle || !current} onClick={() => void run(() => remove(soup.number))}>Delete</button>
                </div>
              </form>
            </div>
          </li>)}</ul>
        </section>
        <section>
          <h2>Reveal controls</h2>
          <div className="actions">
            {idle ? <button disabled={busy || !current} onClick={() => void run(async () => {
              if (window.confirm("Start the countdown and close submissions and voting?")) await action({ action: "start-reveal" });
            })}>Start reveal</button> : <>
              <button disabled={busy || !current || state.reveal.phase === "finished" ||
                (state.reveal.phase === "countdown" && remaining !== 0)} onClick={() => void run(async () => {
                await action({ action: "next", expectedStep: state.reveal.step });
              })}>Next</button>
              <button disabled={busy || !current} onClick={() => void run(async () => {
                if (window.confirm("Return the reveal to the waiting screen?")) await action({ action: "reset-reveal" });
              })}>Reset reveal</button>
            </>}
          </div>
          <RevealView reveal={current ? state.reveal : undefined} offset={live.offset} />
        </section>
        <section>
          <h2>Reset event</h2>
          <form onSubmit={event => submit(event, async form => {
            await action({ action: "reset-event", confirmation: form.get("confirmation") });
            setMessage("Event reset.");
          })}>
            <label>Type RESET SOUP FEST to wipe event data and photos
              <input name="confirmation" autoComplete="off" required pattern="RESET SOUP FEST" />
            </label>
            <button disabled={busy || !current}>Reset everything</button>
          </form>
          {state.cleanupPending > 0 && <>
            <p>Photo deletion pending for {state.cleanupPending} file(s).</p>
            <button disabled={busy} onClick={() => void run(async () => {
              const result = await post<{ cleanupPending: number }>("host/cleanup", {});
              setMessage(`${result.cleanupPending} file(s) still pending deletion.`);
            })}>Retry photo deletion</button>
          </>}
        </section>
      </>}
    </>}
  </>;
}

export function PrintButton() {
  return <button className="no-print" onClick={() => window.print()}>Print slips</button>;
}
