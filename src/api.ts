import type { DEFAULTS } from "../shared/settings.mjs";

export type Settings = typeof DEFAULTS;

export interface Stage {
  id: "synopsis" | "scenario" | "script" | "images" | "video" | "final";
  done: boolean;
}

export interface ProjectSummary {
  id: string;
  title: string;
  updatedAt: number;
  hasFinal: boolean;
  /** The video a card plays: the finished one, else the newest render or clip. */
  video: string | null;
  poster: string | null;
  /** The picture or video the user chose for the card (null: automatic); a video stands in by its first scene (`posterVideo`). */
  cover?: string | null;
  posterVideo?: string | null;
  stages: Stage[];
  description: string;
  favorite: boolean;
  durationSeconds: number | null;
}

export interface SystemStats {
  gpu: { name: string; utilization: number | null; vramUsedMb: number | null; vramTotalMb: number } | null;
  cpuPercent: number | null;
  ramUsedMb: number;
  ramTotalMb: number;
  activity: { tool: string | null; songyueBusy: boolean };
}

export interface MediaFile {
  path: string;
  size: number;
  mtimeMs: number;
  /** How the file was made (prompt, source files); null for files not made by this app. */
  record: Record<string, unknown> | null;
  /** How many versions the file has (more than one after it was made again). */
  versions?: number;
}

export interface ProjectDetail extends ProjectSummary {
  files: { path: string; size: number; mtimeMs: number }[];
  media: { images: MediaFile[]; videos: MediaFile[]; audio: MediaFile[] };
}

export interface LlmProviderStatus {
  id: string;
  kind: "cli" | "local";
  ready: boolean;
  command?: string;
  models?: string[];
}

export interface FolderInfo {
  path: string;
  exists: boolean;
  isFile: boolean;
}

export interface Job {
  id: string;
  tool: string;
  status: "running" | "done" | "failed" | "cancelled" | "interrupted";
  startedAt: number;
  finishedAt?: number;
  artifacts?: string[];
  error?: string | null;
  /** The file was made but something about saving its record failed. */
  warning?: string;
  code?: string | null;
  durationSeconds?: number | null;
  /** Sampler step of the running job (ComfyUI progress). */
  progress?: { value: number; max: number };
  meta: { project?: string; output?: string; label?: string; batch?: { id: string; index: number; total: number } };
}

export interface ProjectSettingsView {
  stored: Record<string, unknown>;
  effective: Settings;
  overridden: string[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly errors?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

// The token changes on every server start; it is fetched lazily and re-fetched after a 403.
let token: string | null = null;

async function getToken(): Promise<string> {
  if (token === null) {
    const res = await fetch("/api/session");
    token = ((await res.json()) as { token: string }).token;
  }
  return token;
}

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const send = async () => {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (method !== "GET") headers["x-studio-token"] = await getToken();
    return fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  };
  let res = await send();
  if (res.status === 403 && method !== "GET") {
    token = null;
    res = await send();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? "요청에 실패했습니다.", data.errors);
  return data as T;
}

/** `version` (the file's modified time) makes the browser load a file again after it was made over. */
/** The first scene of a video file as a small JPEG (made once by the server); a picture comes back as it is. */
/** `version` (the file's modified time) makes the browser ask again after the file was made over (another version chosen). */
export const posterUrl = (id: string, rel: string, version?: number) => `/api/projects/${encodeURIComponent(id)}/poster?path=${encodeURIComponent(rel)}${version ? `&v=${Math.round(version)}` : ""}`;

export const mediaUrl = (id: string, rel: string, version?: number) =>
  `/api/projects/${encodeURIComponent(id)}/media?path=${encodeURIComponent(rel)}${version ? `&v=${Math.round(version)}` : ""}`;
