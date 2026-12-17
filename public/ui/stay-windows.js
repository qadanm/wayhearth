export function overlapsTime(start, end, busyStart, busyEnd) {
  return start < busyEnd && end > busyStart;
}

export function clockMinute(clock) {
  if (typeof clock !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock)) return null;
  const [hour, minute] = clock.split(':').map(Number);
  return hour * 60 + minute;
}
