import { buildDemoData, relativeDay } from './demo-data.js';

describe('relativeDay', () => {
  const today = new Date(2026, 11, 1, 23, 30);

  it('counts calendar days from today, in the local time zone', () => {
    expect(relativeDay(today, 0)).toBe('2026-12-01');
    expect(relativeDay(today, 1)).toBe('2026-12-02');
    expect(relativeDay(today, -1)).toBe('2026-11-30');
  });

  it('crosses months and years', () => {
    expect(relativeDay(today, 31)).toBe('2027-01-01');
    expect(relativeDay(new Date(2028, 2, 1), -1)).toBe('2028-02-29');
  });
});

describe('buildDemoData', () => {
  const data = buildDemoData(new Date(2026, 11, 1));

  it('sets the follow-ups and due days from today', () => {
    const acme = data.jobs.find((job) => job.key === 'acme')!;
    expect(acme.fields.nextFollowUpOn).toBe('2026-12-01');
    expect(data.tasks.map((task) => task.fields.dueOn)).toContain('2026-11-30');
  });

  it('points tasks and contacts only at jobs it defines, and marks one focus', () => {
    const keys = new Set(data.jobs.map((job) => job.key));
    expect(keys.size).toBe(data.jobs.length);
    for (const task of data.tasks) {
      expect(task.job === undefined || keys.has(task.job)).toBe(true);
    }
    for (const contact of data.contacts) {
      expect(contact.jobs.every((key) => keys.has(key))).toBe(true);
    }
    expect(data.learning.filter((item) => item.isFocus)).toHaveLength(1);
  });

  it('uses only reserved domains in its addresses and links', () => {
    const text = JSON.stringify(data);
    const hosts = [...text.matchAll(/(?:https?:\/\/|@)([a-z0-9.-]+)/g)].map(([, host]) => host);
    expect(hosts.length).toBeGreaterThan(0);
    for (const host of hosts) {
      expect(host).toMatch(/\.example$/);
    }
  });
});
