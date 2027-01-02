import { ChevronDown, ChevronRight, Clapperboard, Database, FileText, Film, FolderOpen, Heart, IdCard, Image as ImageIcon, Library, Moon, PersonStanding, Shirt, UserRound, Plus, Settings as SettingsIcon, Sparkles, Sun, Trash2, Wrench, type LucideIcon } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, mediaUrl, type ProjectSettingsView, type ProjectSummary } from "./api";
import { BRAND } from "./brand";
import Logo from "./components/Logo";
import ErrorBoundary from "./components/ErrorBoundary";
import ProjectModal from "./components/ProjectModal";
import VideoPlayer from "./components/VideoPlayer";
import ResourceBar from "./components/ResourceBar";
import TrashDialog from "./components/TrashDialog";
import { notifyTrash, useTrashCount } from "./trash";
import { setIn } from "./fields";
import ImagesPage from "./pages/ImagesPage";
import ClipShelf from "./components/ClipShelf";
import LibraryImages from "./pages/LibraryImages";
import DatabasePage, { DB_GROUP_LABELS, DB_SOURCES, type DbGroup, type DbSource } from "./pages/DatabasePage";
import { LibraryPage, LikesPage } from "./pages/LibraryPage";
import PromptLibrary from "./pages/PromptLibrary";
import ReferenceLibrary, { REF_LABELS } from "./pages/ReferenceLibrary";
import type { RefKind } from "./components/ReferenceGrid";
import ProjectsScreen, { SECTIONS } from "./pages/ProjectWorkspace";
import SettingsPage from "./pages/SettingsPage";
import { sendHandoff, type Handoff } from "./handoff";
import ClipsPage, { type ClipKind } from "./pages/ClipsPage";
import ToolsPage, { type ToolKind } from "./pages/ToolsPage";
import UpscaleHost from "./components/UpscaleHost";
import StartPage from "./pages/StartPage";
import PromptManager, { PROMPT_GROUPS } from "./pages/PromptManager";
import type { SectionId } from "./sections/types";
import { useEvents } from "./useEvents";

// #/create  #/projects  #/projects/<id>/<section>  #/images  #/clips/<t2v|fl2v|animate|swap>  #/library/<images|videos|clips|prompts>[/<prompt group>]  #/likes  #/settings
type Route = { page: "create" } | { page: "projects" } | { page: "project"; id: string; section: SectionId } | { page: "images"; tab: ImageTab } | { page: "clips"; kind: ClipKind } | { page: "tools"; tool: ToolKind } | { page: "library"; tab: LibraryTab; group: string } | { page: "database"; src: DbSource } | { page: "likes" } | { page: "settings" };

const SECTION_IDS = SECTIONS.map((section) => section.id);

/** The shelves of the library menu: pictures, finished videos (both also hold their saved prompts), clips, and the prompt management screens. */
type LibraryTab = "images" | "videos" | "clips" | "prompts" | RefKind;
const LIBRARY_TABS: { tab: LibraryTab; label: string; icon: LucideIcon }[] = [
  { tab: "images", label: "이미지", icon: ImageIcon },
  { tab: "videos", label: "동영상", icon: Film },
  { tab: "clips", label: "영상 clip", icon: Clapperboard },
  { tab: "pose", label: "Pose", icon: PersonStanding },
  { tab: "costume", label: "의상", icon: Shirt },
  { tab: "portrait", label: "초상", icon: UserRound },
  { tab: "character", label: "캐릭터 카드", icon: IdCard },
  { tab: "prompts", label: "프롬프트 관리", icon: FileText },
];
/** The image menu: four ways to make a picture. */
type ImageTab = "make" | "vary" | "ref" | "sheet" | "board" | "face";
const IMAGE_TABS: { tab: ImageTab; label: string }[] = [
  { tab: "make", label: "이미지 생성 (T2I)" },
  { tab: "vary", label: "이미지 편집 (I2I)" },
  { tab: "face", label: "표정·머리 바꾸기" },
  { tab: "ref", label: "참조후 재생성 (R2I)" },
  { tab: "board", label: "조합판 (X·Y 비교)" },
  { tab: "sheet", label: "캐릭터 시트" },
];
/** The short-clip menu: three ways to make a clip without a scenario. */
const CLIP_KINDS: { kind: ClipKind; label: string }[] = [
  { kind: "t2v", label: "글로 만들기 (T2V)" },
  { kind: "fl2v", label: "첫·끝 프레임 (FL2V)" },
  { kind: "animate", label: "동작 따라하기" },
  { kind: "swap", label: "얼굴 바꾸기" },
];
/** The TOOLS menu: file type changes and side by side comparisons. */
const TOOL_KINDS: { tool: ToolKind; label: string }[] = [
  { tool: "image-tools", label: "이미지 툴" },
  { tool: "video-tools", label: "동영상 툴" },
  { tool: "image-compare", label: "이미지 비교" },
  { tool: "video-compare", label: "동영상 비교" },
];

function parseRoute(): Route {
  let parts: string[];
  try {
    parts = window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return { page: "create" };
  }
  const [head, id, section] = parts;
  if (head === "projects") return id ? { page: "project", id, section: SECTION_IDS.includes(section as SectionId) ? (section as SectionId) : ["images", "audio", "videos"].includes(section) ? "files" : "title" } : { page: "projects" };
  if (head === "library") return { page: "library", tab: LIBRARY_TABS.some((item) => item.tab === id) ? (id as LibraryTab) : "videos", group: PROMPT_GROUPS.some((item) => item.id === section) ? section : PROMPT_GROUPS[0].id };
  if (head === "database") return { page: "database", src: DB_SOURCES.some((item) => item.id === id) ? (id as DbSource) : DB_SOURCES[0].id };
  if (head === "tools") return { page: "tools", tool: TOOL_KINDS.some((item) => item.tool === id) ? (id as ToolKind) : id === "video-convert" ? "video-tools" : "image-tools" };
  if (head === "clips") return { page: "clips", kind: CLIP_KINDS.some((item) => item.kind === id) ? (id as ClipKind) : "fl2v" };
  if (head === "images") return { page: "images", tab: IMAGE_TABS.some((item) => item.tab === id) ? (id as ImageTab) : "make" };
  if (head === "likes" || head === "settings") return { page: head };
  return { page: "create" };
}

function hashOf(route: Route): string {
  if (route.page === "project") return `#/projects/${encodeURIComponent(route.id)}/${route.section}`;
  if (route.page === "clips") return `#/clips/${route.kind}`;
  if (route.page === "images") return `#/images/${route.tab}`;
  if (route.page === "tools") return `#/tools/${route.tool}`;
  if (route.page === "database") return `#/database/${route.src}`;
  if (route.page === "library") return `#/library/${route.tab}${route.tab === "prompts" ? `/${route.group}` : ""}`;
  return `#/${route.page}`;
}

type NavKey = "create" | "projects" | "images" | "clips" | "library" | "dbImage" | "dbVideo" | "tools" | "likes";
/** The two DataBase menus and the group of shelves each one opens. */
const DB_NAV: Partial<Record<NavKey, DbGroup>> = { dbImage: "image", dbVideo: "video" };
const NAV: { key: NavKey; label: string; icon: LucideIcon }[] = [
  { key: "create", label: "만들기", icon: Sparkles },
  { key: "projects", label: "프로젝트", icon: FolderOpen },
  { key: "likes", label: "좋아요", icon: Heart },
  { key: "images", label: "이미지", icon: ImageIcon },
  { key: "clips", label: "영상 clip", icon: Clapperboard },
  { key: "library", label: "라이브러리", icon: Library },
  { key: "dbImage", label: DB_GROUP_LABELS.image, icon: Database },
  { key: "dbVideo", label: DB_GROUP_LABELS.video, icon: Database },
  { key: "tools", label: "TOOLS", icon: Wrench },
];

const PAGE_LABELS: Record<Route["page"], string> = { create: "만들기", projects: "프로젝트", project: "프로젝트", images: "이미지", clips: "영상 clip", tools: "TOOLS", library: "라이브러리", database: "DataBase", likes: "좋아요", settings: "설정" };
const RECENT_LIMIT = 6;

// localStorage can throw (private window, blocked site data); the app must work without it.
function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembering is fine.
  }
}

function rememberedList(key: string): string[] {
  try {
    const list = JSON.parse(remembered(key) ?? "[]");
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseRoute);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(() => remembered("currentProject"));
  const [recentIds, setRecentIds] = useState<string[]>(() => rememberedList("recentProjects"));
  const [detailId, setDetailId] = useState<string | null>(null);
  const [upscaling, setUpscaling] = useState<{ id: string; path: string } | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [projectView, setProjectView] = useState<ProjectSettingsView | null>(null);
  // The project the settings in `projectView` were loaded for.
  const viewOf = useRef<string | null>(null);
  const [message, setMessage] = useState("준비됨");
  // Pressing the refresh icon beside a make screen's title remounts that screen (the counter is part of its key).
  const [resets, setResets] = useState(0);
  const resetPage = () => setResets((count) => count + 1);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [dbOpen, setDbOpen] = useState<Partial<Record<NavKey, boolean>>>({});
  const [clipsOpen, setClipsOpen] = useState(false);
  const [imagesOpen, setImagesOpen] = useState(false);
  const [promptsOpen, setPromptsOpen] = useState(false);
  // The library pictures and videos each have a second view with the prompts saved for them.
  const [savedView, setSavedView] = useState<Record<"images" | "videos", "main" | "prompts">>({ images: "main", videos: "main" });
  const [toolsOpen, setToolsOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [trashOpen, setTrashOpen] = useState(false);
  const trashCount = useTrashCount();
  const [jobTick, setJobTick] = useState(0);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = remembered("theme");
    if (saved === "light" || saved === "dark") return saved;
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    remember("theme", theme);
  }, [theme]);

  useEffect(() => {
    const onHash = () => {
      setRoute(parseRoute());
      setDetailId(null); // a details window belongs to the page it was opened on
      setPlayerId(null);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const reload = useCallback(() => setRefreshKey((key) => key + 1), []);

  const connected = useEvents(
    useCallback(
      (change) => {
        setMessage(`${change.project}/${change.path} 변경됨`);
        reload();
      },
      [reload],
    ),
    useCallback(() => setJobTick((tick) => tick + 1), []),
  );

  useEffect(() => {
    api<{ projects: ProjectSummary[] }>("GET", "/api/projects")
      .then((data) => {
        setProjects(data.projects);
        setProjectsLoaded(true);
        // Forget a remembered project that no longer exists.
        setCurrentId((id) => (id && data.projects.some((p) => p.id === id) ? id : null));
      })
      .catch(() => setMessage("프로젝트 목록을 불러오지 못했습니다."));
  }, [refreshKey]);

  useEffect(() => {
    if (!currentId) {
      setProjectView(null);
      return;
    }
    // Another project was opened: the settings of the one before must not show while these load (they would name the wrong video way).
    if (viewOf.current !== currentId) setProjectView(null);
    viewOf.current = currentId;
    let alive = true;
    api<ProjectSettingsView>("GET", `/api/projects/${encodeURIComponent(currentId)}/settings`)
      .then((view) => alive && setProjectView(view))
      .catch(() => alive && setProjectView(null));
    return () => {
      alive = false;
    };
  }, [currentId, refreshKey]);

  const go = (next: Route) => {
    window.location.hash = hashOf(next);
  };

  /** Makes a project the selected one and moves it to the front of the recent list. */
  const select = useCallback((id: string) => {
    setCurrentId(id);
    remember("currentProject", id);
    setRecentIds((list) => {
      const next = [id, ...list.filter((item) => item !== id)].slice(0, RECENT_LIMIT);
      remember("recentProjects", JSON.stringify(next));
      return next;
    });
  }, []);

  // Opening a project (from any link, including a pasted address) selects it.
  const openedId = route.page === "project" ? route.id : null;
  useEffect(() => {
    if (openedId) select(openedId);
  }, [openedId, select]);

  const playerProject = projects.find((project) => project.id === playerId);

  // The enlarge icon of a library card: the video of that project.
  const upscaleOf = (id: string) => {
    const video = projects.find((project) => project.id === id)?.video;
    if (video) setUpscaling({ id, path: video });
  };
  const openProject = (id: string, section: SectionId = "title") => go({ page: "project", id, section });

  async function deleteProject(id: string) {
    try {
      await api("DELETE", `/api/projects/${encodeURIComponent(id)}`);
      setMessage("프로젝트를 휴지통으로 보냈습니다.");
      notifyTrash();
      // The project that was open is gone: back to the list.
      if (route.page === "project" && route.id === id) go({ page: "projects" });
      reload();
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : "프로젝트를 지우지 못했습니다.");
    }
  }

  async function toggleFavorite(id: string, favorite: boolean) {
    try {
      await api("PUT", `/api/projects/${encodeURIComponent(id)}/meta`, { favorite });
      reload();
    } catch {
      setMessage("즐겨찾기를 바꾸지 못했습니다.");
    }
  }

  /** Saves a change to the selected project's own settings. Returns an error text, or null on success. */
  async function updateProject(body: { set?: Record<string, unknown>; unset?: string[] }): Promise<string | null> {
    if (!currentId) return "프로젝트를 먼저 선택하세요.";
    try {
      setProjectView(await api<ProjectSettingsView>("PUT", `/api/projects/${encodeURIComponent(currentId)}/settings`, body));
      return null;
    } catch (e) {
      if (e instanceof ApiError) return [e.message, ...(e.errors ?? []).map((item) => item.message)].join(" ");
      return "저장하지 못했습니다.";
    }
  }

  const setProjectField = (path: string, value: unknown) => updateProject({ set: setIn({}, path, value) });
  const resetProjectField = (path: string) => updateProject({ unset: [path] });
  const onFavorite = (id: string, favorite: boolean) => void toggleFavorite(id, favorite);

  const current = projects.find((project) => project.id === currentId) ?? null;
  // Sidebar list: recently opened projects, or the most recently changed ones until something was opened.
  const recentProjects = (() => {
    const byId = new Map(projects.map((project) => [project.id, project]));
    const opened = recentIds.map((id) => byId.get(id)).filter((project): project is ProjectSummary => Boolean(project));
    return (opened.length > 0 ? opened : [...projects].sort((a, b) => b.updatedAt - a.updatedAt)).slice(0, 5);
  })();
  /** Sends a library prompt (and picture) to the image menu, or a video prompt to the open project. */
  const sendFromLibrary = (handoff: Handoff) => {
    if (handoff.kind === "image") go({ page: "images", tab: handoff.tab });
    else if (handoff.kind === "clip") go({ page: "clips", kind: "t2v" });
    else if (currentId) openProject(currentId, "files");
    else return setMessage("먼저 프로젝트를 열어 주세요.");
    sendHandoff(handoff);
  };
  const activeNav: NavKey | null =
    route.page === "project" ? "projects" : route.page === "settings" ? null : route.page === "database" ? (DB_SOURCES.find((item) => item.id === route.src)?.group === "video" ? "dbVideo" : "dbImage") : route.page;
  const openedProject = route.page === "project" ? projects.find((project) => project.id === route.id) : undefined;

  return (
    <div className="app">
      <aside className="side">
        <div className="brand" role="button" tabIndex={0} title={`${BRAND.name} by ${BRAND.author} · 만들기 화면으로`} onClick={() => go({ page: "create" })} onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && go({ page: "create" })}>
          <Logo size={34} />
          <div className="brand-text">
            <strong>
              VideoStudio<b>OM</b>
            </strong>
            <span>by {BRAND.author}</span>
          </div>
        </div>
        <nav className="nav" aria-label="메뉴">
          {NAV.map(({ key, label, icon: Icon }) => (
            <Fragment key={key}>
              {key === "images" && <div className="nav-divider" role="separator" />}
              <button
                className="nav-item"
                type="button"
                aria-current={key === activeNav && !(key === "library" && libraryOpen) && !(key === "images" && imagesOpen) && !(key === "clips" && clipsOpen) && !(key === "tools" && toolsOpen) && !(DB_NAV[key] && dbOpen[key]) ? "page" : undefined}
                aria-expanded={DB_NAV[key] ? Boolean(dbOpen[key]) : key === "library" ? libraryOpen : key === "images" ? imagesOpen : key === "clips" ? clipsOpen : key === "tools" ? toolsOpen : undefined}
                onClick={() => (DB_NAV[key] ? setDbOpen((current) => ({ ...current, [key]: !current[key] })) : key === "library" ? setLibraryOpen(!libraryOpen) : key === "images" ? setImagesOpen(!imagesOpen) : key === "clips" ? setClipsOpen(!clipsOpen) : key === "tools" ? setToolsOpen(!toolsOpen) : go({ page: key as "create" | "projects" | "likes" }))}
              >
                <Icon size={18} />
                <span className="nav-text">{label}</span>
                {key === "create" && <Plus size={15} className="nav-plus" />}
                {(key === "library" || Boolean(DB_NAV[key]) || key === "images" || key === "clips" || key === "tools") && ((DB_NAV[key] ? Boolean(dbOpen[key]) : key === "library" ? libraryOpen : key === "images" ? imagesOpen : key === "clips" ? clipsOpen : toolsOpen) ? <ChevronDown size={15} className="nav-plus" /> : <ChevronRight size={15} className="nav-plus" />)}
              </button>
              {DB_NAV[key] && dbOpen[key] && (
                <div className="nav-sub">
                  {DB_SOURCES.filter((item) => item.group === DB_NAV[key]).map((item) => (
                    <button key={item.id} className="nav-sub-item" type="button" aria-current={route.page === "database" && route.src === item.id ? "page" : undefined} onClick={() => go({ page: "database", src: item.id })}>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {key === "tools" && toolsOpen && (
                <div className="nav-sub">
                  {TOOL_KINDS.map((item) => (
                    <button key={item.tool} className="nav-sub-item" type="button" aria-current={route.page === "tools" && route.tool === item.tool ? "page" : undefined} onClick={() => go({ page: "tools", tool: item.tool })}>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {key === "images" && imagesOpen && (
                <div className="nav-sub">
                  {IMAGE_TABS.map((item) => (
                    <button key={item.tab} className="nav-sub-item" type="button" aria-current={route.page === "images" && route.tab === item.tab ? "page" : undefined} onClick={() => go({ page: "images", tab: item.tab })}>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {key === "clips" && clipsOpen && (
                <div className="nav-sub">
                  {CLIP_KINDS.map((item) => (
                    <button key={item.kind} className="nav-sub-item" type="button" aria-current={route.page === "clips" && route.kind === item.kind ? "page" : undefined} onClick={() => go({ page: "clips", kind: item.kind })}>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {key === "library" && libraryOpen && (
                <div className="nav-sub">
                  {LIBRARY_TABS.map(({ tab, label: tabLabel, icon: TabIcon }) => (
                    <Fragment key={tab}>
                      <button className="nav-sub-item" type="button" aria-current={route.page === "library" && route.tab === tab && tab !== "prompts" ? "page" : undefined} onClick={() => {
                        if (tab === "prompts") setPromptsOpen(route.page === "library" && route.tab === "prompts" ? !promptsOpen : true);
                        go({ page: "library", tab, group: route.page === "library" ? route.group : PROMPT_GROUPS[0].id });
                      }}>
                        <TabIcon size={15} />
                        <span>{tabLabel}</span>
                        {tab === "prompts" && (promptsOpen ? <ChevronDown size={14} className="nav-plus" /> : <ChevronRight size={14} className="nav-plus" />)}
                      </button>
                      {tab === "prompts" && promptsOpen &&
                        PROMPT_GROUPS.map((group) => (
                          <button key={group.id} className="nav-sub-item deep" type="button" aria-current={route.page === "library" && route.tab === "prompts" && route.group === group.id ? "page" : undefined} onClick={() => go({ page: "library", tab: "prompts", group: group.id })}>
                            <span>{group.label}</span>
                          </button>
                        ))}
                    </Fragment>
                  ))}
                </div>
              )}
            </Fragment>
          ))}
          <div className="nav-divider" role="separator" />
          <div className="nav-label">최근 프로젝트</div>
          {recentProjects.length === 0 ? (
            <p className="nav-empty">아직 프로젝트가 없어요</p>
          ) : (
            recentProjects.map((project) => (
              <button key={project.id} className="recent-row" type="button" title={project.title} aria-current={openedId === project.id ? "true" : undefined} onClick={() => openProject(project.id)}>
                <span className="mini">{project.poster ? <img src={mediaUrl(project.id, project.poster)} alt="" loading="lazy" /> : <Film size={13} />}</span>
                <span className="rname">{project.title}</span>
              </button>
            ))
          )}
        </nav>
        <button className="nav-item settings" type="button" aria-current={route.page === "settings" ? "page" : undefined} onClick={() => go({ page: "settings" })}>
          <SettingsIcon size={18} />
          <span className="nav-text">설정</span>
        </button>
      </aside>

      <header className="top">
        <div className="crumbs">
          <span>작업 공간</span>
          <ChevronRight size={14} />
          <strong>{PAGE_LABELS[route.page]}</strong>
          {route.page === "project" && openedProject && (
            <>
              <ChevronRight size={14} />
              <strong className="crumb-title">{openedProject.title}</strong>
            </>
          )}
        </div>
        <div className="work" />
        <ResourceBar connected={connected} />
        <button className="icon-btn" type="button" title="라이트/다크 전환" aria-label="라이트/다크 전환" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </header>

      <main className="main">
        {/* A crash inside one page keeps the menu and the status bar; moving to another page tries again. */}
        <ErrorBoundary resetKey={hashOf(route)}>
        {route.page === "create" && (
          <StartPage
            projects={projects}
            currentId={currentId}
            view={projectView}
            onWork={(id) => openProject(id)}
            onOpenDetail={setDetailId}
            onSelect={select}
            onDelete={deleteProject}
            onFavorite={onFavorite}
            onCreated={(project) => {
              select(project.id);
              reload();
            }}
            onSet={setProjectField}
            onReset={resetProjectField}
            notify={setMessage}
          />
        )}
        {(route.page === "projects" || route.page === "project") && (
          <ProjectsScreen
            projects={projects}
            projectsLoaded={projectsLoaded}
            selectedId={route.page === "project" ? route.id : null}
            section={route.page === "project" ? route.section : "title"}
            view={route.page === "project" && route.id === currentId ? projectView : null}
            jobTick={jobTick}
            refreshKey={refreshKey}
            onSelect={(id) => openProject(id, route.page === "project" ? route.section : "title")}
            onSection={(section) => route.page === "project" && openProject(route.id, section)}
            onNew={() => go({ page: "create" })}
            onFavorite={onFavorite}
            onDelete={deleteProject}
            onChanged={reload}
            notify={setMessage}
            onUpdateSettings={updateProject}
          />
        )}
        {route.page === "tools" && <ToolsPage key={`${route.tool}-${resets}`} tool={route.tool} jobTick={jobTick} notify={setMessage} onReset={resetPage} />}
        {route.page === "clips" && <ClipsPage key={`${route.kind}-${resets}`} kind={route.kind} jobTick={jobTick} notify={setMessage} onReset={resetPage} />}
        {route.page === "images" && <ImagesPage key={`${route.tab}-${resets}`} tab={route.tab} jobTick={jobTick} notify={setMessage} onReset={resetPage} />}
        {route.page === "library" && (route.tab === "images" || route.tab === "videos") && (
          <div className="page" style={{ paddingBottom: 0 }}>
            <div className="tabs" role="tablist" style={{ marginBottom: 0 }}>
              <button className="tab" role="tab" aria-selected={savedView[route.tab] === "main"} onClick={() => setSavedView({ ...savedView, [route.tab]: "main" })}>
                {route.tab === "images" ? "그림" : "동영상"}
              </button>
              <button className="tab" role="tab" aria-selected={savedView[route.tab] === "prompts"} onClick={() => setSavedView({ ...savedView, [route.tab]: "prompts" })}>
                저장한 프롬프트
              </button>
            </div>
          </div>
        )}
        {route.page === "library" && route.tab === "images" && savedView.images === "main" && <LibraryImages jobTick={jobTick} notify={setMessage} onSend={sendFromLibrary} />}
        {route.page === "library" && route.tab === "images" && savedView.images === "prompts" && <PromptLibrary key="image-local" group="image-local" notify={setMessage} onSend={sendFromLibrary} />}
        {route.page === "library" && route.tab === "videos" && savedView.videos === "prompts" && <PromptLibrary key="video-local" group="video-local" notify={setMessage} onSend={sendFromLibrary} />}
        {route.page === "library" && route.tab === "prompts" && <PromptManager key={route.group} group={route.group} notify={setMessage} />}
        {route.page === "library" && route.tab in REF_LABELS && <ReferenceLibrary key={route.tab} kind={route.tab as RefKind} notify={setMessage} onSend={sendFromLibrary} />}
        {route.page === "library" && route.tab === "videos" && savedView.videos === "main" && <LibraryPage projects={projects} currentId={currentId} onOpen={(id) => openProject(id, "files")} onOpenDetail={setDetailId} onFavorite={onFavorite} onDelete={deleteProject} onPlay={setPlayerId} onNew={() => go({ page: "create" })} onUpscale={upscaleOf} />}
        {route.page === "library" && route.tab === "clips" && (
          <div className="page">
            <ClipShelf jobTick={jobTick} notify={setMessage} />
          </div>
        )}
        {route.page === "database" && <DatabasePage key={route.src} src={route.src} notify={setMessage} onSend={sendFromLibrary} jobTick={jobTick} />}
        {route.page === "likes" && <LikesPage projects={projects} currentId={currentId} onOpen={(id) => openProject(id, "files")} onOpenDetail={setDetailId} onFavorite={onFavorite} onDelete={deleteProject} onPlay={setPlayerId} onUpscale={upscaleOf} />}
        {route.page === "settings" && <SettingsPage notify={setMessage} onSaved={reload} />}
        </ErrorBoundary>
        {upscaling && <UpscaleHost projectId={upscaling.id} path={upscaling.path} kind="video" jobTick={jobTick} notify={setMessage} onClose={() => setUpscaling(null)} />}
      </main>

      <footer className="status">
        <span className="msg">{connected ? message : "서버에 연결할 수 없습니다. 연결을 다시 시도합니다."}</span>
        <span>{projects.length}개 프로젝트</span>
        <button className="trash-btn" type="button" title={trashCount > 0 ? `휴지통 (${trashCount}개)` : "휴지통 (비어 있음)"} aria-label={`휴지통 ${trashCount}개`} onClick={() => setTrashOpen(true)}>
          <Trash2 size={15} />
          {trashCount > 0 && <span className="trash-badge">{trashCount > 99 ? "99+" : trashCount}</span>}
        </button>
      </footer>
      {trashOpen && <TrashDialog notify={setMessage} onClose={() => setTrashOpen(false)} />}

      {playerProject?.video && <VideoPlayer src={mediaUrl(playerProject.id, playerProject.video)} poster={playerProject.poster ? mediaUrl(playerProject.id, playerProject.poster) : undefined} title={playerProject.title} onClose={() => setPlayerId(null)} />}

      {detailId && (
        <ProjectModal
          id={detailId}
          onClose={() => setDetailId(null)}
          onWork={(id) => {
            setDetailId(null);
            openProject(id, "files");
          }}
        />
      )}
    </div>
  );
}
