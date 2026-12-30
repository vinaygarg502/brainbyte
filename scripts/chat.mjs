import { randomUUID } from 'node:crypto';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';

import { runAgent } from '../src/agent/run-agent.mjs';
import { callLLM } from '../src/llm/ollama-client.mjs';

import { createMessagePersister, saveCheckpoint } from '../src/storage/conversation-store.mjs';

import { listFilesDefinition, listFiles } from '../src/tools/list-files.mjs';

import { readFileDefinition, readFile } from '../src/tools/read-file.mjs';

import { registerTool } from '../src/tools/registry.mjs';
import { buildContext } from '../src/utils/context-manager.mjs';

import { buildSummaryContext, generateSummary } from '../src/utils/summarizer.mjs';

import { countChatTokens } from '../src/utils/token-counter.mjs';
import { SYSTEM_MESSAGE } from '../src/config/system-prompt.mjs';
import { createSession } from '../src/session/session-manager.mjs';

import { parseCommand, executeCommand } from '../src/cli/command-handler.mjs';

registerTool(readFileDefinition, readFile);
registerTool(listFilesDefinition, listFiles);

const model = process.argv[2];

const TOKENIZER_MODELS = new Map([['qwen2.5:7b', 'Qwen/Qwen2.5-7B-Instruct']]);

const CONTEXT_WINDOW = 4096;
const MAX_OUTPUT_TOKENS = 1024;
const SUMMARY_RESERVED_TOKENS = 512;
const MAX_SUMMARY_CALLS = 3;

const MAX_INPUT_TOKENS = CONTEXT_WINDOW - MAX_OUTPUT_TOKENS;

const MAX_CONTEXT_INPUT_TOKENS = MAX_INPUT_TOKENS + SUMMARY_RESERVED_TOKENS;

// CLI output renderers
const outputRenderers = {
  text: (content) => console.log(content),
  error: (content) => console.error(content),
  table: (content) => console.table(content)
};

async function prepareContext({ model, messages, tools }, activeSession, summaryBudget, turnId) {
  const { sessionId, summaryState, storageState } = activeSession;

  const modelId = TOKENIZER_MODELS.get(model);

  if (!modelId) {
    throw new Error(`Tokenizer not configured for model ${model}`);
  }

  // 1. Calculate the local summarized turn count.
  const localSummarizedTurnCount = summaryState.summarizedTurnCount - summaryState.historyStartTurn;

  // 2. Select recent turns using the sliding window.
  const initial = await buildContext({
    modelId,
    messages: [SYSTEM_MESSAGE, ...messages],
    tools,
    maxInputTokens: MAX_INPUT_TOKENS,
    summary: summaryState.summary,
    summarizedTurnCount: localSummarizedTurnCount
  });

  let pendingTurns = initial.pendingTurns;
  let next = { ...summaryState };

  // 3. Summarize pending turns in batches.
  while (pendingTurns.length > 0) {
    if (summaryBudget.remaining <= 0) {
      throw new Error(`Summary budget exhausted with ${pendingTurns.length} pending turns.`);
    }

    const batch = await buildSummaryContext({
      modelId,
      previousSummary: next.summary,
      pendingTurns
    });

    const { includedTurnCount } = batch;

    if (
      !Number.isSafeInteger(includedTurnCount) ||
      includedTurnCount <= 0 ||
      includedTurnCount > pendingTurns.length
    ) {
      throw new Error('Unable to build a valid summary batch from the pending turns.');
    }

    summaryBudget.remaining--;

    const summary = await generateSummary({
      model,
      llmClient: callLLM,
      messages: batch.messages
    });

    next = {
      ...next,
      summary,
      summarizedTurnCount: next.summarizedTurnCount + includedTurnCount
    };

    pendingTurns = pendingTurns.slice(includedTurnCount);
  }

  // 4. Prepare the summary message.
  const summaryMessages = next.summary
    ? [
        {
          role: 'assistant',
          content: `Previous conversation summary: ${next.summary}`
        }
      ]
    : [];

  // 5. Assemble the final context.
  const finalMessages = [
    ...initial.systemMessages,
    ...summaryMessages,
    ...initial.selectedTurns.flat()
  ];

  // 6. Validate the complete formatted request.
  const inputTokens = await countChatTokens(modelId, finalMessages, tools);

  if (inputTokens > MAX_CONTEXT_INPUT_TOKENS) {
    throw new RangeError(
      `Final context requires ${inputTokens} tokens. ` + `Budget is ${MAX_CONTEXT_INPUT_TOKENS}.`
    );
  }

  // 7. Persist the updated checkpoint.
  if (next.summarizedTurnCount > summaryState.summarizedTurnCount) {
    const newlySummarizedTurns = next.summarizedTurnCount - summaryState.summarizedTurnCount;

    const byteOffset = storageState.turnOffsets[newlySummarizedTurns];

    if (
      !Number.isSafeInteger(byteOffset) ||
      byteOffset <= 0 ||
      byteOffset >= storageState.currentByteOffset
    ) {
      throw new Error('Invalid checkpoint byte offset.');
    }

    const checkpoint = {
      sessionId,
      turnId,
      summary: next.summary,
      summarizedTurnCount: next.summarizedTurnCount,
      updatedAt: new Date().toISOString(),
      byteOffset
    };

    await saveCheckpoint(checkpoint);

    storageState.turnOffsets = storageState.turnOffsets.slice(newlySummarizedTurns);

    Object.assign(summaryState, next);
  }

  // 8. Return the final context.
  return {
    messages: finalMessages,
    inputTokens,
    droppedTurns: initial.droppedTurns,
    pendingTurns
  };
}

console.log(`Mini Meru started. Model: ${model}`);
console.log('Available commands: /new, /sessions, /restore <sessionId>, /exit');

const rl = createInterface({
  input: stdin,
  output: stdout
});

try {
  let activeSession = createSession();

  while (true) {
    const input = (await rl.question('\nYou: ')).trim();

    if (!input) continue;

    // Handle CLI commands.
    const parsedCommand = parseCommand(input);

    if (parsedCommand) {
      const { session, output, shouldExit } = await executeCommand(parsedCommand);

      activeSession = session ?? activeSession;

      outputRenderers[output.type](output.content);

      if (shouldExit) break;

      continue;
    }

    // Create a new conversation turn.
    const turnId = randomUUID();

    const persistMessage = createMessagePersister(
      activeSession.sessionId,
      turnId,
      activeSession.storageState
    );

    const userMessage = {
      role: 'user',
      content: input
    };

    await persistMessage(userMessage);

    activeSession.messages.push(userMessage);

    // Reset the summary budget for each user question.
    const summaryBudget = {
      remaining: MAX_SUMMARY_CALLS
    };

    // Execute the agent.
    const result = await runAgent({
      model,
      messages: activeSession.messages,
      llmClient: callLLM,
      contextBuilder: (params) => prepareContext(params, activeSession, summaryBudget, turnId),
      onMessage: persistMessage
    });

    activeSession.messages = result.messages;

    // Temporary debug logs.
    console.log('Session ID:', activeSession.sessionId);
    console.log('Storage state:', activeSession.storageState);
    console.log('Message count:', activeSession.messages.length);

    console.log('\nAgent: ', result.state.answer);
  }
} finally {
  rl.close();
}
