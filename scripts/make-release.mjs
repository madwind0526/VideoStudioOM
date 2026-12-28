// Builds a zip a person can unpack and run with VideoStudioOM.bat (no Node install needed): the built UI, the server, the runtime
// dependencies and a copy of node.exe. Nothing personal goes in: no data/, no projects/, no input/output folders.
// Usage: node scripts/make-release.mjs   ->   release/VideoStudioOM-<version>-win-x64.zip
import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const name = `VideoStudioOM-${pkg.version}-win-x64`;
const out = path.join(root, "release");
const stage = path.join(out, name);
const zip = path.join(out, `${name}.zip`);

const run = (command, args, cwd = root) => {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status})`);
};

await rm(stage, { recursive: true, force: true });
await rm(zip, { force: true });
await mkdir(stage, { recursive: true });

console.log("1/5 build the UI");
run("npm", ["run", "build"]);

console.log("2/5 copy the app");
for (const item of ["dist", "server", "shared", "public", "package.json", "package-lock.json", "samples"]) await cp(path.join(root, item), path.join(stage, item), { recursive: true });
// The server reads two script folders at run time: the prompt collectors and the prompt rules it imports (extract-prompts).
for (const folder of ["browser-collectors", "extract-prompts"]) await cp(path.join(root, "scripts", folder), path.join(stage, "scripts", folder), { recursive: true });

console.log("3/5 runtime dependencies only");
run("npm", ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], stage);

console.log("4/5 node.exe and the start files");
await mkdir(path.join(stage, "node"), { recursive: true });
await cp(process.execPath, path.join(stage, "node", "node.exe"));
await writeFile(
  path.join(stage, "VideoStudioOM.bat"),
  [
    "@echo off",
    "cd /d \"%~dp0\"",
    "title VideoStudioOM",
    "rem Frees the port first when an older copy is still running.",
    "for /f \"tokens=5\" %%P in ('netstat -ano ^| findstr \":4314 \" ^| findstr \"LISTENING\"') do taskkill /F /PID %%P >nul 2>&1",
    "start \"\" cmd /c \"timeout /t 3 >nul & start http://127.0.0.1:4314\"",
    "\"%~dp0node\\node.exe\" server\\index.mjs",
    "pause",
    "",
  ].join("\r\n"),
);
await writeFile(
  path.join(stage, "stop.bat"),
  ["@echo off", "for /f \"tokens=5\" %%P in ('netstat -ano ^| findstr \":4314 \" ^| findstr \"LISTENING\"') do taskkill /F /PID %%P", "echo Stopped.", "pause", ""].join("\r\n"),
);
await writeFile(
  path.join(stage, "README.txt"),
  [
    "VideoStudioOM " + pkg.version,
    "",
    "실행: VideoStudioOM.bat 을 더블클릭하면 서버가 켜지고 브라우저가 열립니다 (http://127.0.0.1:4314).",
    "끄기: 서버 창을 닫거나 stop.bat 을 실행합니다.",
    "",
    "먼저 설정 화면에서 아래 경로와 주소를 자기 컴퓨터에 맞게 바꾸세요.",
    "  - ComfyUI 주소와 폴더 (이미지·영상을 만들 때 필요)",
    "  - SongYUE2 주소와 폴더 (음악·효과음·음성·대사 받아쓰기에만 필요)",
    "  - ffmpeg 경로 (영상 이어 붙이기·내보내기)",
    "  - 글 만들기에 쓸 LLM (claude / codex / opencode CLI 또는 ollama)",
    "",
    "이 폴더에는 프로젝트와 개인 설정이 없습니다. 처음 실행하면 data 와 projects 폴더가 만들어집니다.",
    "ComfyUI와 SongYUE2는 이 묶음에 들어 있지 않습니다. 따로 설치해서 켜 두어야 합니다.",
    "samples\\prompts 에는 프롬프트 메뉴에서 쓸 수 있는 예시 문구가 들어 있습니다.",
    "",
  ].join("\r\n"),
);

await writeFile(
  path.join(stage, "ComfyUI-필요사항.txt"),
  [
    "이미지·영상 만들기는 ComfyUI에 아래 노드와 모델이 있어야 합니다. 앱은 필요한 것이 없으면 작업을 시작할 때 무엇이 없는지 알려 줍니다.",
    "(그래프는 앱 안(server/engine/graphs.mjs)에 들어 있어서 따로 workflow 파일을 가져올 필요는 없습니다. 노드와 모델만 ComfyUI 쪽에 있으면 됩니다.)",
    "",
    "ComfyUI 본체: 0.45 이상 (MiniMax H3 기본 노드가 들어 있는 버전)",
    "",
    "필요한 커스텀 노드 묶음:",
    "  - Deno / Krea2 / MiniMax H3 모션 이어받기 / QwenVL / VHS 노드 묶음 (Rev0 포터블 ComfyUI에 들어 있는 것)",
    "      DenoMiniMaxH3TiledSampler, DenoRTXVFXVideoFinisher, DenoResolutionSetup, DenoTextEncoderUnload,",
    "      Krea2ControlApply, Krea2ControlImageEncode, Krea2ControlLoRALoader, Krea2EditGroundedEncode, Krea2EditModelPatch,",
    "      Krea2OstrisEditModelPatch, TextEncodeKrea2OstrisEdit, MiniMaxH3MotionContext(+LoadLatent/SaveLatent/Trim),",
    "      AILab_QwenVL, SRFPTypImageUpscaler, VHS_LoadVideo, VHS_VideoCombine, VHS_VideoInfo",
    "  - h3-optimizations (H3MemoryOptimization, H3SparseAttentionAdvanced)",
    "  - H3-Character-Sheet-Designer (캐릭터 시트 만들기)",
    "  - Comfyui_Minimax_h3_latent_Upscaler",
    "  - comfyui_controlnet_aux (DWPreprocessor, DepthAnythingV2Preprocessor)",
    "  - seedvr2_videoupscaler (영상 확대)",
    "",
    "모델 파일(H3, Krea 2 Turbo, Qwen, LoRA 등)은 해당 모델 배포처에서 받아 ComfyUI의 models 폴더에 넣습니다.",
    "",
  ].join("\r\n"),
);

console.log("5/5 zip");
// Windows' own bsdtar (it writes zip); a GNU tar found first on the PATH (Git Bash) cannot, and reads "e:" as a host name.
const tar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
run(`"${tar}"`, ["-a", "-c", "-f", `${name}.zip`, name], out);
console.log(`\nDone: ${zip}`);
