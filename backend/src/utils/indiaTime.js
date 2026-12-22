/**
 * India Standard Time helpers.
 *
 * Anything that must happen "at 8 in the morning" or "today" for Indian schools has to be
 * worked out in IST, not in whatever timezone the server happens to run in. Cloud servers
 * usually run in UTC, where Date#setHours(8) means 1:30 PM in India.
 *
 * IST is a fixed UTC+05:30 with no daylight saving, so plain offset arithmetic is exact and
 * needs no Intl/timezone database.
 */
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// Shifts the instant so that its UTC fields read as the India wall clock.
const toIndiaClock = (date) => new Date(new Date(date).getTime() + IST_OFFSET_MS);

const indiaParts = (date = new Date()) => {
  const c = toIndiaClock(date);
  return {
    year: c.getUTCFullYear(),
    month: c.getUTCMonth() + 1,
    day: c.getUTCDate(),
    hour: c.getUTCHours(),
    minute: c.getUTCMinutes(),
  };
};

// The instant at which the India calendar day containing `date` began (00:00 IST).
const indiaDayStart = (date = new Date()) => {
  const c = toIndiaClock(date);
  return new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate()) - IST_OFFSET_MS);
};

// Last millisecond of the India calendar day containing `date` (23:59:59.999 IST).
const indiaDayEnd = (date = new Date()) => new Date(indiaDayStart(date).getTime() + DAY_MS - 1);

// Milliseconds from `now` until the next time the India clock reads `hour`:00.
// Exactly at that time it rolls to the next day, so a run never re-schedules itself for "now".
const msUntilNextIndiaHour = (hour, now = new Date()) => {
  let target = indiaDayStart(now).getTime() + hour * HOUR_MS;
  if (target <= new Date(now).getTime()) target += DAY_MS;
  return target - new Date(now).getTime();
};

module.exports = {
  IST_OFFSET_MS,
  indiaParts,
  indiaDayStart,
  indiaDayEnd,
  msUntilNextIndiaHour,
};
