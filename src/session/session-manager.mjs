import { randomUUID } from 'node:crypto';
import { readCheckpoint, readConversation } from '../storage/conversation-store.mjs';

export function createSession() {
  return {
    sessionId: randomUUID(),

    messages: [],

    summaryState: {
      summary: '',
      summarizedTurnCount: 0,
      historyStartTurn: 0
    },

    storageState: {
      currentByteOffset: 0,
      turnOffsets: []
    }
  };
}

export async function restoreSession(sessionId) {
  const checkpoint = await readCheckpoint(sessionId);

  const byteOffset = checkpoint?.byteOffset ?? 0;

  const { records, storageState } = await readConversation(sessionId, byteOffset);

  const messages = records.map((record) => record.message);

  const summarizedTurnCount = checkpoint?.summarizedTurnCount ?? 0;

  const summaryState = {
    summary: checkpoint?.summary ?? '',
    summarizedTurnCount,
    historyStartTurn: byteOffset > 0 ? summarizedTurnCount : 0
  };

  const localSummarizedTurnCount = summaryState.summarizedTurnCount - summaryState.historyStartTurn;

  storageState.turnOffsets = storageState.turnOffsets.slice(localSummarizedTurnCount);

  return {
    sessionId,
    messages,
    summaryState,
    storageState
  };
}
