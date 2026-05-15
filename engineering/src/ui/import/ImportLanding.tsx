// The cold-start landing screen. Renders the existing MapPicker full-screen
// with no Cancel button — the user must pick a bbox to enter the editor, or
// close the tab. Surfaces the import-error banner here (rather than via
// App.tsx) so it sits inside the landing visual, not above absent chrome.
//
// After a successful import App.tsx swaps to the editor shell; this
// component unmounts. Re-imports from the editor go through the modal
// MapPicker overlay path in App.tsx, NOT through this component.

import { MapPicker } from "./MapPicker";
import type {
  BBox,
  DetailFlags,
  ElevationProvider,
  GenerationMode,
} from "../../geo/types";

type Props = {
  // Mirrors MapPicker's onConfirm signature so the cold-start landing and
  // the modal re-import path share an identical contract; App.tsx forwards
  // the same handler to both.
  onConfirm: (
    bbox: BBox,
    mode: GenerationMode,
    detail: DetailFlags,
    elevationProvider: ElevationProvider,
  ) => void;
  importError: string | null;
  onDismissError: () => void;
  isImporting: boolean;
};

export function ImportLanding({ onConfirm, importError, onDismissError, isImporting }: Props) {
  return (
    <>
      <MapPicker onConfirm={onConfirm} isImporting={isImporting} />
      {importError && (
        <div className="fixed top-4 left-1/2 z-50 max-w-xs -translate-x-1/2 rounded-md border border-warm bg-panel px-4 py-2 text-center font-mono text-[10px] text-warm">
          {importError}
          <button
            type="button"
            onClick={onDismissError}
            className="ml-3 cursor-pointer text-dim hover:text-hi"
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
}
