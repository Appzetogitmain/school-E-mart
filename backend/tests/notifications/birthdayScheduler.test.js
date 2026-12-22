const { spawnSync } = require('child_process');
const path = require('path');
const {
  indiaParts, indiaDayStart, indiaDayEnd, msUntilNextIndiaHour,
} = require('../../src/utils/indiaTime');

const HOUR = 3600 * 1000;
const MIN = 60 * 1000;

// Build an instant from an India wall-clock time, e.g. istInstant('2026-12-10', 8, 0)
const istInstant = (ymd, hour, minute = 0) => new Date(`${ymd}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`);

describe('India time helpers', () => {
  test('indiaParts reads the India wall clock', () => {
    // 20:00 UTC on 10 Dec is 01:30 IST on 11 Dec
    expect(indiaParts(new Date('2026-12-10T20:00:00Z'))).toMatchObject({ year: 2026, month: 12, day: 11, hour: 1, minute: 30 });
    // 02:00 UTC on 10 Dec is 07:30 IST on 10 Dec
    expect(indiaParts(new Date('2026-12-10T02:00:00Z'))).toMatchObject({ day: 10, hour: 7, minute: 30 });
  });

  test('indiaDayStart / indiaDayEnd bound the India calendar day', () => {
    const now = new Date('2026-12-10T20:00:00Z'); // 11 Dec 01:30 IST
    expect(indiaDayStart(now).toISOString()).toBe('2026-12-10T18:30:00.000Z'); // 11 Dec 00:00 IST
    expect(indiaDayEnd(now).toISOString()).toBe('2026-12-11T18:29:59.999Z'); // 11 Dec 23:59:59.999 IST
  });

  test('next 8 AM IST is reached at exactly 8:00 IST', () => {
    const now = istInstant('2026-12-10', 6, 0);
    const wait = msUntilNextIndiaHour(8, now);
    expect(wait).toBe(2 * HOUR);
    expect(indiaParts(new Date(now.getTime() + wait))).toMatchObject({ day: 10, hour: 8, minute: 0 });
  });

  test('after 8 AM IST it waits for tomorrow 8 AM IST', () => {
    const now = istInstant('2026-12-10', 13, 30); // the "afternoon" case
    const wait = msUntilNextIndiaHour(8, now);
    expect(wait).toBe(18.5 * HOUR);
    expect(indiaParts(new Date(now.getTime() + wait))).toMatchObject({ day: 11, hour: 8, minute: 0 });
  });

  test('at exactly 8:00 IST it rolls to tomorrow, never to "now"', () => {
    const now = istInstant('2026-12-10', 8, 0);
    expect(msUntilNextIndiaHour(8, now)).toBe(24 * HOUR);
  });

  test('just before 8:00 IST fires in a minute', () => {
    const now = istInstant('2026-12-10', 7, 59);
    expect(msUntilNextIndiaHour(8, now)).toBe(1 * MIN);
  });

  test('result does not depend on the date rolling over at UTC midnight', () => {
    // 19:00 UTC = 00:30 IST next day -> next 8 AM IST is 7.5h away
    const now = new Date('2026-12-10T19:00:00Z');
    expect(msUntilNextIndiaHour(8, now)).toBe(7.5 * HOUR);
  });
});

describe('birthday scheduler time is 8:00 AM IST on a server in ANY timezone', () => {
  // The old code used Date#setHours(8), which depends on the server's timezone. Run the real
  // scheduler function in child processes with different TZ values and check the answer.
  const scriptPath = path.join(__dirname, '../../src/services/notification/birthdayScheduler.js');

  const run = (tz) => {
    const code = `
      process.env.NODE_ENV = 'test';
      const { getMsUntilNext8AM } = require(${JSON.stringify(scriptPath)});
      // 13:30 IST on 10 Dec 2026 (08:00 UTC): the moment the old UTC server fired the alert
      const now = new Date('2026-12-10T08:00:00Z');
      const fireAt = new Date(now.getTime() + getMsUntilNext8AM(now));
      process.stdout.write(fireAt.toISOString());
    `;
    const res = spawnSync(process.execPath, ['-e', code], {
      env: { ...process.env, TZ: tz },
      encoding: 'utf8',
      cwd: path.join(__dirname, '../..'),
    });
    if (res.status !== 0) throw new Error(res.stderr);
    return res.stdout.trim().split('\n').pop();
  };

  // 8:00 IST on 11 Dec 2026 is 02:30 UTC
  const EXPECTED = '2026-12-11T02:30:00.000Z';

  test.each(['UTC', 'Asia/Kolkata', 'America/New_York', 'Europe/London', 'Asia/Tokyo'])(
    'server TZ=%s still fires at 8:00 AM IST',
    (tz) => {
      expect(run(tz)).toBe(EXPECTED);
    }
  );
});

// ---------------------------------------------------------------------------------------
// Scheduling behaviour: fires at 8:00 IST every day, and a restart after 8:00 IST catches up.
// ---------------------------------------------------------------------------------------
describe('birthday scheduler run times', () => {
  let scheduler;
  let trigger;

  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers();
    jest.doMock('../../src/services/notification/trigger.service', () => ({
      checkAndNotifyStudentBirthdays: jest.fn(),
    }));
    jest.doMock('../../src/common/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
    trigger = require('../../src/services/notification/trigger.service');
    scheduler = require('../../src/services/notification/birthdayScheduler');
  });

  afterEach(() => {
    scheduler.stopBirthdayScheduler();
    jest.useRealTimers();
    jest.dontMock('../../src/services/notification/trigger.service');
    jest.dontMock('../../src/common/logger');
  });

  test('started at 6:00 IST: nothing now, fires at 8:00 IST, then every day at 8:00 IST', () => {
    jest.setSystemTime(istInstant('2026-12-10', 6, 0));
    scheduler.startBirthdayScheduler();
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(0);

    jest.advanceTimersByTime(1 * HOUR + 59 * MIN);
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(0); // 7:59 IST

    jest.advanceTimersByTime(1 * MIN); // 8:00 IST
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(23 * HOUR + 59 * MIN); // next day 7:59 IST
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1 * MIN); // next day 8:00 IST
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(2);
  });

  test('restarted at 10:00 IST (after 8:00): checks once right away so today is not skipped', () => {
    jest.setSystemTime(istInstant('2026-12-10', 10, 0));
    scheduler.startBirthdayScheduler();
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(1);

    // and the next scheduled run is still tomorrow 8:00 IST
    jest.advanceTimersByTime(21 * HOUR + 59 * MIN);
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1 * MIN);
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(2);
  });

  test('restarted at 7:00 IST (before 8:00): no early run', () => {
    jest.setSystemTime(istInstant('2026-12-10', 7, 0));
    scheduler.startBirthdayScheduler();
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(0);
  });

  test('starting twice does not double-schedule', () => {
    jest.setSystemTime(istInstant('2026-12-10', 6, 0));
    scheduler.startBirthdayScheduler();
    scheduler.startBirthdayScheduler();
    jest.advanceTimersByTime(2 * HOUR);
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(1);
  });

  test('stop cancels the pending run', () => {
    jest.setSystemTime(istInstant('2026-12-10', 6, 0));
    scheduler.startBirthdayScheduler();
    scheduler.stopBirthdayScheduler();
    jest.advanceTimersByTime(48 * HOUR);
    expect(trigger.checkAndNotifyStudentBirthdays).toHaveBeenCalledTimes(0);
  });
});
