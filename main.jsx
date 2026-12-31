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
    for (let k = 0; k < 11; k++) {
      const ridge = Array.from({ length: 121 }, (_, i) => {
        const x = -130 + i * 3;
        return [k * 11 - 5 + 4 * Math.sin(x / 14 + k * 0.9) + 2 * Math.sin(x / 6 + k), x];
      });
      L.polyline(ridge, { color: "#b9854a", weight: 1.5, opacity: 0.35, interactive: false }).addTo(map.current);
    }
    L.circleMarker([50, 50], { radius: 6, color: "#151a2e", fillColor: "#fff", fillOpacity: 1 }).addTo(map.current).bindTooltip("Base");
    layer.current = L.layerGroup().addTo(map.current);
    return () => map.current.remove();
  }, []);
  useEffect(() => {
    layer.current.clearLayers();
    const colour = { Low: "#2f8f6b", Medium: "#e08a1e", High: "#c2403a" };
    zones.forEach((z) => {
      z.selected && L.circleMarker([z.y, z.x], {
        radius: 15 + z.spice / 10, stroke: false, fillColor: "#ff7a1a", fillOpacity: 0.35,
        interactive: false, className: "glow",
      }).addTo(layer.current);
      L.circleMarker([z.y, z.x], {
        radius: 6 + z.spice / 10,
        color: z.selected ? "#151a2e" : "#fff",
        weight: z.selected ? 4 : 1.5,
        fillColor: colour[z.risk],
        fillOpacity: 0.9,
      })
        .bindTooltip(`${z.zone}: ${z.reason}`)
        .addTo(layer.current);
    });
  }, [zones]);
  return <div ref={el} className="map" />;
}

function Graph({ type, labels, label, data, color }) {
  const el = useRef();
  useEffect(() => {
    const chart = new Chart(el.current, {
      type,
      data: { labels, datasets: [{
        label, data, borderColor: color, backgroundColor: type === "line" ? color + "26" : color,
        fill: true, tension: 0.35, pointRadius: 0, pointHitRadius: 12, borderRadius: 6,
      }] },
      options: {
        animation: false, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#aab0cc" } },
          y: { beginAtZero: true, grid: { color: "#ffffff14" }, ticks: { color: "#aab0cc" } },
        },
      },
    });
    return () => chart.destroy();
  }, [type, labels, label, data, color]);
  return <div className="chart"><canvas ref={el} /></div>;
}

function Banner({ plan }) {
  const picked = plan ? plan.zones.filter((z) => z.selected).map((z) => z.zone.replace("Zone ", "")) : [];
  const headline = !plan ? "Reading the desert..."
    : picked.length === 0 ? "Hold all harvesters today"
    : `Harvest ${picked.length === 1 ? "zone" : "zones"} ${picked.join(", ")} today`;
  return (
    <header className="banner">
      <svg viewBox="0 0 1200 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1b1640" /><stop offset=".55" stopColor="#7a2f55" /><stop offset="1" stopColor="#f0934a" />
          </linearGradient>
        </defs>
        <rect width="1200" height="260" fill="url(#sky)" />
        <circle cx="900" cy="80" r="42" fill="#ffe3b0" />
        <circle cx="995" cy="45" r="17" fill="#f6c9a0" />
        <path d="M0 200C180 140 320 150 500 195S860 140 1200 170V260H0Z" fill="#b5562f" />
        <path d="M0 225C220 185 400 250 640 215S980 190 1200 235V260H0Z" fill="#6e2c2a" />
        <path d="M0 250C260 215 520 265 800 240S1080 240 1200 250V260H0Z" fill="#141029" />
      </svg>
      <div className="words" aria-live="polite">
        <h2>{headline}</h2>
        {plan && <p>Settlements receive {Math.round(plan.water.settlements)} water units. Expected spice profit: {plan.profit.toLocaleString()}.</p>}
      </div>
    </header>
  );
}

const PAGES = [
  { id: "home", label: "Home" },
  { id: "zones", label: "Spice zones" },
  { id: "water", label: "Water" },
  { id: "about", label: "About" },
];

function usePage() {
  const read = () => PAGES.find((p) => "#" + p.id === window.location.hash)?.id ?? "home";
  const [page, setPage] = useState(read);
  useEffect(() => {
    const change = () => { setPage(read()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  return page;
}

function App() {
  const page = usePage();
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
  const tuning = page === "zones" || page === "water";
  const changed = Object.keys(START).some((k) => settings[k] !== START[k]);

  return (
    <div className="shell">
      <aside>
        <h1>DunePulse</h1>
        <p className="tag">Spice and water planner for Arrakis</p>
        <nav>
          {PAGES.map((p) => (
            <a key={p.id} href={"#" + p.id} aria-current={page === p.id ? "page" : undefined}>{p.label}</a>
          ))}
        </nav>
        {tuning && (
          <>
        <section className="controls">
          {CONTROLS.map((c) => (
            <label key={c.key}>
              <span>{c.label}<b>{c.pct ? Math.round(settings[c.key] * 100) + "%" : settings[c.key]}</b></span>
              <input type="range" min={c.min} max={c.max} step={c.step} value={settings[c.key]}
                style={{ "--fill": `${((settings[c.key] - c.min) / (c.max - c.min)) * 100}%` }}
                onChange={(e) => setSettings({ ...settings, [c.key]: Number(e.target.value) })} />
            </label>
          ))}
        </section>
        <button className="ghost" onClick={() => setSettings(START)}>Reset settings</button>
          </>
        )}
        {!tuning && changed && <button className="ghost" onClick={() => setSettings(START)}>Reset settings</button>}
        <p className="note">Simulated data. One-day plan with a 14-day outlook.</p>
      </aside>
      <main>
        {error && <p className="alert">{error}</p>}
        {plan && page !== "about" && plan.alerts.map((a) => <p key={a} className="alert">{a}</p>)}

        {page === "home" && (
          <>
            <Banner plan={plan} />
            {plan && (
              <>
            <div className="stats">
              <div className="spice"><span>Expected profit</span><b>{plan.profit.toLocaleString()}</b></div>
              <div><span>Zones selected</span><b>{plan.zones.filter((z) => z.selected).length}</b></div>
              <div className="water"><span>Water available today</span><b>{Math.round(plan.available)}</b></div>
            </div>
                <section className="grid">
                  <a className="card link" href="#zones"><h2>Spice zones</h2><p>See the map, risk levels and why each zone was chosen or skipped.</p></a>
                  <a className="card link" href="#water"><h2>Water</h2><p>See who receives water today and how long the reservoir holds.</p></a>
                  <a className="card link" href="#about"><h2>About</h2><p>See how the models work, how accurate they are and their limits.</p></a>
                </section>
          <div className="card save">
            <button onClick={savePlan}>Save this plan</button> <span>{message}</span>
            {saved.map((p) => (
              <p key={p.id}>
                {new Date(p.created_at).toLocaleString()}: {p.zones.join(", ") || "no extraction"}, profit {p.profit}
              </p>
            ))}
          </div>
              </>
            )}
          </>
        )}

        {page === "zones" && plan && (
          <>
            <h2 className="title">Spice zones</h2>
            <section className="hero solo">
            <div className="mapbox">
              <ZoneMap zones={plan.zones} />
              <div className="legend">
                <span><i style={{ background: "#2f8f6b" }} />Low risk</span>
                <span><i style={{ background: "#e08a1e" }} />Medium</span>
                <span><i style={{ background: "#c2403a" }} />High</span>
                <span><i className="ring" />Thick ring: selected</span>
              </div>
            </div>
            </section>
          <div className="card table">
            <h2>Zone decisions</h2>
            <table>
              <thead><tr><th>Zone</th><th>Spice</th><th>Risk</th><th>Water</th><th>Profit</th><th>Decision</th><th>Readings</th></tr></thead>
              <tbody>
                {[...plan.zones].sort((a, b) => b.selected - a.selected || b.profit - a.profit).map((z) => (
                  <tr key={z.zone} className={z.selected ? "on" : ""}>
                    <td>{z.zone}</td><td>{z.spice.toFixed(0)}</td><td><span className={"pill " + z.risk}>{z.risk}</span></td>
                    <td>{z.water_need.toFixed(0)}</td><td>{z.profit.toFixed(0)}</td><td>{z.reason}</td><td>{z.anomaly ? "Unusual" : "Normal"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}

        {page === "water" && plan && (
          <>
            <h2 className="title">Water</h2>
            <section className="grid">
            <div className="card"><h2>Water allocation</h2>
              <Graph type="bar" labels={["Settlements", "Farms", "Extraction"]} label="Water units" color={["#4fb3d9", "#6fc7a4", "#e8893a"]} data={[plan.water.settlements, plan.water.farms, plan.water.extraction]} />
            </div>
            <div className="card"><h2>Inflow forecast</h2>
              <Graph type="line" labels={days} label="Inflow" color="#4fb3d9" data={plan.forecast} />
            </div>
            <div className="card"><h2>Reservoir outlook</h2>
              <Graph type="line" labels={days} label="Stored water" color="#6fc7a4" data={plan.reservoir} />
            </div>
            </section>
          </>
        )}

        {page === "about" && (
          <>
            <h2 className="title">About DunePulse</h2>
            <div className="card prose">
              <p>DunePulse chooses where to extract spice while supplying water to settlements first.</p>
              <h2>How it decides</h2>
              <ul>
                <li>A random forest estimates the spice in each zone.</li>
                <li>A second random forest rates each zone's risk.</li>
                <li>Ridge regression forecasts water inflow for 14 days.</li>
                <li>An Isolation Forest flags unusual readings.</li>
                <li>An optimiser picks zones and shares water: settlements, then a farm minimum, then extraction and extra farm water.</li>
              </ul>
              <h2>Limits</h2>
              <ul>
                <li>All data is simulated, so this does not show real-world performance.</li>
                <li>Costs, water needs and the risk penalty are assumed values.</li>
                <li>The plan covers one day.</li>
              </ul>
              {plan && (
          <p className="note">
            Model checks on held-out simulated data: risk accuracy {Math.round(plan.metrics.risk_accuracy * 100)}%
            (always guessing Low: {Math.round(plan.metrics.risk_baseline * 100)}%), inflow error {plan.metrics.water_mae.toFixed(1)}
            {" "}units (assuming no change: {plan.metrics.water_baseline_mae.toFixed(1)}).
          </p>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
