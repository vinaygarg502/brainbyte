import { countChatTokens } from './token-counter.mjs';

export function groupConversationTurns(messages) {
  const messagesByTurns = {
    systemMessages: [],
    turns: []
  };

  let currentTurn = [];

  for (const message of messages) {
    if (message.role === 'system') {
      messagesByTurns.systemMessages.push(message);
      continue;
    }

    if (message.role === 'user' && currentTurn.length > 0) {
      messagesByTurns.turns.push(currentTurn);
      currentTurn = [];
    }

    currentTurn.push(message);
  }

  if (currentTurn.length > 0) {
    messagesByTurns.turns.push(currentTurn);
  }

  return messagesByTurns;
}

export async function buildContext({ modelId, messages, tools, maxInputTokens = 3072 }) {
  if (!Number.isSafeInteger(maxInputTokens) || maxInputTokens <= 0) {
    throw new RangeError('maxInputTokens must be a positive integer');
  }

  const { systemMessages, turns } = groupConversationTurns(messages);

  let start = 0;

  while (true) {
    const context = [...systemMessages, ...turns.slice(start).flat()];

    const inputTokens = await countChatTokens(modelId, context, tools);

    if (inputTokens <= maxInputTokens) {
      return {
        messages: context,
        inputTokens,
        droppedTurns: start
      };
    }

    if (start >= turns.length - 1) {
      throw new RangeError(
        `Required context needs ${inputTokens} estimated tokens. Budget is ${maxInputTokens}.`
      );
    }
    start++;
  }
}
