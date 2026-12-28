/**
 * Browser globals used by the inline page scripts. Those scripts are plain
 * JavaScript with no annotations, so non-standard globals are declared here.
 */
/** Public camera and AR controls supplied by the vendored model-viewer. */
interface ModelViewerElement extends HTMLElement {
  readonly canActivateAR: boolean;
  cameraOrbit: string;
  cameraTarget: string;
  fieldOfView: string;
  getDimensions(): { x: number; y: number; z: number };
  jumpCameraToGoal(): void;
}

interface HTMLElementTagNameMap {
  "model-viewer": ModelViewerElement;
}

interface Window {
  /**
   * AR builder global set by /js/ar-tooling.js. The interface is defined in
   * `lib/vendor-loader`.
   */
  ArTooling?: import("./lib/vendor-loader").ArTooling;
  /** Wall AR viewer set by /js/model-viewer.js (`lib/wall-ar`). */
  WallAr?: import("./lib/wall-ar").WallArApi;
  /** Cloudflare Turnstile widget API, present only after its CDN loads. */
  turnstile?: {
    render: (
      selector: string,
      options: {
        sitekey: string;
        callback: (token: string) => void;
        "expired-callback"?: () => void;
        "error-callback"?: () => void;
        "timeout-callback"?: () => void;
      },
    ) => string | undefined;
    reset: (widgetId?: string) => void;
  };
  /** Detail lightbox doc-level listeners, registered once per session. */
  __detailDocWired?: boolean;
  /** Deferred PWA install prompt, kept until the footer button is tapped. */
  __deferredInstall?: Event | null;
  /** Page enter-fade listener, registered once per session. */
  __pageFadeWired?: boolean;
  /** Respond to early taps before the signup and painting modules arrive. */
  __openersWired?: boolean;
  /** Notify modal wiring, registered once per session. */
  __notifyWired?: boolean;
  __langPickWired?: boolean;
  __scrollBarWired?: boolean;
}
