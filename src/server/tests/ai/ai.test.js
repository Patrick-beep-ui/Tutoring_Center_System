// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiService } from '../../ai/index.js';
import { AIService } from '../../ai/services/AIService.js';

it('delegates to the injected client with a timeout in seconds', async () => {
  const result = { text: 'answer', responseId: 'id' };
  const client = { generate: vi.fn().mockResolvedValue(result) };
  const service = new AIService(client);
  expect(await service.run('first')).toBe(result);
  expect(client.generate).toHaveBeenCalledWith('first', 30);
  await service.run('second', 5);
  expect(client.generate).toHaveBeenCalledWith('second', 5);
});

describe('Gemini integration', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.stubEnv('GEMINI_API_KEY', 'test-only');
    vi.stubEnv('GEMINI_MODEL', 'test-model');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('reads credentials only when called', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    vi.resetModules();
    const { aiService } = await import('../../ai/index.js');
    await expect(aiService.run('input')).rejects.toThrow(/GEMINI_API_KEY/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects empty input and invalid timeouts before sending', async () => {
    await expect(aiService.run(' ')).rejects.toThrow(/prompt/);
    await expect(aiService.run('input', 0)).rejects.toThrow(/timeout/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends the prompt and returns final text with metadata', async () => {
    const parts = [{ thought: true, text: 'hidden' }, { text: 'a' }, { text: 'b' }];
    const metadata = { modelVersion: 'v1', responseId: 'id', usageMetadata: { totalTokenCount: 8 } };
    fetch.mockResolvedValue(Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts } }], ...metadata,
    }));
    expect(await aiService.run('input')).toEqual({ text: 'ab', ...metadata });
    const [url, request] = fetch.mock.calls[0];
    expect(url).toMatch(/models\/test-model:generateContent$/);
    expect(url).not.toContain('test-only');
    expect(request.headers['x-goog-api-key']).toBe('test-only');
    expect(JSON.parse(request.body).contents[0].parts).toEqual([{ text: 'input' }]);
  });

  it('aborts a slow request', async () => {
    fetch.mockImplementation((url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    await expect(aiService.run('input', 0.01)).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it.each([
    [new Response('private', { status: 429 }), /HTTP 429/],
    [new Response('invalid'), /Invalid JSON/],
    [Response.json({ candidates: [] }), /blocked/],
    [Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'partial' }] } }] }), /incomplete/],
    [Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [] } }] }), /Missing generated text/],
  ])('rejects unusable output %#', async (response, message) => {
    fetch.mockResolvedValue(response);
    await expect(aiService.run('input')).rejects.toThrow(message);
  });

  it('does not expose transport details', async () => {
    fetch.mockRejectedValue(new Error('private'));
    await expect(aiService.run('input')).rejects.toThrow('Could not reach Gemini');
  });
});
