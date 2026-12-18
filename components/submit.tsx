"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  ApiError,
  errorMessage,
  post,
  upload,
  useVersion,
} from "../lib/client";
import { preparePhoto } from "../lib/client-photo";

type Owner = { number: number; token: string; generation: string };
type Pending = { key: string; token: string; generation: string };
type Editing = Owner & { revision: number; soupName: string };
const ownerKey = "soup-fest-owners";
const pendingKey = "soup-fest-pending";

function readLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

function makePending(generation: string): Pending {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return {
    key: crypto.randomUUID(),
    generation,
    token: Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
      ""
    ),
  };
}

export function SubmitSoup() {
  const { version, problem: liveProblem, refresh } = useVersion();
  const [owners, setOwners] = useState<Owner[]>([]);
  const [edit, setEdit] = useState<Editing>();
  const [stage, setStage] = useState<"idle" | "prepare" | "upload">("idle");
  const [percentage, setPercentage] = useState(0);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [formKey, setFormKey] = useState(0);
  const pendingRequest = useRef(false);

  useEffect(() => setOwners(readLocal<Owner[]>(ownerKey, [])), []);

  function saveOwners(next: Owner[]) {
    localStorage.setItem(ownerKey, JSON.stringify(next));
    setOwners(next);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingRequest.current || !version?.submissionsOpen) return;
    pendingRequest.current = true;
    setMessage("");
    setProblem("");
    setPercentage(0);
    setStage("prepare");
    try {
      const input = new FormData(event.currentTarget);
      const file = input.get("photo");
      const fields = new FormData();
      for (const field of ["soupName", "cookName"]) {
        const value = String(input.get(field) ?? "").trim();
        if (value) fields.set(field, value);
      }
      let pending: Pending | undefined;
      if (edit) {
        fields.set("number", String(edit.number));
        fields.set("revision", String(edit.revision));
        fields.set("token", edit.token);
        if (fields.get("soupName") === edit.soupName) fields.delete("soupName");
      } else {
        const saved = readLocal<Pending | null>(pendingKey, null);
        pending =
          saved?.generation === version.generation
            ? saved
            : makePending(version.generation);
        localStorage.setItem(pendingKey, JSON.stringify(pending));
        for (const [key, value] of Object.entries(pending))
          fields.set(key, value);
        if (!fields.has("soupName") || !fields.has("cookName")) {
          throw new ApiError(
            "Enter a soup name and a cook name.",
            "invalid_input"
          );
        }
      }
      if (file instanceof File && file.size) {
        fields.set("photo", await preparePhoto(file), "photo.jpg");
      } else if (!edit) {
        throw new ApiError("Choose a photo.", "invalid_photo");
      }
      setStage("upload");
      const result = await upload<{ number: number; revision: number }>(
        edit ? "soups/edit" : "soups",
        fields,
        setPercentage
      );
      if (pending) {
        const current = readLocal<Owner[]>(ownerKey, []);
        saveOwners([
          ...current.filter(
            (owner) =>
              owner.generation === pending.generation &&
              owner.number !== result.number
          ),
          {
            number: result.number,
            token: pending.token,
            generation: pending.generation,
          },
        ]);
        localStorage.removeItem(pendingKey);
      }
      setMessage(
        edit
          ? `מרק ${result.number} עודכן.`
          : `מרק ${result.number} נכנס להצבעה!`
      );
      setEdit(undefined);
      setFormKey((key) => key + 1);
      refresh();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setStage("idle");
      pendingRequest.current = false;
    }
  }

  async function editOwner(owner: Owner) {
    setProblem("");
    setMessage("");
    try {
      const status = await post<{ revision: number; soupName: string }>(
        "soups/owner",
        {
          number: owner.number,
          token: owner.token,
        }
      );
      setEdit({ ...owner, ...status });
      setFormKey((key) => key + 1);
    } catch (error) {
      setProblem(errorMessage(error));
    }
  }

  async function deleteOwner(owner: Owner) {
    if (pendingRequest.current) return;
    pendingRequest.current = true;
    setProblem("");
    try {
      await post("soups/delete", {
        number: owner.number,
        token: owner.token,
        confirmed: true,
      });
      saveOwners(
        readLocal<Owner[]>(ownerKey, []).filter(
          (entry) => entry.token !== owner.token
        )
      );
      if (edit?.token === owner.token) setEdit(undefined);
      setMessage(`מרק ${owner.number} נמחק.`);
      refresh();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      pendingRequest.current = false;
    }
  }

  const busy = stage !== "idle";
  return (
    <>
      <h1>העלאת מרק</h1>
      {!version && <p>בודקים אם העלאת המרקים פתוחה…</p>}
      {version && !version.submissionsOpen && <p>Submissions are closed.</p>}
      {version?.submissionsOpen && (
        <form
          key={formKey}
          className="panel"
          onSubmit={(event) => void save(event)}
        >
          {edit && <h2>עריכת מרק {edit.number}</h2>}
          <fieldset disabled={busy}>
            <label>
              שם מלא{" "}
              <input
                dir="auto"
                name="cookName"
                autoComplete="name"
                maxLength={80}
                required={!edit}
                placeholder={
                  edit ? "אפשר להשאיר ריק כדי לשמור את השם הקיים" : undefined
                }
              />
            </label>
            <label>
              שם המרק{" "}
              <input
                dir="auto"
                name="soupName"
                maxLength={80}
                defaultValue={edit?.soupName}
                required
              />
            </label>

            <PhotoPicker editing={Boolean(edit)} />
            <button>{edit ? "שמירת שינויים" : "העלאת המרק"}</button>
            {edit && (
              <button
                type="button"
                onClick={() => {
                  setEdit(undefined);
                  setFormKey((key) => key + 1);
                }}
              >
                ביטול עריכה
              </button>
            )}
          </fieldset>
        </form>
      )}
      {stage === "prepare" && <p role="status">מכינים את התמונה…</p>}
      {stage === "upload" && (
        <p role="status">
          <progress max={100} value={percentage} aria-label="התקדמות ההעלאה" />{" "}
          {percentage === 100
            ? "המרק נשמר"
            : `מעלים את התמונה · ${percentage}%`}
        </p>
      )}
      {(problem || liveProblem) && <p role="alert" dir="auto">{problem || liveProblem}</p>}
      {message && <p role="status">{message}</p>}
      {owners.some((owner) => owner.generation === version?.generation) && (
        <section>
          <h2>המרקים שלך</h2>
          <ul>
            {owners
              .filter((owner) => owner.generation === version?.generation)
              .map((owner) => (
                <li key={owner.token}>
                  מרק {owner.number}{" "}
                  <button
                    disabled={busy || !version?.submissionsOpen}
                    onClick={() => void editOwner(owner)}
                  >
                    עריכה
                  </button>{" "}
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          `למחוק את מרק ${owner.number}? כל הצבעה שכללה אותו תבוטל.`
                        )
                      )
                        void deleteOwner(owner);
                    }}
                  >
                    מחיקה
                  </button>
                </li>
              ))}
          </ul>
        </section>
      )}
    </>
  );
}

function PhotoPicker({ editing }: { editing: boolean }) {
  const [filename, setFilename] = useState("");
  return (
    <label>
      {editing ? "תמונה חלופית (לא חובה)" : "תמונה"}
      <span className="photo-picker">
        <span aria-hidden="true">בחירת תמונה</span>
        <input
          type="file"
          name="photo"
          accept="image/*"
          required={!editing}
          onChange={(event) => setFilename(event.target.files?.[0]?.name ?? "")}
        />
      </span>
      <bdi aria-live="polite">{filename || "לא נבחרה תמונה"}</bdi>
    </label>
  );
}
