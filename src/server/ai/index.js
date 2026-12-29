import { AIError } from './AIClientInterface.js';
import { GeminiClient } from './clients/GeminiClient.js';
import { AIService } from './services/AIService.js';

// Compose on demand. Importing the AI layer never requires a key or starts a request.
export function createAIService({ client, env = process.env } = {}) {
  if (client !== undefined) return new AIService(client);
  const provider = env.AI_PROVIDER?.trim().toLowerCase() || 'gemini';
  if (provider !== 'gemini') {
    throw new AIError('CONFIGURATION', 'Unsupported AI_PROVIDER');
  }
  return new AIService(new GeminiClient({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL?.trim(),
  }));
}
