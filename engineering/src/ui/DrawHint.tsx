type Props = {
  pointsPlaced: number;
};

export function DrawHint({ pointsPlaced }: Props) {
  const message =
    pointsPlaced === 0
      ? "Click first corner on the terrain"
      : "Click opposite corner  ·  Esc to cancel";
  return (
    <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-panel/85 backdrop-blur-[8px] rounded-md px-4 py-2 border border-warm text-hi font-mono text-[11px] tracking-[1.5px] pointer-events-none">
      {message}
    </div>
  );
}
