import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A request the fake server received, as the Messages API would see it. */
export interface FakeRequest {
  path: string;
  headers: IncomingHttpHeaders;
  body: {
    model: string;
    max_tokens: number;
    system: string;
    messages: { role: string; content: string }[];
    output_config: { effort: string; format: { type: string; schema: Record<string, unknown> } };
    fallbacks: unknown;
  };
}

/** What the next requests get. */
type Reply = { kind: 'message'; text: string; stopReason: string; model: string } | { kind: 'status'; status: number };

/**
 * A stand-in for the Claude API, for end-to-end tests only (decision 050): the app's real code talks to it through
 * ANTHROPIC_BASE_URL, so no test ever calls Claude or spends anything. Each test says what it answers.
 */
export class FakeAnthropic {
  readonly requests: FakeRequest[] = [];
  private reply: Reply = { kind: 'status', status: 500 };
  private server?: Server;

  /** Listens on the port of ANTHROPIC_BASE_URL, which the e2e config sets. */
  async start(): Promise<void> {
    const port = Number(new URL(process.env.ANTHROPIC_BASE_URL!).port);
    this.server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
      req.on('end', () => {
        this.requests.push({ path: req.url ?? '', headers: req.headers, body: JSON.parse(raw) as FakeRequest['body'] });
        const reply = this.reply;
        if (reply.kind === 'status') {
          res.writeHead(reply.status, { 'content-type': 'application/json', 'x-should-retry': 'true' });
          res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'Fake failure' } }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            id: `msg_fake_${this.requests.length}`,
            type: 'message',
            role: 'assistant',
            model: reply.model,
            content: [{ type: 'text', text: reply.text }],
            stop_reason: reply.stopReason,
            stop_details:
              reply.stopReason === 'refusal' ? { type: 'refusal', category: null, explanation: null } : null,
            stop_sequence: null,
            usage: { input_tokens: 1200, output_tokens: 800 },
          }),
        );
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, '127.0.0.1', resolve));
    if ((this.server.address() as AddressInfo).port !== port) {
      throw new Error(`The fake Anthropic server is not on port ${port}`);
    }
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve, reject) => this.server?.close((error) => (error ? reject(error) : resolve())));
  }

  /** Forgets the requests and goes back to failing, so each test sets its own answer. */
  reset(): void {
    this.requests.length = 0;
    this.reply = { kind: 'status', status: 500 };
  }

  /** Answers with this analysis, as the model would write it. */
  answer(output: unknown, { stopReason = 'end_turn', model = 'claude-opus-5-5' } = {}): void {
    this.reply = { kind: 'message', text: JSON.stringify(output), stopReason, model };
  }

  /** Answers with text that is not an analysis at all. */
  answerText(text: string): void {
    this.reply = { kind: 'message', text, stopReason: 'end_turn', model: 'claude-opus-5-5' };
  }

  /** Fails with this HTTP status. */
  fail(status: number): void {
    this.reply = { kind: 'status', status };
  }
}
