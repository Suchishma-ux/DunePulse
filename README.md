# DunePulse

An AI-powered resource intelligence system for Arrakis. It chooses where to
extract spice while making sure settlements get water first.

![DunePulse dashboard](docs/dashboard.png)

## Problem

Spice extraction earns money but uses water and carries environmental risk.
Choosing zones only by spice availability can waste water or endanger crews.
DunePulse weighs spice, cost, danger and water together.

## Features

| Feature | Method |
|---|---|
| Spice yield estimate per zone | Random forest regression |
| Zone risk: Low, Medium, High | Random forest classification |
| 14-day water inflow forecast | Ridge regression on past values |
| Unusual environmental readings | Isolation Forest |
| Zone choice and water allocation | Integer programming (PuLP) |
| What-if controls | Drought, sandworms, price, crews, reservoir |
| Saved plans (optional) | Supabase |

## Tech stack

- **Frontend:** React, Vite, Leaflet, Chart.js
- **Backend:** Python, Flask
- **AI/ML:** scikit-learn, pandas, NumPy, PuLP
- **Database:** Supabase (optional)

## How it works

    Simulated data -> ML models -> Optimiser -> Flask API -> React dashboard

1. **Data:** 720 days of readings for 12 zones, plus daily water inflow.
2. **Training:** models learn from the earlier days and are checked on later
   days they have not seen.
3. **Conditions:** each zone's last 7 days are used for spice and risk.
4. **Profit:** `price x spice - extraction cost - 1500 x danger`.
5. **Water priority:** settlements (380), then the farm minimum (75), then
   extraction and extra farm water (up to 150 for farms in total).
6. **Limits:** zones with danger above 0.6 or no profit are never chosen, and
   the number chosen cannot exceed the number of crews.

## Project structure

    backend/
      app.py           API routes and input checks
      engine.py        data simulation, models, optimiser
      storage.py       saving plans to Supabase
      test_engine.py   tests
    frontend/
      src/main.jsx     dashboard
      src/style.css    styling
    supabase.sql       database table
    docs/              screenshot

## Run in GitHub Codespaces

Upload the project to a GitHub repository, then choose **Code > Codespaces >
Create codespace**.

Terminal 1:

    cd backend
    pip install -r requirements.txt
    python app.py

Terminal 2:

    cd frontend
    npm install
    npm run dev

Open port **5173** from the pop-up or the **Ports** tab.

## Run on your own computer

You need Python 3.10+ and a current Node.js LTS. Use the same commands as
above (on Windows, use `python -m pip` in place of `pip`), then open the address
Vite prints.

## Using the dashboard

There are four pages: **Home**, **Spice zones**, **Water** and **About**. The
sliders are on the Spice zones and Water pages.

| Control | Effect |
|---|---|
| Drought severity | Reduces forecast inflow |
| Sandworm activity | Raises ground vibration |
| Spice price | Changes each zone's profit |
| Harvester crews | Maximum zones that can be chosen |
| Water in reservoir | Changes water available |
| Make reserve last (days) | More days means using less reserve today |

**Demo:** open the Water page with the defaults, raise drought to 40% and
extraction stops.
Raise it to 80% to see the critical water alert.

## API

| Request | Purpose |
|---|---|
| `GET /api/plan` | Returns a plan. Settings are optional query values |
| `POST /api/plans` | Recomputes and saves a plan from JSON settings |
| `GET /api/plans` | Lists the 5 latest saved plans |

Settings: `drought` (0 to 0.8), `worm` (0 to 1), `price` (10 to 150),
`max_crews` (0 to 12), `reserve` (0 to 4000), `reserve_days` (14 to 180).

## Model results

On later, unseen simulated data:

| Model | Result | Simple comparison |
|---|---|---|
| Risk accuracy | 74% | 61% (always "Low") |
| Inflow error, one day ahead | 15.5 units | 19.7 units (no change) |

## Tests

    cd backend
    python -m pytest

## Supabase setup (optional)

The dashboard works without it.

1. Create a project at supabase.com.
2. In the SQL Editor, run `supabase.sql`.
3. In `backend`, create a file named `.env`:

        SUPABASE_URL=https://your-project.supabase.co
        SUPABASE_KEY=your-secret-key

4. Restart `python app.py` and press **Save this plan**.

Never upload `.env` or the secret key to GitHub, and keep Codespaces ports
private.

## Troubleshooting

| Problem | Fix |
|---|---|
| `No module named ...` | Run `pip install -r requirements.txt` in `backend` |
| "Cannot reach the backend" | Check that `python app.py` is still running |
| "Application Control policy has blocked this file" | Use Codespaces |

## Limitations

- All data is simulated, so results do not show real-world performance.
- Profit, costs, water needs and the risk penalty are assumed values.
- The plan covers one day. By default the reserve above the safety level (300)
  may be used within 14 days.
- Supabase saving has been tested with a stand-in server, not a live project.

## Future work

Planning across several days, richer scenarios and user accounts.
