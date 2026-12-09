import type { Job, ProjectDetail, ProjectSettingsView, ProjectSummary } from "../api";

export type SectionId = "title" | "synopsis" | "scenario" | "script" | "characters" | "edit" | "images" | "audio" | "videos" | "files" | "finals";

export interface SectionProps {
  project: ProjectSummary;
  detail: ProjectDetail | null;
  view: ProjectSettingsView | null;
  jobs: { current: Job | null; history: Job[]; pending: number; paused: number };
  /** Reloads the job list and the project's media after a job started or changed. */
  onJobsChanged: () => void;
  /** Reloads the project list (title, stages) after an edit. */
  onChanged: () => void;
  notify: (text: string) => void;
  /** Saves a change of the project's own settings (`set` by dotted path, `unset` to follow the global default again). Returns an error text or null. */
  onUpdateSettings?: (body: { set?: Record<string, unknown>; unset?: string[] }) => Promise<string | null>;
}
