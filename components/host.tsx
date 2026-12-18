"use client";

import { type FormEvent, useRef, useState } from "react";
import {
  ApiError,
  errorMessage,
  post,
  useResource,
  useVersion,
} from "../lib/client";
import { resetConfirmation, spoonCount } from "../lib/labels";
import type { HostState } from "../lib/types";
import { RevealView, useRemaining } from "./reveal";

export function Host({ initialSession }: { initialSession: boolean }) {
  const [signedIn, setSignedIn] = useState(initialSession);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const live = useVersion();
  const view = useResource<HostState>(
    "host/state",
    signedIn ? live.version?.version : undefined
  );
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
      if (error instanceof ApiError && error.kind === "host_required")
        setSignedIn(false);
      setProblem(errorMessage(error));
      live.refresh();
      view.refresh();
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  function submit(
    event: FormEvent<HTMLFormElement>,
    work: (form: FormData) => Promise<void>
  ) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() => work(form));
  }

  async function action(
    payload: { action: string } & Record<string, unknown>,
    expectedVersion = state?.version
  ) {
    if (!expectedVersion)
      throw new ApiError("Wait for the host view to load.", "host_loading");
    return post<{ voided?: number }>("host/action", {
      ...payload,
      expectedVersion,
    });
  }

  async function remove(number: number) {
    if (!window.confirm(`למחוק את מרק ${number}?`)) return;
    const expectedVersion = state?.version;
    try {
      await action({ action: "delete", number }, expectedVersion);
      setMessage(`מרק ${number} נמחק.`);
    } catch (error) {
      if (!(error instanceof ApiError) || error.kind !== "confirm_void")
        throw error;
      if (!window.confirm(error.message)) return;
      const result = await action(
        { action: "delete", number, confirmed: true },
        expectedVersion
      );
      setMessage(
        `מרק ${number} נמחק. מספר ההצבעות שבוטלו והקודים ששוחררו: ${result.voided}.`
      );
    }
  }

  const idle = state?.reveal.phase === "idle";
  const current = view.current && state?.version === live.version?.version;
  return (
    <>
      <h1>ניהול האירוע</h1>
      {(problem || view.problem || live.problem) && (
        <p role="alert" dir="auto">{problem || view.problem || live.problem}</p>
      )}
      {message && <p role="status">{message}</p>}
      {!signedIn ? (
        <form
          className="panel"
          onSubmit={(event) =>
            submit(event, async (form) => {
              await post("host/login", { passcode: form.get("passcode") });
              setSignedIn(true);
            })
          }
        >
          <label>
            סיסמת ניהול{" "}
            <input
              name="passcode"
              type="password"
              autoComplete="current-password"
              required
              maxLength={256}
            />
          </label>
          <button disabled={busy}>כניסה</button>
        </form>
      ) : (
        <>
          <div className="actions">
            <a href="/host/codes">פתקי הצבעה להדפסה</a>
            <a href="/api/host/backup" download>
              הורדת גיבוי
            </a>
            <a href="/screen" target="_blank" rel="noreferrer">
              פתיחת מסך הקרנה
            </a>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await post("host/logout", {});
                  setSignedIn(false);
                })
              }
            >
              יציאה
            </button>
          </div>
          {!state && <p>האירוע נטען…</p>}
          {state && (
            <>
              <section>
                <h2>מצב ההצבעה</h2>
                <p>
                  הונפקו {state.turnout.issued} · נוצלו {state.turnout.used} ·
                  נותרו {state.turnout.remaining}
                </p>
                <form
                  onSubmit={(event) =>
                    submit(event, async (form) => {
                      const result = await post<{
                        issued: number;
                        added: number;
                      }>("host/generate-codes", {
                        count: Number(form.get("count")),
                      });
                      setMessage(
                        `נוספו ${result.added} קודים. בסך הכול הונפקו ${result.issued} קודים.`
                      );
                    })
                  }
                >
                  <label>
                    מספר הקודים הרצוי{" "}
                    <input
                      name="count"
                      type="number"
                      min={1}
                      max={200}
                      defaultValue={35}
                      required
                    />
                  </label>
                  <button disabled={busy}>יצירת קודים</button>
                </form>
                <form
                  onSubmit={(event) =>
                    submit(event, async (form) => {
                      if (
                        !window.confirm(
                          "לבטל את ההצבעה ולשחרר את הקוד לשימוש חוזר?"
                        )
                      )
                        return;
                      const result = await action({
                        action: "reset-code",
                        code: form.get("code"),
                      });
                      setMessage(
                        result.voided
                          ? "ההצבעה בוטלה. אפשר להצביע שוב עם הקוד."
                          : "אין הצבעה פעילה לקוד הזה."
                      );
                    })
                  }
                >
                  <label>
                    קוד לאיפוס{" "}
                    <input
                      dir="auto"
                      spellCheck={false}
                      name="code"
                      autoComplete="off"
                      autoCapitalize="characters"
                      maxLength={40}
                      required
                    />
                  </label>
                  <button disabled={busy || !idle || !current}>
                    איפוס קוד
                  </button>
                </form>
              </section>
              <section>
                <h2>העלאת מרקים והצבעה</h2>
                <div className="actions">
                  <button
                    disabled={busy || !idle || !current}
                    onClick={() =>
                      void run(async () => {
                        await action({
                          action: "toggle",
                          field: "submissions",
                          open: !state.submissionsOpen,
                        });
                      })
                    }
                  >
                    {state.submissionsOpen
                      ? "סגירת העלאת מרקים"
                      : "פתיחת העלאת מרקים"}
                  </button>
                  <button
                    disabled={busy || !idle || !current}
                    onClick={() =>
                      void run(async () => {
                        await action({
                          action: "toggle",
                          field: "voting",
                          open: !state.votingOpen,
                        });
                      })
                    }
                  >
                    {state.votingOpen ? "סגירת הצבעה" : "פתיחת הצבעה"}
                  </button>
                </div>
                <ul className="host-soups">
                  {state.soups.map((soup) => (
                    <li key={soup.number}>
                      <a href={soup.photoUrl} target="_blank" rel="noreferrer">
                        <img
                          src={soup.thumbnailUrl}
                          alt={soup.soupName}
                          loading="lazy"
                        />
                      </a>
                      <div>
                        <strong>
                          מרק {soup.number} · <bdi>{soup.soupName}</bdi>
                        </strong>
                        <p>
                          <bdi>{soup.cookName}</bdi>
                          {state.tallies &&
                            ` · ${spoonCount(state.tallies.find((tally) => tally.number === soup.number)?.spoons ?? 0)}`}
                        </p>
                        <form
                          key={soup.revision}
                          onSubmit={(event) =>
                            submit(event, async (form) => {
                              await action({
                                action: "rename",
                                number: soup.number,
                                soupName: form.get("soupName"),
                              });
                              setMessage(`שם מרק ${soup.number} עודכן.`);
                            })
                          }
                        >
                          <label>
                            שם המרק{" "}
                            <input
                              dir="auto"
                              name="soupName"
                              defaultValue={soup.soupName}
                              maxLength={80}
                              required
                            />
                          </label>
                          <div className="actions">
                            <button disabled={busy || !idle || !current}>
                              שינוי שם
                            </button>
                            <button
                              type="button"
                              disabled={busy || !idle || !current}
                              onClick={() =>
                                void run(() => remove(soup.number))
                              }
                            >
                              מחיקה
                            </button>
                          </div>
                        </form>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <h2>חשיפת התוצאות</h2>
                <div className="actions">
                  {idle ? (
                    <button
                      disabled={busy || !current}
                      onClick={() =>
                        void run(async () => {
                          if (
                            window.confirm(
                              "להתחיל את הספירה לאחור ולסגור את העלאת המרקים ואת ההצבעה?"
                            )
                          )
                            await action({ action: "start-reveal" });
                        })
                      }
                    >
                      התחלת החשיפה
                    </button>
                  ) : (
                    <>
                      <button
                        disabled={
                          busy ||
                          !current ||
                          state.reveal.phase === "finished" ||
                          (state.reveal.phase === "countdown" &&
                            remaining !== 0)
                        }
                        onClick={() =>
                          void run(async () => {
                            await action({
                              action: "next",
                              expectedStep: state.reveal.step,
                            });
                          })
                        }
                      >
                        השלב הבא
                      </button>
                      <button
                        disabled={busy || !current}
                        onClick={() =>
                          void run(async () => {
                            if (window.confirm("לחזור למסך ההמתנה?"))
                              await action({ action: "reset-reveal" });
                          })
                        }
                      >
                        איפוס החשיפה
                      </button>
                    </>
                  )}
                </div>
                <RevealView
                  reveal={current ? state.reveal : undefined}
                  offset={live.offset}
                />
              </section>
              <section>
                <h2>איפוס האירוע</h2>
                <form
                  onSubmit={(event) =>
                    submit(event, async (form) => {
                      await action({
                        action: "reset-event",
                        confirmation: form.get("confirmation"),
                      });
                      setMessage("האירוע אופס.");
                    })
                  }
                >
                  <label>
                    כדי למחוק את נתוני האירוע ואת התמונות, יש להקליד ״
                    {resetConfirmation}״
                    <input
                      name="confirmation"
                      autoComplete="off"
                      required
                      pattern={resetConfirmation}
                    />
                  </label>
                  <button disabled={busy || !current}>איפוס מלא</button>
                </form>
                {state.cleanupPending > 0 && (
                  <>
                    <p>מספר התמונות שממתינות למחיקה: {state.cleanupPending}.</p>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const result = await post<{ cleanupPending: number }>(
                            "host/cleanup",
                            {}
                          );
                          setMessage(
                            `תמונות שעדיין ממתינות למחיקה: ${result.cleanupPending}.`
                          );
                        })
                      }
                    >
                      ניסיון נוסף למחיקת התמונות
                    </button>
                  </>
                )}
              </section>
            </>
          )}
        </>
      )}
    </>
  );
}

export function PrintButton() {
  return (
    <button className="no-print" onClick={() => window.print()}>
      הדפסת פתקים
    </button>
  );
}
