import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import L from "leaflet";
import Chart from "chart.js/auto";
import "leaflet/dist/leaflet.css";
import "./style.css";

const CONTROLS = [
  { key: "drought", label: "Drought severity", min: 0, max: 0.8, step: 0.05, pct: true },
  { key: "worm", label: "Sandworm activity", min: 0, max: 1, step: 0.05, pct: true },
  { key: "price", label: "Spice price", min: 10, max: 150, step: 5 },
  { key: "max_crews", label: "Harvester crews", min: 0, max: 12, step: 1 },
  { key: "reserve", label: "Water in reservoir", min: 0, max: 4000, step: 100 },
  { key: "reserve_days", label: "Make reserve last (days)", min: 14, max: 180, step: 1 },
];
const START = { drought: 0, worm: 0, price: 60, max_crews: 4, reserve: 2000, reserve_days: 14 };

function ZoneMap({ zones }) {
  const el = useRef(), map = useRef(), layer = useRef();
  useEffect(() => {
    map.current = L.map(el.current, { crs: L.CRS.Simple, attributionControl: false });
    map.current.fitBounds([[0, 0], [100, 100]]);
    L.circleMarker([50, 50], { radius: 5, color: "#222" }).addTo(map.current).bindTooltip("Base");
    layer.current = L.layerGroup().addTo(map.current);
    return () => map.current.remove();
  }, []);
  useEffect(() => {
    layer.current.clearLayers();
    const colour = { Low: "#2e7d32", Medium: "#ef8c00", High: "#c62828" };
    zones.forEach((z) =>
      L.circleMarker([z.y, z.x], {
        radius: 6 + z.spice / 10,
        color: z.selected ? "#000" : colour[z.risk],
        weight: z.selected ? 4 : 1,
        fillColor: colour[z.risk],
        fillOpacity: 0.7,
      })
        .bindTooltip(`${z.zone}: ${z.reason}`)
        .addTo(layer.current)
    );
  }, [zones]);
  return <div ref={el} className="map" />;
}

function Graph({ type, labels, label, data }) {
  const el = useRef();
  useEffect(() => {
    const chart = new Chart(el.current, {
      type,
      data: { labels, datasets: [{ label, data, backgroundColor: "#b5651d", borderColor: "#b5651d" }] },
      options: { animation: false, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } },
    });
    return () => chart.destroy();
  }, [type, labels, label, data]);
  return <div className="chart"><canvas ref={el} /></div>;
}

function App() {
  const [settings, setSettings] = useState(START);
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/plan?" + new URLSearchParams(settings), { signal: stop.signal });
        if (!res.ok) throw new Error();
        setPlan(await res.json());
        setError("");
      } catch (e) {
        if (e.name !== "AbortError") setError("Cannot reach the backend. Is python app.py running?");
      }
    }, 200);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [settings]);

  const [saved, setSaved] = useState([]);
  const [message, setMessage] = useState("");

  async function loadSaved() {
    const res = await fetch("/api/plans");
    if (res.ok) setSaved(await res.json());
  }
  useEffect(() => { loadSaved().catch(() => {}); }, []);

  async function savePlan() {
    setMessage("Saving...");
    try {
      const res = await fetch("/api/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      setMessage(res.ok ? "Plan saved." : data.error);
      if (res.ok) await loadSaved();
    } catch {
      setMessage("Could not save the plan.");
    }
  }

  const days = Array.from({ length: 14 }, (_, i) => `D${i + 1}`);

  return (
    <main>
      <h1>DunePulse</h1>
      <p className="note">Simulated data. One-day plan with a 14-day outlook.</p>

      <section className="controls">
        {CONTROLS.map((c) => (
          <label key={c.key}>
            {c.label}: <b>{c.pct ? Math.round(settings[c.key] * 100) + "%" : settings[c.key]}</b>
            <input type="range" min={c.min} max={c.max} step={c.step} value={settings[c.key]}
              onChange={(e) => setSettings({ ...settings, [c.key]: Number(e.target.value) })} />
          </label>
        ))}
      </section>

      {error && <p className="alert">{error}</p>}
      {plan && (
        <>
          {plan.alerts.map((a) => <p key={a} className="alert">{a}</p>)}
          <section className="stats">
            <div><span>Expected profit</span><b>{plan.profit.toLocaleString()}</b></div>
            <div><span>Zones selected</span><b>{plan.zones.filter((z) => z.selected).length}</b></div>
            <div><span>Water available today</span><b>{Math.round(plan.available)}</b></div>
          </section>
          <section className="grid">
            <div className="card"><h2>Zones (colour: risk, black ring: selected)</h2><ZoneMap zones={plan.zones} /></div>
            <div className="card"><h2>Water allocation</h2>
              <Graph type="bar" labels={["Settlements", "Farms", "Extraction"]} label="Water units" data={[plan.water.settlements, plan.water.farms, plan.water.extraction]} />
            </div>
            <div className="card"><h2>Inflow forecast</h2>
              <Graph type="line" labels={days} label="Inflow" data={plan.forecast} />
            </div>
            <div className="card"><h2>Reservoir outlook</h2>
              <Graph type="line" labels={days} label="Stored water" data={plan.reservoir} />
            </div>
          </section>
          <div className="card table">
            <table>
              <thead><tr><th>Zone</th><th>Spice</th><th>Risk</th><th>Water</th><th>Profit</th><th>Decision</th><th>Readings</th></tr></thead>
              <tbody>
                {[...plan.zones].sort((a, b) => b.selected - a.selected || b.profit - a.profit).map((z) => (
                  <tr key={z.zone} className={z.selected ? "on" : ""}>
                    <td>{z.zone}</td><td>{z.spice.toFixed(0)}</td><td>{z.risk}</td>
                    <td>{z.water_need.toFixed(0)}</td><td>{z.profit.toFixed(0)}</td><td>{z.reason}</td><td>{z.anomaly ? "Unusual" : "Normal"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card save">
            <button onClick={savePlan}>Save this plan</button> <span>{message}</span>
            {saved.map((p) => (
              <p key={p.id}>
                {new Date(p.created_at).toLocaleString()}: {p.zones.join(", ") || "no extraction"}, profit {p.profit}
              </p>
            ))}
          </div>
          <p className="note">
            Model checks on held-out simulated data: risk accuracy {Math.round(plan.metrics.risk_accuracy * 100)}%
            (always guessing Low: {Math.round(plan.metrics.risk_baseline * 100)}%), inflow error {plan.metrics.water_mae.toFixed(1)}
            {" "}units (assuming no change: {plan.metrics.water_baseline_mae.toFixed(1)}).
          </p>
        </>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
