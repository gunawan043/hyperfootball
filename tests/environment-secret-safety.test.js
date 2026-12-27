import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

/**
 * The public .env.example once contained an actual API-Football credential.
 * Fail CI if any value is entered into that tracked example in the future.
 * This check cannot revoke or remove an already-exposed historical key.
 */
test('tracked environment template never contains an API-Football credential',()=>{
  const example=readFileSync(new URL('../.env.example',import.meta.url),'utf8');
  const assignments=example.split(/\r?\n/)
    .filter(line=>/^\s*(?:API_FOOTBALL_KEY|VITE_API_FOOTBALL_KEY)\s*=/.test(line));
  assert.equal(assignments.length,1,'exactly one server-side API_FOOTBALL_KEY template assignment required');
  assert.match(assignments[0],/^\s*API_FOOTBALL_KEY\s*=\s*$/,
    'Public .env.example must always leave API_FOOTBALL_KEY blank');
  assert.doesNotMatch(example,/^\s*VITE_API_FOOTBALL_KEY\s*=/m,
    'The provider key must not be configured as a browser-side VITE_ variable');
});

test('all non-example env files stay ignored in Git',()=>{
  const ignore=readFileSync(new URL('../.gitignore',import.meta.url),'utf8');
  assert.match(ignore,/^\.env$/m);
  assert.match(ignore,/^\.env\.\*$/m);
  assert.match(ignore,/^!\.env\.example$/m);
});

test('provider credential stays in server worker, not in browser-exposed source',()=>{
  const source=readFileSync(new URL('../src/roster-source-client.js',import.meta.url),'utf8');
  assert.doesNotMatch(source,/x-apisports-key|process\.env\.API_FOOTBALL_KEY|import\.meta\.env\.VITE_API_FOOTBALL_KEY/i);
  const worker=readFileSync(new URL('../worker/roster-service.js',import.meta.url),'utf8');
  assert.match(worker,/env\.API_FOOTBALL_KEY/);
});
