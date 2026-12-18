"use client";

import { useCallback, useEffect, useState } from "react";
import type { Version } from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    public kind: string
  ) {
    super(message);
  }
}

async function read<T>(response: Response): Promise<T> {
  if (response.status === 204) return null as T;
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ApiError(
      data?.error ?? "Couldn't reach Soup Fest. Try again.",
      data?.kind ?? "network"
    );
  }
  return data as T;
}

export async function get<T>(path: string, signal?: AbortSignal) {
  return read<T>(await fetch(`/api/${path}`, { cache: "no-store", signal }));
}

export async function post<T>(path: string, payload: unknown) {
  return read<T>(
    await fetch(`/api/${path}`, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
  );
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "Couldn't reach Soup Fest. Try again.";
}

export function useVersion() {
  const [clock, setClock] = useState<{ data: Version; offset: number }>();
  const [problem, setProblem] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const start = performance.now();
        const data = await get<Version>("version", controller.signal);
        if (!controller.signal.aborted) {
          setClock({
            data,
            offset: data.serverTime - (start + performance.now()) / 2,
          });
          setProblem("");
        }
      } catch (error) {
        if (!controller.signal.aborted) setProblem(errorMessage(error));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 4_000);
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [refreshKey]);

  return { version: clock?.data, offset: clock?.offset, problem, refresh };
}

export function useResource<T>(path: string, version: string | undefined) {
  const [state, setState] = useState<{ data: T; version: string }>();
  const [problem, setProblem] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);
  useEffect(() => {
    if (version === undefined) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load(currentVersion: string) {
      try {
        const data = await get<T>(path, controller.signal);
        if (!controller.signal.aborted) {
          setState({ data, version: currentVersion });
          setProblem("");
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setProblem(errorMessage(error));
          timer = setTimeout(() => void load(currentVersion), 4_000);
        }
      }
    }
    void load(version);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, version, refreshKey]);
  return {
    data: version === undefined ? undefined : state?.data,
    current: state?.version === version,
    problem,
    refresh,
  };
}

export function upload<T>(
  path: string,
  fields: FormData,
  progress: (percent: number) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `/api/${path}`);
    request.responseType = "json";
    request.timeout = 90_000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable)
        progress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300 && request.response)
        resolve(request.response);
      else
        reject(
          new ApiError(
            request.response?.error ?? "Upload failed. Try again.",
            request.response?.kind ?? "upload_failed"
          )
        );
    };
    request.onerror = request.ontimeout = () =>
      reject(new ApiError("Upload interrupted. Try again.", "upload_failed"));
    request.send(fields);
  });
}
