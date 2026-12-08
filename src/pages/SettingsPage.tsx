import { Check, Database, Film, FolderCog, Image as ImageIcon, Mic, Save, SlidersHorizontal, Sparkles, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, type FolderInfo, type LlmProviderStatus, type Settings } from "../api";
import EngineSettings, { ENGINE_PATHS } from "../components/EngineSettings";
import { SyncPanel } from "../components/SyncDialog";
import SettingField from "../components/SettingField";
import SizePicker from "../components/SizePicker";
import { changedPaths, FIELDS, getIn, setIn } from "../fields";

interface Props {
  notify: (text: string) => void;
  onSaved: () => void;
}

const PROVIDER_TILES = [
  { id: "claude-cli", glyph: "C", name: "Claude CLI", sub: "이 PC에 로그인된 CLI" },
  { id: "codex-cli", glyph: "Cx", name: "Codex CLI", sub: "ChatGPT에 로그인된 CLI" },
  { id: "opencode-cli", glyph: "Oc", name: "OpenCode CLI", sub: "이 PC의 OpenCode" },
  { id: "ollama", glyph: "O", name: "Ollama", sub: "내 PC에서 실행" },
];

const FOLDER_KEYS: Record<string, string> = { "storage.projectsDir": "projects", "storage.inputDir": "input", "storage.outputDir": "output" };

const LLM_PATHS = ["llm.provider", "llm.model", "llm.ollama.endpoint", "llm.ollama.model", "llm.chain", "llm.timeoutSec", "llm.sheetPrompt"];
const SIZE_PATHS = ["defaults.sizeMegapixels", "defaults.aspect", "defaults.orientation", "defaults.customSize.generate"];
const VIDEO_PATHS = [...SIZE_PATHS, "defaults.durationSeconds", "defaults.videoMode", "video.model", "video.upscale", "video.finalFps", "video.codec", "video.freeVramWhenIdle", "video.seamRampSeconds", "video.continueMode", "video.tiled"];
const IMAGE_PATHS = ["defaults.imageModel"];
const AUDIO_PATHS = ["defaults.audioSource", "audio.musicFormat", "audio.voice.tool", "audio.voice.name", "audio.voice.language"];
// Settings of the local engines, grouped by the program they belong to (one ComfyUI: see docs/engine.md).
const LOCAL_GROUPS = [
  { title: "SongYUE2 (음악·효과음·음성)", paths: ["connections.songyueUrl", "connections.songyueDir"] },
  { title: "ComfyUI (이미지 · 영상 · 확대)", paths: ["connections.comfyUrl", "connections.comfyDir"] },
  { title: "도구와 폴더", paths: ["connections.ffmpegPath", "storage.projectsDir", "storage.inputDir", "storage.outputDir"] },
];
const LOCAL_PATHS = LOCAL_GROUPS.flatMap((group) => group.paths);

interface SectionProps {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  badge?: string;
  dirty: number;
  note?: string;
  extra?: ReactNode;
  onCancel: () => void;
  onSave: () => void;
  children: ReactNode;
}

/** A settings card like SongYUE2's: icon tile, title, fields, and its own cancel/save buttons. */
function Section({ icon: Icon, title, subtitle, badge, dirty, note, extra, onCancel, onSave, children }: SectionProps) {
  return (
    <section className="scard">
      <div className="scard-head">
        <div className="icon-tile">
          <Icon size={20} />
        </div>
        <div className="titles">
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {badge && <span className="badge">{badge}</span>}
      </div>
      {children}
      <div className="scard-foot">
        <span className="note">{note ?? (dirty ? `바꾼 항목 ${dirty}개` : "")}</span>
        <button className="btn" type="button" disabled={dirty === 0} onClick={onCancel}>
          변경 취소
        </button>
        {extra}
        <button className="btn primary" type="button" disabled={dirty === 0} onClick={onSave}>
          <Save size={15} /> 설정 저장
        </button>
      </div>
    </section>
  );
}

export default function SettingsPage({ notify, onSaved }: Props) {
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState("");
  const [llm, setLlm] = useState<LlmProviderStatus[]>([]);
  const [folders, setFolders] = useState<Record<string, FolderInfo>>({});

  const refreshLlm = useCallback(
    () =>
      api<{ providers: LlmProviderStatus[] }>("GET", "/api/llm/status")
        .then((data) => {
          setLlm(data.providers);
          return data.providers;
        })
        .catch(() => [] as LlmProviderStatus[]),
    [],
  );
  const refreshFolders = useCallback(
    () =>
      api<{ folders: Record<string, FolderInfo> }>("GET", "/api/folders")
        .then((data) => setFolders(data.folders))
        .catch(() => {}),
    [],
  );

  useEffect(() => {
    api<{ settings: Settings }>("GET", "/api/settings")
      .then(({ settings }) => {
        setSaved(settings);
        setDraft(settings);
      })
      .catch(() => setLoadError("설정을 불러오지 못했습니다."));
    void refreshLlm();
    void refreshFolders();
  }, [refreshLlm, refreshFolders]);

  if (!saved || !draft) {
    return (
      <div className="page">
        <p className={loadError ? "error" : "muted"}>{loadError || "불러오는 중..."}</p>
      </div>
    );
  }

  const dirtyOf = (paths: string[]) => changedPaths(saved, draft, paths);
  const change = (path: string, value: unknown) => setDraft(setIn(draft as unknown as Record<string, unknown>, path, value) as unknown as Settings);
  const cancel = (paths: string[]) => {
    let next = draft as unknown as Record<string, unknown>;
    for (const path of paths) next = setIn(next, path, getIn(saved, path));
    setDraft(next as unknown as Settings);
    setErrors({});
  };

  /** Saves only this section's changed values, so other sections' unsaved edits are left alone. */
  async function save(paths: string[]): Promise<boolean> {
    let patch: Record<string, unknown> = {};
    for (const path of dirtyOf(paths)) patch = setIn(patch, path, getIn(draft, path));
    try {
      const { settings } = await api<{ settings: Settings }>("PUT", "/api/settings", patch);
      // Adopt the server's values for what was saved; unsaved edits in other sections stay in the draft.
      let nextDraft = draft as unknown as Record<string, unknown>;
      for (const path of paths) nextDraft = setIn(nextDraft, path, getIn(settings, path));
      setSaved(settings);
      setDraft(nextDraft as unknown as Settings);
      setErrors({});
      onSaved();
      void refreshFolders();
      notify("설정을 저장했습니다.");
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.errors) setErrors(Object.fromEntries(e.errors.map((item) => [item.path, item.message])));
      notify(e instanceof ApiError ? e.message : "저장하지 못했습니다.");
      return false;
    }
  }

  /** Puts the bundled sheet prompt into the text window (it is saved with the section's 설정 저장). */
  async function loadDefaultSheetPrompt() {
    try {
      const { sheet } = await api<{ sheet: string }>("GET", "/api/prompts/default");
      change("llm.sheetPrompt", sheet);
    } catch {
      notify("기본 프롬프트를 불러오지 못했습니다.");
    }
  }

  const folderNote = (path: string): ReactNode => {
    const info = folders[FOLDER_KEYS[path]];
    if (!info) return null;
    if (info.isFile) return <span className="folder-status warn">⚠ 폴더가 아니라 파일입니다: {info.path}</span>;
    if (info.exists) return <span className="folder-status ok">✓ {info.path}</span>;
    const creates = path !== "storage.projectsDir";
    return (
      <span className="folder-status warn">
        ⚠ 아직 없음: {info.path}
        {creates ? " (설정을 저장하면 만들어집니다)" : ""}
      </span>
    );
  };

  // A folder's hint and its current state share one line.
  const renderField = (path: string) => {
    const note = folderNote(path);
    return (
      <div key={path} style={FIELDS[path].wide ? { gridColumn: "1 / -1" } : undefined}>
        <SettingField field={{ ...FIELDS[path], wide: false, hint: note ? undefined : FIELDS[path].hint }} value={getIn(draft, path)} error={errors[path]} onChange={(value) => change(path, value)} />
        {note && (
          <span className="hint">
            {FIELDS[path].hint} {note}
          </span>
        )}
      </div>
    );
  };

  const section = (paths: string[]) => ({ dirty: dirtyOf(paths).length, onCancel: () => cancel(paths), onSave: () => void save(paths) });

  const provider = String(getIn(draft, "llm.provider"));
  const status = (id: string) => llm.find((item) => item.id === id);
  const ollama = status("ollama");

  async function saveAndCheck() {
    if (dirtyOf(LLM_PATHS).length > 0 && !(await save(LLM_PATHS))) return;
    const providers = await refreshLlm();
    const chosen = providers.find((item) => item.id === provider);
    const name = PROVIDER_TILES.find((tile) => tile.id === provider)?.name ?? provider;
    notify(chosen?.ready ? `${name}을(를) 사용할 수 있습니다.` : `${name}을(를) 아직 쓸 수 없습니다. ${provider === "ollama" ? "Ollama가 실행 중인지 확인하세요." : "명령이 설치되어 있는지 확인하세요."}`);
  }

  return (
    <div className="page settings">
      <div className="page-head">
        <div>
          <div className="kicker">내 작업 방식에 맞게</div>
          <h1>스튜디오 설정</h1>
          <p className="sub">영상 도구와 로컬 작업 환경을 설정하세요. 영상마다 바꾸는 값은 시작 화면에 있습니다.</p>
        </div>
      </div>

      <Section
        icon={Sparkles}
        title="대본 도우미"
        subtitle="줄거리, 시나리오, 대본을 쓸 LLM을 선택하세요."
        badge="필수 기능"
        note="CLI는 이 PC에 로그인된 명령을 그대로 씁니다. 키는 저장하지 않습니다."
        extra={
          <button className="btn" type="button" onClick={() => void saveAndCheck()}>
            저장 후 연결 확인
          </button>
        }
        {...section(LLM_PATHS)}
      >
        <div className="tiles" role="group" aria-label="LLM 선택">
          {PROVIDER_TILES.map((tile) => {
            const info = status(tile.id);
            const selected = provider === tile.id;
            return (
              <button key={tile.id} className="tile" type="button" aria-pressed={selected} onClick={() => change("llm.provider", tile.id)}>
                {selected && <Check className="check-mark" size={14} />}
                <span className="glyph">{tile.glyph}</span>
                <strong>{tile.name}</strong>
                <span>{tile.sub}</span>
                {info && <span className={info.ready ? "ready" : "notready"}>{info.ready ? "사용 가능" : tile.id === "ollama" ? "연결 안 됨" : "설치되지 않음"}</span>}
              </button>
            );
          })}
        </div>
        <div className="fields">
          {provider === "ollama" ? (
            <>
              {renderField("llm.ollama.endpoint")}
              <div style={{ gridColumn: "1 / -1" }}>
                <SettingField field={{ ...FIELDS["llm.ollama.model"], wide: false }} value={getIn(draft, "llm.ollama.model")} error={errors["llm.ollama.model"]} onChange={(value) => change("llm.ollama.model", value)} />
                {ollama?.models && ollama.models.length > 0 && (
                  <span className="hint">
                    설치된 모델:{" "}
                    {ollama.models.map((name) => (
                      <button key={name} className="link" type="button" style={{ marginRight: 8 }} onClick={() => change("llm.ollama.model", name)}>
                        {name}
                      </button>
                    ))}
                  </span>
                )}
              </div>
            </>
          ) : (
            renderField("llm.model")
          )}
          {renderField("llm.chain")}
          {renderField("llm.timeoutSec")}
          {renderField("llm.sheetPrompt")}
          <div style={{ gridColumn: "1 / -1" }}>
            <button className="btn" type="button" onClick={() => void loadDefaultSheetPrompt()}>
              기본 프롬프트 불러오기
            </button>
          </div>
        </div>
      </Section>

      <Section icon={Film} title="영상 기본값" subtitle="새 프로젝트가 따르는 영상 설정입니다. 크기는 영상 모델이 만드는 크기이고, 프로젝트마다 시작 화면에서 바꿀 수 있어요." {...section(VIDEO_PATHS)}>
        <div className="fields">
          <div style={{ gridColumn: "1 / -1" }}>
            <SizePicker
              megapixels={Number(getIn(draft, "defaults.sizeMegapixels"))}
              aspect={String(getIn(draft, "defaults.aspect"))}
              orientation={String(getIn(draft, "defaults.orientation"))}
              custom={{ generate: getIn(draft, "defaults.customSize.generate") }}
              errors={{ size: errors["defaults.sizeMegapixels"] ?? errors["defaults.aspect"], generate: errors["defaults.customSize.generate"] }}
              onMegapixels={(value) => change("defaults.sizeMegapixels", value)}
              onAspect={(id) => change("defaults.aspect", id)}
              onOrientation={(value) => change("defaults.orientation", value)}
              onCustom={(value) => change("defaults.customSize.generate", value)}
            />
          </div>
          {VIDEO_PATHS.filter((path) => !SIZE_PATHS.includes(path)).map(renderField)}
        </div>
      </Section>

      <Section icon={ImageIcon} title="이미지" subtitle="장면 이미지를 만드는 모델입니다. 이미지 크기는 영상 크기에 맞춰 자동으로 정해집니다." {...section(IMAGE_PATHS)}>
        <div className="fields">{IMAGE_PATHS.map(renderField)}</div>
      </Section>

      <Section icon={Mic} title="오디오" subtitle="노래와 음성의 기본값입니다." {...section(AUDIO_PATHS)}>
        <div className="fields">
          {AUDIO_PATHS.slice(0, 2).map(renderField)}
          {/* The three settings of the voice sit in one row. */}
          <div className="voice-row">{AUDIO_PATHS.slice(2).map(renderField)}</div>
        </div>
      </Section>

      <Section
        icon={SlidersHorizontal}
        title="고급: 워크플로 · 모델 · LoRA"
        subtitle="비워 두면 기본 워크플로와 기본 모델을 씁니다. 모델과 LoRA는 기본 워크플로에도 적용됩니다. 워크플로 파일(ComfyUI API 형식)을 고르면 그 워크플로로 만들고, 모델·LoRA·업스케일러가 있으면 워크플로 안의 값 대신 씁니다."
        note="업스케일 모델은 외부 워크플로에만 적용됩니다(기본 업스케일은 RTX 2패스). 필요한 노드나 모델이 없으면 어떤 것인지 알려 줍니다."
        {...section(ENGINE_PATHS)}
      >
        <EngineSettings get={(path) => getIn(draft, path)} set={change} errors={errors} />
      </Section>

      <section className="scard">
        <div className="scard-head">
          <div className="icon-tile">
            <Database size={20} />
          </div>
          <div className="titles">
            <h2>DataBase 자동 업데이트</h2>
            <p>사이트에서 새로 생긴 이미지와 동영상(프롬프트 포함)을 받아 DataBase에 넣습니다. 이 칸의 변경은 바로 저장됩니다.</p>
          </div>
        </div>
        <SyncPanel notify={notify} />
      </section>

      <Section icon={FolderCog} title="로컬 실행 환경" subtitle="엔진 연결과 작업 폴더 위치입니다. 비워 둔 칸은 연한 글씨의 기본값을 씁니다." note="상대 경로는 이 앱 폴더 기준입니다. 폴더를 바꿔도 기존 파일은 옮기지 않습니다." {...section(LOCAL_PATHS)}>
        {LOCAL_GROUPS.map((group) => (
          <div key={group.title}>
            <h3 className="sub-head">{group.title}</h3>
            <div className="fields">{group.paths.map(renderField)}</div>
          </div>
        ))}
      </Section>
    </div>
  );
}
