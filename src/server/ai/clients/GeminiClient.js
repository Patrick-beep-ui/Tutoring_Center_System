/** @typedef {import('../AIClientInterface.js').AIClientInterface} AIClientInterface */
/** @implements {AIClientInterface} */
export class GeminiClient {
  /** @param {string} prompt */
  async generate(prompt, timeout = 30) {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const model = process.env.GEMINI_MODEL?.trim();
    if (!apiKey || !model || !/^[a-zA-Z0-9._-]+$/.test(model)) {
      throw new Error('Set GEMINI_API_KEY and GEMINI_MODEL (bare model ID)');
    }
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Expected a non-empty prompt');
    const ms = timeout * 1000;
    if (!Number.isFinite(timeout) || ms < 1 || ms > 2147483647) {
      throw new Error('Invalid timeout in seconds');
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: AbortSignal.timeout(Math.round(ms)),
      }
    ).catch(error => {
      if (error.name === 'TimeoutError') throw error;
      throw new Error('Could not reach Gemini');
    });
    if (!response.ok) throw new Error(`Gemini returned HTTP ${response.status}`);

    const data = await response.json().catch(error => {
      if (error instanceof SyntaxError) throw new Error('Invalid JSON from Gemini');
      throw error;
    });
    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts;
    if (candidate?.finishReason !== 'STOP' || !Array.isArray(parts)) {
      throw new Error('Gemini generation was blocked or incomplete');
    }
    const text = parts
      .filter(part => !part?.thought && typeof part?.text === 'string')
      .map(part => part.text)
      .join('');
    if (!text.trim()) throw new Error('Missing generated text');

    const { modelVersion, responseId, usageMetadata } = data;
    return { text, modelVersion, responseId, usageMetadata };
  }
}
