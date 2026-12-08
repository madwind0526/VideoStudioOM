import type { MediaFile } from "../api";
import { useJobs } from "../useProject";
import UpscaleDialog from "./UpscaleDialog";

/** The enlarge pop-up for screens that have no job list of their own: it follows the jobs itself. `path` is a file of the project. */
export default function UpscaleHost({ projectId, path, kind, jobTick, notify, onClose }: { projectId: string; path: string; kind: "image" | "video"; jobTick: number; notify: (text: string) => void; onClose: () => void }) {
  const jobs = useJobs(jobTick);
  const file = { path, size: 0, mtimeMs: 0, record: null } as MediaFile;
  return <UpscaleDialog projectId={projectId} file={file} kind={kind} jobs={{ current: jobs.current, history: jobs.history }} notify={notify} onJobsChanged={() => void jobs.reload()} onClose={onClose} />;
}
