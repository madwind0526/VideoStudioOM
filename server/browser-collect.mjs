// Collects the lists of Higgsfield and CivitAI with the Chrome of this PC. The two sites answer only a real browser, so a page of the site is
// opened in an own Chrome profile of this app (data/browser-profile: the user logs in there once, with Google, and the login stays), the
// collector of scripts/browser-collectors runs inside that page, and what it brings back is put on the shelves (server/ingest.mjs).
// Nothing is done to look like something else: it is Chrome, asking the site's own pages and APIs at the pace of the collector.
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { ingest } from "./ingest.mjs";

const COLLECTOR_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "browser-collectors");
/** Per site: the collector file and what each run brings to which shelf. */
const SITES = {
  higgsfield: { file: "higgsfield.js", runs: [{ shelf: "hf-image", params: {} }] },
  civitai: { file: "civitai.js", runs: [{ shelf: "cv-image", params: { TYPE: "image" } }, { shelf: "cv-video", params: { TYPE: "video" } }] },
};

/** The text of a collector with its constants (`const NAME = value;`) set. */
export function collectorSource(text, params) {
  let source = text.trim().replace(/;\s*$/, "");
  for (const [name, value] of Object.entries(params)) {
    const pattern = new RegExp(`const ${name} = [^;]+;`);
    if (!pattern.test(source)) throw new Error(`수집 코드에 ${name} 값이 없습니다.`);
    // A function, so "$&" and the like inside a value stay as they are.
    source = source.replace(pattern, () => `const ${name} = ${JSON.stringify(value)};`);
  }
  return source;
}

const reasonOf = (error) => {
  const message = error instanceof Error ? error.message : String(error);
  if (/Executable doesn't exist|chrome.*not found|Failed to launch/i.test(message) && /chrome/i.test(message) && !/user data directory/i.test(message)) return "Chrome을 찾을 수 없습니다. 이 PC에 Chrome을 설치하세요.";
  if (/user data directory|ProcessSingleton|already in use|Target page, context or browser has been closed/i.test(message)) return "앱 전용 Chrome 창이 이미 열려 있습니다. 그 창을 닫고 다시 시도하세요.";
  return message.split("\n")[0];
};

/** Minimizes the window of the page (best effort: it is only a courtesy). */
async function minimize(context, page) {
  try {
    const session = await context.newCDPSession(page);
    const { windowId } = await session.send("Browser.getWindowForTarget");
    await session.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "minimized" } });
  } catch {
    /* the window stays as it is */
  }
}

let loginContext = null;
export const loginOpen = () => loginContext !== null;

/** Opens the own Chrome profile with a window on the site, so the user can log in (once). The window is closed by the user. */
export async function openLogin({ profileDir, url }) {
  if (loginContext) throw new Error("로그인 창이 이미 열려 있습니다.");
  await fsp.mkdir(profileDir, { recursive: true });
  try {
    loginContext = await chromium.launchPersistentContext(profileDir, { channel: "chrome", headless: false, viewport: null });
  } catch (error) {
    throw new Error(reasonOf(error));
  }
  const context = loginContext;
  context.on("close", () => {
    if (loginContext === context) loginContext = null;
  });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => undefined);
}

/**
 * One collection of a site: opens the page, runs the collector (once per shelf of the site), puts what it brought on the shelves.
 * `adult`: ask for every rating (the login of the profile decides what the site gives). Returns { checked, added, failed, note }.
 */
export async function collectSite(siteId, { profileDir, url, headless = false, adult = false, roots, seenDir, collectors = COLLECTOR_DIR }) {
  const site = SITES[siteId];
  if (!site) throw new Error(`브라우저로 수집하는 사이트가 아닙니다: ${siteId}`);
  if (loginContext) throw new Error("로그인 창이 열려 있습니다. 그 창을 닫고 다시 시도하세요.");
  const code = await fsp.readFile(path.join(collectors, site.file), "utf8");
  await fsp.mkdir(profileDir, { recursive: true });
  let context;
  try {
    context = await chromium.launchPersistentContext(profileDir, { channel: "chrome", headless, viewport: { width: 1280, height: 900 } });
  } catch (error) {
    throw new Error(reasonOf(error));
  }
  const total = { checked: 0, added: 0, failed: 0, notes: [] };
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    // The sites refuse a Chrome without a window ("headless"), so it runs with a window; the window is minimized so it does not get in the way.
    if (!headless) await minimize(context, page);
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForTimeout(3000);
    for (const run of site.runs) {
      const source = collectorSource(code, { ...run.params, ...(site.file === "civitai.js" ? { LEVEL: adult ? 31 : 1 } : {}) });
      // The collector is a function expression: it is called in the page and brings back a JSON string.
      let data = await page.evaluate(`(${source})()`);
      if (typeof data === "string") data = JSON.parse(data);
      const result = await ingest({ root: roots[run.shelf], seenFile: path.join(seenDir, `${run.shelf}.seen.json`), items: data.items ?? [] });
      total.checked += result.checked;
      total.added += result.added;
      total.failed += result.failed.length;
      total.notes.push(`${run.shelf} ${result.added}개 추가${result.skipped.noPrompt || result.skipped.minor ? ` (프롬프트 없음 ${result.skipped.noPrompt}, 제외 ${result.skipped.minor})` : ""}`);
      if (result.failed[0]) total.notes.push(result.failed[0]);
    }
  } catch (error) {
    throw new Error(reasonOf(error));
  } finally {
    await context.close().catch(() => undefined);
  }
  return { checked: total.checked, added: total.added, failed: total.failed, note: total.notes.join(" · ") };
}
