import { mediaUrl, type MediaFile } from "../api";

interface Props {
  projectId: string;
  /** The clip of the scene (null until it is made). */
  clip: MediaFile | null;
  /** The pictures the clip was made with (or, before it exists, the ones it will be made with). */
  pictures: { path: string; label: string }[];
  /** The spoken audio of the scene and the project's music, when there are some. */
  dialogue?: MediaFile | null;
  music?: MediaFile | null;
  images: MediaFile[];
}

/** The result of one scene next to its text: the clip (playable), the pictures it uses and its sounds (playable). Empty at first; it fills as things are made. */
export default function SceneOutput({ projectId, clip, pictures, dialogue, music, images }: Props) {
  return (
    <div className="scene-output">
      <b>결과</b>
      {clip ? <video controls preload="metadata" src={mediaUrl(projectId, clip.path, clip.mtimeMs)} /> : <div className="scene-output-empty">영상이 아직 없습니다</div>}
      {pictures.length > 0 && (
        <div className="scene-output-refs" aria-label="쓰는 이미지">
          {pictures.map((picture) => (
            <span key={picture.path} title={`${picture.label}: ${picture.path.replace("assets/images/", "")}`}>
              <img src={mediaUrl(projectId, picture.path, images.find((image) => image.path === picture.path)?.mtimeMs)} alt={picture.label} loading="lazy" />
              <i>{picture.label}</i>
            </span>
          ))}
        </div>
      )}
      {dialogue && (
        <label>
          <span>대사 오디오</span>
          <audio controls preload="none" src={mediaUrl(projectId, dialogue.path, dialogue.mtimeMs)} />
        </label>
      )}
      {music && (
        <label>
          <span>음악</span>
          <audio controls preload="none" src={mediaUrl(projectId, music.path, music.mtimeMs)} />
        </label>
      )}
    </div>
  );
}
