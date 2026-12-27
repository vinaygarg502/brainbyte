import assert from 'node:assert/strict';
import { listFiles } from '../src/tools/list-files.mjs';

const result = await listFiles({ directory: '.' });

console.dir(result, { depth: null });

assert.equal(result.directory, '.');
assert.ok(Array.isArray(result.files));
assert.ok(result.files.includes('calculator.js'));
assert.ok(!result.files.includes('linked.js'));
assert.ok(result.files.includes('utils/helper.js'));
console.log('PASS: Nested file discovered');
assert.equal(result.truncated, false);
await assert.rejects(() => listFiles({ directory: '..' }), {
  name: 'ToolError',
  code: 'ACCESS_DENIED'
});
console.log('PASS: Path traversal rejected');

await assert.rejects(() => listFiles({ directory: '.git' }), {
  name: 'ToolError',
  code: 'ACCESS_DENIED'
});
console.log('PASS: Hidden directory rejected');

await assert.rejects(() => listFiles({ directory: 'node_modules' }), {
  name: 'ToolError',
  code: 'ACCESS_DENIED'
});
console.log('PASS: Restricted directory rejected');

await assert.rejects(
  () => listFiles({ directory: 'calculator.js' }),
  /The requested path is not a directory/
);
console.log('PASS: Non-directory path rejected');

console.log('PASS: Workspace file discovery');
