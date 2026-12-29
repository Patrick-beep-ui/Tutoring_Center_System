/**
 * @typedef {{ text: string }} AIResponse
 *
 * @typedef {object} AIClientInterface
 * @property {(prompt: string, options: { signal: AbortSignal }) => Promise<AIResponse>} generate
 * Accepts a prepared prompt. Clients translate provider failures to AIError
 * and honor the signal during both the request and response read.
 */

export class AIError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AIError';
    this.code = code;
  }
}
