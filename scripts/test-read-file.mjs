import assert from 'node:assert/strict';
import { readFile } from '../src/tools/read-file.mjs';

const result = await readFile({ filePath: 'calculator.js' });

assert.equal(result.filePath, 'calculator.js');
assert.equal(typeof result.content, 'string');

console.log(result);
console.log('PASS: Valid file allowed');

await assert.rejects(() => readFile({ filePath: 'linked.js' }), /Invalid workspace path/);
console.log('PASS: External symbolic link rejected');

await assert.rejects(() => readFile({ filePath: '../package.json' }), /Invalid workspace path/);
console.log('PASS: Path traversal rejected');

await assert.rejects(() => readFile({ filePath: '.env' }), /Restricted path/);
console.log('PASS: Restricted file rejected');

await assert.rejects(() => readFile({ filePath: '.' }), {
  name: 'ToolError',
  code: 'ACCESS_DENIED'
});
console.log('PASS: Workspace root rejected');

await assert.rejects(() => readFile({ filePath: 'package.json' }), {
  name: 'ToolError',
  code: 'ACCESS_DENIED'
});
console.log('PASS: Unsupported extension rejected');

await assert.rejects(() => readFile({ filePath: 'node_modules/index.js' }), {
  name: 'ToolError',
  code: 'ACCESS_DENIED'
});
console.log('PASS: Restricted directory rejected');
