import { setTimeout as sleep } from 'node:timers/promises';

export async function retry(
  operation,
  { maxAttempts = 3, baseDelayMs = 1000, shouldRetry = () => false } = {}
) {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new TypeError('maxAttempts must be a positive integer');
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt === maxAttempts || !shouldRetry(error)) {
        throw error;
      }
      const delay = baseDelayMs * 2 ** (attempt - 1);
      console.log(`Attempt ${attempt} failed. Retrying in ${delay}ms.`);

      await sleep(delay);
    }
  }
}
