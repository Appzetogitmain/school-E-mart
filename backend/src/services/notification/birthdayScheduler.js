const logger = require('../../common/logger');
const triggerService = require('./trigger.service');
const { indiaParts, msUntilNextIndiaHour } = require('../../utils/indiaTime');

// Birthday alerts go out at 8:00 AM India time, whatever timezone the server runs in.
const BIRTHDAY_HOUR_IST = 8;

let timeoutId = null;

const getMsUntilNext8AM = (now = new Date()) => msUntilNextIndiaHour(BIRTHDAY_HOUR_IST, now);

const runBirthdayCheck = () => {
  try {
    triggerService.checkAndNotifyStudentBirthdays();
  } catch (err) {
    logger.error('Scheduled birthday check failed', { message: err.message });
  }
};

// Each day's run schedules the next one, so the time is re-worked from the clock every day
// instead of drifting on a fixed 24h interval.
const scheduleNext = () => {
  timeoutId = setTimeout(() => {
    timeoutId = null;
    runBirthdayCheck();
    scheduleNext();
  }, getMsUntilNext8AM());
};

const startBirthdayScheduler = ({ catchUp = true } = {}) => {
  if (timeoutId) return;

  logger.info('Initializing Student Birthday Notification Scheduler (8:00 AM India time, daily)...');

  // A restart or deploy after 8:00 AM IST would otherwise skip today's alerts until tomorrow.
  // Safe to run again: the check skips any student already notified today.
  if (catchUp && indiaParts().hour >= BIRTHDAY_HOUR_IST) {
    runBirthdayCheck();
  }

  scheduleNext();
};

const stopBirthdayScheduler = () => {
  if (timeoutId) {
    clearTimeout(timeoutId);
    timeoutId = null;
  }
};

module.exports = {
  startBirthdayScheduler,
  stopBirthdayScheduler,
  getMsUntilNext8AM,
  BIRTHDAY_HOUR_IST,
};
