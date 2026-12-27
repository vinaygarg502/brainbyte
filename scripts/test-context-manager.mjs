import { buildContext } from '../src/utils/context-manager.mjs';
import { countChatTokens } from '../src/utils/token-counter.mjs';
import { registerTool, getToolDefinitions } from '../src/tools/registry.mjs';
import { readFileDefinition, readFile } from '../src/tools/read-file.mjs';
import { listFilesDefinition, listFiles } from '../src/tools/list-files.mjs';

registerTool(readFileDefinition, readFile);
registerTool(listFilesDefinition, listFiles);

const modelId = 'Qwen/Qwen2.5-7B-Instruct';
const tools = getToolDefinitions();

const messages = [
  { role: 'system', content: 'You are a coding assistant.' },
  { role: 'user', content: 'My project name is Copper Orbit.' },
  { role: 'assistant', content: 'I will remember your project name.' },
  { role: 'user', content: 'What is JavaScript?' },
  {
    role: 'assistant',
    content: 'JavaScript is a programming language. '.repeat(100)
  },
  { role: 'user', content: 'Explain closures.' }
];

const originalTokens = await countChatTokens(modelId, messages, tools);

const result = await buildContext({
  modelId,
  messages,
  tools,
  maxInputTokens: 350
});

console.log({
  originalMessages: messages.length,
  originalTokens,
  selectedMessages: result.messages.length,
  selectedTokens: result.inputTokens,
  droppedTurns: result.droppedTurns
});

console.dir(result.messages, { depth: null });
