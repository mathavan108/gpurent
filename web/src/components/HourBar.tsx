// The "hour bar": one bar for each paid hour, filling up as time is used.
// Hours added with "Add 1 hour" get a green outline so you can see them.
export function HourBar({ start, end, now, hours, booked, big = false }: {
  start: string | null;
  end: string | null;
  now: number;
  hours: number;  // all paid hours (booked + added)
  booked: number; // hours in the first payment
  big?: boolean;
}) {
  if (hours < 1) return null;
  // Share of the whole rental already used, from 0 to 1 (before start: 0)
  let used = 0;
  if (start && end) {
    const s = new Date(start).getTime();
    const e = new Date(end).getTime();
    used = Math.min(1, Math.max(0, (now - s) / (e - s)));
  }
  const usedHours = used * hours;
  const height = big ? "h-3.5" : "h-2.5";

  return (
    <div className="flex gap-1.5" role="img" aria-label={`${hours} paid hours, ${Math.round(used * 100)}% used`}>
      {Array.from({ length: hours }, (_, i) => {
        const fill = Math.min(1, Math.max(0, usedHours - i)); // how full this hour is
        return (
          <span
            key={i}
            className={`${height} flex-1 overflow-hidden rounded-full bg-line ${i >= booked ? "ring-1 ring-accent ring-inset" : ""}`}
          >
            <span
              className={`block h-full transition-[width] duration-1000 ${fill >= 1 ? "bg-[#3a4555]" : "bg-accent"}`}
              style={{ width: `${fill * 100}%` }}
            />
          </span>
        );
      })}
    </div>
  );
}
