// Run in a page of https://higgsfield.ai (browser tool: evaluate). Returns a JSON string: the 50 most liked pictures of the last 24 hours
// that have a prompt, with the other information of the job. Put it on the shelf with: node scripts/ingest-site.mjs hf-image <file>
async () => {
  const API = "https://fnf-api-gw.higgsfield.ai";
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const since = Date.now() - 24 * 3600 * 1000;
  let cursor = null;
  const all = [];
  for (let page = 0; page < 8; page++) {
    const feed = await (await fetch(`${API}/fnf-community/generations/feed?limit=50&type=image${cursor ? `&cursor=${cursor}` : ""}`)).json();
    all.push(...feed.items);
    cursor = feed.next_cursor;
    if (!cursor || Date.parse(feed.items.at(-1)?.published_at ?? 0) < since) break;
    await sleep(200);
  }
  const recent = all.filter((item) => Date.parse(item.published_at) >= since);
  recent.sort((a, b) => b.like_count - a.like_count || (b.aesthetic_score ?? 0) - (a.aesthetic_score ?? 0));
  const items = [];
  let noPrompt = 0;
  let failed = 0;
  for (const item of recent.slice(0, 50)) {
    try {
      const response = await fetch(`${API}/fnf/jobs/${item.job_id}`);
      if (!response.ok) {
        failed++;
        continue;
      }
      const job = await response.json();
      const { prompt: text, ...params } = job.params ?? {};
      const prompt = typeof text === "string" ? text.trim() : "";
      if (!prompt) {
        noPrompt++;
        continue;
      }
      const url = job.results?.raw?.url ?? job.results?.min?.url ?? item.media_url;
      const ext = (url.split("?")[0].match(/\.([a-z0-9]{2,5})$/i) || [, "png"])[1];
      items.push({
        id: item.id, url, ext, date: item.published_at.slice(0, 10), title: prompt.slice(0, 60), prompt,
        info: {
          model: params.model ?? item.model, jobType: job.job_set_type, width: item.width, height: item.height, aspectRatio: params.aspect_ratio, quality: params.quality,
          resolution: params.resolution, likes: item.like_count, views: item.view_count, comments: item.comment_count, aestheticScore: item.aesthetic_score,
          author: item.author?.username, publishedAt: item.published_at, jobId: item.job_id, referenceImages: (params.medias ?? []).map((media) => media.data?.url).filter(Boolean), params, site: "higgsfield",
        },
      });
    } catch {
      failed++;
    }
    await sleep(150);
  }
  return JSON.stringify({ fetched: all.length, last24h: recent.length, noPrompt, failed, items });
};
