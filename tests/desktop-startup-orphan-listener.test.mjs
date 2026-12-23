import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const frontend = await readFile(new URL('../native-app/frontend/src/main.js', import.meta.url), 'utf8');

test('every direct startup event binding targets an element rendered in the initial shell', () => {
  const start = frontend.indexOf('function renderShell(){');
  const end = frontend.indexOf('function playDesktopBrandIntro', start);
  assert.notEqual(start, -1, 'renderShell must exist');
  assert.notEqual(end, -1, 'the initial shell must have a clear boundary');

  const shell = frontend.slice(start, end);
  const declaredIds = new Set(
    [...shell.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1])
  );
  const directBindings = [
    ...shell.matchAll(/\$\(['"]([^'"]+)['"]\)\.addEventListener/g)
  ].map(match => match[1]);
  const missingIds = [...new Set(directBindings.filter(id => !declaredIds.has(id)))];

  assert.deepEqual(
    missingIds,
    [],
    'A startup event listener references an element missing from the initial DOM: ' + missingIds.join(', ')
  );
});
