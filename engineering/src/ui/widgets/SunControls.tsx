// Time of Day + Season bars from the design handoff at
// ~/Downloads/design_handoff_time_season_sliders/. Phase 3 visual
// placeholder per issue #233: the bars render the full visual (label
// row, symbol row, thin track with ticks, vermilion thumb) but are
// inert — no <input type="range">, no state, fixed display values
// (12:00 PM, 22 JUN). Wire-up to a sun-position calculation is a
// follow-up issue.
//
// Tokens map to Maquett's existing dark + light theme via Tailwind
// utilities (text-dim, text-hi, text-warm, font-mono) and direct
// var(--color-*) inline styles for sub-px geometry. Light/dark swap
// is automatic through :root[data-theme="light"] in index.css.

import type { CSSProperties, ReactNode } from "react";
import { Icons } from "../icons";

type Tick = { pct: number; icon?: ReactNode; accent?: boolean };

// Edge-clamp ticks/icons at the bar's endpoints so the slider's total
// horizontal extent matches a native range input — without this, half
// of each glyph spills past the bar end and the bars sit visually
// wider than the Azimuth / Elevation sliders below them.
function edgePos(p: number): CSSProperties {
  if (p <= 0) return { left: 0, transform: "translate(0, -50%)" };
  if (p >= 100) return { right: 0, transform: "translate(0, -50%)" };
  return { left: `${p}%`, transform: "translate(-50%, -50%)" };
}

function TickBar({ pct, ticks }: { pct: number; ticks: Tick[] }) {
  const hasIcons = ticks.some((t) => t.icon);
  return (
    <div className="mb-1">
      {hasIcons && (
        <div className="relative mb-1 h-[14px]">
          {ticks.map((t, i) =>
            t.icon ? (
              <span
                key={i}
                className={`absolute inline-flex ${t.accent ? "text-warm" : "text-dim"}`}
                style={{ top: "50%", ...edgePos(t.pct) }}
              >
                {t.icon}
              </span>
            ) : null,
          )}
        </div>
      )}
      <div className="relative h-[12px]">
        <div
          className="absolute left-0 right-0 h-[2px] rounded-sm"
          style={{
            top: "50%",
            transform: "translateY(-50%)",
            background: "var(--color-stroke)",
          }}
        />
        {ticks.map((t, i) => (
          <span
            key={i}
            className="absolute"
            style={{
              top: "50%",
              ...edgePos(t.pct),
              width: 1,
              height: 5,
              background: t.accent ? "var(--color-warm)" : "var(--color-dim-2)",
            }}
          />
        ))}
        {/* Thumb nudge: (50 - pct) * 0.12px keeps the 12px circle
            inside the bar at the extremes (±6px at edges, 0px at
            center) — mimics the native <input type="range"> thumb. */}
        <div
          className="pointer-events-none absolute rounded-full"
          style={{
            top: "50%",
            left: `calc(${pct}% + ${(50 - pct) * 0.12}px)`,
            transform: "translate(-50%, -50%)",
            width: 12,
            height: 12,
            background: "var(--color-warm)",
            border: "2px solid var(--color-bg)",
          }}
        />
      </div>
    </div>
  );
}

const MONTHS = [
  "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
  "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
] as const;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function formatTimeOfDay(mins: number) {
  const m = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const period: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
  const h12 = ((h24 + 11) % 12) + 1;
  return { h: h12, m: mm, period };
}

function formatDayOfYear(doy: number) {
  let d = ((doy % 365) + 365) % 365;
  for (let i = 0; i < 12; i++) {
    if (d < DAYS_IN_MONTH[i]) return { day: d + 1, month: MONTHS[i] };
    d -= DAYS_IN_MONTH[i];
  }
  return { day: 1, month: MONTHS[0] };
}

function BarHeader({
  label,
  primary,
  suffix,
  icon,
}: {
  label: string;
  primary: string;
  suffix: string;
  icon: ReactNode;
}) {
  return (
    <div className="mb-[10px] flex items-center justify-between">
      <span className="font-mono text-[9px] uppercase tracking-[2px] text-dim">
        {label}
      </span>
      <span className="inline-flex items-center gap-[5px] font-mono text-[11px] tracking-[0.5px] text-hi">
        <span>{primary}</span>
        <span className="text-[9px] text-dim">{suffix}</span>
        <span className="ml-[2px] inline-flex text-dim">{icon}</span>
      </span>
    </div>
  );
}

// Phase 3 placeholder — values are fixed. Wire-up to a sun-position
// calculation is a follow-up issue.
const TIME = 720; // 12:00 PM noon
const SEASON = 172; // 22 JUN summer solstice

export function SunControls() {
  const t = formatTimeOfDay(TIME);
  const d = formatDayOfYear(SEASON);
  const timePct = (TIME / 1439) * 100;
  const seasonPct = (SEASON / 364) * 100;

  return (
    <div className="mb-4">
      <BarHeader
        label="Time of Day"
        primary={`${t.h}:${String(t.m).padStart(2, "0")}`}
        suffix={t.period}
        icon={<Icons.Clock size={11} />}
      />
      <TickBar
        pct={timePct}
        ticks={[
          { pct: 0, icon: <Icons.Moon size={11} /> },
          { pct: 25 },
          { pct: 50, icon: <Icons.Sun size={12} />, accent: true },
          { pct: 75 },
          { pct: 100, icon: <Icons.Moon size={11} /> },
        ]}
      />

      <div className="h-[14px]" />

      <BarHeader
        label="Season"
        primary={String(d.day)}
        suffix={d.month}
        icon={<Icons.Calendar size={11} />}
      />
      <TickBar
        pct={seasonPct}
        ticks={[
          { pct: 0, icon: <Icons.Snow size={11} /> },
          { pct: 33, icon: <Icons.Leaf size={11} /> },
          { pct: 66, icon: <Icons.SunFilled size={14} /> },
          { pct: 100, icon: <Icons.Leaf size={11} /> },
        ]}
      />
    </div>
  );
}
