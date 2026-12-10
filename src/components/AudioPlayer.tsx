import { Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const VOLUME_KEY = "videostudiom:player-volume";
const readVolume = () => {
  try {
    const saved = Number(window.localStorage.getItem(VOLUME_KEY));
    return window.localStorage.getItem(VOLUME_KEY) !== null && Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 1;
  } catch {
    return 1;
  }
};
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

interface Props {
  src: string;
  /** A second of the audio to mark on the seek bar (where the video starts). */
  mark?: number;
  /** Shows a button that uses the second now playing as the marked one. */
  onMarkHere?: (seconds: number) => void;
}

/**
 * A small music player like the one of SongYUE2 and MusicAutomation: play and pause, 10 seconds back and forward, a seek bar with
 * both times and the volume (remembered). `mark` shows a tick on the seek bar, `onMarkHere` sets it to the second now playing.
 */
export default function AudioPlayer({ src, mark, onMarkHere }: Props) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [volume, setVolume] = useState(readVolume);
  const [failed, setFailed] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);

  useEffect(() => {
    if (audio.current) audio.current.volume = volume;
    try {
      window.localStorage.setItem(VOLUME_KEY, String(volume));
    } catch {
      // Not remembering the volume is harmless.
    }
  }, [volume]);
  useEffect(() => {
    setFailed(false);
    setCurrent(0);
    setPlaying(false);
  }, [src]);

  const toggle = () => {
    const element = audio.current;
    if (!element) return;
    if (element.paused) void element.play().catch(() => setPlaying(false));
    else element.pause();
  };
  const seek = (seconds: number) => {
    const element = audio.current;
    if (!element || !duration) return;
    element.currentTime = Math.min(duration, Math.max(0, seconds));
    setCurrent(element.currentTime);
  };
  const percent = duration > 0 ? (current / duration) * 100 : 0;

  return (
    <div className="audio-player" role="group" aria-label="음악 플레이어">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(event) => Number.isFinite(event.currentTarget.duration) && setDuration(event.currentTarget.duration)}
        onDurationChange={(event) => Number.isFinite(event.currentTarget.duration) && setDuration(event.currentTarget.duration)}
        onTimeUpdate={(event) => !scrubbing && setCurrent(event.currentTarget.currentTime)}
        onError={() => setFailed(true)}
      />
      <button type="button" className="ap-main" onClick={toggle} aria-label={playing ? "일시정지" : "재생"} title={playing ? "일시정지" : "재생"} disabled={failed}>
        {playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <button type="button" onClick={() => seek((audio.current?.currentTime ?? 0) - 10)} aria-label="10초 뒤로" title="10초 뒤로">
        <RotateCcw size={15} />
      </button>
      <button type="button" onClick={() => seek((audio.current?.currentTime ?? 0) + 10)} aria-label="10초 앞으로" title="10초 앞으로">
        <RotateCw size={15} />
      </button>
      <span className="ap-time">{clock(current)}</span>
      <span className="ap-seek">
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(current, duration || 0)}
          aria-label="재생 위치"
          style={{ background: `linear-gradient(to right, var(--primary) ${percent}%, var(--border) ${percent}%)` }}
          onPointerDown={() => setScrubbing(true)}
          onPointerUp={() => setScrubbing(false)}
          onChange={(event) => seek(Number(event.target.value))}
        />
        {mark !== undefined && mark > 0 && duration > 0 && <i className="ap-mark" style={{ left: `${Math.min(100, (mark / duration) * 100)}%` }} title={`영상이 시작하는 곳 ${mark}초`} />}
      </span>
      <span className="ap-time">{failed ? "재생할 수 없는 파일" : clock(duration)}</span>
      <button type="button" onClick={() => setVolume(volume > 0 ? 0 : 1)} aria-label={volume > 0 ? "음소거" : "음소거 해제"} title={volume > 0 ? "음소거" : "음소거 해제"}>
        {volume > 0 ? <Volume2 size={16} /> : <VolumeX size={16} />}
      </button>
      <input type="range" className="ap-volume" min={0} max={1} step={0.05} value={volume} aria-label="볼륨" onChange={(event) => setVolume(Number(event.target.value))} />
      {onMarkHere && (
        <button type="button" className="ap-here" onClick={() => onMarkHere(Math.round((audio.current?.currentTime ?? 0) * 100) / 100)} title="지금 재생 중인 위치를 영상이 시작하는 곳으로 정합니다">
          여기부터 시작
        </button>
      )}
    </div>
  );
}
