const RETRYABLE_HTTP_STATUSES = new Set([408, 502, 503, 504]);

const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET'
]);

const CONTEXT_WINDOW = 4096;
const MAX_OUTPUT_TOKENS = 1024;
const SUMMARY_RESERVED_TOKENS = 512;

const MODEL_CONTEXT_WINDOW = CONTEXT_WINDOW + SUMMARY_RESERVED_TOKENS;

export async function callLLM(
  model,
  messages,
  tools,
  timeoutMs = 60_000,
  { maxOutputTokens = MAX_OUTPUT_TOKENS } = {}
) {
  try {
    const response = await fetch('http://localhost:11434/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model,
        stream: false,
        messages,
        tools,
        options: {
          num_ctx: MODEL_CONTEXT_WINDOW,
          num_predict: maxOutputTokens
        }
      })
    });

    if (!response.ok) {
      const error = new Error(await response.text());

      error.status = response.status;
      error.retryable = RETRYABLE_HTTP_STATUSES.has(response.status);

      throw error;
    }

    const result = await response.json();

    console.log('Token usage:', {
      messages: messages.length,
      inputTokens: result.prompt_eval_count,
      outputTokens: result.eval_count
    });

    return result;
  } catch (error) {
    const networkCode = error?.cause?.code ?? error?.code;

    if (error?.name === 'TimeoutError' || RETRYABLE_NETWORK_CODES.has(networkCode)) {
      const requestError = new Error('Temporary LLM communication failure.', { cause: error });

      requestError.retryable = true;

      throw requestError;
    }

    throw error;
  }
}
