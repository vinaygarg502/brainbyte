import assert from 'node:assert/strict';

import { registerTool, getTool, getToolDefinitions } from '../src/tools/registry.mjs';

const readFileDefinition = {
  type: 'function',
  function: {
    name: 'read_file',
    description: 'Read a source code file',
    parameters: {
      type: 'object',
      properties: {
        filePath: { type: 'string' }
      },
      required: ['filePath']
    }
  }
};

// Dummy handler
function readFile({ filePath }) {
  return filePath;
}

// 1. Register a tool
registerTool(readFileDefinition, readFile);

// 2. Verify registered tool
const tool = getTool('read_file');

assert.equal(tool.handler, readFile);
assert.deepEqual(tool.definition, readFileDefinition);

console.log('PASS: Tool registration and retrieval');

// 3. Verify definitions
assert.deepEqual(getToolDefinitions(), [readFileDefinition]);

console.log('PASS: Tool definitions retrieval');

// 4. Verify duplicate registration
assert.throws(() => registerTool(readFileDefinition, readFile), /Tool already registered/);

console.log('PASS: Duplicate registration rejected');

// 5. Verify invalid tool name
assert.throws(() => registerTool({}, readFile), /Invalid tool name/);

console.log('PASS: Invalid tool name rejected');

// 6. Verify invalid handler
assert.throws(() => registerTool(readFileDefinition, undefined), /Invalid handler/);

console.log('PASS: Invalid handler rejected');

// 7. Verify unknown tool
assert.equal(getTool('unknown_tool'), undefined);

console.log('PASS: Unknown tool handling');
