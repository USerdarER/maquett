import { formatDistance } from "../editing/measureMode";

type Props = {
  pointsPlaced: 0 | 1 | 2;
  /** Live cursor distance while one point is placed; ignored after commit. */
  liveDistance: number | null;
  /** Committed distance after the second click. */
  committedDistance: number | null;
};

export function MeasureHint({ pointsPlaced, liveDistance, committedDistance }: Props) {
  let message: string;
  if (pointsPlaced === 0) {
    message = "Click starting point on the terrain or a building";
  } else if (pointsPlaced === 1) {
    const live = liveDistance !== null ? formatDistance(liveDistance) : "—";
    message = `${live}  ·  Click ending point  ·  Esc to cancel`;
  } else {
    const final = committedDistance !== null ? formatDistance(committedDistance) : "—";
    message = `${final}  ·  Click to measure again  ·  Esc to exit`;
  }
  return (
    <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-panel/85 backdrop-blur-[8px] rounded-md px-4 py-2 border border-warm text-hi font-mono text-[11px] tracking-[1.5px] pointer-events-none">
      {message}
    </div>
  );
}
