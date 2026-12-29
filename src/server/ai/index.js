import { GeminiClient } from './clients/GeminiClient.js';
import { AIService } from './services/AIService.js';

const client = new GeminiClient();
export const aiService = new AIService(client);
