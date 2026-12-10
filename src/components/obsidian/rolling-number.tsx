import { useEffect, useRef, useState } from "react";
import { NumberAnimation } from "./number-animation";

/**
 * A number that rolls up from zeros the first time it scrolls into view, then rolls between values as they change.
 * NumberAnimation only spins on a change, so this starts it on a zeroed copy of the text.
 */
export function RollingNumber({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return (
    <span ref={ref} className={className}>
      <NumberAnimation value={seen ? value : value.replace(/\d/g, "0")} duration={1.1} stagger={0.08} />
    </span>
  );
}
