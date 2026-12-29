/**
 * @typedef {object} AIResponse
 * @property {string} text
 * @property {string} [modelVersion]
 * @property {string} [responseId]
 * @property {Record<string, unknown>} [usageMetadata]
 *
 * @typedef {object} AIClientInterface
 * @property {(prompt: string, timeout?: number) => Promise<AIResponse>} generate Timeout in seconds.
 */
export {};
