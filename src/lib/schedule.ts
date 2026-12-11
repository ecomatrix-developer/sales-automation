import type { Settings } from "./types";

/** 0 = Sunday, the numbering Instantly uses too. */
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const COMMON: Record<string, string> = {
  "Asia/Kolkata": "India",
  "America/Detroit": "US and Canada Eastern",
  "America/Chicago": "US and Canada Central",
  "America/Boise": "US and Canada Mountain",
  "America/Regina": "Saskatchewan",
  "America/Creston": "Mountain, no daylight saving",
  "America/Anchorage": "Alaska",
  "America/Glace_Bay": "Atlantic Canada",
  "America/St_Johns": "Newfoundland",
  "Europe/Isle_of_Man": "UK and Ireland",
  "Europe/Belgrade": "Central Europe",
  "Asia/Dubai": "UAE",
  "Asia/Hong_Kong": "Hong Kong, Singapore time",
  "Australia/Melbourne": "Australia Eastern",
  "Pacific/Auckland": "New Zealand",
};

/** Every zone Instantly accepts, the common ones first. */
export const ZONES = [
  ...Object.keys(COMMON),
  ...`Africa/Abidjan Africa/Addis_Ababa Africa/Algiers Africa/Blantyre Africa/Cairo Africa/Casablanca Africa/Ceuta Africa/Tripoli Africa/Windhoek America/Anguilla America/Araguaina America/Argentina/La_Rioja America/Asuncion America/Bahia America/Bahia_Banderas America/Belize America/Bogota America/Campo_Grande America/Caracas America/Chihuahua America/Danmarkshavn America/Dawson America/Godthab America/Indiana/Marengo America/Montevideo America/Noronha America/Santiago America/Sao_Paulo America/Scoresbysund Antarctica/Davis Antarctica/DumontDUrville Antarctica/Macquarie Antarctica/Mawson Antarctica/Vostok Arctic/Longyearbyen Asia/Aden Asia/Amman Asia/Anadyr Asia/Baghdad Asia/Baku Asia/Beirut Asia/Brunei Asia/Chita Asia/Choibalsan Asia/Colombo Asia/Damascus Asia/Dhaka Asia/Dili Asia/Irkutsk Asia/Jerusalem Asia/Kabul Asia/Kamchatka Asia/Karachi Asia/Kathmandu Asia/Krasnoyarsk Asia/Nicosia Asia/Novokuznetsk Asia/Pyongyang Asia/Rangoon Asia/Sakhalin Asia/Taipei Asia/Tbilisi Asia/Tehran Asia/Yekaterinburg Asia/Yerevan Atlantic/Canary Atlantic/Cape_Verde Australia/Adelaide Australia/Brisbane Australia/Currie Australia/Darwin Australia/Perth Europe/Astrakhan Europe/Bucharest Europe/Helsinki Europe/Istanbul Europe/Kaliningrad Europe/Kirov Europe/Sarajevo Indian/Mahe Pacific/Apia Pacific/Fiji`.split(" "),
];

/** "India (GMT+05:30)" */
export function zoneLabel(zone: string) {
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts().find((p) => p.type === "timeZoneName")?.value ?? "";
  return `${COMMON[zone] ?? zone.replace(/_/g, " ")} (${offset === "GMT" ? "GMT+00:00" : offset})`;
}

type Window = Pick<Settings, "timezone" | "window_start" | "window_end" | "send_days">;

function local(s: Window, at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: s.timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { day: DAYS.indexOf(get("weekday") as (typeof DAYS)[number]), time: `${get("hour")}:${get("minute")}` };
}

export function inWindow(s: Window, at = new Date()) {
  const { day, time } = local(s, at);
  return s.send_days.includes(day) && time >= s.window_start && time < s.window_end;
}

/** "today 09:00", "Mon 09:00", or null while the window is open or if no day is ticked. */
export function nextOpening(s: Window, at = new Date()): string | null {
  if (inWindow(s, at) || !s.send_days.length) return null;
  const now = local(s, at);
  for (let ahead = 0; ahead <= 7; ahead++) {
    const day = (now.day + ahead) % 7;
    if (s.send_days.includes(day) && (ahead > 0 || now.time < s.window_start))
      return `${ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : DAYS[day]} ${s.window_start}`;
  }
  return null;
}
