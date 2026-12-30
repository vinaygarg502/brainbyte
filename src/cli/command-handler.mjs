import { createSession, restoreSession } from '../session/session-manager.mjs';
import { listSessions } from '../storage/conversation-store.mjs';

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const commandRegistry = new Map([
  ['/new', handleNewSession],
  ['/exit', handleExit],
  ['/sessions', handleListSessions],
  ['/restore', handleRestoreSession]
]);

async function handleRestoreSession(args) {
  if (args.length !== 1) {
    return createErrorResponse('The /restore command expects exactly one session ID.');
  }

  const sessionId = args[0].toLowerCase();

  if (!UUID_V4_PATTERN.test(sessionId)) {
    return createErrorResponse('Invalid session ID format.');
  }

  try {
    const session = await restoreSession(sessionId);

    return {
      session,
      output: {
        type: 'text',
        content: `Session restored successfully. Session ID: ${sessionId}`
      },
      shouldExit: false
    };
  } catch (error) {
    if (error.code === 'ENOENT') {
      return createErrorResponse('Session not found.');
    }

    if (error instanceof SyntaxError) {
      return createErrorResponse(
        'Unable to restore session. The stored session data is corrupted.'
      );
    }

    throw error;
  }
}

function handleNewSession(args) {
  if (args.length > 0) {
    return createErrorResponse('The /new command does not accept arguments.');
  }

  const session = createSession();

  return {
    session,
    output: {
      type: 'text',
      content: 'New session created successfully.'
    },
    shouldExit: false
  };
}

function handleExit(args) {
  if (args.length > 0) {
    return createErrorResponse('The /exit command does not accept arguments.');
  }

  return {
    output: {
      type: 'text',
      content: 'Session closed. Goodbye!'
    },
    shouldExit: true
  };
}
export async function handleListSessions(args) {
  if (args.length > 0) {
    return createErrorResponse('The /sessions command does not accept arguments.');
  }
  const sessions = await listSessions();
  if (!sessions.length) {
    return {
      output: {
        type: 'text',
        content: 'No sessions found.'
      },
      shouldExit: false
    };
  }

  return {
    output: {
      type: 'table',
      content: sessions
    },
    shouldExit: false
  };
}

function createErrorResponse(message) {
  return {
    output: {
      type: 'error',
      content: message
    },
    shouldExit: false
  };
}

export function parseCommand(input) {
  const normalisedInput = input.trim();
  if (!normalisedInput.startsWith('/')) {
    return null;
  }
  const words = normalisedInput.split(/\s+/);
  const [command, ...args] = words;

  if (commandRegistry.has(command)) {
    return {
      command,
      args
    };
  }
  return {
    error: 'Unknown command'
  };
}

export async function executeCommand(parsedCommand) {
  // Handle parsing errors
  const { command, args, error } = parsedCommand;
  if (error) {
    return createErrorResponse(error);
  }
  const handler = commandRegistry.get(command);

  if (!handler) {
    return createErrorResponse(`Handler does not exist for ${command}`);
  }
  try {
    return await handler(args);
  } catch (error) {
    return createErrorResponse(error.message);
  }

  // Extract command and arguments

  // Retrieve handler from registry

  // Execute handler

  // Return structured response
}
