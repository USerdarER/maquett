// Minimal type shim for leaflet-draw (no @types/leaflet-draw package available)
import * as L from "leaflet";

declare module "leaflet" {
  namespace Draw {
    namespace Event {
      const CREATED: string;
    }
  }

  interface DrawEvents {
    "draw:created": { layer: L.Layer; layerType: string };
  }

  namespace Control {
    interface DrawConstructorOptions {
      draw?: {
        rectangle?: boolean | object;
        polyline?: boolean;
        polygon?: boolean;
        circle?: boolean;
        marker?: boolean;
        circlemarker?: boolean;
      };
      edit?: { featureGroup: L.FeatureGroup } | false;
    }

    class Draw extends L.Control {
      constructor(options?: DrawConstructorOptions);
    }
  }

  interface Map {
    on(type: "draw:created", fn: (e: DrawEvents["draw:created"]) => void): this;
    off(type: "draw:created", fn: (e: DrawEvents["draw:created"]) => void): this;
  }
}
