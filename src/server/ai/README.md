# Server AI integration

`index.js` injects `GeminiClient` into `AIService` and exports `aiService`.
The client reads `GEMINI_API_KEY` and `GEMINI_MODEL` (bare model ID) on the server
when called. Importing the service requires no credentials.

`aiService.run(prompt, timeout = 30)` delegates to `client.generate(prompt, timeout)`.
Timeouts are in seconds. The result contains text and optional model version,
response ID and usage metadata.

Run `npm test -- src/server/tests/ai` for offline tests.
