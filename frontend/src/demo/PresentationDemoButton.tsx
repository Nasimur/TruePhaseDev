import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { loadPresentationDemoData } from "./seedDemoData";

/** Opt-in synthetic demonstration data; never auto-load on ordinary visits. */
export function PresentationDemoButton() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function load() {
    setBusy(true);
    setMessage("");
    try {
      await loadPresentationDemoData();
      navigate("/calendar");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to load sample records.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="presentation-demo-title"
      style={{ marginTop: "1.5rem" }}
    >
      <h2 id="presentation-demo-title">Presentation demo</h2>
      <p>
        Load fictional period and symptom history to demonstrate TruePhase. This
        adds records only to this browser. It never uploads data.
      </p>
      <p>
        <strong>For an empty browser profile only:</strong> loading is blocked
        if any period or daily log already exists.
      </p>
      <button
        className="primary-button"
        type="button"
        disabled={busy}
        onClick={load}
      >
        {busy ? "Loading sample records…" : "Load synthetic demo data"}
      </button>
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
