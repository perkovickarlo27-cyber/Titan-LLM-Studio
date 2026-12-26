import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { formatDiagnosticsReport, runStartupTasks } from '../native-app/frontend/src/startup.js';

test('startup checks are isolated: one failed subsystem does not block healthy workspaces', async () => {
  const completed = [];
  const results = await runStartupTasks([
    { name: 'Hardware', run: async () => { completed.push('hardware'); return { cpu: 'test' }; } },
    { name: 'Model library', run: async () => { completed.push('models'); throw new Error('Model directory unavailable'); } },
    { name: 'MCP', run: async () => { completed.push('mcp'); return true; } },
  ]);

  assert.deepEqual(completed, ['hardware', 'models', 'mcp']);
  assert.deepEqual(results.map(({ name, status }) => [name, status]), [
    ['Hardware', 'passed'],
    ['Model library', 'failed'],
    ['MCP', 'passed'],
  ]);
  assert.equal(results[1].message, 'Model directory unavailable');
});

test('startup runner reports invalid tasks as failed rather than rejecting the complete startup', async () => {
  const results = await runStartupTasks([
    { name: 'Missing runner' },
    { name: 'Valid runner', run: async () => 'ready' },
  ]);
  assert.deepEqual(results.map(item => item.status), ['failed', 'passed']);
  assert.match(results[0].message, /not a function/i);
});

test('diagnostic export includes safe environment metadata and check statuses, not raw exception text', () => {
  const report = formatDiagnosticsReport({
    version: '12.0.1',
    platform: 'Win32 · x64',
    checks: [
      { name: 'Hardware', status: 'passed' },
      { name: 'Model library', status: 'failed', message: 'C:\\Users\\someone\\private-models' },
    ],
  });
  assert.match(report, /Titan LLM Studio 12\.0\.1/);
  assert.match(report, /Platform: Win32 · x64/);
  assert.match(report, /Hardware: PASS/);
  assert.match(report, /Model library: FAIL/);
  assert.doesNotMatch(report, /private-models|someone/);
});

test('desktop startup keeps the workspace available and exposes local diagnostics', async () => {
  const [main, tauri, workflow, packageJson, website] = await Promise.all([
    readFile(new URL('../native-app/frontend/src/main.js', import.meta.url), 'utf8'),
    readFile(new URL('../native-app/src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
    readFile(new URL('../.github/workflows/release-v11-deep.yml', import.meta.url), 'utf8'),
    readFile(new URL('../package.json', import.meta.url), 'utf8'),
    readFile(new URL('../site/index.html', import.meta.url), 'utf8'),
  ]);
  assert.match(main, /runStartupTasks\(/);
  assert.match(main, /id="run-diagnostics"/);
  assert.match(main, /id="copy-diagnostics"/);
  assert.match(main, /id="diagnostics-list"/);
  assert.match(tauri, /"webviewInstallMode"\s*:\s*\{\s*"type"\s*:\s*"embedBootstrapper"/);
  assert.match(workflow, /Smoke-test Windows x64 installer/);
  assert.match(workflow, /TitanSmoke/);
  assert.match(packageJson, /src\/startup\.js/);
  assert.match(website, /data-releases-link/);
  assert.match(website, /Installer not starting\?/);
});
