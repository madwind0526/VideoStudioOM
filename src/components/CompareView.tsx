import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react";

export interface CompareSource {
  id: string;
  label: string;
  src: string;
}

/** What the editor can do with a compare view from outside (its own play button and time line). */
export interface CompareControl {
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  playing: boolean;
}

interface Props {
  /** Every video that can be put on either side (the reference video, the versions of the clip). */
  sources: CompareSource[];
  initialLeft: string;
  initialRight: string;
  /** Side by side, or one over the other (chosen under the video, next to the compare check box). */
  mode: "side" | "wipe";
  /** Set to the controls of this view (play, pause, seek), so another play button and time line can drive it. */
  control?: MutableRefObject<CompareControl | null>;
  /** Called with the time of the right video while it plays or is moved. */
  onTime?: (seconds: number) => void;
  /** Called when playing starts or stops. */
  onPlaying?: (playing: boolean) => void;
}

const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
/** The left video may drift this far (seconds) from the right one before it is moved back. */
const DRIFT = 0.2;

/**
 * Two videos played together: side by side, or one over the other with a divider you drag ("wipe"). The left one can start
 * later or earlier than the right one (`offset`), to line up a piece of a reference video with the made clip. Sound is off.
 */
export default function CompareView({ sources, initialLeft, initialRight, mode, control, onTime, onPlaying }: Props) {
  const [left, setLeft] = useState(initialLeft);
  const [right, setRight] = useState(initialRight);
  const [wipe, setWipe] = useState(50);
  const [offset, setOffset] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [ratio, setRatio] = useState(16 / 9);
  const a = useRef<HTMLVideoElement>(null);
  const b = useRef<HTMLVideoElement>(null);
  const offsetRef = useRef(offset);
  offsetRef.current = offset;

  const source = (id: string) => sources.find((item) => item.id === id);

  /** Puts both videos at second `t` of the right one (the left one shifted by the offset). */
  const seek = (t: number) => {
    const at = Math.max(0, t);
    if (b.current) b.current.currentTime = at;
    if (a.current) a.current.currentTime = Math.max(0, at + offsetRef.current);
    setTime(at);
    onTime?.(at);
  };

  const play = () => {
    setPlaying(true);
    void b.current?.play();
    void a.current?.play();
  };
  const pause = () => {
    setPlaying(false);
    a.current?.pause();
    b.current?.pause();
  };

  // While playing, the time follows the right video and the left one is kept next to it.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const master = b.current;
      const follower = a.current;
      if (master) {
        setTime(master.currentTime);
        onTime?.(master.currentTime);
        if (master.ended) return pause();
        const want = Math.max(0, master.currentTime + offsetRef.current);
        if (follower && Math.abs(follower.currentTime - want) > DRIFT) follower.currentTime = want;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  if (control) control.current = { play, pause, seek, playing };
  useEffect(() => {
    onPlaying?.(playing);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (control) control.current = null; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Another source or offset: start again from the same moment.
  useEffect(() => {
    seek(time);
  }, [left, right, offset, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const wipeFrom = (event: ReactPointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setWipe(Math.min(100, Math.max(0, ((event.clientX - box.left) / box.width) * 100)));
  };

  const picker = (value: string, onChange: (id: string) => void, label: string) => (
    <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      {sources.map((item) => (
        <option key={item.id} value={item.id}>
          {item.label}
        </option>
      ))}
    </select>
  );

  const videoOf = (id: string, ref: typeof a, master: boolean) => (
    <video
      ref={ref}
      key={id}
      src={source(id)?.src}
      muted
      playsInline
      preload="auto"
      onLoadedMetadata={(e) => {
        if (master) {
          setLength(e.currentTarget.duration);
          if (e.currentTarget.videoWidth > 0) setRatio(e.currentTarget.videoWidth / e.currentTarget.videoHeight);
        }
      }}
    />
  );

  return (
    <div className="vcmp">
      <div className="vcmp-pick">
        <label title="왼쪽 영상">
          L {picker(left, setLeft, "왼쪽 영상")}
        </label>
        <label title="왼쪽 영상을 오른쪽보다 이만큼(초) 뒤에서 시작합니다. 참조 영상의 한 부분을 만든 영상에 맞출 때 씁니다. 음수는 앞당깁니다.">
          맞춤 이동(초)
          <input type="number" step={0.1} value={offset} onChange={(e) => setOffset(Number(e.target.value) || 0)} />
        </label>
        <label title="오른쪽 영상">
          R {picker(right, setRight, "오른쪽 영상")}
        </label>
      </div>

      {mode === "side" ? (
        <div className="vcmp-stage vcmp-side" style={{ aspectRatio: `${ratio * 2} / 1` }}>
          <figure>
            {videoOf(left, a, false)}
            <figcaption>{source(left)?.label}</figcaption>
          </figure>
          <figure>
            {videoOf(right, b, true)}
            <figcaption>{source(right)?.label}</figcaption>
          </figure>
        </div>
      ) : (
        <div className="vcmp-stage vcmp-wipe" style={{ aspectRatio: `${ratio} / 1` }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); wipeFrom(e); }} onPointerMove={(e) => e.buttons === 1 && wipeFrom(e)}>
          <div className="under">{videoOf(right, b, true)}</div>
          <div className="over" style={{ clipPath: `inset(0 ${100 - wipe}% 0 0)` }}>
            {videoOf(left, a, false)}
          </div>
          <i className="vcmp-line" style={{ left: `${wipe}%` }} />
          <span className="vcmp-tag l">{source(left)?.label}</span>
          <span className="vcmp-tag r">{source(right)?.label}</span>
        </div>
      )}

      <div className="vcmp-bar">
        <button type="button" className="ed-play" onClick={playing ? pause : play} aria-label={playing ? "일시정지" : "재생"}>
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <input type="range" min={0} max={Math.max(0.1, length)} step={0.05} value={Math.min(time, length || time)} aria-label="재생 위치" onChange={(e) => seek(Number(e.target.value))} />
        <span className="ed-clock">
          {clock(time)} <span className="muted">/ {clock(length)}</span>
        </span>
      </div>
    </div>
  );
}
