const toolRegistry = new Map();

export function registerTool(definition, handler) {
  const toolName = definition?.function?.name;

  // Validate tool name
  if (typeof toolName !== 'string' || !toolName.trim()) {
    throw new Error('Invalid tool name');
  }

  // Validate handler
  if (typeof handler !== 'function') {
    throw new Error(`Invalid handler for tool: ${toolName}`);
  }

  // Prevent duplicate registration
  if (toolRegistry.has(toolName)) {
    throw new Error(`Tool already registered: ${toolName}`);
  }

  // Register tool
  toolRegistry.set(toolName, { definition, handler });
}

export function getTool(toolName) {
  return toolRegistry.get(toolName);
}

export function getToolDefinitions() {
  return Array.from(toolRegistry.values()).map((tool) => tool.definition);
}
