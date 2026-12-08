// Run in a page of https://civitai.red (browser tool: evaluate), once with TYPE "image" and once with "video". Returns a JSON string: the 50 best
// ("Most Reactions") of the last day that have a prompt, with the generation data and resources.
// Put it on the shelf with: node scripts/ingest-site.mjs <cv-image|cv-video> <file>
async () => {
  const TYPE = "image"; // or "video"
  const LEVEL = 1; // 1 = the general rating; 31 = every rating (what is given then depends on the login of the browser)
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const call = async (name, input) => {
    const response = await fetch(`/api/trpc/${name}?input=${encodeURIComponent(JSON.stringify({ json: input }))}`);
    if (!response.ok) throw new Error(`${name} ${response.status}`);
    return (await response.json()).result.data.json;
  };
  const list = await call("image.getInfinite", { period: "Day", periodMode: "published", sort: "Most Reactions", types: [TYPE], withMeta: true, limit: 100, browsingLevel: LEVEL, include: ["cosmetics"] });
  const candidates = list.items.filter((item) => item.hasPositivePrompt && !item.minor && item.availability === "Public").slice(0, 50);
  const EXT = /\.(png|jpe?g|webp|gif|mp4|webm|mov)$/i;
  const items = [];
  let failed = 0;
  for (const item of candidates) {
    try {
      const data = await call("image.getGenerationData", { id: item.id });
      const prompt = (data.meta?.prompt ?? "").trim();
      if (!prompt) continue;
      const { prompt: text, ...meta } = data.meta;
      const ext = (EXT.exec(item.name ?? "") || [, TYPE === "video" ? "mp4" : "jpeg"])[1].toLowerCase();
      items.push({
        id: String(item.id), url: `https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/${item.url}/original=true/${item.id}.${ext}`, ext,
        date: (item.publishedAt ?? item.createdAt).slice(0, 10), title: prompt.slice(0, 60), prompt,
        info: {
          site: "civitai", civitaiId: item.id, type: item.type, nsfwLevel: item.nsfwLevel, width: item.width, height: item.height, baseModel: item.baseModel, author: item.user?.username,
          postId: item.postId, publishedAt: item.publishedAt, createdAt: item.createdAt, stats: item.stats, tools: (data.tools ?? []).map((tool) => tool.name),
          techniques: (data.techniques ?? []).map((technique) => technique.name),
          resources: (data.resources ?? []).map((r) => ({ name: r.modelName, version: r.versionName, type: r.modelType, baseModel: r.baseModel, strength: r.strength })), meta, minor: false,
        },
      });
    } catch {
      failed++;
    }
    await sleep(200);
  }
  return JSON.stringify({ listed: list.items.length, withPrompt: list.items.filter((item) => item.hasPositivePrompt).length, candidates: candidates.length, failed, items });
};
