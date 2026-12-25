import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  validateBrowserNavigationUrl,
  isBrowserHostAllowed,
  classifyBrowserAction,
  createComputerActionGuard
} from '../native-app/frontend/src/computer-use.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('browser navigation accepts only absolute HTTP and HTTPS URLs without embedded credentials', () => {
  assert.equal(validateBrowserNavigationUrl('https://www.blender.org/').ok, true);
  assert.equal(validateBrowserNavigationUrl('http://127.0.0.1:3000/').ok, true);
  for (const url of ['javascript:alert(1)', 'file:///C:/Windows/win.ini', 'data:text/html,hi', 'ftp://example.com', 'https://user:secret@example.com', '', ' not a url ']) {
    assert.equal(validateBrowserNavigationUrl(url).ok, false, url);
  }
});

test('browser domain allowlist accepts exact hosts and subdomains, and rejects unlisted or malformed destinations', () => {
  assert.equal(isBrowserHostAllowed('https://www.blender.org/download', 'blender.org,github.com'), true);
  assert.equal(isBrowserHostAllowed('https://blender.org', 'blender.org'), true);
  assert.equal(isBrowserHostAllowed('https://notblender.org', 'blender.org'), false);
  assert.equal(isBrowserHostAllowed('https://app.blender.org', '*.blender.org'), true);
  assert.equal(isBrowserHostAllowed('https://blender.org', '*.blender.org'), false);
  assert.equal(isBrowserHostAllowed('https://example.com', 'blender.org,github.com'), false);
  assert.equal(isBrowserHostAllowed('https://example.com', '*'), true);
  assert.equal(isBrowserHostAllowed('about:blank', 'blender.org'), true);
  assert.equal(isBrowserHostAllowed('about:blank#session', 'blender.org'), true);
  assert.equal(isBrowserHostAllowed('http://127.0.0.1:11434', '*'), false);
  assert.equal(isBrowserHostAllowed('http://192.168.1.1', '*'), false);
  assert.equal(isBrowserHostAllowed('http://localhost:3000', '*'), false);
  assert.equal(isBrowserHostAllowed('http://127.0.0.1:11434', '127.0.0.1'), true);
  assert.equal(isBrowserHostAllowed('http://192.168.1.1', '192.168.1.1'), true);
  assert.equal(isBrowserHostAllowed('http://localhost:3000', 'localhost'), true);
  assert.equal(isBrowserHostAllowed('file:///C:/Windows/win.ini', '*'), false);
});

test('browser action policy marks sending, publishing, purchasing, deleting and install actions as approval-required', () => {
  for (const text of ['Send message', 'Publish post', 'Buy now', 'Delete account', 'Install application', 'Place order']) {
    assert.equal(classifyBrowserAction({ label: text, href: '', type: 'button' }).requiresApproval, true, text);
  }
  assert.equal(classifyBrowserAction({ label: 'Open documentation', href: 'https://example.com/docs', type: 'link' }).requiresApproval, false);
  assert.equal(classifyBrowserAction({ label: 'Password', type: 'password' }).blocked, true);
  assert.equal(classifyBrowserAction({ label: 'Choose file', type: 'file' }).blocked, true);
});

test('computer action guard caps steps and blocks an identical action from repeating indefinitely', () => {
  const guard = createComputerActionGuard({ maxSteps: 3, repeatLimit: 2 });
  assert.equal(guard.check('browser_click', { elementId: 1 }).allowed, true);
  assert.equal(guard.check('browser_click', { elementId: 1 }).allowed, true);
  assert.equal(guard.check('browser_click', { elementId: 1 }).reason, 'repeated-action');
  assert.equal(guard.check('browser_scroll', { delta: 200 }).allowed, true);
  assert.equal(guard.check('browser_navigate', { url: 'https://example.com' }).reason, 'step-limit');
  guard.reset();
  assert.equal(guard.check('browser_click', { elementId: 1 }).allowed, true);
});

test('Computer Use has real browser tools, consent gates and a visible action timeline', async () => {
  const frontend = await read('../native-app/frontend/src/main.js');
  const rust = await read('../native-app/src-tauri/src/computer_use.rs');
  const workflow = await read('../.github/workflows/release-v11-deep.yml');
  for (const tool of ['browser_start', 'browser_observe', 'browser_navigate', 'browser_click', 'browser_fill', 'browser_scroll', 'browser_go_back', 'browser_pause', 'browser_resume', 'browser_stop']) {
    assert.match(frontend, new RegExp(tool));
    assert.match(rust, new RegExp(tool));
  }
  assert.match(frontend, /computerUse\.browserScope/);
  assert.match(frontend, /computerUsePlanApproved/);
  assert.match(frontend, /computerUsePlanDeclined/);
  assert.match(frontend, /REVIEW COMPUTER USE PLAN/);
  assert.match(frontend, /The Computer Use plan was declined/);
  assert.match(frontend, /computerUse\.allowWhenAvailable/);
  assert.match(frontend, /computer-action-timeline/);
  assert.match(rust, /Browser\.setDownloadBehavior/);
  assert.match(rust, /validate_browser_url/);
  assert.match(rust, /requires_user_approval/);
  assert.match(rust, /computer-use-browser/);
  assert.match(rust, /getBoundingClientRect/);
  assert.match(frontend, /fingerprint/);
  assert.match(rust, /formAction/);
  assert.match(rust, /fingerprint/);
  assert.doesNotMatch(rust, /data-titan-element-id/);

  assert.match(workflow, /node --check native-app\/frontend\/src\/computer-use\.js/);
});

test('the startup crash regression keeps the removed Settings theme control out of event bindings', async () => {
  const frontend = await read('../native-app/frontend/src/main.js');
  assert.doesNotMatch(frontend, /id="settings-theme-toggle"/);
  assert.doesNotMatch(frontend, /\$\(['"]settings-theme-toggle['"]\)\.addEventListener/);
  assert.match(frontend, /\$\('theme-toggle'\)\.addEventListener\('click',toggleTheme\)/);
});
