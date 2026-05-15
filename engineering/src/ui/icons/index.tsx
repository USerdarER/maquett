/* eslint-disable react-refresh/only-export-components --
   Icon library: exports a constant `Icons` record of components by design.
   Fast-refresh limitations don't matter for static icon definitions. */
import type { ReactNode } from "react";

// Single-stroke line icons. 16px viewBox, currentColor, 1.4 stroke.
// Ported verbatim from design/handoff/editorPrototype/project/src/icons.jsx.

export type IconProps = {
  size?: number;
  className?: string;
};

type IconWrapperProps = IconProps & {
  children: ReactNode;
  strokeWidth?: number;
};

function Icon({ children, size = 16, className, strokeWidth = 1.4 }: IconWrapperProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {children}
    </svg>
  );
}

export const Icons = {
  // workspace
  Cube: (props: IconProps) => (
    <Icon {...props}>
      <path d="M8 1.5 L14 4.5 L14 11.5 L8 14.5 L2 11.5 L2 4.5 Z" />
      <path d="M2 4.5 L8 7.5 L14 4.5" />
      <path d="M8 7.5 L8 14.5" />
    </Icon>
  ),
  Plan: (props: IconProps) => (
    <Icon {...props}>
      <rect x="2" y="2" width="12" height="12" rx="0.5" />
      <path d="M2 6 L14 6 M2 10 L14 10 M6 2 L6 14 M10 2 L10 14" />
    </Icon>
  ),
  Export: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 11 L3 13 L13 13 L13 11" />
      <path d="M8 2 L8 10 M5 6 L8 2 L11 6" />
    </Icon>
  ),

  // tools — left rail
  Cursor: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 2 L3 12 L6 9 L8 13 L10 12 L8 8 L12 8 Z" />
    </Icon>
  ),
  Move: (props: IconProps) => (
    <Icon {...props} strokeWidth={1.2}>
      <path d="M8 2 L8 14 M2 8 L14 8 M5 5 L8 2 L11 5 M5 11 L8 14 L11 11 M5 5 L2 8 L5 11 M11 5 L14 8 L11 11" />
    </Icon>
  ),
  Rect: (props: IconProps) => (
    <Icon {...props}>
      <rect x="2.5" y="3.5" width="11" height="9" />
      <circle cx="2.5" cy="3.5" r="0.9" fill="currentColor" />
      <circle cx="13.5" cy="12.5" r="0.9" fill="currentColor" />
    </Icon>
  ),
  Reshape: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 4 L7 2 L13 5 L11 13 L4 12 Z" />
      <circle cx="3" cy="4" r="1.2" fill="var(--color-bg)" />
      <circle cx="7" cy="2" r="1.2" fill="var(--color-bg)" />
      <circle cx="13" cy="5" r="1.2" fill="var(--color-bg)" />
      <circle cx="11" cy="13" r="1.2" fill="var(--color-bg)" />
      <circle cx="4" cy="12" r="1.2" fill="var(--color-bg)" />
    </Icon>
  ),
  Roof: (props: IconProps) => (
    <Icon {...props}>
      <path d="M2 9 L8 3 L14 9" />
      <path d="M3.5 9 L3.5 13 L12.5 13 L12.5 9" />
    </Icon>
  ),
  Paint: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 8 L8 3 L13 8 L8 13 Z" />
      <path d="M11 11 L13 13 L13 14" />
      <circle cx="13" cy="14.5" r="0.5" fill="currentColor" stroke="none" />
    </Icon>
  ),
  Extrude: (props: IconProps) => (
    <Icon {...props}>
      <rect x="3" y="6" width="7" height="7" />
      <path d="M3 6 L6 3 L13 3 L13 10 L10 13" />
      <path d="M10 6 L13 3 M10 13 L13 10" />
    </Icon>
  ),
  Measure: (props: IconProps) => (
    <Icon {...props}>
      <path d="M2 5 L14 5 L14 11 L2 11 Z" />
      <path d="M4 5 L4 7 M6 5 L6 8 M8 5 L8 7 M10 5 L10 8 M12 5 L12 7" />
    </Icon>
  ),
  Annotate: (props: IconProps) => (
    <Icon {...props}>
      <path d="M2 3 L13 3 L13 10 L7 10 L4 13 L4 10 L2 10 Z" />
    </Icon>
  ),
  Section: (props: IconProps) => (
    <Icon {...props}>
      <path d="M2 8 L14 8" strokeDasharray="2 1.5" />
      <path d="M5 5 L5 11 M11 5 L11 11" />
      <path d="M3 5 L5 5 M11 5 L13 5 M3 11 L5 11 M11 11 L13 11" />
    </Icon>
  ),

  // environment / chrome
  Sun: (props: IconProps) => (
    <Icon {...props}>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1 L8 3 M8 13 L8 15 M1 8 L3 8 M13 8 L15 8 M3 3 L4.5 4.5 M11.5 11.5 L13 13 M3 13 L4.5 11.5 M11.5 4.5 L13 3" />
    </Icon>
  ),
  Layers: (props: IconProps) => (
    <Icon {...props}>
      <path d="M8 2 L14 5 L8 8 L2 5 Z" />
      <path d="M2 8 L8 11 L14 8" />
      <path d="M2 11 L8 14 L14 11" />
    </Icon>
  ),
  Eye: (props: IconProps) => (
    <Icon {...props} strokeWidth={1.2}>
      <path d="M1.5 8 C 3.5 4, 12.5 4, 14.5 8 C 12.5 12, 3.5 12, 1.5 8 Z" />
      <circle cx="8" cy="8" r="2" />
    </Icon>
  ),
  EyeOff: (props: IconProps) => (
    <Icon {...props} strokeWidth={1.2}>
      <path d="M1.5 8 C 3.5 4, 12.5 4, 14.5 8 C 12.5 12, 3.5 12, 1.5 8 Z" opacity="0.4" />
      <path d="M2 14 L14 2" />
    </Icon>
  ),
  Lock: (props: IconProps) => (
    <Icon {...props}>
      <rect x="3" y="7" width="10" height="7" />
      <path d="M5 7 L5 5 C 5 3, 7 2, 8 2 C 9 2, 11 3, 11 5 L11 7" />
    </Icon>
  ),
  Unlock: (props: IconProps) => (
    <Icon {...props}>
      <rect x="3" y="7" width="10" height="7" />
      <path d="M5 7 L5 5 C 5 3, 7 2, 8 2 C 9 2, 11 3, 11 5" />
    </Icon>
  ),

  // time + season — SunControls placeholder bars (issue #233). Ported
  // from design_handoff_time_season_sliders/source/icons.jsx; Sun
  // above is reused for the noon position.
  Moon: (props: IconProps) => (
    <Icon {...props}>
      <path d="M12.5 9.5 C 11.5 11.5, 9.5 13, 7 13 C 4 13, 2 11, 2 8 C 2 5.5, 3.5 3.5, 5.5 2.5 C 5 4, 5 6.5, 6.5 8 C 8 9.5, 10.5 9.8, 12.5 9.5 Z" />
    </Icon>
  ),
  // Filled disc + short straight rays. MUST stay visually distinct
  // from the outlined Sun above so the noon-of-day and mid-summer
  // markers don't collide.
  SunFilled: (props: IconProps) => (
    <Icon {...props}>
      <circle cx="8" cy="8" r="3" fill="currentColor" stroke="none" />
      <path d="M8 1.5 L8 3 M8 13 L8 14.5 M1.5 8 L3 8 M13 8 L14.5 8 M3.2 3.2 L4.3 4.3 M11.7 11.7 L12.8 12.8 M3.2 12.8 L4.3 11.7 M11.7 4.3 L12.8 3.2" />
    </Icon>
  ),
  Clock: (props: IconProps) => (
    <Icon {...props}>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.5 L8 8 L10.5 9.5" />
    </Icon>
  ),
  Calendar: (props: IconProps) => (
    <Icon {...props}>
      <rect x="2.5" y="3.5" width="11" height="10" rx="0.5" />
      <path d="M2.5 6.5 L13.5 6.5 M5.5 2 L5.5 5 M10.5 2 L10.5 5" />
    </Icon>
  ),
  Snow: (props: IconProps) => (
    <Icon {...props}>
      <path d="M8 1.5 L8 14.5 M2 8 L14 8 M3.5 3.5 L12.5 12.5 M12.5 3.5 L3.5 12.5" />
      <path d="M6 2.5 L8 1 L10 2.5 M6 13.5 L8 15 L10 13.5 M2.5 6 L1 8 L2.5 10 M13.5 6 L15 8 L13.5 10" />
    </Icon>
  ),
  Leaf: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 13 C 3 8, 6 3.5, 13 3 C 12.5 10, 8 13, 3 13 Z" />
      <path d="M3 13 L9 7" />
    </Icon>
  ),

  // glyphs
  Plus: (props: IconProps) => (
    <Icon {...props}>
      <path d="M8 3 L8 13 M3 8 L13 8" />
    </Icon>
  ),
  Minus: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 8 L13 8" />
    </Icon>
  ),
  Close: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 3 L13 13 M13 3 L3 13" />
    </Icon>
  ),
  Check: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 8 L7 12 L13 4" />
    </Icon>
  ),
  ChevDown: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 6 L8 11 L13 6" />
    </Icon>
  ),
  ChevRight: (props: IconProps) => (
    <Icon {...props}>
      <path d="M6 3 L11 8 L6 13" />
    </Icon>
  ),

  // history
  Undo: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 7 L7 7 C 11 7, 13 9, 13 12" />
      <path d="M3 7 L6 4 M3 7 L6 10" />
    </Icon>
  ),
  Redo: (props: IconProps) => (
    <Icon {...props}>
      <path d="M13 7 L9 7 C 5 7, 3 9, 3 12" />
      <path d="M13 7 L10 4 M13 7 L10 10" />
    </Icon>
  ),

  // viewport / orientation
  Grid: (props: IconProps) => (
    <Icon {...props}>
      <rect x="2" y="2" width="12" height="12" />
      <path d="M2 6 L14 6 M2 10 L14 10 M6 2 L6 14 M10 2 L10 14" />
    </Icon>
  ),
  Snap: (props: IconProps) => (
    <Icon {...props}>
      <path d="M2 8 L14 8 M8 2 L8 14" />
      <circle cx="8" cy="8" r="2.5" fill="currentColor" stroke="none" opacity="0.85" />
    </Icon>
  ),
  North: (props: IconProps) => (
    <Icon {...props}>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4 L8 12 M5 8 L8 4 L11 8" fill="currentColor" fillOpacity="0.4" />
    </Icon>
  ),
  Camera: (props: IconProps) => (
    <Icon {...props}>
      <rect x="2" y="5" width="12" height="8" rx="0.5" />
      <circle cx="8" cy="9" r="2.2" />
      <path d="M5.5 5 L6.5 3 L9.5 3 L10.5 5" />
    </Icon>
  ),
  Search: (props: IconProps) => (
    <Icon {...props}>
      <circle cx="7" cy="7" r="4" />
      <path d="M10 10 L13.5 13.5" />
    </Icon>
  ),
  Map: (props: IconProps) => (
    <Icon {...props}>
      <path d="M2 4 L6 2 L10 4 L14 2 L14 12 L10 14 L6 12 L2 14 Z" />
      <path d="M6 2 L6 12 M10 4 L10 14" />
    </Icon>
  ),

  // scene primitives
  Building: (props: IconProps) => (
    <Icon {...props}>
      <rect x="3" y="2" width="6" height="12" />
      <rect x="9" y="6" width="4" height="8" />
      <path d="M5 5 L5 5.5 M7 5 L7 5.5 M5 8 L5 8.5 M7 8 L7 8.5 M5 11 L5 11.5 M7 11 L7 11.5 M11 9 L11 9.5 M11 12 L11 12.5" />
    </Icon>
  ),
  Road: (props: IconProps) => (
    <Icon {...props}>
      <path d="M4 2 L6 14 M12 2 L10 14" />
      <path d="M8 3 L8 5 M8 7 L8 9 M8 11 L8 13" strokeDasharray="2 1.5" />
    </Icon>
  ),
  Tree: (props: IconProps) => (
    <Icon {...props}>
      <path d="M8 2 C 5 4, 4 7, 6 9 L10 9 C 12 7, 11 4, 8 2 Z" />
      <path d="M8 9 L8 14" />
    </Icon>
  ),
  Terrain: (props: IconProps) => (
    <Icon {...props}>
      <path d="M2 12 L5 6 L8 10 L11 4 L14 12 Z" />
    </Icon>
  ),

  // file / settings
  Download: (props: IconProps) => (
    <Icon {...props}>
      <path d="M8 2 L8 11 M5 8 L8 11 L11 8" />
      <path d="M3 13 L13 13" />
    </Icon>
  ),
  Folder: (props: IconProps) => (
    <Icon {...props}>
      <path d="M2 4 L6 4 L7.5 5.5 L14 5.5 L14 12 L2 12 Z" />
    </Icon>
  ),
  Settings: (props: IconProps) => (
    <Icon {...props}>
      <circle cx="8" cy="8" r="2" />
      <path d="M8 1 L8 3 M8 13 L8 15 M1 8 L3 8 M13 8 L15 8 M3 3 L4.5 4.5 M11.5 11.5 L13 13 M3 13 L4.5 11.5 M11.5 4.5 L13 3" />
    </Icon>
  ),

  // edit
  Reset: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 8 C 3 4.5, 5.5 2, 8 2 C 11 2, 13 4.5, 13 8 C 13 11.5, 10.5 14, 8 14" />
      <path d="M3 5 L3 8 L6 8" />
    </Icon>
  ),
  Trash: (props: IconProps) => (
    <Icon {...props}>
      <path d="M3 4 L13 4 M5 4 L5 13 L11 13 L11 4 M6.5 4 L6.5 2 L9.5 2 L9.5 4" />
      <path d="M7 7 L7 11 M9 7 L9 11" />
    </Icon>
  ),
  Copy: (props: IconProps) => (
    <Icon {...props}>
      <rect x="2" y="2" width="9" height="9" />
      <path d="M5 11 L5 14 L14 14 L14 5 L11 5" />
    </Icon>
  ),

  // misc
  Hand: (props: IconProps) => (
    <Icon {...props} strokeWidth={1.1}>
      <path d="M5 9 L5 4 C 5 3.4, 5.4 3, 6 3 C 6.6 3, 7 3.4, 7 4 L7 8 M7 8 L7 3 C 7 2.4, 7.4 2, 8 2 C 8.6 2, 9 2.4, 9 3 L9 8 M9 8 L9 3 C 9 2.4, 9.4 2, 10 2 C 10.6 2, 11 2.4, 11 3 L11 8 M11 8 L11 5 C 11 4.4, 11.4 4, 12 4 C 12.6 4, 13 4.4, 13 5 L13 10 C 13 13, 11 14, 9 14 L7 14 C 4 14, 3 12, 3 10 L3 8 C 3 7.4, 3.4 7, 4 7 C 4.6 7, 5 7.4, 5 8 Z" />
    </Icon>
  ),
  Window: (props: IconProps) => (
    <Icon {...props}>
      <rect x="3" y="2" width="10" height="12" />
      <path d="M3 8 L13 8 M8 2 L8 14" />
    </Icon>
  ),
  Door: (props: IconProps) => (
    <Icon {...props}>
      <rect x="4" y="2" width="8" height="12" />
      <circle cx="10" cy="8" r="0.6" fill="currentColor" />
    </Icon>
  ),
};

export type IconName = keyof typeof Icons;
