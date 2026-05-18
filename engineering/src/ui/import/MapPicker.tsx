import { useEffect, useRef, useState, useCallback } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  MAP_SOURCES,
  DEFAULT_MAP_SOURCE,
  DEFAULT_DETAIL_FLAGS,
  DEFAULT_ELEVATION_PROVIDER,
  DEFAULT_GENERATION_MODE,
  DETAIL_FLAGS,
  ELEVATION_PROVIDERS,
  GENERATION_MODES,
} from "../../geo/types";
import type {
  BBox,
  MapSource,
  DetailFlags,
  ElevationProvider,
  GenerationMode,
} from "../../geo/types";
import { bboxMetres } from "../../geo/coordinateConvert";
import { fetchWithTimeout, isTimeoutError } from "../../geo/httpClient";
import { API_BASE } from "../../geo/apiBase";

// ---------------------------------------------------------------------------
// MapPicker
// ---------------------------------------------------------------------------
// Full-screen overlay that lets the user choose a geographic bounding box.
// Uses MapLibre GL JS with OpenFreeMap tiles (no API key required).
// The user can search for a place (Nominatim) and draw a rectangle on the map.
// ---------------------------------------------------------------------------

type Props = {
  onConfirm: (
    bbox: BBox,
    mode: GenerationMode,
    detail: DetailFlags,
    elevationProvider: ElevationProvider,
    mapSource: MapSource,
  ) => void;
  onCancel?: () => void;
  /**
   * When true, the Import button is disabled and labelled "IMPORTING…".
   * Used by the landing flow (Phase 5 / ADR-025) where the picker stays
   * mounted during the import pipeline; the modal re-import path closes
   * the picker on confirm and leaves this undefined.
   */
  isImporting?: boolean;
};

type NominatimResult = {
  display_name: string;
  lat: string;
  lon: string;
  boundingbox: [string, string, string, string];
};

// Positron — open-source CARTO-derived monochrome style. Matches TopoExport's
// architectural look (desaturated land, single-family roads, near-zero POI
// noise). Same OpenMapTiles schema as the Liberty style we used previously.
const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/positron";
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const BBOX_WARNING_METRES = 500;
// Hard cap above which Confirm is disabled. Both the Overpass query and the
// elevation grid scale linearly with area; >2 km × 2 km routinely tips into
// 50 MB+ Overpass responses and exhausts the Open-Meteo elevation rate limit.
const BBOX_HARD_CAP_METRES = 2000;

// Picker palette — kept in lockstep with `theme.ts` so the basemap previews the
// 3D-scene aesthetic. Hex literals (not the Tailwind tokens) because they
// flow into MapLibre paint expressions, not CSS.
const BUILDING_FILL = "#f5f2ed";    // theme.terrain
const BUILDING_OUTLINE = "#a09a90"; // theme.contour darkened for clear hairlines
const BBOX_FILL = "#d4a574";        // theme.warm
const BBOX_OUTLINE = "#1a1a1a";

// Symbol-layer ids whose source-layer is `poi` or whose id starts with one of
// these prefixes — Positron is already minimal, but the few remaining icons
// (camera, hospital, etc.) read as visual noise in a survey context.
const POI_LAYER_PREFIXES = ["poi", "aerodrome_label", "transit"];

// Hand-written narrow surface of maplibre's `Map` — only the methods we read
// off `mapRef.current`. Kept local so we don't pull maplibre types into the
// module bundle (the runtime import is dynamic for code splitting).
//
// `setData` is optional because maplibre's base `Source` type (what
// `getSource` returns) doesn't expose it — only `GeoJSONSource` does. We only
// ever call it on the bbox-rect source we added ourselves, which is GeoJSON.
// `id` is included so the Source-shaped object has a non-optional property in
// common with maplibre's `Source` (without it, TypeScript's weak-type check
// rejects the assignment of `Map` to `MapApi`).
type MapApi = {
  remove(): void;
  getSource(id: string): { id: string; setData?(data: unknown): void } | undefined;
  isStyleLoaded(): boolean | void;
  // Mirrors maplibre's `PointLike = Point | [number, number]` accepted shape so
  // `Map` is structurally assignable to `MapApi`. We only ever pass `{x,y}`.
  unproject(point: { x: number; y: number } | [number, number]): { lng: number; lat: number };
  getContainer(): HTMLElement;
  panBy(offset: [number, number], opts?: { animate: boolean }): void;
  getBearing(): number;
  setBearing(b: number): void;
  getPitch(): number;
  setPitch(p: number): void;
  jumpTo(opts: { bearing?: number; pitch?: number }): void;
  easeTo(opts: { bearing?: number; pitch?: number; duration?: number }): void;
  flyTo(opts: { center: [number, number]; zoom: number }): void;
};

export function MapPicker({ onConfirm, onCancel, isImporting }: Props) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapApi | null>(null);

  const [bbox, setBbox] = useState<BBox | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastQueriedRef = useRef("");

  // "view" = left-drag rotates, right-drag pans.
  // "draw" = left-drag draws bbox, right-drag still pans.
  const [mode, setMode] = useState<"view" | "draw">("view");
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // Generation mode (3D vs Flat) chosen before clicking Import. Stamped onto
  // the resulting ImportedScene; TopoModel branches on scene.mode (ADR-034).
  // Re-mounting this component (cold start, re-import) resets to "3d" — that
  // is the intended behaviour per spec (no persistence).
  const [genMode, setGenMode] = useState<GenerationMode>(DEFAULT_GENERATION_MODE);

  // Per-feature detail toggles. Phase A (ADR-036): plumbed through the
  // onConfirm chain to App.tsx → importFromBbox, but the orchestrator
  // currently ignores them. Re-mounting MapPicker resets to defaults — same
  // no-persistence contract as `genMode` above.
  const [detail, setDetail] = useState<DetailFlags>(DEFAULT_DETAIL_FLAGS);

  // Elevation source — picks which DEM populates the height grid. Plumbed
  // through onConfirm → importFromBbox → ELEVATION_FETCHERS in the
  // orchestrator. Same no-persistence contract: re-mounting resets to
  // `DEFAULT_ELEVATION_PROVIDER`. The control hides entirely in Flat mode
  // since flat imports short-circuit elevation regardless of provider.
  const [elevationProvider, setElevationProvider] = useState<ElevationProvider>(
    DEFAULT_ELEVATION_PROVIDER,
  );

  // Map data source — OSM (default) vs Overture (Backend Phase 4 introduced it
  // for buildings; Phase 5 broadened it to roads/water/parks/walls too —
  // ADR-052). Same no-persistence contract as elevationProvider: re-mounting
  // resets to `DEFAULT_MAP_SOURCE`. Shown in BOTH 3D and Flat modes (these
  // layers exist either way, unlike elevation which Flat mode skips).
  const [mapSource, setMapSource] = useState<MapSource>(
    DEFAULT_MAP_SOURCE,
  );

  // Active gesture (set on mousedown, cleared on mouseup). mousemove can't
  // reliably read e.button across browsers, so we capture the dispatch here.
  type Gesture = {
    kind: "pan" | "rotate" | "draw";
    lastX: number;
    lastY: number;
    startX: number;
    startY: number;
  };
  const gestureRef = useRef<Gesture | null>(null);

  // Bbox dimensions in metres for the readout
  const dims = bbox ? bboxMetres(bbox) : null;
  const bboxTooLarge = dims ? dims.width > BBOX_WARNING_METRES || dims.height > BBOX_WARNING_METRES : false;
  const bboxOverHardCap = dims ? dims.width > BBOX_HARD_CAP_METRES || dims.height > BBOX_HARD_CAP_METRES : false;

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

      // Take ownership of all mouse buttons. We re-implement pan + rotate on
      // the wrapper div so we can route left/right buttons by mode.
      map.dragPan.disable();
      map.dragRotate.disable();
      map.touchZoomRotate.disableRotation();

      map.on("load", () => {
        if (cancelled) return;

        // 1. Strip residual POI / transit / aerodrome symbol layers so the
        //    canvas reads as a survey, not a wayfinder.
        const style = map.getStyle();
        if (style && Array.isArray(style.layers)) {
          for (const layer of style.layers) {
            const id: string = layer.id;
            const sourceLayer: string | undefined = (layer as { "source-layer"?: string })["source-layer"];
            const looksLikePoi =
              POI_LAYER_PREFIXES.some((p) => id.startsWith(p)) ||
              sourceLayer === "poi";
            if (looksLikePoi) {
              try {
                map.setLayoutProperty(id, "visibility", "none");
              } catch {
                // Ignore — Positron sometimes ships layers without layout props.
              }
            }
          }
        }

        // 2. Lift building contrast so footprint shapes are clearly readable
        //    while the user is composing a bbox. Match the 3D-scene palette
        //    so the picker visually previews the export aesthetic.
        try {
          map.setPaintProperty("building", "fill-color", BUILDING_FILL);
          map.setPaintProperty("building", "fill-outline-color", BUILDING_OUTLINE);
          map.setPaintProperty("building", "fill-opacity", 1);
        } catch {
          // Layer id may differ across Positron versions — skip silently.
        }

        // 2b. Add a fill-extrusion layer on top of the 2D building layer.
        //     In plan view (pitch=0) it overlays the flat footprints with no
        //     visible difference; once the user rotates and pitches, OSM
        //     building heights rise as warm off-white volumes — same palette
        //     as the 3D scene so the picker previews the export aesthetic.
        try {
          const buildingLayer = (style?.layers ?? []).find(
            (l) => l.id === "building",
          ) as
            | { source?: string; "source-layer"?: string }
            | undefined;
          const source = buildingLayer?.source ?? "openmaptiles";
          const sourceLayer = buildingLayer?.["source-layer"] ?? "building";
          map.addLayer({
            id: "building-3d",
            type: "fill-extrusion",
            source,
            "source-layer": sourceLayer,
            minzoom: 13,
            paint: {
              "fill-extrusion-color": BUILDING_FILL,
              // OpenMapTiles encodes height on the `render_height` / `height`
              // attrs; fall back to 6 m for buildings without tags.
              "fill-extrusion-height": [
                "coalesce",
                ["get", "render_height"],
                ["get", "height"],
                6,
              ],
              "fill-extrusion-base": [
                "coalesce",
                ["get", "render_min_height"],
                0,
              ],
              // Driven dynamically by the `pitch` listener below — start
              // invisible so plan view is identical to the pre-3D look.
              "fill-extrusion-opacity": 0,
            },
          });

          // Pitch-driven fade: 0 at plan view, 0.85 by ~15° tilt.
          const updateExtrusionOpacity = () => {
            const pitch = map.getPitch();
            const t = Math.max(0, Math.min(1, pitch / 15));
            try {
              map.setPaintProperty("building-3d", "fill-extrusion-opacity", t * 0.85);
            } catch {
              // Layer was removed (e.g. map disposed mid-event)
            }
          };
          map.on("pitch", updateExtrusionOpacity);
          map.on("pitchend", updateExtrusionOpacity);
        } catch {
          // Source/layer name may differ on future Positron revisions.
        }

        // 3. Add the bbox draw rectangle. Warm fill + dark hairline so it
        //    reads on the lighter Positron canvas (the previous
        //    white-on-grey @ 15 % opacity disappeared on Positron).
        map.addSource("bbox-rect", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "bbox-fill",
          type: "fill",
          source: "bbox-rect",
          paint: { "fill-color": BBOX_FILL, "fill-opacity": 0.2 },
        });
        map.addLayer({
          id: "bbox-outline",
          type: "line",
          source: "bbox-rect",
          paint: { "line-color": BBOX_OUTLINE, "line-width": 2 },
        });
      });
    }

    void initMap();

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Bbox drawing via mouse events on the map canvas
  // ---------------------------------------------------------------------------
  const updateRectLayer = useCallback((newBbox: BBox | null) => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const source = map.getSource("bbox-rect");
    if (!source?.setData) return;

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

  // ---------------------------------------------------------------------------
  // Unified mouse dispatch. Right button always pans. Left button rotates in
  // view mode, draws in draw mode. Middle button is ignored.
  // ---------------------------------------------------------------------------
  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const map = mapRef.current;
    if (!map) return;

    let kind: Gesture["kind"] | null = null;
    if (e.button === 2) kind = "pan";
    else if (e.button === 0) kind = modeRef.current === "draw" ? "draw" : "rotate";
    if (!kind) return;

    e.preventDefault();
    gestureRef.current = {
      kind,
      lastX: e.clientX,
      lastY: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
    };
  }, []);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g) return;
      const map = mapRef.current;
      if (!map) return;

      const dx = e.clientX - g.lastX;
      const dy = e.clientY - g.lastY;

      if (g.kind === "pan") {
        // panBy moves the viewport; positive panBy([dx,dy]) = scene moves
        // left/up. To follow the cursor we negate.
        map.panBy([-dx, -dy], { animate: false });
      } else if (g.kind === "rotate") {
        const bearing = map.getBearing() - dx * 0.4;
        const pitch = Math.max(0, Math.min(60, map.getPitch() + dy * 0.4));
        map.jumpTo({ bearing, pitch });
      } else {
        // draw — recompute bbox from start→current cursor in container coords
        const container = map.getContainer();
        const rect = container.getBoundingClientRect();
        const startX = g.startX - rect.left;
        const startY = g.startY - rect.top;
        const endX = e.clientX - rect.left;
        const endY = e.clientY - rect.top;
        const sw = map.unproject({
          x: Math.min(startX, endX),
          y: Math.max(startY, endY),
        });
        const ne = map.unproject({
          x: Math.max(startX, endX),
          y: Math.min(startY, endY),
        });
        updateRectLayer({ west: sw.lng, south: sw.lat, east: ne.lng, north: ne.lat });
      }

      g.lastX = e.clientX;
      g.lastY = e.clientY;
    },
    [updateRectLayer],
  );

  const handleMouseUp = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g) return;
      const map = mapRef.current;
      if (!map) {
        gestureRef.current = null;
        return;
      }

      if (g.kind === "draw") {
        const container = map.getContainer();
        const rect = container.getBoundingClientRect();
        const startX = g.startX - rect.left;
        const startY = g.startY - rect.top;
        const endX = e.clientX - rect.left;
        const endY = e.clientY - rect.top;
        // Require a minimum drag size to avoid accidental single-click bbox
        if (Math.abs(endX - startX) >= 10 && Math.abs(endY - startY) >= 10) {
          const sw = map.unproject({
            x: Math.min(startX, endX),
            y: Math.max(startY, endY),
          });
          const ne = map.unproject({
            x: Math.max(startX, endX),
            y: Math.min(startY, endY),
          });
          const newBbox: BBox = {
            west: sw.lng,
            south: sw.lat,
            east: ne.lng,
            north: ne.lat,
          };
          setBbox(newBbox);
          updateRectLayer(newBbox);
          // Auto-return to view mode so a stray click doesn't clear the bbox
          setMode("view");
        }
      }

      gestureRef.current = null;
    },
    [updateRectLayer],
  );

  const handleContextMenu = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
  }, []);

  const resetToNorth = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ bearing: 0, pitch: 0, duration: 400 });
  }, []);

  // ---------------------------------------------------------------------------
  // Location search (Nominatim, debounced + abortable)
  //
  // Empty-query clears live in `onSearchChange` (below), not here — calling
  // setState synchronously inside an effect body trips
  // react-hooks/set-state-in-effect and triggers a cascading render.
  // ---------------------------------------------------------------------------
  const onSearchChange = useCallback((value: string) => {
    setSearchQuery(value);
    if (!value.trim()) {
      setSearchResults([]);
      setSearchError(null);
    }
  }, []);

  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    if (!searchQuery.trim()) return;
    if (searchQuery === lastQueriedRef.current) return;
    lastQueriedRef.current = searchQuery;
    const controller = new AbortController();
    searchDebounceRef.current = setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        // Browsers send Origin/Referer automatically — that's the
        // identification Nominatim's policy asks of browser-side callers.
        // The 30 s timeout caps a hung mirror; AbortError still flows from
        // the user-cancel path (next keystroke or modal unmount).
        const qs = `?q=${encodeURIComponent(searchQuery)}&format=json&limit=5`;
        const reqInit = {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        };
        // Try the same-origin proxy first; fall back to Nominatim direct on
        // any failure (Backend Phase 1, ADR-052 — the proxy is optional).
        const fetchSearch = async (): Promise<Response> => {
          try {
            const r = await fetchWithTimeout(`${API_BASE}/geocode${qs}`, reqInit);
            if (r.ok) return r;
          } catch (proxyErr) {
            if (controller.signal.aborted) throw proxyErr;
          }
          return fetchWithTimeout(`${NOMINATIM_URL}${qs}`, reqInit);
        };
        const res = await fetchSearch();
        if (res.ok) {
          const data = (await res.json()) as NominatimResult[];
          if (!controller.signal.aborted) setSearchResults(data);
        } else if (!controller.signal.aborted) {
          setSearchError("Search failed — try again in a moment.");
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (isTimeoutError(err)) {
          setSearchError("Search timed out — check connection.");
        } else if (!(err instanceof DOMException && err.name === "AbortError")) {
          setSearchError("Search failed — check connection.");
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
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: [parseFloat(result.lon), parseFloat(result.lat)], zoom: 15 });
    lastQueriedRef.current = result.display_name;
    setSearchQuery(result.display_name);
    setSearchResults([]);
    setSearchError(null);
  }, []);

  // ---------------------------------------------------------------------------
  // Confirm
  // ---------------------------------------------------------------------------
  const handleConfirm = useCallback(() => {
    if (!bbox || bboxOverHardCap) return;
    onConfirm(bbox, genMode, detail, elevationProvider, mapSource);
  }, [
    bbox,
    bboxOverHardCap,
    onConfirm,
    genMode,
    detail,
    elevationProvider,
    mapSource,
  ]);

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
                  className="w-full text-left px-3 py-2 font-mono text-[10px] text-accent hover:bg-warm/10 border-b border-stroke last:border-0 cursor-pointer"
                >
                  {r.display_name}
                </button>
              ))}
            </div>
          )}
          {searchError && searchResults.length === 0 && !isSearching && (
            <div className="absolute top-full left-0 right-0 mt-1 bg-panel border border-warm rounded-md px-3 py-2 font-mono text-[10px] text-warm z-10">
              {searchError}
            </div>
          )}
        </div>

        {/* Generation mode — picks how the scene is built. Re-import to switch (ADR-034). */}
        <div>
          <p
            id="genmode-label"
            className="font-mono text-[10px] tracking-[1px] text-dim mb-1.5"
          >
            GENERATION MODE
          </p>
          {/* aria-labelledby points at the visible heading so screen readers
              announce "Generation mode" once, not once for the heading and
              once for the radiogroup's own label. */}
          <div
            role="radiogroup"
            aria-labelledby="genmode-label"
            className="grid grid-cols-2 gap-1.5"
          >
            {GENERATION_MODES.map((m) => {
              const active = genMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={m.description}
                  onClick={() => setGenMode(m.id)}
                  // Inactive uses `text-accent` (#c8c8c8 → ~9.5:1 on bg-panel)
                  // rather than `text-dim` (#6a6a7a → ~2.85:1, below WCAG AA's
                  // 4.5:1 for small text). Hover still lifts to text-hi.
                  className={`py-2 rounded-md font-mono text-[11px] transition-colors cursor-pointer border ${
                    active
                      ? "bg-warm/10 border-warm text-hi"
                      : "bg-panel border-stroke text-accent hover:text-hi hover:border-accent"
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Elevation source — Open-Meteo vs AWS Terrain Tiles. Hidden in Flat
            mode since flat imports skip elevation entirely (orchestrator
            short-circuits to a 2×2 zero grid). Adding a future provider:
            one entry in ELEVATION_PROVIDERS + one fetcher module + one entry
            in importOrchestrator's ELEVATION_FETCHERS — this control picks
            it up automatically. */}
        {genMode !== "flat" && (
          <div>
            <p
              id="elev-provider-label"
              className="font-mono text-[10px] tracking-[1px] text-dim mb-1.5"
            >
              ELEVATION SOURCE
            </p>
            <div
              role="radiogroup"
              aria-labelledby="elev-provider-label"
              className="grid grid-cols-2 gap-1.5"
            >
              {ELEVATION_PROVIDERS.map((p) => {
                const active = elevationProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={p.description}
                    onClick={() => setElevationProvider(p.id)}
                    className={`py-2 rounded-md font-mono text-[11px] transition-colors cursor-pointer border ${
                      active
                        ? "bg-warm/10 border-warm text-hi"
                        : "bg-panel border-stroke text-accent hover:text-hi hover:border-accent"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Map data source — OSM vs Overture (Backend Phase 4 buildings;
            Phase 5 broadened to roads/water/parks/walls — ADR-052). Shown in
            both modes (these layers exist in 3D and Flat). Adding a future
            source: one entry in MAP_SOURCES + the per-layer branches in
            importOrchestrator — this control picks it up automatically (same
            pattern as ELEVATION SOURCE). */}
        <div>
          <p
            id="map-source-label"
            className="font-mono text-[10px] tracking-[1px] text-dim mb-1.5"
          >
            MAP DATA
          </p>
          <div
            role="radiogroup"
            aria-labelledby="map-source-label"
            className="grid grid-cols-2 gap-1.5"
          >
            {MAP_SOURCES.map((p) => {
              const active = mapSource === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={p.description}
                  onClick={() => setMapSource(p.id)}
                  className={`py-2 rounded-md font-mono text-[11px] transition-colors cursor-pointer border ${
                    active
                      ? "bg-warm/10 border-warm text-hi"
                      : "bg-panel border-stroke text-accent hover:text-hi hover:border-accent"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Detail toggles — per-feature dimensions of the import. Phase A
            (ADR-036): rendered + plumbed through onConfirm, but the
            orchestrator currently ignores them. Phase B / C will wire each
            row up to Overpass query segments and renderer branches. */}
        <div>
          <p
            id="detail-label"
            className="font-mono text-[10px] tracking-[1px] text-dim mb-1.5"
          >
            DETAIL
          </p>
          {/* The wrapping div is presentational; per-row radiogroups carry
              their own aria-label so screen readers announce the toggled
              feature, not a generic "DETAIL" group. */}
          <div className="flex flex-col gap-1">
            {DETAIL_FLAGS.map((f) => {
              const on = detail[f.id];
              return (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2"
                >
                  <span
                    className="font-mono text-[11px] text-accent truncate"
                    title={f.description}
                  >
                    {f.label}
                  </span>
                  <div
                    role="radiogroup"
                    aria-label={f.label}
                    className="grid grid-cols-2 gap-1 flex-shrink-0"
                  >
                    {(["off", "on"] as const).map((v) => {
                      const active = (v === "on") === on;
                      return (
                        <button
                          key={v}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() =>
                            setDetail((prev) => ({ ...prev, [f.id]: v === "on" }))
                          }
                          className={`px-2.5 py-1 rounded font-mono text-[10px] transition-colors cursor-pointer border ${
                            active
                              ? "bg-warm/10 border-warm text-hi"
                              : "bg-panel border-stroke text-accent hover:text-hi hover:border-accent"
                          }`}
                        >
                          {v === "on" ? "On" : "Off"}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Instructions */}
        <div className="bg-panel border border-stroke rounded-md p-3 font-mono text-[10px] text-dim leading-relaxed">
          <p className="text-accent mb-1">Controls:</p>
          <p>Right-drag to pan · Left-drag to rotate</p>
          <p className="mt-1">Click ⛶ to draw your site · N to reset view</p>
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
            {bboxOverHardCap ? (
              <p className="mt-2 text-warm text-[9px]">
                Pick a smaller area — Maquett supports up to 2 km × 2 km.
              </p>
            ) : bboxTooLarge && (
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

        {/* Attribution. The basemap line (MapLibre / OpenFreeMap / CARTO /
            OpenStreetMap) is provider-independent; the trailing source
            depends on the active elevation provider. Once we add a Credits
            modal to the app shell (see follow-up issue), this inline string
            can be reduced — for now it carries the obligation on its own
            during the import dialog. */}
        <p className="text-[9px] text-dim font-mono mt-auto">
          © MapLibre · OpenFreeMap · CARTO · OpenStreetMap contributors ·{" "}
          {elevationProvider === "aws-terrain-tiles" ? (
            <>
              AWS Terrain Tiles (Mapzen / Joerd —{" "}
              <a
                href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-hi"
              >
                see attribution
              </a>
              )
            </>
          ) : (
            <>Open-Meteo · Copernicus DEM</>
          )}
        </p>

        {/* Actions */}
        <div className="flex gap-2">
          {onCancel && (
            <button
              onClick={onCancel}
              className="flex-1 py-2 rounded-md border border-stroke font-mono text-[11px] text-dim hover:text-hi hover:border-accent cursor-pointer transition-colors"
            >
              Cancel
            </button>
          )}
          <button
            onClick={handleConfirm}
            disabled={isImporting || !bbox || bboxOverHardCap}
            className={`flex-1 py-2 rounded-md font-mono text-[11px] transition-colors ${
              !isImporting && bbox && !bboxOverHardCap
                ? "bg-warm/10 border border-warm text-hi cursor-pointer hover:bg-warm/20"
                : "border border-stroke text-stroke cursor-not-allowed opacity-50"
            }`}
          >
            {isImporting ? "IMPORTING…" : "Import"}
          </button>
        </div>
      </div>

      {/* Map canvas */}
      <div
        className={`flex-1 relative ${mode === "draw" ? "cursor-crosshair" : "cursor-grab"}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onContextMenu={handleContextMenu}
      >
        <div ref={mapContainerRef} className="w-full h-full" />

        {/* Floating control cluster */}
        <div className="absolute top-4 right-4 flex flex-col gap-2 z-10">
          <button
            type="button"
            onClick={() => setMode((m) => (m === "draw" ? "view" : "draw"))}
            aria-label={mode === "draw" ? "Cancel draw" : "Draw site boundary"}
            title={mode === "draw" ? "Cancel draw" : "Draw site boundary"}
            className={`w-10 h-10 rounded-md font-mono text-base flex items-center justify-center transition-colors cursor-pointer ${
              mode === "draw"
                ? "bg-warm/10 border border-warm text-hi"
                : "bg-panel border border-stroke text-dim hover:text-hi hover:border-accent"
            }`}
          >
            <span aria-hidden="true">⛶</span>
          </button>
          <button
            type="button"
            onClick={resetToNorth}
            aria-label="Reset view to north"
            title="Reset view (north up, plan view)"
            className="w-10 h-10 rounded-md font-mono text-[11px] flex items-center justify-center bg-panel border border-stroke text-dim hover:text-hi hover:border-accent transition-colors cursor-pointer"
          >
            <span aria-hidden="true">N↑</span>
          </button>
        </div>
      </div>
    </div>
  );
}
