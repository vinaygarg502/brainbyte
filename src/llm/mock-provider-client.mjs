async function requestProvider({ messages }) {
  const lastMessage = messages.at(-1);

  // Case 1: Direct answer without tools
  if (lastMessage.role === 'user' && lastMessage.content === 'What is a JavaScript closure?') {
    return {
      reply: {
        text: 'A closure allows a function to access its lexical scope.'
      }
    };
  }

  // Case 2: Answer after tool execution
  if (lastMessage.role === 'tool') {
    const result = JSON.parse(lastMessage.content);

    return {
      reply: {
        text: result.ok ? 'File read successfully.' : 'Unable to read the file.'
      }
    };
  }

  // Case 3: Request tool execution
  return {
    reply: {
      text: '',
      actions: [
        {
          id: 'call_1',
          tool: 'read_file',
          input: { filePath: 'calculator.js' }
        }
      ]
    }
  };
}

export async function mockProviderClient(model, messages, tools) {
  const response = await requestProvider({
    model,
    messages,
    tools
  });

  // Convert provider response to our common contract
  return {
    message: {
      role: 'assistant',
      content: response.reply.text,
      tool_calls: (response.reply.actions ?? []).map((action) => ({
        id: action.id,
        function: {
          name: action.tool,
          arguments: action.input
        }
      }))
    }
  };
}
