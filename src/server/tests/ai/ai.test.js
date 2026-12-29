// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createAIService } from '../../ai/index.js';
import { GeminiClient } from '../../ai/clients/GeminiClient.js';

const withTransport = fetchImpl => createAIService({
  client: new GeminiClient({ apiKey: 'test-only', model: 'test-model', fetchImpl }),
});

describe('AI composition', () => {
  it('can switch clients without credentials or changes to the service', async () => {
    for (const text of ['first', 'second']) {
      const generate = vi.fn().mockResolvedValue({ text, raw: 'private' });
      const service = createAIService({ client: { generate }, env: {} });
      expect(await service.run('input')).toEqual({ text });
      expect(generate).toHaveBeenCalledWith('input', { signal: expect.any(AbortSignal) });
    }
  });

  it('validates configuration only when composing the provider', () => {
    expect(() => createAIService({ env: {} })).toThrow(/GEMINI_API_KEY/);
    expect(() => createAIService({ env: { GEMINI_API_KEY: 'test' } })).toThrow(/GEMINI_MODEL/);
    expect(() => createAIService({ client: {} })).toThrow(/generate/);
    expect(createAIService({ env: { GEMINI_API_KEY: 'test', GEMINI_MODEL: 'test' } }).client)
      .toBeInstanceOf(GeminiClient);
  });

  it('checks input before making a request', async () => {
    const generate = vi.fn();
    const service = createAIService({ client: { generate } });
    await expect(service.run('  ')).rejects.toMatchObject({ code: 'INVALID_PROMPT' });
    await expect(service.run('input', { timeoutMs: 0 })).rejects.toMatchObject({ code: 'INVALID_TIMEOUT' });
    expect(generate).not.toHaveBeenCalled();
  });

  it('propagates cancellation to the transport', async () => {
    const service = withTransport((url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    await expect(service.run('input', { timeoutMs: 10 })).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
});

describe('Gemini text client', () => {
  it('maps the request and returns only final text parts', async () => {
    const parts = [{ thought: true, text: 'hidden' }, { text: 'a' }, { text: 'b' }];
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts } }],
    }));
    expect(await withTransport(fetchImpl).run('input')).toEqual({ text: 'ab' });
    const [url, request] = fetchImpl.mock.calls[0];
    expect(url).toMatch(/models\/test-model:generateContent$/);
    expect(url).not.toContain('test-only');
    expect(request.headers['x-goog-api-key']).toBe('test-only');
    expect(JSON.parse(request.body).contents[0].parts).toEqual([{ text: 'input' }]);
  });

  it.each([
    [new Response('private', { status: 429 }), 'PROVIDER_ERROR'],
    [new Response('invalid'), 'INVALID_RESPONSE'],
    [Response.json({ candidates: [] }), 'INVALID_RESPONSE'],
    [Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'partial' }] } }] }), 'INVALID_RESPONSE'],
  ])('rejects unusable output %#', async (response, code) => {
    await expect(withTransport(async () => response).run('input')).rejects.toMatchObject({ code });
  });

  it('does not expose transport details', async () => {
    const service = withTransport(async () => { throw new Error('private'); });
    await expect(service.run('input')).rejects.toThrow('Could not reach the AI provider');
  });
});
