import { appendFile, mkdir, readFile, writeFile, rename, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline/promises';

const CONVERSATION_DIR = fileURLToPath(new URL('../../data/conversations/', import.meta.url));

export async function appendMessage(record) {
  const { sessionId } = record;

  await mkdir(CONVERSATION_DIR, { recursive: true });

  const filePath = path.join(CONVERSATION_DIR, `${sessionId}.jsonl`);

  const data = JSON.stringify(record) + '\n';

  await appendFile(filePath, data, 'utf8');
  return Buffer.byteLength(data, 'utf8');
}

export async function readConversation(sessionId, byteOffset = 0) {
  if (!Number.isSafeInteger(byteOffset) || byteOffset < 0) {
    throw new RangeError('Invalid byte offset.');
  }

  const filePath = path.join(CONVERSATION_DIR, `${sessionId}.jsonl`);

  const stream = createReadStream(filePath, {
    start: byteOffset,
    encoding: 'utf8'
  });

  const rl = createInterface({
    input: stream,
    crlfDelay: Infinity
  });

  const records = [];

  const storageState = {
    currentByteOffset: byteOffset,
    turnOffsets: []
  };

  try {
    for await (const line of rl) {
      const record = JSON.parse(line);

      if (record.message.role === 'user') {
        storageState.turnOffsets.push(storageState.currentByteOffset);
      }

      const bytesRead = Buffer.byteLength(line + '\n', 'utf8');

      storageState.currentByteOffset += bytesRead;

      records.push(record);
    }

    return {
      records,
      storageState
    };
  } finally {
    rl.close();
    stream.destroy();
  }
}

export function createMessagePersister(sessionId, turnId, storageState) {
  return async function (message) {
    const messageId = randomUUID();
    const timestamp = new Date().toISOString();
    const bytesWritten = await appendMessage({ sessionId, turnId, messageId, timestamp, message });

    if (message.role === 'user') {
      storageState.turnOffsets.push(storageState.currentByteOffset);
    }
    storageState.currentByteOffset += bytesWritten;
  };
}

export async function saveCheckpoint(checkpoint) {
  const { sessionId } = checkpoint;
  const filePath = path.join(CONVERSATION_DIR, `${sessionId}.checkpoint.json`);

  const tempPath = `${filePath}.tmp`;

  await mkdir(CONVERSATION_DIR, { recursive: true });

  await writeFile(tempPath, JSON.stringify(checkpoint), 'utf8');
  await rename(tempPath, filePath);
}

export async function readCheckpoint(sessionId) {
  const filePath = path.join(CONVERSATION_DIR, `${sessionId}.checkpoint.json`);

  try {
    const content = await readFile(filePath, 'utf8');
    return JSON.parse(content);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export async function listSessions() {
  try {
    const files = await readdir(CONVERSATION_DIR, {
      withFileTypes: true
    });

    const sessionIds = files
      .filter((file) => file.isFile() && file.name.endsWith('.jsonl'))
      .map((file) => path.basename(file.name, '.jsonl'));

    const sessions = [];

    for (const sessionId of sessionIds) {
      try {
        const filePath = path.join(CONVERSATION_DIR, `${sessionId}.jsonl`);
        const fileStats = await stat(filePath);
        const title = await getSessionTitle(sessionId);

        sessions.push({
          sessionId,
          title,
          updatedAt: fileStats.mtime
        });
      } catch (error) {
        console.warn(`Skipping session ${sessionId}: ${error.message}`);
      }
    }

    return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function getSessionTitle(sessionId) {
  const filePath = path.join(CONVERSATION_DIR, `${sessionId}.jsonl`);

  const stream = createReadStream(filePath, {
    encoding: 'utf8'
  });

  const rl = createInterface({
    input: stream,
    crlfDelay: Infinity
  });

  try {
    for await (const line of rl) {
      const record = JSON.parse(line);

      if (record.message.role === 'user') {
        return record.message.content.slice(0, 60);
      }
    }

    return 'Untitled Session';
  } finally {
    rl.close();
    stream.destroy();
  }
}
