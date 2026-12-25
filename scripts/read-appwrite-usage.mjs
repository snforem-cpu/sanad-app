import fs from "node:fs/promises";

const endpoint = (process.env.APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1").replace(/\/$/, "");
const projectId = process.env.APPWRITE_PROJECT_ID;
const apiKey = process.env.APPWRITE_API_KEY;

if (!projectId || !apiKey) {
  throw new Error("Missing APPWRITE_PROJECT_ID or APPWRITE_API_KEY.");
}

const now = new Date();
const start30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
const start24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

const eventMetrics = [
  "network.requests",
  "network.inbound",
  "network.outbound",
  "network.bandwidth",
  "functions.executions",
  "sites.executions",
  "executions",
  "executions.mbSeconds",
  "functions.mbSeconds",
  "sites.mbSeconds",
  "realtime.messages.sent",
  "realtime.bandwidth",
  "databases.operations.reads",
  "databases.operations.writes",
  "messages.sent",
  "messages.failed",
  "webhooks.events.sent",
  "webhooks.events.failed",
  "files.imagesTransformed",
  "renditions.success",
  "renditions.failed",
  "videos.mbSeconds"
];

const gaugeMetrics = [
  "realtime.connections",
  "users.mau",
  "users",
  "storage",
  "files.storage",
  "databases.storage",
  "collections",
  "documents",
  "topics",
  "webhooks",
  "videos",
  "videos.storage"
];

async function readUsage(kind, metrics, startAt, endAt) {
  // Appwrite accepts at most 10 metric names per usage API request.
  const batches = [];
  for (let index = 0; index < metrics.length; index += 10) {
    batches.push(metrics.slice(index, index + 10));
  }

  const results = await Promise.all(batches.map(async (batch) => {
    const url = new URL(`${endpoint}/usage/${kind}`);
    for (const metric of batch) url.searchParams.append("metrics[]", metric);
    url.searchParams.set("startAt", startAt.toISOString());
    url.searchParams.set("endAt", endAt.toISOString());
    url.searchParams.set("limit", "5000");
    url.searchParams.set("orderDir", "asc");

    const response = await fetch(url, {
      headers: {
        "X-Appwrite-Project": projectId,
        "X-Appwrite-Key": apiKey,
        "Content-Type": "application/json"
      }
    });

    const bodyText = await response.text();
    let body;
    try { body = JSON.parse(bodyText); }
    catch { body = { message: bodyText.slice(0, 1000) }; }

    if (!response.ok) {
      const message = body?.message || body?.type || `HTTP ${response.status}`;
      throw new Error(`Appwrite usage/${kind} returned ${response.status}: ${message}`);
    }
    return body;
  }));

  return { metrics: results.flatMap((result) => result?.metrics || []) };
}
function aggregate(payload, gauge = false) {
  const result = {};
  for (const metric of payload?.metrics || []) {
    const points = metric.points || [];
    const values = points.map(p => Number(p.value)).filter(Number.isFinite);
    result[metric.metric] = {
      points: points.length,
      total: gauge ? null : values.reduce((sum, n) => sum + n, 0),
      latest: values.length ? values[values.length - 1] : null,
      first: values.length ? values[0] : null
    };
  }
  return result;
}

const report = {
  generatedAt: now.toISOString(),
  projectId,
  endpoint,
  windows: {
    last24Hours: {
      startAt: start24h.toISOString(),
      endAt: now.toISOString()
    },
    last30Days: {
      startAt: start30d.toISOString(),
      endAt: now.toISOString()
    }
  },
  metrics: {}
};

try {
  const [events30d, events24h, gauges30d] = await Promise.all([
    readUsage("events", eventMetrics, start30d, now),
    readUsage("events", eventMetrics, start24h, now),
    readUsage("gauges", gaugeMetrics, start30d, now)
  ]);

  report.metrics.eventsLast30Days = aggregate(events30d);
  report.metrics.eventsLast24Hours = aggregate(events24h);
  report.metrics.latestGauges = aggregate(gauges30d, true);
  report.status = "success";
} catch (error) {
  report.status = "error";
  report.error = String(error?.message || error);
}

await fs.mkdir("appwrite-usage-report", { recursive: true });
await fs.writeFile("appwrite-usage-report/report.json", JSON.stringify(report, null, 2));

const lines = [
  "# SANAD — Appwrite usage diagnostic",
  "",
  `- Generated: ${report.generatedAt}`,
  `- Project: ${projectId}`,
  `- Endpoint: ${endpoint}`,
  `- Status: **${report.status}**`,
  "",
  "## Last 30 days (event totals)",
  "",
  "| Metric | Total | Data points |",
  "|---|---:|---:|"
];

for (const [metric, item] of Object.entries(report.metrics.eventsLast30Days || {})) {
  lines.push(`|${metric}|${item.total ?? "—"}|${item.points}|`);
}
lines.push("", "## Last 24 hours (event totals)", "", "| Metric | Total | Data points |", "|---|---:|---:|");
for (const [metric, item] of Object.entries(report.metrics.eventsLast24Hours || {})) {
  lines.push(`|${metric}|${item.total ?? "—"}|${item.points}|`);
}
lines.push("", "## Latest gauge readings", "", "| Metric | Latest value | Data points |", "|---|---:|---:|");
for (const [metric, item] of Object.entries(report.metrics.latestGauges || {})) {
  lines.push(`|${metric}|${item.latest ?? "—"}|${item.points}|`);
}
lines.push(
  "",
  "## Notes",
  "",
  "- Event metrics are summed across the requested time window.",
  "- Gauge metrics show the latest recorded sample within the window; they are not monthly totals.",
  "- This project API report does not include organization billing-plan limits or invoice-level quota definitions.",
  "- An empty metric means Appwrite returned no samples for it in the selected window; it does not prove the feature is unavailable.",
  "- The API key is never written to the report or printed."
);
if (report.error) lines.push("", "## Error", "", report.error);

await fs.writeFile("appwrite-usage-report/report.md", lines.join("\n") + "\n");
console.log(`Appwrite usage diagnostic: ${report.status}`);
if (report.error) {
  console.error(report.error);
  process.exitCode = 1;
}
