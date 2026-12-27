import Ajv from 'ajv';
import { getTool } from './registry.mjs';

const ajv = new Ajv({
  strict: true,
  allErrors: true,
  coerceTypes: false
});
const allowedTools = new Set(['read_file', 'list_files']);

export async function dispatchTool(toolCall) {
  const toolName = toolCall?.name;
  const args = toolCall?.arguments;

  // Validate tool call
  if (typeof toolName !== 'string' || !toolName.trim()) {
    throw new Error('Invalid tool call');
  }

  // Check authorization
  if (!allowedTools.has(toolName)) {
    throw new Error(`Unauthorized tool: ${toolName}`);
  }

  // Retrieve registered tool
  const tool = getTool(toolName);

  if (!tool) {
    throw new Error(`Unknown tool: ${toolName}`);
  }

  // Retrieve argument schema
  const schema = tool.definition.function.parameters;

  if (!schema || schema.type !== 'object') {
    throw new Error(`Invalid schema for tool: ${toolName}`);
  }

  // Compile or retrieve cached validator
  const validate = ajv.compile(schema);

  // Only synchronous validation is supported
  if (validate.$async) {
    throw new Error('Asynchronous schemas are not supported');
  }

  // Validate arguments
  if (!validate(args)) {
    throw new Error(`Invalid arguments for ${toolName}: ${ajv.errorsText(validate.errors)}`);
  }

  // Execute handler
  return await tool.handler(args);
}
