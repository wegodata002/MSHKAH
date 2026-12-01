import { cn } from "@/lib/utils";

/** "Sun–Wed: 07:00–23:00" → { days: "Sun–Wed", value: "07:00–23:00", isTime: true }. */
export function splitHoursLine(line: string): { days: string; value: string; isTime: boolean } {
  const at = line.indexOf(": ");
  if (at < 0) return { days: "", value: line, isTime: false };
  const value = line.slice(at + 2).trim();
  return { days: line.slice(0, at).trim(), value, isTime: /^[\d:.\s–\-]+$/.test(value) };
}

/**
 * Opening hours, one line per day range. The time range is a single left-to-right unit that
 * never wraps, so in Hebrew / Arabic "07:00–00:00" is not split or reordered mid-line.
 */
export function OpeningHoursText({ text, className }: { text: string; className?: string }) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  return (
    <span className={cn("block", className)} data-opening-hours>
      {lines.map((line, index) => {
        const { days, value, isTime } = splitHoursLine(line);
        return (
          <span key={index} className="block">
            {days ? <>{days}: </> : null}
            {isTime ? (
              <bdi dir="ltr" className="whitespace-nowrap" data-hours-range>
                {value}
              </bdi>
            ) : (
              value
            )}
          </span>
        );
      })}
    </span>
  );
}
