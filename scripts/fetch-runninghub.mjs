// Download RunningHub (Runow) template covers + prompts into G:\input\{Image,Movie}\Runninghub\<YYYY-MM-DD>\.
// Usage: node scripts/fetch-runninghub.mjs [image|video|all] [--limit N]
import fs from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://www.runninghub.ai/qc-service/task/quick-creation/inspiration';
const KINDS = { image: { category: 'IMAGE', root: 'G:\\input\\Image\\Runninghub' }, video: { category: 'VIDEO', root: 'G:\\input\\Movie\\Runninghub' } };

const post = async (endpoint, body) => {
  const res = await fetch(`${BASE}/${endpoint}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`${endpoint}: ${j.msg}`);
  return j.data;
};

const download = async (url, dest) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  await fs.writeFile(dest, Buffer.from(await res.arrayBuffer()));
};

async function run(kind, limit) {
  const { category, root } = KINDS[kind];
  const list = [];
  for (let page = 1; ; page++) {
    const d = await post('templates', { page, size: 50, categoryId: category });
    list.push(...d.records);
    if (!d.hasNext) break;
  }
  const batch = limit ? list.slice(0, limit) : list;
  console.log(`${kind}: ${batch.length}/${list.length} templates`);

  const byDir = new Map(); // dir -> prompt entries
  for (const t of batch) {
    try {
      const d = await post('template/detail', { templateId: t.templateId });
      const s = d.snapshot;
      const p = s.presetParams ?? {};
      // The generation date is the template snapshot date (site-local, +08:00).
      // Some snapshots carry epoch milliseconds instead of an ISO string.
      const at = /^\d+$/.test(String(s.snapshotAt)) ? new Date(Number(s.snapshotAt)).toISOString() : String(s.snapshotAt ?? '');
      const date = at.slice(0, 10) || 'unknown';
      const dir = path.join(root, date);
      await fs.mkdir(dir, { recursive: true });

      const coverUrl = d.coverUrl; // detail cover has no resize params, so it is full size
      const ext = path.extname(new URL(coverUrl).pathname) || '.jpg';
      const file = `${t.templateId}${ext}`;
      await download(coverUrl, path.join(dir, file));

      const entry = {
        file,
        templateId: t.templateId,
        name: d.nameAi, nameCn: d.nameCn,
        createdAt: at,
        model: s.bindingAiName, modelCn: s.bindingCnName,
        prompt: p.promptAi ?? p.prompt ?? '', promptCn: p.prompt ?? '',
        aspectRatio: p.aspectRatio ?? p.ratio, resolution: p.resolution,
        duration: p.duration,
        refImages: p.imageUrls ?? [],
        videoUrl: d.videoUrl ?? s.videoUrl ?? null,
        params: p,
      };
      if (!byDir.has(dir)) byDir.set(dir, []);
      byDir.get(dir).push(entry);
      console.log(`  ok ${date} ${file} ${d.nameAi}`);
    } catch (e) {
      console.error(`  FAIL ${t.templateId} ${t.nameAi}: ${e.message}`);
    }
  }

  for (const [dir, entries] of byDir) {
    const jsonPath = path.join(dir, 'prompts.json');
    let old = [];
    try { old = JSON.parse(await fs.readFile(jsonPath, 'utf8')); } catch { /* first run */ }
    const merged = new Map(old.map((e) => [e.templateId, e]));
    for (const e of entries) merged.set(e.templateId, e);
    await fs.writeFile(jsonPath, JSON.stringify([...merged.values()], null, 2), 'utf8');
  }
}

const args = process.argv.slice(2);
const which = args.find((a) => !a.startsWith('--')) ?? 'all';
const li = args.indexOf('--limit');
const limit = li >= 0 ? Number(args[li + 1]) : 0;
for (const k of which === 'all' ? ['image', 'video'] : [which]) await run(k, limit);
