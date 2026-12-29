export class AIService {
  /** @param {import('../AIClientInterface.js').AIClientInterface} client */
  constructor(client) {
    this.client = client;
  }

  async run(prompt, timeout = 30) {
    return this.client.generate(prompt, timeout);
  }
}
