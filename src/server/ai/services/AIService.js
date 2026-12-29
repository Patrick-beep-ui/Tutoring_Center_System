import { AIError } from '../AIClientInterface.js';

export class AIService {
  /** @param {import('../AIClientInterface.js').AIClientInterface} client */
  constructor(client) {
    if (typeof client?.generate !== 'function') {
      throw new TypeError('AI client must implement generate()');
    }
    this.client = client;
  }

  async run(prompt, { timeoutMs = 30000 } = {}) {
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw new AIError('INVALID_PROMPT', 'Expected a non-empty prompt');
    }
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647) {
      throw new AIError('INVALID_TIMEOUT', 'Expected a positive timeout in milliseconds');
    }

    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const result = await this.client.generate(prompt, { signal });
      if (typeof result?.text !== 'string' || !result.text.trim()) {
        throw new AIError('INVALID_RESPONSE', 'AI client returned no usable text');
      }
      return { text: result.text };
    } catch (error) {
      if (signal.aborted) throw new AIError('TIMEOUT', 'AI request timed out');
      if (error instanceof AIError) throw error;
      throw new AIError('PROVIDER_ERROR', 'AI request failed');
    }
  }
}
