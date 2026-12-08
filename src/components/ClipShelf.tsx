import { useEffect, useState } from "react";
import { api, ApiError, mediaUrl, type MediaFile, type ProjectSettingsView, type ProjectSummary } from "../api";
import type { SectionProps } from "../sections/types";
import { useJobs, useProjectDetail } from "../useProject";
import { useFavorites } from "./LibraryBrowser";
import MediaCard from "./MediaCard";
import UpscaleDialog from "./UpscaleDialog";

/**
 * The short clips of the hidden image library project (the clip menus and the video TOOLS make them): the library's "영상 clip"
 * shelf, apart from the finished videos. Cards have the same star / enlarge / delete icons as everywhere else.
 */
export default function ClipShelf({ jobTick, notify }: { jobTick: number; notify: (text: string) => void }) {
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [view, setView] = useState<ProjectSettingsView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    api<{ project: ProjectSummary }>("POST", "/api/images/ensure", {})
      .then(async (made) => {
        const settings = await api<ProjectSettingsView>("GET", `/api/projects/${made.project.id}/settings`);
        if (alive) {
          setProject(made.project);
          setView(settings);
        }
      })
      .catch((e) => alive && setError(e instanceof ApiError ? e.message : "클립 목록을 열지 못했습니다."));
    return () => {
      alive = false;
    };
  }, []);
  if (error) return <p className="error">{error}</p>;
  if (!project) return null;
  return <Shelf project={project} view={view} jobTick={jobTick} notify={notify} />;
}

function Shelf({ project, view, jobTick, notify }: { project: ProjectSummary; view: ProjectSettingsView | null; jobTick: number; notify: (text: string) => void }) {
  const { detail, reload } = useProjectDetail(project.id, jobTick);
  const jobs = useJobs(jobTick);
  const favorites = useFavorites(project.id);
  const [enlarging, setEnlarging] = useState<MediaFile | null>(null);
  const clips = (detail?.media.videos ?? []).filter((file) => !file.path.includes("/source-")).sort((a, b) => b.mtimeMs - a.mtimeMs);
  const props: SectionProps = {
    project,
    detail,
    view,
    jobs: { current: jobs.current, history: jobs.history, pending: jobs.pending, paused: jobs.paused },
    onJobsChanged: () => {
      void jobs.reload();
      void reload();
    },
    onChanged: () => undefined,
    notify,
  };
  return (
    <div className="section">
      <h2>
        영상 clip <span className="count">{clips.length}</span>
      </h2>
      <span className="hint">영상 clip 메뉴(T2V, FL2V 등)와 TOOLS의 동영상 툴로 만든 짧은 영상입니다.</span>
      {clips.length === 0 ? (
        <p className="muted">아직 만든 클립이 없습니다.</p>
      ) : (
        <div className="pl-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", marginTop: 8 }}>
          {clips.map((file) => (
            <MediaCard key={file.path} props={props} file={file} favorites={favorites} onEnlarge={() => setEnlarging(file)} media={<video src={mediaUrl(project.id, file.path, file.mtimeMs)} controls preload="metadata" style={{ width: "100%", borderRadius: 8, background: "#000" }} />}>
              <span className="muted" style={{ display: "block", marginTop: 6, fontSize: 12 }}>
                {file.path.replace("assets/video/", "")} · {new Date(file.mtimeMs).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" })}
              </span>
            </MediaCard>
          ))}
        </div>
      )}
      {enlarging && <UpscaleDialog projectId={project.id} file={enlarging} kind="video" jobs={props.jobs} notify={notify} onJobsChanged={props.onJobsChanged} onClose={() => setEnlarging(null)} />}
    </div>
  );
}
