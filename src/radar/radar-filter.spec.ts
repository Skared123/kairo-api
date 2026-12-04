import { passesFilter, type RadarFilter } from './radar-filter.js';

const NONE: RadarFilter = { includeKeywords: [], excludeKeywords: [], remoteOnly: false };

describe('passesFilter', () => {
  it('lets everything through without a filter, remote or not', () => {
    expect(passesFilter({ title: 'Office Manager', remote: false }, NONE)).toBe(true);
    expect(passesFilter({ title: 'Engineer', remote: null }, NONE)).toBe(true);
  });

  it('needs one included word anywhere in the title, ignoring case and accents', () => {
    const filter = { ...NONE, includeKeywords: ['engineer', 'Desarrollador'] };
    expect(passesFilter({ title: 'Senior Software ENGINEER', remote: null }, filter)).toBe(true);
    expect(passesFilter({ title: 'Engineering Manager', remote: null }, filter)).toBe(true);
    expect(passesFilter({ title: 'Desarrolladora Fullstack', remote: null }, filter)).toBe(true);
    expect(passesFilter({ title: 'Product Designer', remote: null }, filter)).toBe(false);
    expect(
      passesFilter({ title: 'Ingeniera de Datos', remote: null }, { ...NONE, includeKeywords: ['ingeniéra'] }),
    ).toBe(true);
  });

  it('lets an excluded word win over an included one', () => {
    const filter = { ...NONE, includeKeywords: ['engineer'], excludeKeywords: ['manager', 'intern'] };
    expect(passesFilter({ title: 'Engineering Manager', remote: null }, filter)).toBe(false);
    expect(passesFilter({ title: 'Software Engineer Intern', remote: null }, filter)).toBe(false);
    expect(passesFilter({ title: 'Software Engineer', remote: null }, filter)).toBe(true);
    expect(passesFilter({ title: 'Account Manager', remote: null }, { ...NONE, excludeKeywords: ['manager'] })).toBe(
      false,
    );
  });

  it('with Remote only, keeps only what the board says is remote', () => {
    const filter = { ...NONE, remoteOnly: true };
    expect(passesFilter({ title: 'Engineer', remote: true }, filter)).toBe(true);
    expect(passesFilter({ title: 'Engineer', remote: false }, filter)).toBe(false);
    expect(passesFilter({ title: 'Engineer', remote: null }, filter)).toBe(false);
  });
});
