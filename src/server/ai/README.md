# Server AI integration

The composition root is `src/server/ai/index.js`. Importing it does not contact a provider.
No routes, product modules, prompt templates or database changes are required.

- `AIClientInterface.js` defines the client contract and shared error type.
- `services/AIService.js` accepts an injected client. Its `run(prompt, { timeoutMs })`
  method accepts a prepared string, defaults to 30 seconds and returns `{ text }`.
- `clients/GeminiClient.js` handles provider-specific requests and responses.
- `prompts/` is reserved for template binding. `modules/` is reserved for product logic.
  A future module receives the service through the composition root.

## Configuration

Set the following on the server only, in the local environment or Railway service.
Leave them unset until the application actually uses AI.

| Variable | Meaning |
| --- | --- |
| AI_PROVIDER | Defaults to gemini. Only registered provider for now. |
| GEMINI_API_KEY | Server secret. Never commit it or expose it through Vite. |
| GEMINI_MODEL | Bare text model ID available to the account, without the models/ prefix. |

After environment loading, `createAIService()` constructs the configured service.
For tests or an alternative implementation, `createAIService({ client })` bypasses
provider configuration. A client implements `generate(prompt, { signal })`, honors
cancellation, and returns a promise resolving to an object with nonempty text.
Additional providers can be registered in the composition root without editing AIService.

Callers can inspect AIError.code for CONFIGURATION, INVALID_PROMPT, INVALID_TIMEOUT,
TIMEOUT, PROVIDER_ERROR or INVALID_RESPONSE. Partial generations are rejected.
Run `npm test -- src/server/tests/ai` without network access or credentials.
