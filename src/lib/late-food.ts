/**
 * Whether it is between 10pm and 5am in the UK (DAN-288). Hot food and hot
 * drink sold between 11pm and 5am may need a licence, in Scotland any food;
 * the owner is told from an hour before. Dan has no opening hours to go by.
 */
export function isLateInTheUk(at: Date): boolean {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/London" }).format(at));
  return hour >= 22 || hour < 5;
}
