import assert from 'node:assert/strict';

import { registerTool } from '../src/tools/registry.mjs';
import { dispatchTool } from '../src/tools/dispatcher.mjs';

const readFileDefinition = {
  type: 'function',
  function: {
    name: 'read_file',
    description: 'Read a source code file',
    parameters: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          minLength: 1
        }
      },
      required: ['filePath'],
      additionalProperties: false
    }
  }
};

const deleteFileDefinition = {
  ...readFileDefinition,
  function: {
    ...readFileDefinition.function,
    name: 'delete_file',
    description: 'Delete a source code file'
  }
};

let executionCount = 0;

registerTool(readFileDefinition, ({ filePath }) => {
  executionCount++;
  return filePath;
});

registerTool(deleteFileDefinition, () => {
  throw new Error('Delete handler should never execute');
});

// Test 1: Valid arguments
assert.equal(
  await dispatchTool({
    name: 'read_file',
    arguments: { filePath: 'calculator.js' }
  }),
  'calculator.js'
);

console.log('PASS: Valid tool call');

// Test 2: Subsequent valid call
assert.equal(
  await dispatchTool({
    name: 'read_file',
    arguments: { filePath: 'cart.js' }
  }),
  'cart.js'
);

console.log('PASS: Subsequent tool call');

// Test 3: Incorrect argument type
await assert.rejects(
  () =>
    dispatchTool({
      name: 'read_file',
      arguments: { filePath: 123 }
    }),
  /Invalid arguments/
);

console.log('PASS: Invalid argument type rejected');

// Test 4: Missing required argument
await assert.rejects(
  () =>
    dispatchTool({
      name: 'read_file',
      arguments: {}
    }),
  /Invalid arguments/
);

console.log('PASS: Missing argument rejected');

// Test 5: Unexpected property
await assert.rejects(
  () =>
    dispatchTool({
      name: 'read_file',
      arguments: {
        filePath: 'calculator.js',
        extra: true
      }
    }),
  /Invalid arguments/
);

console.log('PASS: Unexpected property rejected');

// Test 6: Registered but unauthorized tool
await assert.rejects(
  () =>
    dispatchTool({
      name: 'delete_file',
      arguments: { filePath: 'calculator.js' }
    }),
  /Unauthorized tool/
);

console.log('PASS: Unauthorized tool rejected');

// Test 7: Unknown tool
await assert.rejects(
  () =>
    dispatchTool({
      name: 'unknown_tool'
    }),
  /Unauthorized tool/
);

console.log('PASS: Unknown tool rejected');

// Test 8: Malformed tool call
await assert.rejects(() => dispatchTool({}), /Invalid tool call/);

console.log('PASS: Invalid tool call rejected');

// Verify only legitimate requests executed the handler
assert.equal(executionCount, 2);

console.log('PASS: Invalid requests did not execute handler');
