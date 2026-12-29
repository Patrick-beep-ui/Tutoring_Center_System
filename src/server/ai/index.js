import { GeminiClient } from './clients/GeminiClient.js';
import { AIService } from './services/AIService.js';

// Compose on demand so importing the AI layer never requires credentials.
export function createAIService({ client, env = process.env } = {}) {
  const aiClient = client ?? new GeminiClient({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL?.trim(),
  });
  return new AIService(aiClient);
}
