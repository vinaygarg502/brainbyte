import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runAgent } from '../src/agent/run-agent.mjs';
import { registerTool } from '../src/tools/registry.mjs';
import { readFileDefinition, readFile } from '../src/tools/read-file.mjs';
import { listFilesDefinition, listFiles } from '../src/tools/list-files.mjs';

registerTool(readFileDefinition, readFile);
registerTool(listFilesDefinition, listFiles);

const model = 'mock-model';

const messages = [
  {
    role: 'user',
    content: 'Explain the calculator implementation.'
  }
];

// Helpers

function assistantResponse(content = '', toolCalls = []) {
  return {
    message: {
      role: 'assistant',
      content,
      tool_calls: toolCalls
    }
  };
}

function toolCall(name, args, id = 'test_call_1') {
  return {
    id,
    function: {
      name,
      arguments: args
    }
  };
}

function* generateResponses(responses) {
  yield* responses;
}

function createMockClient(responses, inspectRequest) {
  const iterator = generateResponses(responses);
  let iteration = 0;

  return async function mockLLMClient(model, messages, tools) {
    iteration++;

    inspectRequest?.({ iteration, model, messages, tools });

    const { value, done } = iterator.next();

    if (done) {
      throw new Error('No more mock responses available.');
    }

    return value;
  };
}

function execute(llmClient) {
  return runAgent({ model, messages, llmClient });
}

// Test 1: Direct answer

test('Direct LLM response without tools', async () => {
  const result = await execute(
    createMockClient([assistantResponse('JavaScript supports closures.')])
  );

  assert.equal(result.state.status, 'COMPLETED');
  assert.equal(result.state.llmCalls, 1);
  assert.equal(result.state.toolCalls, 0);
  assert.equal(result.state.answer, 'JavaScript supports closures.');
});

// Test 2: Single tool call

test('Single tool execution', async () => {
  const result = await execute(
    createMockClient([
      assistantResponse('', [toolCall('read_file', { filePath: 'calculator.js' })]),
      assistantResponse('File read successfully.')
    ])
  );

  assert.equal(result.state.status, 'COMPLETED');
  assert.equal(result.state.llmCalls, 2);
  assert.equal(result.state.toolCalls, 1);
  assert.equal(result.state.toolResults[0].result.ok, true);
});

// Test 3: Multi-step execution and context propagation

test('Multi-step execution with conversation context', async () => {
  const result = await execute(
    createMockClient(
      [
        assistantResponse('', [toolCall('list_files', { directory: '.' }, 'call_1')]),
        assistantResponse('', [toolCall('read_file', { filePath: 'calculator.js' }, 'call_2')]),
        assistantResponse('Calculator implementation explained.')
      ],
      ({ iteration, messages }) => {
        const lastMessage = messages.at(-1);

        if (iteration === 2) {
          assert.equal(lastMessage.role, 'tool');
          assert.equal(lastMessage.tool_name, 'list_files');

          const result = JSON.parse(lastMessage.content);

          assert.equal(result.ok, true);
          assert.ok(result.data.files.includes('calculator.js'));
        }

        if (iteration === 3) {
          assert.equal(lastMessage.role, 'tool');
          assert.equal(lastMessage.tool_name, 'read_file');

          const result = JSON.parse(lastMessage.content);

          assert.equal(result.ok, true);
          assert.equal(result.data.filePath, 'calculator.js');
          assert.ok(result.data.content.length > 0);
        }
      }
    )
  );

  assert.equal(result.state.status, 'COMPLETED');
  assert.equal(result.state.llmCalls, 3);
  assert.equal(result.state.toolCalls, 2);
  assert.ok(result.state.toolResults.every((tool) => tool.result.ok));
});

// Test 4: Invalid LLM response

test('Malformed LLM response is rejected', async () => {
  const result = await execute(createMockClient([assistantResponse('')]));

  assert.equal(result.state.status, 'FAILED');
  assert.equal(result.state.terminationReason, 'INVALID_LLM_RESPONSE');
  assert.equal(result.state.llmCalls, 1);
  assert.equal(result.state.toolCalls, 0);
});

// Test 5: Duplicate tool prevention

test('Duplicate tool call is rejected', async () => {
  const result = await execute(
    createMockClient([
      assistantResponse('', [
        toolCall('read_file', { filePath: 'calculator.js' }, 'call_1'),
        toolCall('read_file', { filePath: 'calculator.js' }, 'call_2')
      ]),
      assistantResponse('Calculator file explained.')
    ])
  );

  assert.equal(result.state.status, 'COMPLETED');
  assert.equal(result.state.toolCalls, 1);
  assert.equal(result.state.toolResults.length, 1);

  const toolMessages = result.messages.filter((message) => message.role === 'tool');

  const duplicateResult = JSON.parse(toolMessages[1].content);

  assert.equal(duplicateResult.error.code, 'DUPLICATE_TOOL_CALL');
});

// Test 6: Tool execution failure

test('Unavailable file is handled safely', async () => {
  const result = await execute(
    createMockClient([
      assistantResponse('', [toolCall('read_file', { filePath: 'missing.js' })]),
      assistantResponse('The requested file is unavailable.')
    ])
  );

  assert.equal(result.state.status, 'COMPLETED');
  assert.equal(result.state.toolCalls, 1);
  assert.equal(result.state.toolResults[0].result.ok, false);
  assert.equal(result.state.toolResults[0].result.error.code, 'FILE_UNAVAILABLE');
});

// Test 7: Tool budget exhaustion

test('Tool execution budget is enforced', async () => {
  const toolCalls = Array.from({ length: 11 }, (_, index) =>
    toolCall('read_file', { filePath: './'.repeat(index) + 'calculator.js' }, `call_${index}`)
  );

  const result = await execute(createMockClient([assistantResponse('', toolCalls)]));

  assert.equal(result.state.status, 'TERMINATED');
  assert.equal(result.state.terminationReason, 'TOOL_EXECUTION_BUDGET_EXHAUSTED');
  assert.equal(result.state.toolCalls, 10);
  assert.equal(result.state.llmCalls, 1);
  assert.equal(result.state.pendingToolCalls.length, 1);
});

// Test 8: LLM budget exhaustion

test('LLM execution budget is enforced', async () => {
  const responses = Array.from({ length: 6 }, (_, index) =>
    assistantResponse('', [toolCall('read_file', { filePath: 'calculator.js' }, `call_${index}`)])
  );

  const result = await execute(createMockClient(responses));

  assert.equal(result.state.status, 'TERMINATED');
  assert.equal(result.state.terminationReason, 'LLM_EXECUTION_BUDGET_EXHAUSTED');
  assert.equal(result.state.llmCalls, 6);
  assert.equal(result.state.toolCalls, 1);
});

// Test 9: LLM request failure

test('LLM request failure is handled', async () => {
  const result = await execute(async () => {
    throw new Error('Simulated network failure');
  });

  assert.equal(result.state.status, 'FAILED');
  assert.equal(result.state.terminationReason, 'LLM_REQUEST_FAILED');
  assert.equal(result.state.llmCalls, 1);
  assert.equal(result.state.toolCalls, 0);
});

// Test 10: Missing dependency

test('Missing LLM client fails fast', async () => {
  await assert.rejects(() => runAgent({ model, messages }), TypeError);
});
