import { AutoTokenizer } from '@huggingface/transformers';

const tokenizerMap = new Map();
export async function getTokenizer(modelId) {
  if (tokenizerMap.has(modelId)) {
    return tokenizerMap.get(modelId);
  }
  const tokenizerPromise = AutoTokenizer.from_pretrained(modelId).catch((error) => {
    tokenizerMap.delete(modelId);
    throw error;
  });

  tokenizerMap.set(modelId, tokenizerPromise);
  return tokenizerPromise;
}

export async function countChatTokens(modelId, messages, tools) {
  // Your implementation
  const tokenizer = await getTokenizer(modelId);

  const result = tokenizer.apply_chat_template(messages, {
    tokenize: true,
    add_generation_prompt: true,
    return_tensor: false,
    tools
  });
  return result.input_ids.length;
}
