// From ObsidianUI's Discover Button (https://www.obsidianui.dev, MIT licence, by Atharv). Changed for this site: it's
// always a link, takes an onClick for in-app navigation, draws its own arrow instead of using lucide, and uses the
// site's colours.
import type { MouseEventHandler } from "react";
import "./discover-button.css";

export function DiscoverButton({ label, href, onClick, className = "" }: {
  label: string; href: string; onClick?: MouseEventHandler<HTMLAnchorElement>; className?: string;
}) {
  return (
    <a className={`obsidian-discover-button ${className}`} href={href} onClick={onClick}>
      <span className="obsidian-discover-button__fill" aria-hidden="true" />
      <span className="obsidian-discover-button__icon" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12h14" /><path d="m12 5 7 7-7 7" />
        </svg>
      </span>
      <span className="obsidian-discover-button__text">{label}</span>
    </a>
  );
}
