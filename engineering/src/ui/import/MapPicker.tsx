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
import { formatDistance, formatLatLng } from "../format";
import { Icons } from "../icons";
import { fetchWithTimeout, isTimeoutError } from "../../geo/httpClient";
import { API_BASE } from "../../geo/apiBase";

// ---------------------------------------------------------------------------
// MapPicker
// ---------------------------------------------------------------------------
// Full-screen overlay that lets the user choose a geographic bounding box.
// Uses MapLibre GL JS with OpenFreeMap tiles (no API key required).
//
// Interaction (ADR-054): the map is north-locked and top-down (no rotate, no
// tilt). A 2 km selection frame sits over the map as an HTML overlay; the user
// pans the map (left-drag) to slide their site under it and drags the frame's
// corner/side handles to resize it. The bbox is derived by unprojecting the
// frame's screen corners, recomputed on every map move and on each resize step.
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
// Sub-metre projection/FP noise can make a genuine 2 km frame (the default, or
// one dragged to the cap) measure a hair over 2000 m; this tolerance keeps it
// importable. The cap is a soft performance limit, so ±1 m is immaterial.
const CAP_EPSILON_METRES = 1;

// Picker palette — kept in lockstep with `theme.ts` so the basemap previews the
// 3D-scene aesthetic. Hex literals (not the Tailwind tokens) because they flow
// into MapLibre paint expressions / inline styles, not CSS classes.
const BUILDING_FILL = "#f5f2ed";    // theme.terrain
const BUILDING_OUTLINE = "#a09a90"; // theme.contour darkened for clear hairlines
const FRAME_OUTLINE = "#1a1a1a";
const FRAME_FILL = "#d4a574"; // theme.warm — faint tint marking the selection interior

// Symbol-layer ids whose source-layer is `poi` or whose id starts with one of
// these prefixes — Positron is already minimal, but the few remaining icons
// (camera, hospital, etc.) read as visual noise in a survey context.
const POI_LAYER_PREFIXES = ["poi", "aerodrome_label", "transit"];

// Selection-frame overlay geometry. The frame lives in map-container pixels;
// the 8 handles are absolutely positioned on its edges.
type Frame = { left: number; top: number; width: number; height: number };
type HandleId = "nw" | "ne" | "se" | "sw";

const HANDLE_SIZE = 16;
const HANDLE_HALF = HANDLE_SIZE / 2;
const FRAME_MIN_PX = 24;

// Reframe button geometry — mirrors the button's `w-10` (40 px) Tailwind size
// and the gap to the frame, so its position can be clamped fully on-screen
// against the container's right edge when the frame is dragged far right.
const REFRAME_BTN_PX = 40;
const REFRAME_GAP_PX = 12;

// Static handle table: where each corner handle sits on the frame border, its
// resize cursor, and which screen edges it drives (consumed by the resize math).
// Corner-only (ADR-055): the edge-midpoint handles were dropped — their screen
// position (top-/left-centre) is now occupied by the dimension readouts. Each
// corner still drives two edges, so it resizes both axes at once.
const HANDLES: {
  id: HandleId;
  cursor: string;
  pos: { left?: number; top?: number; right?: number; bottom?: number };
  edges: { left?: boolean; top?: boolean; right?: boolean; bottom?: boolean };
}[] = [
  { id: "nw", cursor: "nwse-resize", pos: { left: -HANDLE_HALF, top: -HANDLE_HALF }, edges: { left: true, top: true } },
  { id: "ne", cursor: "nesw-resize", pos: { right: -HANDLE_HALF, top: -HANDLE_HALF }, edges: { right: true, top: true } },
  { id: "se", cursor: "nwse-resize", pos: { right: -HANDLE_HALF, bottom: -HANDLE_HALF }, edges: { right: true, bottom: true } },
  { id: "sw", cursor: "nesw-resize", pos: { left: -HANDLE_HALF, bottom: -HANDLE_HALF }, edges: { left: true, bottom: true } },
];

// Hand-written narrow surface of maplibre's `Map` — only the methods we read
// off `mapRef.current` after init. Init-time methods (`addLayer`, `on`,
// `dragRotate`, …) are called on the concrete instance inside `initMap`, so
// they don't need to appear here.
type MapApi = {
  remove(): void;
  // Mirrors maplibre's `PointLike = Point | [number, number]` accepted shape so
  // `Map` is structurally assignable to `MapApi`. We only ever pass `{x,y}`.
  unproject(point: { x: number; y: number } | [number, number]): { lng: number; lat: number };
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

  // Selection frame in map-container pixels. `frameRef` mirrors it for use
  // inside the map "move" listener (registered once) and the resize handlers,
  // which must read the latest frame without a stale closure.
  const [frame, setFrame] = useState<Frame | null>(null);
  const frameRef = useRef<Frame | null>(null);
  // Map-container width (px). Tracked so the reframe button can be clamped
  // on-screen when the frame is dragged to the far-right edge. Updated wherever
  // we already measure the container (initFrame + the move/resize handlers), so
  // no extra effect/observer is needed.
  const [containerW, setContainerW] = useState(0);
  // The "move" listener is registered once against the concrete map; this ref
  // lets it always call the latest recompute fn.
  const recomputeBboxRef = useRef<() => void>(() => {});
  // Active resize gesture (set on handle pointerdown, cleared on pointerup).
  const resizeRef = useRef<
    { handle: HandleId; startFrame: Frame; startX: number; startY: number } | null
  >(null);
  // Active move gesture (set on frame-body pointerdown, cleared on pointerup).
  const moveRef = useRef<{ startFrame: Frame; startX: number; startY: number } | null>(null);

  // Bbox dimensions in metres for the readout
  const dims = bbox ? bboxMetres(bbox) : null;
  const bboxTooLarge = dims ? dims.width > BBOX_WARNING_METRES || dims.height > BBOX_WARNING_METRES : false;
  const bboxOverHardCap = dims
    ? dims.width > BBOX_HARD_CAP_METRES + CAP_EPSILON_METRES ||
      dims.height > BBOX_HARD_CAP_METRES + CAP_EPSILON_METRES
    : false;

  // ---------------------------------------------------------------------------
  // Derive the bbox from the frame's screen rectangle. Bearing is locked to 0,
  // so the frame's screen corners map straight onto an axis-aligned bbox.
  // ---------------------------------------------------------------------------
  const recomputeBbox = useCallback(() => {
    const map = mapRef.current;
    const f = frameRef.current;
    if (!map || !f) return;
    const nw = map.unproject({ x: f.left, y: f.top });
    const se = map.unproject({ x: f.left + f.width, y: f.top + f.height });
    setBbox({ west: nw.lng, north: nw.lat, east: se.lng, south: se.lat });
  }, []);

  useEffect(() => {
    recomputeBboxRef.current = recomputeBbox;
  }, [recomputeBbox]);

  // Centre a fresh 2 km frame on the current view. Pixel size is derived from a
  // 200 px horizontal sample (reusing `bboxMetres`) so it represents ~2 km at
  // any zoom without hardcoding metres-per-degree. Target is a hair under the
  // hard cap so the default frame is immediately importable.
  const initFrame = useCallback(() => {
    const map = mapRef.current;
    const container = mapContainerRef.current;
    if (!map || !container) return;
    const { width: w, height: h } = container.getBoundingClientRect();
    if (w === 0 || h === 0) return;
    setContainerW(w);
    const a = map.unproject({ x: w / 2, y: h / 2 });
    const b = map.unproject({ x: w / 2 + 200, y: h / 2 });
    const metresPer200 = bboxMetres({
      north: a.lat,
      south: a.lat,
      east: Math.max(a.lng, b.lng),
      west: Math.min(a.lng, b.lng),
    }).width;
    const metresPerPx = metresPer200 / 200;
    // Target the full 2 km cap so a fresh frame is 2 km × 2 km.
    let px = metresPerPx > 0 ? BBOX_HARD_CAP_METRES / metresPerPx : Math.min(w, h) * 0.6;
    px = Math.min(px, Math.min(w, h) - 40);
    px = Math.max(px, FRAME_MIN_PX);
    // The 200 px sample is taken at the screen centre; projection drift over the
    // frame's height can nudge the measured size a hair past 2 km, which would
    // disable Import. Measure the real bbox and shrink-to-fit so the default
    // lands at exactly 2 km (never over), staying centred + square.
    const measure = (size: number) => {
      const left = (w - size) / 2;
      const top = (h - size) / 2;
      const nw = map.unproject({ x: left, y: top });
      const se = map.unproject({ x: left + size, y: top + size });
      return bboxMetres({ west: nw.lng, north: nw.lat, east: se.lng, south: se.lat });
    };
    const m = measure(px);
    const over = Math.max(m.width, m.height) / BBOX_HARD_CAP_METRES;
    if (over > 1) px = Math.max(FRAME_MIN_PX, px / over);
    const next: Frame = { left: (w - px) / 2, top: (h - px) / 2, width: px, height: px };
    frameRef.current = next;
    setFrame(next);
    recomputeBbox();
  }, [recomputeBbox]);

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
        maxPitch: 0, // top-down only — the picker is a flat 2D plan (ADR-054)
      });

      // The dynamic import above is async — cleanup may have fired between
      // `await import` and `new Map(...)`. If so, dispose the just-created
      // instance immediately to avoid leaking a WebGL context (StrictMode).
      if (cancelled) {
        map.remove();
        return;
      }

      mapRef.current = map;

      // North-locked, top-down: keep maplibre's default left-drag pan + scroll
      // zoom, but disable every rotation / tilt path.
      map.dragRotate.disable();
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation?.();

      // Recompute the derived bbox as the user pans / zooms — the frame stays
      // put in screen space, so the geography under it changes.
      map.on("move", () => recomputeBboxRef.current?.());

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

  // Seed the default 2 km frame once — decoupled from the async map init so the
  // style/layout timing can't race the frame out. Polls on a short timer until
  // the map ref exists, the container has a non-zero size, and the style is
  // loaded (everything `initFrame` needs to project a 2 km box), then runs
  // exactly once. A timer (not rAF) so it still fires when the tab isn't
  // painting.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let done = false;
    const tryInit = () => {
      if (done) return;
      const map = mapRef.current;
      const c = mapContainerRef.current;
      const r = c?.getBoundingClientRect();
      if (map && r && r.width > 0 && r.height > 0) {
        initFrame();
        done = true;
        return;
      }
      timer = setTimeout(tryInit, 100);
    };
    timer = setTimeout(tryInit, 50);
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [initFrame]);

  // ---------------------------------------------------------------------------
  // Frame resize via the 8 corner / side handles. Pointer capture keeps the
  // gesture alive even when the cursor leaves the small handle hit-target.
  // ---------------------------------------------------------------------------
  const onHandlePointerDown = useCallback(
    (handle: HandleId) => (e: React.PointerEvent<HTMLDivElement>) => {
      const f = frameRef.current;
      if (!f) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Some pointer types reject capture — the gesture still works without it.
      }
      resizeRef.current = { handle, startFrame: f, startX: e.clientX, startY: e.clientY };
    },
    [],
  );

  const onHandlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const r = resizeRef.current;
      const map = mapRef.current;
      const container = mapContainerRef.current;
      if (!r || !map || !container) return;
      const { width: cw, height: ch } = container.getBoundingClientRect();
      setContainerW(cw);
      const dx = e.clientX - r.startX;
      const dy = e.clientY - r.startY;
      const sf = r.startFrame;
      const edges = HANDLES.find((hh) => hh.id === r.handle)!.edges;

      let left = sf.left;
      let top = sf.top;
      let right = sf.left + sf.width;
      let bottom = sf.top + sf.height;
      if (edges.left) left = sf.left + dx;
      if (edges.right) right = sf.left + sf.width + dx;
      if (edges.top) top = sf.top + dy;
      if (edges.bottom) bottom = sf.top + sf.height + dy;

      // Clamp inside the container.
      left = Math.max(0, left);
      top = Math.max(0, top);
      right = Math.min(cw, right);
      bottom = Math.min(ch, bottom);

      // Enforce a minimum size by pushing the dragged edge back.
      if (right - left < FRAME_MIN_PX) {
        if (edges.left) left = right - FRAME_MIN_PX;
        else right = left + FRAME_MIN_PX;
      }
      if (bottom - top < FRAME_MIN_PX) {
        if (edges.top) top = bottom - FRAME_MIN_PX;
        else bottom = top + FRAME_MIN_PX;
      }

      const next: Frame = { left, top, width: right - left, height: bottom - top };

      // Clamp to the 2 km hard cap: shrink the dragged edge(s) back so the
      // metric size never exceeds the cap (the anchored edge stays put). Metres
      // are linear in pixels at a fixed zoom, so a single px-scale lands on the
      // cap exactly — dragging outward grows the frame and then stops at 2 km.
      const nw = map.unproject({ x: next.left, y: next.top });
      const se = map.unproject({ x: next.left + next.width, y: next.top + next.height });
      const m = bboxMetres({ west: nw.lng, north: nw.lat, east: se.lng, south: se.lat });
      if (m.width > BBOX_HARD_CAP_METRES) {
        const newW = next.width * (BBOX_HARD_CAP_METRES / m.width);
        if (edges.left) next.left += next.width - newW;
        next.width = newW;
      }
      if (m.height > BBOX_HARD_CAP_METRES) {
        const newH = next.height * (BBOX_HARD_CAP_METRES / m.height);
        if (edges.top) next.top += next.height - newH;
        next.height = newH;
      }

      frameRef.current = next;
      setFrame(next);
      recomputeBbox();
    },
    [recomputeBbox],
  );

  const onHandlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Pointer may already be released — ignore.
    }
    resizeRef.current = null;
  }, []);

  // ---------------------------------------------------------------------------
  // Frame move via dragging the body. The body captures the pointer so the
  // drag never reaches the map canvas underneath (which would pan); the exposed
  // map outside the frame still pans. Corner handles `stopPropagation` on their
  // own pointerdown, so a resize never also starts a move.
  // ---------------------------------------------------------------------------
  const onFramePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const f = frameRef.current;
    if (!f) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Some pointer types reject capture — the gesture still works without it.
    }
    moveRef.current = { startFrame: f, startX: e.clientX, startY: e.clientY };
  }, []);

  const onFramePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const m = moveRef.current;
      const container = mapContainerRef.current;
      if (!m || !container) return;
      const { width: cw, height: ch } = container.getBoundingClientRect();
      setContainerW(cw);
      const dx = e.clientX - m.startX;
      const dy = e.clientY - m.startY;
      // Translate the frame, clamped so it can't leave the map.
      const left = Math.max(0, Math.min(m.startFrame.left + dx, cw - m.startFrame.width));
      const top = Math.max(0, Math.min(m.startFrame.top + dy, ch - m.startFrame.height));
      const next: Frame = { left, top, width: m.startFrame.width, height: m.startFrame.height };
      frameRef.current = next;
      setFrame(next);
      recomputeBbox();
    },
    [recomputeBbox],
  );

  const onFramePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!moveRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Pointer may already be released — ignore.
    }
    moveRef.current = null;
  }, []);

  // A `pointer-events:auto` frame body (needed for the move gesture) also
  // swallows wheel events, so scroll-zoom would stop working with the cursor
  // over the frame. Re-dispatch the wheel onto the map canvas so maplibre's
  // scroll-zoom keeps zooming around the cursor.
  const onFrameWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const canvas = mapContainerRef.current?.querySelector("canvas");
    if (!canvas) return;
    canvas.dispatchEvent(
      new WheelEvent("wheel", {
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaZ: e.deltaZ,
        deltaMode: e.deltaMode,
        clientX: e.clientX,
        clientY: e.clientY,
        bubbles: true,
        cancelable: true,
      }),
    );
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
  // Reframe button position: pinned just outside the frame's right border and
  // vertically centred, but clamped so it never slides off the container's
  // right edge when the frame is dragged/resized to the far right (falls back
  // to the unclamped position until the container width is first measured).
  const reframeTop = frame ? frame.top + frame.height / 2 : 0;
  const reframeLeft = frame
    ? containerW > 0
      ? Math.min(
          frame.left + frame.width + REFRAME_GAP_PX,
          containerW - REFRAME_BTN_PX - 4,
        )
      : frame.left + frame.width + REFRAME_GAP_PX
    : 0;

  return (
    <div className="fixed inset-0 z-50 flex bg-bg/95 backdrop-blur-sm">
      {/* Sidebar */}
      <div className="w-[300px] flex-shrink-0 flex flex-col gap-4 p-5 border-r border-stroke overflow-y-auto">
        <div>
          <h2 className="font-mono text-[11px] tracking-[2px] text-hi mb-1">IMPORT FROM MAP</h2>
          <p className="text-[10px] text-dim font-mono leading-relaxed">
            Search or pan to your site, then drag the frame's handles to fit your area (up to 2 km).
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
          <p>Left-drag map to pan · Scroll to zoom</p>
          <p className="mt-1">Drag inside the frame to move · handles to resize</p>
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
                Make the frame smaller — Maquett supports up to 2 km × 2 km.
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
      <div className="flex-1 relative">
        <div ref={mapContainerRef} className="w-full h-full" />

        {/* Selection-frame overlay (ADR-055). Everything here is click-through
            (pointer-events:none) so left-drag anywhere still pans the map; only
            the corner handles capture pointer events to resize. */}
        {frame && (
          <>
            {/* Selection frame — a faint warm tint marks the chosen area (no
                exterior dim; the basemap stays light). Drag the body to MOVE the
                frame (re-selecting the area under it); drag a corner handle to
                resize. The exposed map outside the frame still left-drag pans. */}
            <div
              className="absolute pointer-events-auto"
              onPointerDown={onFramePointerDown}
              onPointerMove={onFramePointerMove}
              onPointerUp={onFramePointerUp}
              onPointerCancel={onFramePointerUp}
              onWheel={onFrameWheel}
              style={{
                left: frame.left,
                top: frame.top,
                width: frame.width,
                height: frame.height,
                border: `1px solid ${FRAME_OUTLINE}`,
                background: `${FRAME_FILL}33`,
                boxSizing: "border-box",
                cursor: "move",
                touchAction: "none",
              }}
              role="group"
              aria-label="2 km site selection frame"
            >
              {HANDLES.map((hd) => (
                <div
                  key={hd.id}
                  onPointerDown={onHandlePointerDown(hd.id)}
                  onPointerMove={onHandlePointerMove}
                  onPointerUp={onHandlePointerUp}
                  onPointerCancel={onHandlePointerUp}
                  aria-label={`Resize ${hd.id}`}
                  className="absolute pointer-events-auto"
                  style={{
                    ...hd.pos,
                    width: HANDLE_SIZE,
                    height: HANDLE_SIZE,
                    background: FRAME_OUTLINE,
                    border: "2px solid #fff",
                    borderRadius: 3,
                    boxSizing: "border-box",
                    cursor: hd.cursor,
                    touchAction: "none",
                  }}
                />
              ))}

              {/* Width / height readouts on the OUTER side of the top + left
                  borders. Click-through so a drag started on them still pans. */}
              {dims && (
                <>
                  <div
                    className="absolute pointer-events-none font-mono text-[11px] whitespace-nowrap"
                    style={{
                      left: "50%",
                      top: 0,
                      transform: "translate(-50%, -50%)",
                      background: "#fff",
                      color: FRAME_OUTLINE,
                      border: `1px solid ${FRAME_OUTLINE}`,
                      borderRadius: 4,
                      padding: "1px 6px",
                    }}
                  >
                    {formatDistance(dims.width)}
                  </div>
                  <div
                    className="absolute pointer-events-none font-mono text-[11px] whitespace-nowrap"
                    style={{
                      left: 0,
                      top: "50%",
                      transform: "translate(-50%, -50%) rotate(180deg)",
                      writingMode: "vertical-rl",
                      background: "#fff",
                      color: FRAME_OUTLINE,
                      border: `1px solid ${FRAME_OUTLINE}`,
                      borderRadius: 4,
                      padding: "6px 1px",
                    }}
                  >
                    {formatDistance(dims.height)}
                  </div>
                </>
              )}

              {/* NW + SE corner coordinate readouts (just outside the corners). */}
              {bbox && (
                <>
                  <div
                    className="absolute pointer-events-none font-mono text-[10px] whitespace-nowrap"
                    style={{
                      left: 0,
                      top: 0,
                      transform: "translateY(calc(-100% - 10px))",
                      color: FRAME_OUTLINE,
                      textShadow: "0 1px 2px rgba(255, 255, 255, 0.85)",
                    }}
                  >
                    {formatLatLng(bbox.north, bbox.west)}
                  </div>
                  <div
                    className="absolute pointer-events-none font-mono text-[10px] whitespace-nowrap"
                    style={{
                      right: 0,
                      bottom: 0,
                      transform: "translateY(calc(100% + 10px))",
                      color: FRAME_OUTLINE,
                      textShadow: "0 1px 2px rgba(255, 255, 255, 0.85)",
                    }}
                  >
                    {formatLatLng(bbox.south, bbox.east)}
                  </div>
                </>
              )}
            </div>

            {/* Map-centre crosshair. */}
            <svg
              className="absolute pointer-events-none"
              width="16"
              height="16"
              viewBox="0 0 16 16"
              style={{ left: "50%", top: "50%", transform: "translate(-50%, -50%)" }}
              aria-hidden="true"
            >
              <path d="M8 0V16M0 8H16" stroke={FRAME_OUTLINE} strokeWidth="1" opacity="0.7" />
            </svg>
          </>
        )}

        {/* Reframe — reset to a centred 2 km square. Square panel icon button
            styled like the legacy "draw site boundary" control (⛶), anchored
            just outside the frame's right edge and vertically centred so it
            tracks the frame as it moves / resizes. */}
        {frame && (
          <div
            className="absolute z-10"
            style={{
              left: reframeLeft,
              top: reframeTop,
              transform: "translateY(-50%)",
            }}
          >
            <button
              type="button"
              onClick={initFrame}
              aria-label="Reframe selection to 2 km"
              title="Reframe (centre, 2 km)"
              className="w-10 h-10 rounded-md flex items-center justify-center bg-panel border border-stroke text-dim hover:text-hi hover:border-accent transition-colors cursor-pointer"
            >
              <Icons.Frame size={18} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
