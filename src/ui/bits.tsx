import type { ReactNode } from "react";
import type { AlertLevel, VisitType } from "../lib/types";
import { useI18n } from "../i18n";
import { tokenize } from "../lib/highlight";
import type { Tone } from "../useAsha";
import { Icon, type IconName } from "./Icon";

/** Shared label tables and small building blocks used by every screen. */

export const LEVEL_ICON: Record<AlertLevel, IconName> = { red: "alert", orange: "alertCircle", green: "checkCircle" };

export const TONE_ICON: Record<Tone, IconName> = {
  info: "volume", ask: "help", warn: "repeat", red: "alert", orange: "alertCircle", green: "checkCircle",
};

export const TYPE_ICON: Record<VisitType, IconName> = { pregnancy: "heart", newborn: "baby", tb: "pill", elderly: "user" };

export function Tag({ children, tone }: { children: ReactNode; tone?: "good" | "bad" | "warn" | "info" }) {
  return <span className={`tag${tone ? ` ${tone}` : ""}`}>{children}</span>;
}

export function TypeTile({ type, size }: { type: VisitType; size?: "lg" | "sm" }) {
  return (
    <span className={`tile t-${type}${size ? ` ${size}` : ""}`} aria-hidden>
      <Icon name={TYPE_ICON[type]} size={size === "lg" ? 26 : size === "sm" ? 18 : 22} />
    </span>
  );
}

export function LevelBadge({ level }: { level: AlertLevel }) {
  const { s } = useI18n();
  return (
    <span className={`level lvl-${level}`}>
      <Icon name={LEVEL_ICON[level]} size={16} /> {s.level[level]}
    </span>
  );
}

/** Transcript with the data-carrying words marked. */
export function Spoken({ text, names }: { text: string; names?: string[] }) {
  const { locale } = useI18n();
  return (
    <>
      {tokenize(text, names, locale).map((t, i) => (t.hit ? <mark key={i} className="tok">{t.text}</mark> : <span key={i}>{t.text}</span>))}
    </>
  );
}
