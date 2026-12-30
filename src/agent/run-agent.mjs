import { dispatchTool } from '../tools/dispatcher.mjs';
import { toPublicToolError } from '../tools/tool-error.mjs';
import { getToolDefinitions } from '../tools/registry.mjs';
import { retry } from '../utils/retry.mjs';

const MAX_LLM_CALLS = 6;
const MAX_TOOL_CALLS = 10;

function buildTerminationAnswer(agentState) {
  const successfulCalls = agentState.toolResults.filter((tool) => tool.result.ok === true).length;

  const failedCalls = agentState.toolResults.filter((tool) => tool.result.ok === false).length;

  const reasons = {
    LLM_EXECUTION_BUDGET_EXHAUSTED: 'The LLM execution budget was exhausted.',
    TOOL_EXECUTION_BUDGET_EXHAUSTED: 'The tool execution budget was exhausted.'
  };

  const reason = reasons[agentState.terminationReason] ?? 'Agent execution was terminated.';

  return [
    reason,
    '',
    `LLM requests attempted: ${agentState.llmCalls}`,
    `Tool executions attempted: ${agentState.toolCalls}`,
    `Successful executions: ${successfulCalls}`,
    `Failed executions: ${failedCalls}`,
    `Pending tool calls: ${agentState.pendingToolCalls.length}`,
    '',
    'The available tool results are included in the execution report.',
    'Task completion has not been confirmed.'
  ].join('\n');
}

function getToolCallFingerprint(toolCallFunction) {
  // Generate a consistent fingerprint using
  // tool name and arguments
  return `${toolCallFunction.name}:${JSON.stringify(toolCallFunction.arguments)}`;
}

function isValidToolCall(toolCall) {
  const name = toolCall?.function?.name;
  const args = toolCall?.function?.arguments;

  return (
    typeof name === 'string' &&
    name.trim().length > 0 &&
    args !== null &&
    typeof args === 'object' &&
    !Array.isArray(args)
  );
}

function isValidAssistantMessage(message) {
  // 1. Validate message structure
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return false;
  }

  // 2. Validate role and content type
  if (message.role !== 'assistant' || typeof message.content !== 'string') {
    return false;
  }

  // 3. Normalize missing tool calls
  const toolCalls = message.tool_calls === undefined ? [] : message.tool_calls;

  // 4. Validate tool calls
  if (!Array.isArray(toolCalls) || !toolCalls.every(isValidToolCall)) {
    return false;
  }

  // 5. If no tools are requested, a non-empty answer is required
  if (toolCalls.length === 0 && !message.content.trim()) {
    return false;
  }

  return true;
}

function createMessageHandler(conversationMessages, onMessage) {
  return async function (message) {
    await onMessage?.(message);
    conversationMessages.push(message);
  };
}

export async function runAgent({ model, messages, llmClient, contextBuilder, onMessage }) {
  if (typeof llmClient !== 'function') {
    throw new TypeError('A valid LLM client function is required.');
  }

  if (typeof model !== 'string' || !model.trim()) {
    throw new TypeError('A valid model name is required.');
  }

  if (!Array.isArray(messages) || messages.length === 0) {
    throw new TypeError('A non-empty messages array is required.');
  }
  const conversationMessages = [...messages];

  const addMessage = createMessageHandler(conversationMessages, onMessage);
  const agentState = {
    toolCalls: 0,
    llmCalls: 0,
    terminationReason: null,
    status: 'RUNNING',
    toolResults: [],
    answer: null,
    pendingToolCalls: []
  };
  const executedFingerprints = new Set();

  while (agentState.status === 'RUNNING') {
    if (agentState.llmCalls >= MAX_LLM_CALLS) {
      agentState.status = 'FINALIZING';
      agentState.terminationReason = 'LLM_EXECUTION_BUDGET_EXHAUSTED';
      break;
    }
    let result;
    let tools;
    let contextMessages = conversationMessages;

    try {
      tools = getToolDefinitions();

      if (contextBuilder) {
        const context = await contextBuilder({ model, messages: conversationMessages, tools });

        contextMessages = context.messages;
        console.log('Context usage:', {
          totalMessages: conversationMessages.length,
          selectedMessages: contextMessages.length,
          estimatedTokens: context.inputTokens,
          droppedTurns: context.droppedTurns
        });
      }
    } catch (error) {
      console.error('Context preparation failed:', error);

      agentState.status = 'FAILED';
      agentState.terminationReason = 'CONTEXT_PREPARATION_FAILED';
      agentState.answer = 'Unable to prepare the conversation context.';

      break;
    }

    try {
      result = await retry(
        () => {
          agentState.llmCalls++;

          return llmClient(model, contextMessages, tools);
        },
        {
          maxAttempts: Math.min(3, MAX_LLM_CALLS - agentState.llmCalls),
          baseDelayMs: 1000,
          shouldRetry: (error) => error?.retryable === true
        }
      );
    } catch (error) {
      console.error('LLM request failed:', error);

      agentState.status = 'FAILED';
      agentState.terminationReason = 'LLM_REQUEST_FAILED';
      agentState.answer = 'Unable to communicate with the AI model. Please try again.';

      break;
    }

    const assistantMessage = result?.message;
    if (!isValidAssistantMessage(assistantMessage)) {
      agentState.status = 'FAILED';
      agentState.terminationReason = 'INVALID_LLM_RESPONSE';
      agentState.answer = 'The AI model returned an invalid response';

      break;
    }
    console.log(`\nLLM iteration: ${agentState.llmCalls}`);

    console.dir(assistantMessage, { depth: null });

    await addMessage(assistantMessage);

    const toolCalls = assistantMessage.tool_calls ?? [];

    if (toolCalls.length === 0) {
      agentState.status = 'COMPLETED';
      agentState.answer = assistantMessage.content;
      agentState.terminationReason = 'FINAL_ANSWER_RECEIVED';

      break;
    }

    for (const toolCall of toolCalls) {
      const toolCallFunction = toolCall.function;
      const currentFingerprint = getToolCallFingerprint(toolCallFunction);

      if (executedFingerprints.has(currentFingerprint)) {
        console.log('Duplicate tool call rejected:', currentFingerprint);
        await addMessage({
          role: 'tool',
          tool_name: toolCallFunction.name,
          content: JSON.stringify({
            arguments: toolCallFunction.arguments,
            ok: false,
            error: {
              code: 'DUPLICATE_TOOL_CALL',
              message: 'This tool call has already been attempted. Refer to its previous result.'
            }
          })
        });

        continue;
      }
      if (agentState.toolCalls >= MAX_TOOL_CALLS) {
        agentState.pendingToolCalls.push(toolCall);
        await addMessage({
          role: 'tool',
          tool_name: toolCallFunction.name,
          content: JSON.stringify({
            arguments: toolCallFunction.arguments,
            ok: false,
            error: {
              code: 'TOOL_BUDGET_EXHAUSTED',
              message: 'Tool execution was deferred because the execution budget was exhausted.'
            }
          })
        });
        continue;
      }
      let toolResult;

      try {
        executedFingerprints.add(currentFingerprint);
        agentState.toolCalls++;
        const data = await dispatchTool(toolCallFunction);

        toolResult = {
          ok: true,
          data
        };
      } catch (error) {
        console.error('Tool execution failed:', error);

        toolResult = {
          ok: false,
          error: toPublicToolError(error)
        };
      }

      // Maintain application execution state
      agentState.toolResults.push({
        id: toolCall.id,
        name: toolCallFunction.name,
        arguments: toolCallFunction.arguments,
        result: toolResult
      });

      // Maintain LLM conversation context
      await addMessage({
        role: 'tool',
        tool_name: toolCallFunction.name,
        content: JSON.stringify({
          arguments: toolCallFunction.arguments,
          ...toolResult
        })
      });
    }

    if (agentState.toolCalls >= MAX_TOOL_CALLS) {
      // Transition to finalization
      agentState.status = 'FINALIZING';
      agentState.terminationReason = 'TOOL_EXECUTION_BUDGET_EXHAUSTED';
      break;
    }
  }

  if (agentState.status === 'FINALIZING') {
    agentState.answer = buildTerminationAnswer(agentState);
    agentState.status = 'TERMINATED';
  }

  return {
    state: agentState,
    messages: conversationMessages
  };
}
