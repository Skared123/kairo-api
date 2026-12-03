import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { BoardError, JobBoards } from '../src/radar/boards/job-boards.js';
import { createTestApp } from './create-test-app.js';
import { FakeJobBoards } from './fake-job-boards.js';

/** Decisions 058 and 062: the board clients, against the fake boards. */
describe('Job boards (e2e)', () => {
  const boards = new FakeJobBoards();
  let app: INestApplication<App>;
  let jobBoards: JobBoards;

  beforeAll(() => boards.start());
  afterAll(() => boards.stop());

  beforeEach(async () => {
    boards.reset();
    ({ app } = await createTestApp());
    jobBoards = app.get(JobBoards);
  });

  afterEach(async () => {
    await app.close();
  });

  const reason = (promise: Promise<unknown>) =>
    promise.then(
      () => 'no error',
      (error: unknown) => (error instanceof BoardError ? error.reason : String(error)),
    );

  it("asks each provider's API for the board's list, with the description", async () => {
    boards.answer('greenhouse', 'acmerobotics', { jobs: [{ id: 1, title: 'Engineer' }], meta: { total: 1 } });
    boards.answer('lever', 'globex', [{ id: 'a', text: 'Engineer' }]);
    boards.answer('ashby', 'Initech', { apiVersion: '1', jobs: [{ id: 'b', title: 'Engineer' }] });

    for (const [provider, board] of [
      ['greenhouse', 'acmerobotics'],
      ['lever', 'globex'],
      ['ashby', 'Initech'],
    ] as const) {
      expect(await jobBoards.fetch(provider, board)).toEqual([expect.objectContaining({ title: 'Engineer' })]);
    }
    expect(boards.requests).toEqual([
      '/greenhouse/v1/boards/acmerobotics/jobs?content=true',
      '/lever/v0/postings/globex?mode=json',
      '/ashby/posting-api/job-board/Initech',
    ]);
  });

  it('keeps the board name inside its path segment', async () => {
    expect(await reason(jobBoards.fetch('lever', '../admin?x=1'))).toBe('board_not_found');
    expect(boards.requests).toEqual(['/lever/v0/postings/..%2Fadmin%3Fx%3D1?mode=json']);
  });

  it('tells a missing board from one that is down or answers nonsense', async () => {
    expect(await reason(jobBoards.fetch('greenhouse', 'nobody'))).toBe('board_not_found');

    boards.answerRaw('lever', 'down', 503, 'Service Unavailable');
    expect(await reason(jobBoards.fetch('lever', 'down'))).toBe('board_unreachable');

    boards.answerRaw('ashby', 'broken', 200, '<html>not json</html>');
    expect(await reason(jobBoards.fetch('ashby', 'broken'))).toBe('board_invalid');

    boards.answer('greenhouse', 'odd', { postings: [] });
    expect(await reason(jobBoards.fetch('greenhouse', 'odd'))).toBe('board_invalid');
  });

  it('calls a board it cannot reach unreachable', async () => {
    await boards.stop();
    try {
      expect(await reason(jobBoards.fetch('greenhouse', 'acmerobotics'))).toBe('board_unreachable');
    } finally {
      await boards.start();
    }
  });
});
