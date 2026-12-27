import { countChatTokens } from '../src/utils/token-counter.mjs';
import { callLLM } from '../src/llm/ollama-client.mjs';
import { registerTool, getToolDefinitions } from '../src/tools/registry.mjs';
import { readFileDefinition, readFile } from '../src/tools/read-file.mjs';
import { listFilesDefinition, listFiles } from '../src/tools/list-files.mjs';

const tokenizerModelId = 'Qwen/Qwen2.5-7B-Instruct';
const ollamaModelId = 'qwen2.5:7b';

registerTool(readFileDefinition, readFile);
registerTool(listFilesDefinition, listFiles);

const tools = getToolDefinitions();

const messages = [
  { role: 'system', content: 'You are a coding assistant.' },
  { role: 'user', content: 'What is JavaScript?' }
];

const estimatedTokens = await countChatTokens(tokenizerModelId, messages, tools);

const response = await callLLM(ollamaModelId, messages, tools);

const actualTokens = response.prompt_eval_count;

console.log({
  estimatedTokens,
  actualTokens,
  difference: actualTokens - estimatedTokens,
  outputTokens: response.eval_count
});
