"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { ApiError, errorMessage, post, upload, useVersion } from "../lib/client";
import { preparePhoto } from "../lib/client-photo";

type Owner = { number: number; token: string; generation: string };
type Pending = { key: string; token: string; generation: string };
type Editing = Owner & { revision: number; soupName: string };
const ownerKey = "soup-fest-owners";
const pendingKey = "soup-fest-pending";

function readLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function makePending(generation: string): Pending {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return {
    key: crypto.randomUUID(), generation,
    token: Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join(""),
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
        pending = saved?.generation === version.generation ? saved : makePending(version.generation);
        localStorage.setItem(pendingKey, JSON.stringify(pending));
        for (const [key, value] of Object.entries(pending)) fields.set(key, value);
        if (!fields.has("soupName") || !fields.has("cookName")) {
          throw new ApiError("Enter a soup name and a cook name.", "invalid_input");
        }
      }
      if (file instanceof File && file.size) {
        fields.set("photo", await preparePhoto(file), "photo.jpg");
      } else if (!edit) {
        throw new ApiError("Choose a photo.", "invalid_photo");
      }
      setStage("upload");
      const result = await upload<{ number: number; revision: number }>(edit ? "soups/edit" : "soups", fields, setPercentage);
      if (pending) {
        const current = readLocal<Owner[]>(ownerKey, []);
        saveOwners([...current.filter(owner => owner.generation === pending.generation && owner.number !== result.number),
          { number: result.number, token: pending.token, generation: pending.generation }]);
        localStorage.removeItem(pendingKey);
      }
      setMessage(edit ? `Soup #${result.number} was updated.` : `Soup #${result.number} is in the gallery!`);
      setEdit(undefined);
      setFormKey(key => key + 1);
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
      const status = await post<{ revision: number; soupName: string }>("soups/owner", {
        number: owner.number, token: owner.token,
      });
      setEdit({ ...owner, ...status });
      setFormKey(key => key + 1);
    } catch (error) {
      setProblem(errorMessage(error));
    }
  }

  async function deleteOwner(owner: Owner) {
    if (pendingRequest.current) return;
    pendingRequest.current = true;
    setProblem("");
    try {
      await post("soups/delete", { number: owner.number, token: owner.token, confirmed: true });
      saveOwners(readLocal<Owner[]>(ownerKey, []).filter(entry => entry.token !== owner.token));
      if (edit?.token === owner.token) setEdit(undefined);
      setMessage(`Soup #${owner.number} was deleted.`);
      refresh();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      pendingRequest.current = false;
    }
  }

  const busy = stage !== "idle";
  return <>
    <h1>Submit a soup</h1>
    {!version && <p>Checking whether submissions are open…</p>}
    {version && !version.submissionsOpen && <p>Submissions are closed.</p>}
    {version?.submissionsOpen && <form key={formKey} className="panel" onSubmit={event => void save(event)}>
      {edit && <h2>Edit soup #{edit.number}</h2>}
      <fieldset disabled={busy}>
        <label>Cook name <input name="cookName" autoComplete="name" maxLength={80} required={!edit}
          placeholder={edit ? "Leave blank to keep the current name" : undefined} /></label>
        <label>Soup name <input name="soupName" maxLength={80} defaultValue={edit?.soupName} required /></label>
        <p>Don’t put your name in the soup name, it’s a blind vote.</p>
        <label>{edit ? "Replacement photo (optional)" : "Photo"} <input type="file" name="photo" accept="image/*" required={!edit} /></label>
        <button>{edit ? "Save changes" : "Submit soup"}</button>
        {edit && <button type="button" onClick={() => { setEdit(undefined); setFormKey(key => key + 1); }}>Cancel edit</button>}
      </fieldset>
    </form>}
    {stage === "prepare" && <p role="status">Preparing your photo…</p>}
    {stage === "upload" && <p role="status">
      <progress max={100} value={percentage} aria-label="Upload progress" />{" "}
      {percentage === 100 ? "Saving your soup…" : `Uploading · ${percentage}%`}
    </p>}
    {(problem || liveProblem) && <p role="alert">{problem || liveProblem}</p>}
    {message && <p role="status">{message}</p>}
    {owners.some(owner => owner.generation === version?.generation) && <section>
      <h2>Your submissions</h2>
      <ul>{owners.filter(owner => owner.generation === version?.generation).map(owner => <li key={owner.token}>
        Soup #{owner.number}{" "}
        <button disabled={busy || !version?.submissionsOpen} onClick={() => void editOwner(owner)}>Edit</button>{" "}
        <button disabled={busy} onClick={() => {
          if (window.confirm(`Delete soup #${owner.number}? Any ballots that included it will be voided.`)) void deleteOwner(owner);
        }}>Delete</button>
      </li>)}</ul>
    </section>}
  </>;
}
