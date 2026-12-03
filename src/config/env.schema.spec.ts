import { envSchema } from './env.schema.js';

const DATABASE_URL = 'postgres://kairo:kairo@localhost:5434/kairo';

describe('envSchema', () => {
  it('applies defaults when only DATABASE_URL is set', () => {
    expect(envSchema.parse({ DATABASE_URL })).toEqual({
      NODE_ENV: 'development',
      PORT: 4000,
      DATABASE_URL,
      WEB_ORIGIN: 'http://localhost:3000',
      ANTHROPIC_MODEL: 'claude-opus-5-5',
      RADAR_AUTO_CHECK: true,
    });
  });

  it("turns the Radar's daily check off only with RADAR_AUTO_CHECK=false", () => {
    expect(envSchema.parse({ DATABASE_URL, RADAR_AUTO_CHECK: 'false' }).RADAR_AUTO_CHECK).toBe(false);
    expect(envSchema.parse({ DATABASE_URL, RADAR_AUTO_CHECK: 'true' }).RADAR_AUTO_CHECK).toBe(true);
    expect(() => envSchema.parse({ DATABASE_URL, RADAR_AUTO_CHECK: 'no' })).toThrow();
  });

  it('leaves the Anthropic key unset when it is empty, so AI analysis is off', () => {
    expect(envSchema.parse({ DATABASE_URL, ANTHROPIC_API_KEY: '' }).ANTHROPIC_API_KEY).toBeUndefined();
    expect(envSchema.parse({ DATABASE_URL, ANTHROPIC_API_KEY: 'sk-ant-example' }).ANTHROPIC_API_KEY).toBe(
      'sk-ant-example',
    );
  });

  it('turns PORT into a number', () => {
    expect(envSchema.parse({ DATABASE_URL, PORT: '4100' }).PORT).toBe(4100);
  });

  it('rejects a PORT that is not a number', () => {
    expect(envSchema.safeParse({ DATABASE_URL, PORT: 'abc' }).success).toBe(false);
  });

  it('requires DATABASE_URL', () => {
    expect(envSchema.safeParse({}).success).toBe(false);
  });

  it('rejects a DATABASE_URL that is not postgres', () => {
    expect(envSchema.safeParse({ DATABASE_URL: 'mysql://kairo:kairo@localhost:3306/kairo' }).success).toBe(false);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(envSchema.safeParse({ DATABASE_URL, NODE_ENV: 'staging' }).success).toBe(false);
  });

  it('accepts a bare WEB_ORIGIN', () => {
    expect(envSchema.parse({ DATABASE_URL, WEB_ORIGIN: 'http://localhost:3100' }).WEB_ORIGIN).toBe(
      'http://localhost:3100',
    );
  });

  it.each(['http://localhost:3000/', 'http://localhost:3000/app', 'localhost:3000', 'ftp://localhost'])(
    'rejects the WEB_ORIGIN %s',
    (WEB_ORIGIN) => {
      expect(envSchema.safeParse({ DATABASE_URL, WEB_ORIGIN }).success).toBe(false);
    },
  );
});
