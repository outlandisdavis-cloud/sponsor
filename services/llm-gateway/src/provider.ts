export type ChatRole = 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface CompletionRequest {
  system: string;
  messages: ChatMessage[];
  maxTokens: number;
  signal?: AbortSignal;
}

export interface Completion {
  text: string;
  tokensIn: number;
  tokensOut: number;
  model: string;
}

export interface Provider {
  readonly name: string;
  complete(request: CompletionRequest): Promise<Completion>;
}

/**
 * Deterministic provider for tests and local development.
 * Records every request so tests can assert what the model actually saw.
 */
export class StubProvider implements Provider {
  readonly name = 'stub';
  requests: CompletionRequest[] = [];
  private replyFn: (request: CompletionRequest) => string;

  constructor(reply: string | ((request: CompletionRequest) => string)) {
    this.replyFn = typeof reply === 'string' ? () => reply : reply;
  }

  async complete(request: CompletionRequest): Promise<Completion> {
    this.requests.push(request);
    return {
      text: this.replyFn(request),
      tokensIn: 42,
      tokensOut: 17,
      model: this.name,
    };
  }
}
