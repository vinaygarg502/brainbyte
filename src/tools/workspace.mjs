import { fileURLToPath } from 'node:url';
import { ToolError } from './tool-error.mjs';
import path from 'node:path';

export const WORKSPACE_ROOT = fileURLToPath(new URL('../../demo-app', import.meta.url));

export const ALLOWED_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.jsx', '.tsx']);

export function validateWorkspacePath(root, filePath) {
  const relativePath = path.relative(root, filePath);

  if (
    relativePath === '..' ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  ) {
    throw new ToolError('ACCESS_DENIED', 'Access denied: Invalid workspace path');
  }

  const segments = relativePath.split(path.sep);

  if (
    segments.some((segment) => segment.startsWith('.') || segment.toLowerCase() === 'node_modules')
  ) {
    throw new ToolError('ACCESS_DENIED', 'Access denied: Restricted path');
  }

  return relativePath;
}
