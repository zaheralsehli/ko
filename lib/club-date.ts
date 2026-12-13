const dayFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Damascus",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const clockFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Damascus",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function clubDate(date = new Date()) {
  const parts = Object.fromEntries(dayFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const instant = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(instant.valueOf()) && instant.toISOString().slice(0, 10) === value;
}

export function nextCalendarDate(value: string) {
  const instant = new Date(`${value}T00:00:00Z`);
  instant.setUTCDate(instant.getUTCDate() + 1);
  return instant.toISOString().slice(0, 10);
}

export function clubMidnight(value: string) {
  const utcMidnight = new Date(`${value}T00:00:00Z`);
  const parts = Object.fromEntries(clockFormatter.formatToParts(utcMidnight).map(({ type, value }) => [type, value]));
  const localClock = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
  return new Date(2 * utcMidnight.valueOf() - localClock).toISOString();
}

export function clubWeek(date:string,offset=0){
  const d=new Date(date+"T00:00:00Z");
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+1)%7+offset*7);
  const start=d.toISOString().slice(0,10);
  d.setUTCDate(d.getUTCDate()+6);
  return {start,end:d.toISOString().slice(0,10)};
}
