import path from 'node:path';
import { ToolError } from './tool-error.mjs';
import { opendir, realpath, stat, lstat } from 'node:fs/promises';
import { validateWorkspacePath, WORKSPACE_ROOT, ALLOWED_EXTENSIONS } from './workspace.mjs';

const MAX_DEPTH = 5;
const MAX_FILES = 100;
const MAX_SCANNED_ENTRIES = 1000;

export const listFilesDefinition = {
  type: 'function',
  function: {
    name: 'list_files',
    description:
      'Discover source code files within the authorized project workspace. Use this tool when you need to explore the project structure or locate files before reading them',
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          minLength: 1,
          description:
            'Directory path relative to the authorized workspace. Use "." to list files from the workspace root.'
        }
      },
      required: ['directory'],
      additionalProperties: false
    }
  }
};

async function traverseDirectory(root, currentDirectory, state, depth) {
  const actualDirectory = await realpath(currentDirectory);

  validateWorkspacePath(root, actualDirectory);

  const entries = await opendir(actualDirectory);

  for await (const entry of entries) {
    if (state.files.length >= MAX_FILES || state.scannedEntries >= MAX_SCANNED_ENTRIES) {
      state.truncated = true;
      return;
    }

    state.scannedEntries += 1;

    if (entry.name.startsWith('.') || entry.name.toLowerCase() === 'node_modules') {
      continue;
    }

    if (entry.isSymbolicLink()) {
      continue;
    }
    const entryPath = path.join(currentDirectory, entry.name);
    const relativeFilePath = validateWorkspacePath(root, entryPath);

    if (entry.isDirectory()) {
      if (depth >= MAX_DEPTH) {
        state.truncated = true;
        continue;
      }
      await traverseDirectory(root, entryPath, state, depth + 1);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    if (!ALLOWED_EXTENSIONS.has(path.extname(entry.name))) {
      continue;
    }

    state.files.push(relativeFilePath);
  }
}

export async function listFiles({ directory }) {
  if (path.isAbsolute(directory)) {
    throw new ToolError('ACCESS_DENIED', 'Absolute paths are not allowed');
  }

  const root = await realpath(WORKSPACE_ROOT);
  const target = path.resolve(root, directory);

  validateWorkspacePath(root, target);

  const targetStats = await lstat(target);

  if (targetStats.isSymbolicLink()) {
    throw new ToolError('ACCESS_DENIED', 'Symbolic links are not allowed');
  }

  const actualPath = await realpath(target);
  const relativePath = validateWorkspacePath(root, actualPath);

  const stats = await stat(actualPath);

  if (!stats.isDirectory()) {
    throw new Error('The requested path is not a directory');
  }
  const state = {
    files: [],
    scannedEntries: 0,
    truncated: false
  };

  await traverseDirectory(root, actualPath, state, 0);
  return {
    directory: relativePath || '.',
    files: state.files,
    truncated: state.truncated
  };
}
