import { parseBoardUrl } from './parse-board-url.js';

describe('parseBoardUrl', () => {
  it.each([
    ['https://boards.greenhouse.io/acmerobotics', 'greenhouse', 'acmerobotics'],
    ['https://job-boards.greenhouse.io/acmerobotics/jobs/4001?gh_jid=4001', 'greenhouse', 'acmerobotics'],
    ['https://boards.greenhouse.io/embed/job_board?for=acmerobotics', 'greenhouse', 'acmerobotics'],
    ['jobs.lever.co/globex', 'lever', 'globex'],
    ['https://jobs.lever.co/globex/a1b2c3/apply', 'lever', 'globex'],
    ['  https://jobs.ashbyhq.com/Initech  ', 'ashby', 'Initech'],
    ['https://jobs.ashbyhq.com/Initech%20Labs/uuid-1', 'ashby', 'Initech Labs'],
    ['http://WWW.jobs.lever.co/globex', 'lever', 'globex'],
    ['https://jobs.eu.lever.co/globex/a1b2c3', 'lever_eu', 'globex'],
  ])('reads %s', (input, provider, board) => {
    expect(parseBoardUrl(input)).toEqual({ provider, board });
  });

  it.each([
    'https://www.linkedin.com/jobs/view/123',
    'https://acme.example/careers',
    'https://jobs.eu.lever.co/',
    'https://boards.greenhouse.io/',
    'https://boards.greenhouse.io/embed/job_board',
    'https://jobs.lever.co/..',
    'https://jobs.lever.co/%2e%2e%2fadmin',
    'https://jobs.ashbyhq.com/%E0%A4%A',
    'ftp://jobs.lever.co/globex',
    'not a url at all',
    '',
  ])('refuses %s', (input) => {
    expect(parseBoardUrl(input)).toBeNull();
  });
});
