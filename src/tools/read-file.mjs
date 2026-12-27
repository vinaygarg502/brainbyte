import path from 'node:path';
import { realpath, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { WORKSPACE_ROOT, ALLOWED_EXTENSIONS, validateWorkspacePath } from './workspace.mjs';
import { ToolError } from './tool-error.mjs';

function validateReadableFile(root, targetPath) {
  // 1. Call validateWorkspacePath()
  // 2. Reject empty relative path
  // 3. Validate file extension
  // 4. Return relative path
  const relativePath = validateWorkspacePath(root, targetPath);

  if (!relativePath) {
    throw new ToolError('ACCESS_DENIED', 'Access denied: Expected a file path');
  }

  if (!ALLOWED_EXTENSIONS.has(path.extname(relativePath))) {
    throw new ToolError('ACCESS_DENIED', 'Access denied: Unsupported file type');
  }

  return relativePath;
}

export const readFileDefinition = {
  type: 'function',
  function: {
    name: 'read_file',
    description: 'Read a source code file inside the authorized project workspace',
    parameters: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          minLength: 1,
          description: 'Path relative to the authorized workspace'
        }
      },
      required: ['filePath'],
      additionalProperties: false
    }
  }
};

const MAX_FILE_SIZE = 16 * 1024; // 16 KB

export async function readFile({ filePath }) {
  if (path.isAbsolute(filePath)) {
    throw new Error('Absolute paths are not allowed');
  }

  const root = await realpath(WORKSPACE_ROOT);
  const target = path.resolve(root, filePath);

  validateReadableFile(root, target);

  const actualPath = await realpath(target);
  const relativePath = validateReadableFile(root, actualPath);

  const file = await open(
    actualPath,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  );

  try {
    const stats = await file.stat();

    if (!stats.isFile()) {
      throw new Error('Not a regular file');
    }

    if (stats.size > MAX_FILE_SIZE) {
      throw new Error('File size limit exceeded');
    }

    const buffer = Buffer.alloc(MAX_FILE_SIZE + 1);
    let totalBytes = 0;

    while (totalBytes < buffer.length) {
      const { bytesRead } = await file.read(
        buffer,
        totalBytes,
        buffer.length - totalBytes,
        totalBytes
      );

      if (bytesRead === 0) break;

      totalBytes += bytesRead;
    }

    if (totalBytes > MAX_FILE_SIZE) {
      throw new Error('File size limit exceeded');
    }

    return {
      filePath: relativePath,
      content: buffer.subarray(0, totalBytes).toString('utf8')
    };
  } finally {
    await file.close();
  }
}
