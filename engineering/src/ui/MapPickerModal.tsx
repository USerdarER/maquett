import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet-draw/dist/leaflet.draw.css";
import type { Bbox } from "../import/geoTransform";
import { bboxAreaKm2 } from "../import/geoTransform";
import { useMapImport, type ImportResult } from "../import/useMapImport";

// Leaflet-draw is side-effect only
import "leaflet-draw";

type Props = {
  onImportComplete: (result: ImportResult) => void;
  onClose: () => void;
};

const TOKEN = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;

export function MapPickerModal({ onImportComplete, onClose }: Props) {
  const mapRef = useRef<L.Map | null>(null);
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const drawnLayersRef = useRef<L.FeatureGroup | null>(null);
  const [bbox, setBbox] = useState<Bbox | null>(null);
  const [areaKm2, setAreaKm2] = useState<number | null>(null);
  const { status, startImport, confirmLargeImport, reset } = useMapImport();

  useEffect(() => {
    const el = mapElRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, { zoomControl: true }).setView([41.0082, 28.9784], 15);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const drawn = new L.FeatureGroup();
    map.addLayer(drawn);
    drawnLayersRef.current = drawn;

    const drawControl = new (L.Control as typeof L.Control & {
      Draw: new (opts: object) => L.Control;
    }).Draw({
      draw: {
        rectangle: { shapeOptions: { color: "#a07850", weight: 2 } },
        polyline: false,
        polygon: false,
        circle: false,
        marker: false,
        circlemarker: false,
      },
      edit: { featureGroup: drawn },
    });
    map.addControl(drawControl);

    map.on("draw:created", (e) => {
      const layer = (e as { layer: L.Layer; layerType: string }).layer;
      drawn.clearLayers();
      drawn.addLayer(layer);
      if (layer instanceof L.Rectangle) {
        const b = layer.getBounds();
        const newBbox: Bbox = {
          west: b.getWest(),
          south: b.getSouth(),
          east: b.getEast(),
          north: b.getNorth(),
        };
        setBbox(newBbox);
        setAreaKm2(bboxAreaKm2(newBbox));
      }
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // React to import completion
  useEffect(() => {
    if (status.phase === "done") {
      onImportComplete(status.result);
    }
  }, [status, onImportComplete]);

  function handleImport() {
    if (!bbox) return;
    if (!TOKEN) {
      alert("Set VITE_MAPBOX_TOKEN in engineering/.env.local to enable terrain import.");
      return;
    }
    const outcome = startImport(bbox, TOKEN);
    if (outcome.needsConfirm) return;
  }

  function handleConfirmLarge() {
    if (!bbox || !TOKEN) return;
    confirmLargeImport(bbox, TOKEN);
  }

  const isLoading = status.phase === "loading";

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="bg-panel border border-stroke rounded-lg flex flex-col w-full max-w-3xl h-[600px] overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-stroke shrink-0">
          <div>
            <div className="text-[11px] font-bold tracking-[3px] text-hi font-mono">IMPORT FROM MAP</div>
            <div className="text-[9px] text-dim font-mono mt-1">Draw a rectangle to select your site area</div>
          </div>
          <button
            onClick={onClose}
            className="text-dim hover:text-hi font-mono text-sm px-2"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* Map */}
        <div className="flex-1 relative">
          <div ref={mapElRef} className="absolute inset-0" />

          {/* Confirm large area overlay */}
          {status.phase === "confirm-large" && (
            <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-10">
              <div className="bg-panel border border-stroke rounded-lg p-5 max-w-xs text-center">
                <div className="text-[10px] text-warm font-mono mb-2 tracking-[1px]">LARGE AREA</div>
                <p className="text-[11px] text-hi font-mono mb-4">
                  {areaKm2?.toFixed(2)} km² — this may be slow to load.<br />Continue?
                </p>
                <div className="flex gap-2 justify-center">
                  <button onClick={handleConfirmLarge} className="px-3 py-1.5 bg-warm text-bg text-[10px] font-mono rounded">
                    Continue
                  </button>
                  <button onClick={reset} className="px-3 py-1.5 border border-stroke text-dim text-[10px] font-mono rounded">
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Loading overlay */}
          {isLoading && (
            <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-10">
              <div className="text-center">
                <div className="text-[10px] text-hi font-mono tracking-[2px] mb-2">
                  {status.phase === "loading" ? status.step : "Loading…"}
                </div>
                <div className="text-[9px] text-dim font-mono">Fetching terrain, buildings &amp; roads…</div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-stroke flex items-center justify-between shrink-0">
          <div className="text-[9px] text-dim font-mono">
            {bbox
              ? `${areaKm2?.toFixed(3)} km² selected`
              : "No area selected — draw a rectangle on the map"}
          </div>

          {status.phase === "error" && (
            <div className="text-[9px] text-red-400 font-mono max-w-xs text-right">
              {status.message}
            </div>
          )}

          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 border border-stroke text-dim text-[10px] font-mono rounded hover:text-hi"
            >
              Cancel
            </button>
            <button
              onClick={handleImport}
              disabled={!bbox || isLoading}
              className="px-3 py-1.5 bg-warm text-bg text-[10px] font-mono rounded disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90"
            >
              {isLoading ? "Importing…" : "Import"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
