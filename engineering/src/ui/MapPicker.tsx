import { useEffect, useRef, useState, useCallback } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import type { BBox, Polygon } from "../geo/types";
import { bboxMetres } from "../geo/coordinateConvert";
import { fetchWithTimeout, isTimeoutError } from "../geo/httpClient";

// ---------------------------------------------------------------------------
// MapPicker
// ---------------------------------------------------------------------------
// Full-screen overlay that lets the user choose a geographic bounding box.
// Uses MapLibre GL JS with OpenFreeMap tiles (no API key required).
// The user can search for a place (Nominatim) and draw a rectangle on the map.
// ---------------------------------------------------------------------------

type Props = {
  /**
   * Called when the user confirms a selection. `polygon` is provided in
   * polygon mode (lon/lat ring, open form); in rectangle mode it is undefined
   * and only the bbox is meaningful. The bbox is always provided — in polygon
   * mode it is the polygon's axis-aligned bounding box.
   */
  onConfirm: (bbox: BBox, polygon?: Polygon) => void;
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

// Click-vs-drag threshold in container pixels. mousedown→mouseup motion
// below this counts as a click (vertex add); above it counts as a drag.
const CLICK_DRAG_THRESHOLD_PX = 5;

/** AABB of a lon/lat polygon. Empty input returns `null`. */
function polygonToBbox(ring: Polygon): BBox | null {
  if (ring.length === 0) return null;
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  return { west, east, south, north };
}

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

  // "view"    — left-drag rotates, right-drag pans
  // "draw"    — left-drag draws bbox, right-drag pans
  // "polygon" — left-click (no drag) adds a polygon vertex; left-drag still
  //             rotates so power users keep camera control. Right-drag pans.
  //             Polygon-import spike — closes via the Finish button.
  const [mode, setMode] = useState<"view" | "draw" | "polygon">("view");
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // Polygon-import spike state. `polygonVerts` is the in-progress, not-yet-
  // closed vertex chain (lon/lat). `polygon` is the finalized closed polygon
  // ready for confirm. `cursorLngLat` drives the preview line from the last
  // committed vertex to the current cursor position.
  const [polygonVerts, setPolygonVerts] = useState<Polygon>([]);
  const [polygon, setPolygon] = useState<Polygon | null>(null);
  const [cursorLngLat, setCursorLngLat] = useState<[number, number] | null>(null);
  const polygonVertsRef = useRef<Polygon>([]);
  useEffect(() => {
    polygonVertsRef.current = polygonVerts;
  }, [polygonVerts]);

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

  // Derive an "effective" bbox for the readout + hard-cap check. In polygon
  // mode, this is the AABB of the polygon's vertices; in rectangle mode it's
  // the drawn rectangle. Either way, the same 2 km cap applies.
  const polygonAabb = polygon ? polygonToBbox(polygon) : null;
  const effectiveBbox = polygon ? polygonAabb : bbox;
  const dims = effectiveBbox ? bboxMetres(effectiveBbox) : null;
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

        // 4. Polygon-mode sources — same warm fill / dark outline palette as
        //    the bbox rectangle. Two sources: the committed (closed) polygon
        //    and the in-progress vertex chain plus preview tail.
        map.addSource("picker-polygon", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "picker-polygon-fill",
          type: "fill",
          source: "picker-polygon",
          paint: { "fill-color": BBOX_FILL, "fill-opacity": 0.2 },
        });
        map.addLayer({
          id: "picker-polygon-outline",
          type: "line",
          source: "picker-polygon",
          paint: { "line-color": BBOX_OUTLINE, "line-width": 2 },
        });

        map.addSource("picker-polygon-progress", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "picker-polygon-progress-line",
          type: "line",
          source: "picker-polygon-progress",
          paint: { "line-color": BBOX_OUTLINE, "line-width": 1.5, "line-dasharray": [2, 2] },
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
  // Polygon-source layer updaters
  // ---------------------------------------------------------------------------
  const updatePolygonLayer = useCallback((ring: Polygon | null) => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const source = map.getSource("picker-polygon");
    if (!source?.setData) return;
    if (!ring || ring.length < 3) {
      source.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    // Auto-close for the GeoJSON Polygon ring requirement.
    const closed = [...ring, ring[0]];
    source.setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Polygon", coordinates: [closed] },
          properties: {},
        },
      ],
    });
  }, []);

  const updateProgressLayer = useCallback(
    (verts: Polygon, cursor: [number, number] | null) => {
      const map = mapRef.current;
      if (!map || !map.isStyleLoaded()) return;
      const source = map.getSource("picker-polygon-progress");
      if (!source?.setData) return;
      if (verts.length === 0) {
        source.setData({ type: "FeatureCollection", features: [] });
        return;
      }
      // Build the in-progress chain. If a cursor is set, append it as a
      // preview tail so the user sees where the next edge will land.
      const coords: Polygon = cursor ? [...verts, cursor] : verts;
      source.setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "LineString", coordinates: coords },
            properties: {},
          },
        ],
      });
    },
    [],
  );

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
      const map = mapRef.current;
      if (!map) return;

      // Polygon mode preview cursor — runs even without an active gesture so
      // the dashed preview tail follows the cursor while the user is between
      // clicks. Container coords for unproject; lon/lat into state.
      if (modeRef.current === "polygon" && polygonVertsRef.current.length > 0) {
        const rect = map.getContainer().getBoundingClientRect();
        const ll = map.unproject({
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        });
        setCursorLngLat([ll.lng, ll.lat]);
      }

      const g = gestureRef.current;
      if (!g) return;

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

      // Polygon mode: a quick click (movement below threshold) on the left
      // mouse button adds a vertex at the cursor's lon/lat. Anything larger
      // is treated as a rotate (handled by handleMouseMove already).
      if (
        modeRef.current === "polygon" &&
        g.kind === "rotate" &&
        Math.abs(e.clientX - g.startX) < CLICK_DRAG_THRESHOLD_PX &&
        Math.abs(e.clientY - g.startY) < CLICK_DRAG_THRESHOLD_PX
      ) {
        const rect = map.getContainer().getBoundingClientRect();
        const ll = map.unproject({
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        });
        setPolygonVerts((verts) => [...verts, [ll.lng, ll.lat]]);
        // If a polygon was already finalized, adding a new vertex restarts
        // the in-progress chain so the user can re-shape from scratch.
        setPolygon(null);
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

  // ---------------------------------------------------------------------------
  // Polygon-mode finish / reset / mode-switch helpers
  // ---------------------------------------------------------------------------
  const handleFinishPolygon = useCallback(() => {
    if (polygonVerts.length < 3) return;
    setPolygon([...polygonVerts]);
    setPolygonVerts([]);
    setCursorLngLat(null);
  }, [polygonVerts]);

  const handleResetPolygon = useCallback(() => {
    setPolygon(null);
    setPolygonVerts([]);
    setCursorLngLat(null);
  }, []);

  // Switch modes; keep the canvas state coherent. Picking a new mode discards
  // any selection from the prior mode so the dims readout and the Import
  // button reflect what the user is currently working on.
  const switchMode = useCallback(
    (next: "view" | "draw" | "polygon") => {
      setMode(next);
      if (next !== "polygon") {
        setPolygonVerts([]);
        setPolygon(null);
        setCursorLngLat(null);
      }
      if (next !== "draw") {
        // Drawing a fresh rectangle would clobber a previous draw anyway, but
        // keep the bbox visible if the user just toggles back to view-mode.
        if (next === "polygon") {
          setBbox(null);
          updateRectLayer(null);
        }
      }
    },
    [updateRectLayer],
  );

  // Sync the picker-polygon source with finalized polygon.
  useEffect(() => {
    updatePolygonLayer(polygon);
  }, [polygon, updatePolygonLayer]);

  // Sync the picker-polygon-progress source with in-progress vertices + cursor.
  useEffect(() => {
    updateProgressLayer(polygonVerts, cursorLngLat);
  }, [polygonVerts, cursorLngLat, updateProgressLayer]);

  // Esc cancels any in-progress polygon and exits polygon mode back to view.
  useEffect(() => {
    if (mode !== "polygon") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPolygonVerts([]);
        setPolygon(null);
        setCursorLngLat(null);
        setMode("view");
      } else if (e.key === "Enter" && polygonVertsRef.current.length >= 3) {
        setPolygon([...polygonVertsRef.current]);
        setPolygonVerts([]);
        setCursorLngLat(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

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
    const controller = new AbortController();
    searchDebounceRef.current = setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        // Browsers send Origin/Referer automatically — that's the
        // identification Nominatim's policy asks of browser-side callers.
        // The 30 s timeout caps a hung mirror; AbortError still flows from
        // the user-cancel path (next keystroke or modal unmount).
        const res = await fetchWithTimeout(
          `${NOMINATIM_URL}?q=${encodeURIComponent(searchQuery)}&format=json&limit=5`,
          { headers: { Accept: "application/json" }, signal: controller.signal },
        );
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
    setSearchQuery(result.display_name);
    setSearchResults([]);
    setSearchError(null);
  }, []);

  // ---------------------------------------------------------------------------
  // Confirm
  // ---------------------------------------------------------------------------
  const handleConfirm = useCallback(() => {
    if (bboxOverHardCap) return;
    if (polygon && polygonAabb) {
      onConfirm(polygonAabb, polygon);
      return;
    }
    if (bbox) {
      onConfirm(bbox);
    }
  }, [bbox, polygon, polygonAabb, bboxOverHardCap, onConfirm]);

  const canConfirm = !isImporting && !bboxOverHardCap && (!!polygon || !!bbox);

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
            Search for a location, then drag a rectangle (⛶) or click vertices for a polygon (⬠).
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

        {/* Instructions */}
        <div className="bg-panel border border-stroke rounded-md p-3 font-mono text-[10px] text-dim leading-relaxed">
          <p className="text-accent mb-1">Controls:</p>
          <p>Right-drag to pan · Left-drag to rotate</p>
          {mode === "polygon" ? (
            <p className="mt-1">Click to add vertex · Enter to finish · Esc to cancel</p>
          ) : (
            <p className="mt-1">⛶ rectangle · ⬠ polygon · N to reset view</p>
          )}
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

        {/* Attribution */}
        <p className="text-[9px] text-dim font-mono mt-auto">
          © MapLibre · OpenFreeMap · CARTO · OpenStreetMap contributors · Open-Meteo · Copernicus DEM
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
            disabled={!canConfirm}
            className={`flex-1 py-2 rounded-md font-mono text-[11px] transition-colors ${
              canConfirm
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
        className={`flex-1 relative ${mode === "draw" || mode === "polygon" ? "cursor-crosshair" : "cursor-grab"}`}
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
            onClick={() => switchMode(mode === "draw" ? "view" : "draw")}
            aria-label={mode === "draw" ? "Cancel rectangle draw" : "Rectangle"}
            title={mode === "draw" ? "Cancel rectangle draw" : "Rectangle"}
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
            onClick={() => switchMode(mode === "polygon" ? "view" : "polygon")}
            aria-label={mode === "polygon" ? "Cancel polygon draw" : "Polygon"}
            title={mode === "polygon" ? "Cancel polygon draw" : "Polygon"}
            className={`w-10 h-10 rounded-md font-mono text-base flex items-center justify-center transition-colors cursor-pointer ${
              mode === "polygon"
                ? "bg-warm/10 border border-warm text-hi"
                : "bg-panel border border-stroke text-dim hover:text-hi hover:border-accent"
            }`}
          >
            <span aria-hidden="true">⬠</span>
          </button>
          {mode === "polygon" && (
            <>
              <button
                type="button"
                onClick={handleFinishPolygon}
                disabled={polygonVerts.length < 3}
                aria-label="Finish polygon"
                title="Finish polygon (Enter)"
                className={`w-10 h-10 rounded-md font-mono text-[10px] flex items-center justify-center transition-colors ${
                  polygonVerts.length >= 3
                    ? "bg-warm/10 border border-warm text-hi cursor-pointer hover:bg-warm/20"
                    : "bg-panel border border-stroke text-stroke cursor-not-allowed opacity-50"
                }`}
              >
                ✓
              </button>
              <button
                type="button"
                onClick={handleResetPolygon}
                disabled={polygonVerts.length === 0 && !polygon}
                aria-label="Reset polygon"
                title="Reset polygon"
                className={`w-10 h-10 rounded-md font-mono text-[10px] flex items-center justify-center transition-colors ${
                  polygonVerts.length > 0 || polygon
                    ? "bg-panel border border-stroke text-dim hover:text-hi hover:border-accent cursor-pointer"
                    : "bg-panel border border-stroke text-stroke cursor-not-allowed opacity-50"
                }`}
              >
                ⟲
              </button>
            </>
          )}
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
