const MONITOR_MAX_AGE_MS = 10 * 60 * 1000;

const isMonitorHealthy = (lastSuccessfulRunAt, failedTickets, now = Date.now()) => {
  if (!lastSuccessfulRunAt || failedTickets > 0) return false;
  const lastSuccess = new Date(lastSuccessfulRunAt).getTime();
  return Number.isFinite(lastSuccess) &&
    lastSuccess <= now &&
    now - lastSuccess <= MONITOR_MAX_AGE_MS;
};

module.exports = { isMonitorHealthy, MONITOR_MAX_AGE_MS };
