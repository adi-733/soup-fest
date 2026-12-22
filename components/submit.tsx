"use client";

import { type FormEvent, useRef, useState } from "react";
import {
  ApiError,
  errorMessage,
  upload,
  useVersion,
} from "../lib/client";
import { preparePhoto } from "../lib/client-photo";

type Pending = { key: string; token: string; generation: string };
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
  const [stage, setStage] = useState<"idle" | "prepare" | "upload">("idle");
  const [percentage, setPercentage] = useState(0);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [formKey, setFormKey] = useState(0);
  const pendingRequest = useRef(false);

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
      const file = [input.get("photo"), input.get("cameraPhoto")].find(
        (entry): entry is File => entry instanceof File && entry.size > 0
      );
      const fields = new FormData();
      for (const field of ["soupName", "cookName"]) {
        const value = String(input.get(field) ?? "").trim();
        if (value) fields.set(field, value);
      }
      const saved = readLocal<Pending | null>(pendingKey, null);
      const pending =
        saved?.generation === version.generation
          ? saved
          : makePending(version.generation);
      localStorage.setItem(pendingKey, JSON.stringify(pending));
      for (const [key, value] of Object.entries(pending)) {
        fields.set(key, value);
      }
      if (!fields.has("soupName") || !fields.has("cookName")) {
        throw new ApiError("Enter a soup name and a cook name.", "invalid_input");
      }
      if (!file) {
        throw new ApiError("Choose a photo.", "invalid_photo");
      }
      fields.set("photo", await preparePhoto(file), "photo.jpg");
      setStage("upload");
      const result = await upload<{ number: number }>("soups", fields, setPercentage);
      localStorage.removeItem(pendingKey);
      setMessage(`מרק ${result.number} נכנס להצבעה!`);
      setFormKey((key) => key + 1);
      refresh();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setStage("idle");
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
          <fieldset disabled={busy}>
            <label>
              שם{" "}
              <input
                dir="auto"
                name="cookName"
                autoComplete="name"
                maxLength={80}
                required
              />
            </label>
            <label>
              שם המרק{" "}
              <input
                dir="auto"
                name="soupName"
                maxLength={80}
                required
              />
            </label>

            <PhotoPicker />
            <button>העלאת המרק</button>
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
      {(problem || liveProblem) && (
        <p role="alert" dir="auto">
          {problem || liveProblem}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {version?.submissionsOpen && (
        <div className="upload-ingredients" aria-hidden="true" />
      )}
    </>
  );
}

function PhotoPicker() {
  const galleryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState<{
    source: "gallery" | "camera";
    filename: string;
  }>();

  function choosePhoto(source: "gallery" | "camera", input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file?.size) {
      setSelection((previous) => previous?.source === source ? undefined : previous);
      return;
    }
    const other = source === "camera" ? galleryInput.current : cameraInput.current;
    if (other) other.value = "";
    setSelection({ source, filename: file.name });
  }

  return (
    <div className="photo-field" role="group" aria-label="תמונה">
      <span>תמונה</span>
      <div className="photo-picker-options">
        <label className="photo-picker">
          <span className="photo-label-desktop">בחירת תמונה</span>
          <span className="photo-label-mobile">בחירה מגלריה</span>
          <input
            ref={galleryInput}
            type="file"
            name="photo"
            accept="image/*"
            required={selection?.source !== "camera"}
            onChange={(event) => choosePhoto("gallery", event.currentTarget)}
          />
        </label>
        <label className="photo-picker photo-picker--camera">
          פתיחת מצלמה
          <input
            ref={cameraInput}
            type="file"
            name="cameraPhoto"
            accept="image/*"
            capture="environment"
            onChange={(event) => choosePhoto("camera", event.currentTarget)}
          />
        </label>
      </div>
      <bdi aria-live="polite">{selection?.filename || "לא נבחרה תמונה"}</bdi>
    </div>
  );
}
