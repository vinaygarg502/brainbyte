export class ToolError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ToolError';
    this.code = code;
  }
}

export function toPublicToolError(error) {
  if (
    (error instanceof ToolError && error.code === 'ACCESS_DENIED') ||
    ['EACCES', 'EPERM'].includes(error?.code)
  ) {
    return {
      code: 'ACCESS_DENIED',
      message: 'This operation is not permitted.'
    };
  }
  if (error?.code === 'ENOENT') {
    return {
      code: 'FILE_UNAVAILABLE',
      message: 'The requested file is unavailable.'
    };
  }

  return {
    code: 'TOOL_EXECUTION_FAILED',
    message: 'The requested operation could not be completed.'
  };
}
