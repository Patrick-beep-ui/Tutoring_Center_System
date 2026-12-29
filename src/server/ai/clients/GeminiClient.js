import { AIError } from '../AIClientInterface.js';

/** @typedef {import('../AIClientInterface.js').AIClientInterface} AIClientInterface */
/** @implements {AIClientInterface} */
export class GeminiClient {
  #apiKey;

  constructor({ apiKey, model, fetchImpl = globalThis.fetch }) {
    if (!apiKey?.trim() || !/^[a-zA-Z0-9._-]+$/.test(model ?? '')) {
      throw new AIError('CONFIGURATION', 'Set GEMINI_API_KEY and GEMINI_MODEL (bare model ID)');
    }
    this.#apiKey = apiKey.trim();
    this.url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    this.fetch = fetchImpl;
  }

  async generate(prompt, { signal }) {
    let response;
    try {
      response = await this.fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.#apiKey },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] }),
        signal,
      });
    } catch {
      throw new AIError('PROVIDER_ERROR', 'Could not reach the AI provider');
    }
    if (!response.ok) {
      throw new AIError('PROVIDER_ERROR', `AI provider returned HTTP ${response.status}`);
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new AIError('INVALID_RESPONSE', 'AI provider returned malformed JSON');
    }
    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts;
    if (candidate?.finishReason !== 'STOP' || !Array.isArray(parts)) {
      throw new AIError('INVALID_RESPONSE', 'AI generation was blocked or incomplete');
    }
    const text = parts
      .filter(part => !part?.thought && typeof part?.text === 'string')
      .map(part => part.text)
      .join('');
    if (!text.trim()) throw new AIError('INVALID_RESPONSE', 'Missing generated text');
    return { text };
  }
}
