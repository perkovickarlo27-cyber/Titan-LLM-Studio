import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const frontend = await readFile(new URL('../native-app/frontend/src/main.js', import.meta.url), 'utf8');

test('desktop startup binds only to controls that exist in the rendered shell', () => {
  const declaredIds = new Set(
    [...frontend.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1])
  );
  const directBindings = [
    ...frontend.matchAll(/\$\(['"]([^"']+)['"]\)\.addEventListener/g)
  ].map(match => match[1]);
  const missingIds = [...new Set(directBindings.filter(id => !declaredIds.has(id)))];

  assert.deepEqual(
    missingIds,
    [],
    'A startup event listener references missing DOM element(s): ' + missingIds.join(', ')
  );
});
