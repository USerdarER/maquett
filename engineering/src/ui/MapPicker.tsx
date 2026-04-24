import { useEffect, useRef, useState, useCallback } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import type { BBox } from "../geo/types";
import { bboxMetres } from "../geo/coordinateConvert";

// ---------------------------------------------------------------------------
// MapPicker
// ---------------------------------------------------------------------------
// Full-screen overlay that lets the user choose a geographic bounding box.
// Uses MapLibre GL JS with OpenFreeMap tiles (no API key required).
// The user can search for a place (Nominatim) and draw a rectangle on the map.
// ---------------------------------------------------------------------------

type Props = {
  onConfirm: (bbox: BBox) => void;
  onCancel: () => void;
};

type NominatimResult = {
  display_name: string;
  lat: string;
  lon: string;
  boundingbox: [string, string, string, string];
};

const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const BBOX_WARNING_METRES = 500;

export function MapPicker({ onConfirm, onCancel }: Props) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  // Store map instance as unknown to avoid importing full maplibre types at module level
  const mapRef = useRef<unknown>(null);

  const [bbox, setBbox] = useState<BBox | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Drawing state
  const isDrawingRef = useRef(false);
  const drawStartRef = useRef<{ x: number; y: number } | null>(null);

  // Bbox dimensions in metres for the readout
  const dims = bbox ? bboxMetres(bbox) : null;
  const bboxTooLarge = dims ? dims.width > BBOX_WARNING_METRES || dims.height > BBOX_WARNING_METRES : false;

  // ---------------------------------------------------------------------------
  // Map initialisation (dynamic import for code splitting)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      const container = mapContainerRef.current;
      if (!container) return;

      const maplibregl = await import("maplibre-gl");

      if (cancelled) return;

      const map = new maplibregl.Map({
        container,
        style: OPENFREEMAP_STYLE,
        center: [28.9784, 41.0082], // Istanbul as default centre
        zoom: 14,
      });

      // The dynamic import above is async — cleanup may have fired between
      // `await import` and `new Map(...)`. If so, dispose the just-created
      // instance immediately to avoid leaking a WebGL context (StrictMode).
      if (cancelled) {
        map.remove();
        return;
      }

      mapRef.current = map;

      map.on("load", () => {
        if (cancelled) return;
        // Add an empty GeoJSON source + fill layer for the drawn rectangle
        map.addSource("bbox-rect", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "bbox-fill",
          type: "fill",
          source: "bbox-rect",
          paint: { "fill-color": "#ffffff", "fill-opacity": 0.15 },
        });
        map.addLayer({
          id: "bbox-outline",
          type: "line",
          source: "bbox-rect",
          paint: { "line-color": "#000000", "line-width": 2 },
        });
      });
    }

    void initMap();

    return () => {
      cancelled = true;
      if (mapRef.current) {
        (mapRef.current as { remove(): void }).remove();
        mapRef.current = null;
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Bbox drawing via mouse events on the map canvas
  // ---------------------------------------------------------------------------
  const updateRectLayer = useCallback((newBbox: BBox | null) => {
    const map = mapRef.current as {
      getSource(id: string): { setData(data: unknown): void } | undefined;
      isStyleLoaded(): boolean;
    } | null;

    if (!map || !map.isStyleLoaded()) return;
    const source = map.getSource("bbox-rect");
    if (!source) return;

    if (!newBbox) {
      source.setData({ type: "FeatureCollection", features: [] });
      return;
    }

    const { west, east, south, north } = newBbox;
    source.setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [west, south],
                [east, south],
                [east, north],
                [west, north],
                [west, south],
              ],
            ],
          },
          properties: {},
        },
      ],
    });
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const map = mapRef.current as {
      dragPan: { disable(): void };
    } | null;
    if (!map) return;
    map.dragPan.disable();
    isDrawingRef.current = true;
    drawStartRef.current = { x: e.clientX, y: e.clientY };
  }, []);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isDrawingRef.current || !drawStartRef.current) return;
      const map = mapRef.current as {
        unproject(point: { x: number; y: number }): { lng: number; lat: number };
        getContainer(): HTMLElement;
      } | null;
      if (!map) return;

      const container = map.getContainer();
      const rect = container.getBoundingClientRect();

      const startX = drawStartRef.current.x - rect.left;
      const startY = drawStartRef.current.y - rect.top;
      const endX = e.clientX - rect.left;
      const endY = e.clientY - rect.top;

      const sw = map.unproject({ x: Math.min(startX, endX), y: Math.max(startY, endY) });
      const ne = map.unproject({ x: Math.max(startX, endX), y: Math.min(startY, endY) });

      const newBbox: BBox = {
        west: sw.lng,
        south: sw.lat,
        east: ne.lng,
        north: ne.lat,
      };
      updateRectLayer(newBbox);
    },
    [updateRectLayer],
  );

  const handleMouseUp = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isDrawingRef.current || !drawStartRef.current) return;
      const map = mapRef.current as {
        unproject(point: { x: number; y: number }): { lng: number; lat: number };
        getContainer(): HTMLElement;
        dragPan: { enable(): void };
      } | null;
      if (!map) return;

      map.dragPan.enable();
      isDrawingRef.current = false;

      const container = map.getContainer();
      const rect = container.getBoundingClientRect();

      const startX = drawStartRef.current.x - rect.left;
      const startY = drawStartRef.current.y - rect.top;
      const endX = e.clientX - rect.left;
      const endY = e.clientY - rect.top;

      const sw = map.unproject({ x: Math.min(startX, endX), y: Math.max(startY, endY) });
      const ne = map.unproject({ x: Math.max(startX, endX), y: Math.min(startY, endY) });

      // Require a minimum drag size to avoid accidental single-click bbox
      if (Math.abs(endX - startX) < 10 || Math.abs(endY - startY) < 10) {
        drawStartRef.current = null;
        return;
      }

      const newBbox: BBox = {
        west: sw.lng,
        south: sw.lat,
        east: ne.lng,
        north: ne.lat,
      };
      setBbox(newBbox);
      updateRectLayer(newBbox);
      drawStartRef.current = null;
    },
    [updateRectLayer],
  );

  // ---------------------------------------------------------------------------
  // Location search (Nominatim, debounced + abortable)
  //
  // Empty-query clears live in `onSearchChange` (below), not here — calling
  // setState synchronously inside an effect body trips
  // react-hooks/set-state-in-effect and triggers a cascading render.
  // ---------------------------------------------------------------------------
  const onSearchChange = useCallback((value: string) => {
    setSearchQuery(value);
    if (!value.trim()) setSearchResults([]);
  }, []);

  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    if (!searchQuery.trim()) return;
    const controller = new AbortController();
    searchDebounceRef.current = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(
          `${NOMINATIM_URL}?q=${encodeURIComponent(searchQuery)}&format=json&limit=5`,
          { headers: { Accept: "application/json" }, signal: controller.signal },
        );
        if (res.ok) {
          const data = (await res.json()) as NominatimResult[];
          if (!controller.signal.aborted) setSearchResults(data);
        }
      } catch (err) {
        // Ignore aborts; surface other errors to the console for now
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          console.warn("Nominatim search failed:", err);
        }
      } finally {
        if (!controller.signal.aborted) setIsSearching(false);
      }
    }, 600);

    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      controller.abort();
    };
  }, [searchQuery]);

  const flyToResult = useCallback((result: NominatimResult) => {
    const map = mapRef.current as {
      flyTo(opts: { center: [number, number]; zoom: number }): void;
    } | null;
    if (!map) return;
    map.flyTo({ center: [parseFloat(result.lon), parseFloat(result.lat)], zoom: 15 });
    setSearchQuery(result.display_name);
    setSearchResults([]);
  }, []);

  // ---------------------------------------------------------------------------
  // Confirm
  // ---------------------------------------------------------------------------
  const handleConfirm = useCallback(() => {
    if (bbox) onConfirm(bbox);
  }, [bbox, onConfirm]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className="fixed inset-0 z-50 flex bg-bg/95 backdrop-blur-sm">
      {/* Sidebar */}
      <div className="w-[300px] flex-shrink-0 flex flex-col gap-4 p-5 border-r border-stroke overflow-y-auto">
        <div>
          <h2 className="font-mono text-[11px] tracking-[2px] text-hi mb-1">IMPORT FROM MAP</h2>
          <p className="text-[10px] text-dim font-mono leading-relaxed">
            Search for a location, then drag a rectangle on the map to select your site.
          </p>
        </div>

        {/* Search */}
        <div className="relative">
          <input
            type="text"
            placeholder="Search location…"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full bg-panel border border-stroke rounded-md px-3 py-2 font-mono text-[11px] text-hi placeholder:text-dim focus:outline-none focus:border-accent"
          />
          {isSearching && (
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-dim font-mono text-[9px]">
              …
            </span>
          )}
          {searchResults.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-1 bg-panel border border-stroke rounded-md overflow-hidden z-10">
              {searchResults.map((r, i) => (
                <button
                  key={i}
                  onClick={() => flyToResult(r)}
                  className="w-full text-left px-3 py-2 font-mono text-[10px] text-accent hover:bg-warm-soft border-b border-stroke last:border-0 cursor-pointer"
                >
                  {r.display_name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Instructions */}
        <div className="bg-panel border border-stroke rounded-md p-3 font-mono text-[10px] text-dim leading-relaxed">
          <p className="text-accent mb-1">How to select:</p>
          <p>Hold and drag on the map to draw your site boundary.</p>
        </div>

        {/* Bbox info */}
        {dims ? (
          <div className="bg-panel border border-stroke rounded-md p-3 font-mono text-[10px]">
            <div className="flex justify-between text-dim mb-1">
              <span>Width</span>
              <span className="text-hi">{Math.round(dims.width)} m</span>
            </div>
            <div className="flex justify-between text-dim">
              <span>Height</span>
              <span className="text-hi">{Math.round(dims.height)} m</span>
            </div>
            {bboxTooLarge && (
              <p className="mt-2 text-warm text-[9px]">
                Large area — import may be slow and OSM data may be sparse.
              </p>
            )}
          </div>
        ) : (
          <div className="bg-panel border border-stroke rounded-md p-3 font-mono text-[10px] text-dim">
            No area selected yet.
          </div>
        )}

        {/* Attribution */}
        <p className="text-[9px] text-dim font-mono mt-auto">
          © MapLibre · OpenFreeMap · OpenStreetMap contributors · Open-Meteo · Copernicus DEM
        </p>

        {/* Actions */}
        <div className="flex gap-2">
          <button
            onClick={onCancel}
            className="flex-1 py-2 rounded-md border border-stroke font-mono text-[11px] text-dim hover:text-hi hover:border-accent cursor-pointer transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={!bbox}
            className={`flex-1 py-2 rounded-md font-mono text-[11px] transition-colors ${
              bbox
                ? "bg-warm-soft border border-warm text-hi cursor-pointer hover:bg-warm/20"
                : "border border-stroke text-stroke cursor-not-allowed opacity-50"
            }`}
          >
            Import
          </button>
        </div>
      </div>

      {/* Map canvas */}
      <div
        className="flex-1 relative cursor-crosshair"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      >
        <div ref={mapContainerRef} className="w-full h-full" />
      </div>
    </div>
  );
}
