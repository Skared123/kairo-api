import type { ConfigService } from '@nestjs/config';
import type { SchedulerRegistry } from '@nestjs/schedule';
import type { DataSource } from 'typeorm';
import type { Env } from '../config/env.schema.js';
import type { RadarCheckService } from './radar-check.service.js';
import { FIRST_LOOK_MS, LOOK_EVERY_MS, RadarScheduler } from './radar-scheduler.js';

describe('RadarScheduler', () => {
  const timers: NodeJS.Timeout[] = [];
  const registry = {
    addTimeout: vi.fn((_name: string, timer: NodeJS.Timeout) => timers.push(timer)),
    addInterval: vi.fn((_name: string, timer: NodeJS.Timeout) => timers.push(timer)),
  };

  function scheduler(autoCheck: boolean): RadarScheduler {
    const config = { get: () => autoCheck } as unknown as ConfigService<Env, true>;
    return new RadarScheduler(
      config,
      registry as unknown as SchedulerRegistry,
      {} as DataSource,
      {} as RadarCheckService,
    );
  }

  beforeEach(() => {
    vi.useFakeTimers();
    registry.addTimeout.mockClear();
    registry.addInterval.mockClear();
  });

  afterEach(() => {
    timers.splice(0).forEach((timer) => clearTimeout(timer));
    vi.useRealTimers();
  });

  it('looks one minute after the API starts, and then every hour', () => {
    const radar = scheduler(true);
    const look = vi.spyOn(radar, 'checkDueUsers').mockResolvedValue(0);
    radar.onApplicationBootstrap();
    expect(registry.addTimeout).toHaveBeenCalledWith('radar-first-look', expect.anything());
    expect(registry.addInterval).toHaveBeenCalledWith('radar-hourly-look', expect.anything());

    vi.advanceTimersByTime(FIRST_LOOK_MS - 1);
    expect(look).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(look).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(LOOK_EVERY_MS - FIRST_LOOK_MS);
    expect(look).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(LOOK_EVERY_MS);
    expect(look).toHaveBeenCalledTimes(3);
  });

  it('schedules nothing with RADAR_AUTO_CHECK=false', () => {
    const radar = scheduler(false);
    const look = vi.spyOn(radar, 'checkDueUsers').mockResolvedValue(0);
    radar.onApplicationBootstrap();
    vi.advanceTimersByTime(2 * LOOK_EVERY_MS);
    expect(registry.addTimeout).not.toHaveBeenCalled();
    expect(registry.addInterval).not.toHaveBeenCalled();
    expect(look).not.toHaveBeenCalled();
  });
});
