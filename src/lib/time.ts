/** Every time shown in the app is India time, whatever the sending time zone is. */
export const IST = "Asia/Kolkata";

export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: IST }).replace(/\b(am|pm)\b/, (x) => x.toUpperCase()) + " IST" : "";

export const fmtDay = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: IST }) : "");

/** Today's date (YYYY-MM-DD) in India. */
export const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: IST }).format(new Date());

/** "Wed 17 Dec": the day that falls `days` days (and `hours` hours) from now, in India. */
export const dayFromNow = (days: number, hours = 0) =>
  new Date(Date.now() + days * 86400_000 + hours * 3600_000).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: IST });
