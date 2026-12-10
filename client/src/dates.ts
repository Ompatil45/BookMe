const dateKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit",
});

export function dateKey(value: Date, timezone?: string) {
  const formatter = timezone ? new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }) : dateKeyFormatter;
  const parts = formatter.formatToParts(value);
  return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type)?.value).join("-");
}

export function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function formatDate(date: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: "UTC", weekday: "long", month: "long", day: "numeric",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function timeRange(startsAt: string, endsAt: string, timeZone?: string) {
  const formatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone });
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  return formatter.formatRange?.(start, end) ?? `${formatter.format(start)} – ${formatter.format(end)}`;
}

export function localZoneLabel(value = new Date()) {
  const formatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", timeZoneName: "long" });
  return formatter.formatToParts(value).find((part) => part.type === "timeZoneName")?.value ?? "your local timezone";
}

export function appointmentMinutes(startsAt: string, endsAt: string) {
  return Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60_000);
}
