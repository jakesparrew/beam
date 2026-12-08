/** "10:00" and 120 minutes is "12:00"; a night ends on the next day. Used on the server and in the browser. */
export function endTime(start: string, minutes: number): string {
  const [h, m] = start.split(":").map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h + m + minutes)) return "";
  const end = (h * 60 + m + minutes) % 1440;
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}
