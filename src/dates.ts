const formatters = new Map<string, Intl.DateTimeFormat>();

export function zonedDateTime(instant: string | number | Date, timeZone: string): string {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA-u-ca-iso8601-nu-latn', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

export function localDate(instant: string | number | Date, timeZone: string): string {
  return zonedDateTime(instant, timeZone).slice(0, 10);
}

export function utc(instant: string): string {
  return new Date(instant).toISOString();
}

export function nextDate(date: string): string {
  return utc(`${date}T00:00:00Z`).slice(0, 10) === date
    ? new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    : date;
}
