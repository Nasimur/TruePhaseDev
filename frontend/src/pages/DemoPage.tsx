import { PresentationDemoButton } from "../demo/PresentationDemoButton";

/**
 * Presenter-only page at /demo. Nothing in the app links here, so ordinary
 * visitors never see the option to load synthetic records.
 */
export function DemoPage() {
  return (
    <div className="page demo-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">PRESENTATION</p>
          <h1>Demo profile</h1>
          <p className="page-subtitle">
            For showcases only. Use a dedicated browser profile, never one with
            real health records.
          </p>
        </div>
      </div>
      <PresentationDemoButton />
    </div>
  );
}
