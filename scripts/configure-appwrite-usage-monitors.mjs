import { Client, Monitors, Query, MonitorSeverity } from 'node-appwrite';

const endpoint = process.env.APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1';
const projectId = process.env.APPWRITE_PROJECT_ID || '6b2d2fbc00318dc7526e';
const key = process.env.APPWRITE_API_KEY;
if (!key) throw new Error('APPWRITE_API_KEY is missing.');

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(key);
const monitors = new Monitors(client);

// Appwrite Free-plan guardrails: alert at 80% of the published monthly caps.
// Free projects allow three usage monitors, checked every 15 minutes.
// Counters use a rolling 30-day window; storage is a current-value gauge.
const definitions = [
  {
    monitorId: 'sanad-db-reads-80',
    name: 'SANAD database reads at 80%',
    rules: [Query.greaterThan('databases.operations.reads', 400000)],
    window: 2592000,
  },
  {
    monitorId: 'sanad-db-writes-80',
    name: 'SANAD database writes at 80%',
    rules: [Query.greaterThan('databases.operations.writes', 200000)],
    window: 2592000,
  },
  {
    monitorId: 'sanad-storage-80',
    name: 'SANAD storage at 80%',
    rules: [Query.greaterThan('storage', 1717986918)],
  },
];

for (const definition of definitions) {
  const payload = {
    ...definition,
    cooldown: 21600,
    notify: ['owner', 'developer'],
    severity: MonitorSeverity.Warning,
    enabled: true,
  };
  try {
    await monitors.createUsageMonitor(payload);
    console.log(`CREATED ${definition.monitorId}`);
  } catch (error) {
    if (Number(error?.code) === 409) {
      await monitors.updateUsageMonitor(payload);
      console.log(`UPDATED ${definition.monitorId}`);
    } else {
      throw new Error(
        `Could not create/update ${definition.monitorId}: ${error?.message || error}. ` +
        'Check that APPWRITE_API_KEY has monitors.write permission and that the project has room under its three-monitor Free-plan limit.'
      );
    }
  }
}
console.log('SANAD_USAGE_MONITORS_CONFIGURED');
