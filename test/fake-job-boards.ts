import { createServer, type Server, type ServerResponse } from 'node:http';
import type { BoardProvider } from '../src/radar/boards/board-posting.js';

/** What one board answers. */
type Reply = ({ kind: 'json'; body: unknown } | { kind: 'raw'; status: number; text: string }) & { delayMs?: number };

/** The paths each provider serves its list on, under the provider's own prefix (see vitest.config.e2e.ts). */
const ROUTES: Record<BoardProvider, RegExp> = {
  greenhouse: /^\/greenhouse\/v1\/boards\/([^/?]+)\/jobs(?:\?.*)?$/,
  lever: /^\/lever\/v0\/postings\/([^/?]+)(?:\?.*)?$/,
  lever_eu: /^\/lever-eu\/v0\/postings\/([^/?]+)(?:\?.*)?$/,
  ashby: /^\/ashby\/posting-api\/job-board\/([^/?]+)(?:\?.*)?$/,
};

/**
 * Stand-ins for the Greenhouse, Lever and Ashby job boards, for end-to-end tests only (decision 062): the app's real
 * code reads them through RADAR_*_URL, so no test ever reaches a real board. A board nobody set up answers 404, as the
 * real ones do.
 */
export class FakeJobBoards {
  /** Every path requested, query included. */
  readonly requests: string[] = [];
  private readonly boards = new Map<string, Reply>();
  private server?: Server;

  /** Listens on the port of RADAR_GREENHOUSE_URL, which the e2e config sets for all three providers. */
  async start(): Promise<void> {
    const port = Number(new URL(process.env.RADAR_GREENHOUSE_URL!).port);
    this.server = createServer((req, res) => {
      const path = req.url ?? '';
      this.requests.push(path);
      const reply = this.find(path);
      if (reply?.delayMs) {
        setTimeout(() => this.send(res, reply), reply.delayMs);
        return;
      }
      this.send(res, reply);
    });
    await new Promise<void>((resolve) => this.server!.listen(port, '127.0.0.1', resolve));
  }

  private send(res: ServerResponse, reply: Reply | undefined): void {
    if (!reply) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    if (reply.kind === 'raw') {
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(reply.text);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(reply.body));
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve, reject) => this.server?.close((error) => (error ? reject(error) : resolve())));
  }

  reset(): void {
    this.requests.length = 0;
    this.boards.clear();
  }

  /** The board answers this JSON body, as the provider would. */
  answer(provider: BoardProvider, board: string, body: unknown, { delayMs }: { delayMs?: number } = {}): void {
    this.boards.set(`${provider}/${board}`, { kind: 'json', body, delayMs });
  }

  /** The board answers this status and raw text. */
  answerRaw(provider: BoardProvider, board: string, status: number, text: string): void {
    this.boards.set(`${provider}/${board}`, { kind: 'raw', status, text });
  }

  private find(path: string): Reply | undefined {
    for (const [provider, route] of Object.entries(ROUTES)) {
      const match = route.exec(path);
      if (match) {
        return this.boards.get(`${provider}/${decodeURIComponent(match[1])}`);
      }
    }
    return undefined;
  }
}
