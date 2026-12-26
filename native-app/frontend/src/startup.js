/**
 * Keep desktop startup resilient when an optional subsystem is unavailable.
 * Each service is attempted independently; failures are surfaced in Diagnostics.
 */
export async function runStartupTasks(tasks = []) {
  if (!Array.isArray(tasks)) throw new TypeError('Startup tasks must be an array.');

  return Promise.all(tasks.map(async (task) => {
    const name = String(task?.name || 'Unnamed check').replace(/[\r\n]/g, ' ').slice(0, 80);
    try {
      if (typeof task?.run !== 'function') throw new TypeError('Startup task runner is not a function.');
      const result = await task.run();
      if (result === false) throw new Error('The subsystem reported a failure.');
      return { name, status: 'passed', message: '' };
    } catch (error) {
      const message = String(error?.message || error || 'Unknown startup error')
        .replace(/[\r\n\0]/g, ' ')
        .slice(0, 240);
      return { name, status: 'failed', message };
    }
  }));
}

/**
 * Keep copied diagnostics useful without exporting exception text that could
 * contain usernames, local paths, model names, MCP values or other private data.
 */
export function formatDiagnosticsReport({ version = 'unknown', platform = 'unknown', checks = [] } = {}) {
  const safe = (value, fallback) => String(value || fallback).replace(/[\r\n\0]/g, ' ').slice(0, 100);
  const rows = [
    `Titan LLM Studio ${safe(version, 'unknown')} diagnostics`,
    `Platform: ${safe(platform, 'unknown')}`,
    '',
    ...checks.map((check) => `${safe(check?.name, 'Unnamed check')}: ${check?.status === 'passed' ? 'PASS' : 'FAIL'}`),
  ];
  return rows.join('\n');
}
