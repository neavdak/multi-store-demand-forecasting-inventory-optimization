# OptiStock AI — Multi-Store Demand Forecasting & Inventory Optimization

<p align="center">
  <strong>End-to-End Supply Chain Control Tower combining Causal ML Ensembles, Split-Conformal Uncertainty Intervals, Stochastic Inventory Policies, HiGHS Linear Programming, and 50-Run Monte Carlo Simulation.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.12" />
  <img src="https://img.shields.io/badge/FastAPI-0.167-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 18" />
  <img src="https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/SciPy-HiGHS_LP-8CAAE6?style=flat-square&logo=scipy&logoColor=white" alt="SciPy HiGHS" />
  <img src="https://img.shields.io/badge/scikit--learn-HistGBT_%2B_Ridge-F7931E?style=flat-square&logo=scikit-learn&logoColor=white" alt="scikit-learn" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
</p>

<p align="center">
  <img src="docs/screenshots/01-control-tower-overview.png" alt="OptiStock AI Executive Supply Chain Control Tower" width="100%" />
</p>

---

## Why OptiStock AI?

Multi-store retail networks fail in two opposite directions simultaneously: **stockouts** on high-velocity SKUs in fast-moving stores while **excess working capital and perishable spoilage** sit idle in neighboring locations. Static heuristics (like fixed 14-day days-of-cover rules) ignore demand uncertainty, lead-time volatility, promotional lift, and inter-store transfer economics.

**OptiStock AI** bridges machine learning and operations research in one interactive web application:
- **Predicts** daily store-SKU demand with a convex **HistGBT + Ridge ensemble** and **split-conformal P10–P90 intervals** calibrated to ~80% empirical coverage.
- **Optimizes** per-node **Continuous `(s, Q)`** and **Periodic `(R=7d, S)`** inventory policies using joint demand and lead-time variance, ABC-XYZ segmentation, and perishable shelf-life guardrails.
- **Allocates** scarce procurement cash via a **Capital-Constrained PO Budget LP** and eliminates regional stock imbalances via a **Multi-Store Network Rebalancing LP** (SciPy HiGHS).
- **Stress-Tests** supply chain shocks via a **50-Replication Monte Carlo What-If Simulator** with an 80%–99% service-level cost frontier and `CVaR-95` tail-risk metrics.

---

## System Architecture

```mermaid
flowchart LR
    A["Retail Data Layer<br/>(Synthetic Generator / Custom CSV)"] --> B["Causal Feature Builder<br/>Lags 1/7/14/28, Rolling 7d/28d, EWM-14, Harmonics"]
    B --> C["Forecasting Engine<br/>HistGBT + Ridge Ensemble + Split Conformal P10/P50/P90"]
    C --> D["Inventory Policy Engine<br/>ABC-XYZ, (s, Q), (R, S), Spoilage & L(z) Cost"]
    D --> E["SciPy HiGHS Solvers<br/>Network Rebalancing LP & PO Budget LP"]
    D --> F["50-Run Monte Carlo Simulator<br/>Service-Level Frontier & CVaR-95"]
    C & D & E & F --> G["FastAPI REST API<br/>(AppState + Snapshot Execution)"]
    G --> H["React + TypeScript Control Tower<br/>7 Views, ⌘K Palette, SVG Geo-Map, Dark Mode"]
```

---

## Interactive Feature Tour & Technical Deep Dive

### 1. Executive Control Tower & Obsidian Dark Mode

The **Control Tower** surfaces portfolio-wide KPIs (`$144,620` inventory value, `13` stockout risk nodes, `$46,036/yr` savings vs. naive heuristic, `27.92%` ensemble WAPE, and `$26,535` LP rebalancing gain), an **Executive Intelligence Feed** ranked by dollar exposure, a clickable **Store × Category Health Heatmap**, and an exact **Annual Cost Breakdown** comparing naive vs. optimized holding, ordering, and stockout costs.

- Press **`⌘K` / `Ctrl+K`** anywhere to open the **Command Palette** and fuzzy-jump to any store, SKU, view, or stockout alert.
- Toggle **Light / Obsidian Dark Mode** in the top command bar or download a live **Executive Operations Brief (`.md`)** directly from `/api/report/markdown`.

<p align="center">
  <img src="docs/screenshots/07-dark-mode-command-center.png" alt="Obsidian Dark Mode Control Tower" width="100%" />
</p>

---

### 2. Ensemble Demand Forecasting, Conformal Calibration & Live Promo Simulation

<p align="center">
  <img src="docs/screenshots/02-demand-forecast.png" alt="Ensemble Demand Forecasting with Planned Promotion and Conformal P10-P90 Bands" width="100%" />
</p>

- **Strictly Causal Feature Engineering ([`features.py`](backend/app/forecasting/features.py))**:
  Every lag (`lag_1`, `lag_7`, `lag_14`, `lag_28`), rolling statistic (`roll_mean_7`, `roll_std_7`, `roll_mean_28`, `roll_std_28`), and `ewm_14` is computed strictly over `sales.shift(1)` per `(store_id, sku_id)`, paired with cyclic `sin`/`cos` day-of-week & day-of-year harmonics, promo flags, and discount depth.
- **4-Model Temporal Backtest ([`engine.py`](backend/app/forecasting/engine.py))**:
  Benchmarks **Seasonal Naive (7d)**, **Ridge Regression** (`OneHotEncoder` + `StandardScaler`), **HistGBT** (point `squared_error` + quantile `P10`/`P50`/`P90`), and an optimal convex **Ensemble**:
  $$\hat{y}_{\text{ens}} = w \cdot \hat{y}_{\text{HistGBT}} + (1 - w) \cdot \hat{y}_{\text{Ridge}}, \quad w \in \{0.00, 0.05, \dots, 1.00\}$$
  selected to minimize out-of-time WAPE (`70% GBT + 30% Ridge` achieves **27.92% WAPE** vs. **40.71%** for Seasonal Naive).
- **Split Conformal Interval Calibration**:
  Computes empirical nonconformity scores $s_i = \max(\hat{q}_{0.10, i} - y_i,\; y_i - \hat{q}_{0.90, i})$ on the holdout split and adjusts future bands by $q_{0.80}(s)$, achieving **80.0% empirical coverage**.
- **Zero-Retrain Interactive Horizon & Planned Promo Simulator**:
  Caches fitted full-history models and vectorized rollout state in `ForecastArtifacts`, allowing instant switching between **14d / 28d / 45d / 60d** horizons and injecting upcoming promotion campaigns (e.g., a 5-day 25% discount starting `D+7`) highlighted in amber.
- **Decomposition & Diagnostics**:
  Includes permutation feature importances, a 7-day **Weekly Seasonality Index**, $|z| \ge 2.2$ **Anomaly Detection** over the trailing 90 days, and a **Hardest-to-Forecast Series** ranking.

---

### 3. ABC-XYZ Inventory Policies, `(R, S)` Review, Spoilage & Formula Inspector

<p align="center">
  <img src="docs/screenshots/03-inventory-drawer.png" alt="ABC-XYZ Matrix and Slide-Over Policy Formula Inspector Drawer" width="100%" />
</p>

Each `(store_id, sku_id)` pair is segmented by **revenue contribution (`ABC`: 70% / 90% / 100%)** and **historical demand coefficient of variation (`XYZ`: `CV ≤ 0.35`, `≤ 0.65`, `> 0.65`)** to assign differentiated service levels (`90%–98%`):

- **Joint Demand & Lead-Time Uncertainty**:
  $$\sigma_{LT} = \sqrt{L \cdot \sigma_d^2 + \mu_d^2 \cdot \sigma_L^2}$$
- **Continuous `(s, Q)` Policy**:
  $$SS = z_{\alpha} \cdot \sigma_{LT}, \qquad s\ (\text{ROP}) = \mu_d L + SS, \qquad Q^* = \sqrt{\frac{2 D_{\text{annual}} K}{H}}$$
- **Expected Annual Stockout Cost via Standard Normal Loss Function**:
  $$\mathbb{E}[\text{Annual Stockout Cost}] = \frac{D_{\text{annual}}}{Q^*} \cdot \sigma_{LT} \cdot \big(\phi(z_\alpha) - z_\alpha (1 - \Phi(z_\alpha))\big) \cdot c_{\text{stockout}}$$
- **Periodic `(R=7d, S)` Order-Up-To Policy & Perishable Spoilage**:
  Computes $S = \mu_d (L + R) + z_\alpha \sqrt{(L+R)\sigma_d^2 + \mu_d^2 \sigma_L^2}$ and flags perishable SKUs whose days of cover exceed their 12-day shelf life. Clicking any row opens the **Formula Inspector Drawer** showing the exact numbers plugged into every equation.

---

### 4. Capital-Constrained PO Budget Optimizer (HiGHS LP)

<p align="center">
  <img src="docs/screenshots/04-po-budget-optimizer.png" alt="Capital-Constrained Purchase Order Optimizer" width="100%" />
</p>

When procurement cash is capped below total replenishment demand (e.g., `$12,000` budget vs. `$64,824` unconstrained need), `optimize_po_budget` solves a bounded linear program via **SciPy HiGHS**:

$$\max_{q_i} \sum_i b_i q_i \quad \text{s.t.} \quad \sum_i c_i q_i \le B_{\max}, \quad 0 \le q_i \le q_i^{\text{req}}$$

where $b_i$ weights avoided stockout penalty by urgency and `ABC` priority. Users can slide the budget cap live, inspect category capital allocation vs. avoided risk, toggle individual PO approvals, and export **CSV / JSON** purchase order batches.

---

### 5. Multi-Store Network Rebalancing LP & Interactive Geo-Flow Map

<p align="center">
  <img src="docs/screenshots/05-rebalancing-geo-map.png" alt="Multi-Store Network Rebalancing Geo-Flow Map and Optimal Transfer Schedule" width="100%" />
</p>

For each SKU, `solve_rebalancing_lp` solves a minimum-cost network flow LP over warehouse shipments $w_j$, lateral store-to-store transfers $x_{i \to j}$ (priced with haversine distance $d_{ij}$), and unmet target slack $u_j$:

$$\min \sum_j c_W w_j + \sum_{i \neq j} (c_{\text{base}} + c_{\text{km}} d_{ij})\, x_{i \to j} + \sum_j c_{\text{stockout}, j}\, u_j$$

subject to central warehouse inventory limits, donor store protection floors ($\text{on\_hand}_i - \sum_{j} x_{i \to j} \ge \max(\text{ROP}_i,\, D_{\min}\mu_{d,i})$), and per-route caps.

- **Interactive SVG Geo-Network Flow Map**: Projects warehouse and store coordinates with animated directional flow arcs sized by transfer volume (`Indigo` = Warehouse → Store, `Amber` = Lateral Store ↔ Store).
- **Stateful Execution**: Click **Apply Plan to Live Stock** (`POST /api/rebalancing/apply`) to commit transfers across the entire app, or **Reset Original Stock** (`POST /api/rebalancing/reset`) to restore the snapshot.

---

### 6. 50-Run Monte Carlo What-If Simulator & Scenario Pinning

<p align="center">
  <img src="docs/screenshots/06-monte-carlo-simulator.png" alt="50-Run Monte Carlo What-If Simulator and Scenario Comparison" width="100%" />
</p>

Stress-test operational regimes using 5 one-click presets (*Baseline*, *Holiday Surge*, *Supplier Disruption*, *Lean Cost-Cutting*, *VIP Zero-Stockout*) or 8 live sliders:
- **80%–99% Service-Level Cost Trade-Off Frontier**: Plots holding vs. stockout vs. total annual cost across 11 service levels and marks the cost-minimizing optimum.
- **Vectorized 50-Replication Monte Carlo Fan**: Samples 50 stochastic Gamma demand + Normal lead-time paths per series over 45 days, rendering the **`P10–P90` stock fan**, `Baseline` vs. `What-If` stockout probability %, **`CVaR-95` worst-case lost units**, and a 50-run loss histogram.
- **Pin & Compare**: Pin up to 3 scenario snapshots side by side (e.g., *Baseline* `$78,127` vs. *Holiday Surge* `$100,967`).

---

## Repository Structure

```text
├── backend/
│   ├── app/
│   │   ├── data/
│   │   │   ├── generator.py         # Realistic multi-store Gamma-Poisson + promo data generator
│   │   │   ├── loader.py            # Custom CSV validation, gap filling & template export
│   │   │   └── models.py            # RetailDataset container
│   │   ├── forecasting/
│   │   │   ├── features.py          # Strictly causal lags, rolling stats, harmonics
│   │   │   └── engine.py            # HistGBT+Ridge ensemble, conformal bands, live promo rollout
│   │   ├── optimization/
│   │   │   ├── inventory.py         # ABC-XYZ, (s, Q), (R, S), spoilage & PO budget HiGHS LP
│   │   │   ├── transfers.py         # Geo-network rebalancing LP & stateful apply helper
│   │   │   ├── simulator.py         # Cost frontier & 50-run vectorized Monte Carlo engine
│   │   │   └── insights.py          # Ranked executive intelligence generator
│   │   ├── main.py                  # FastAPI endpoints & Markdown report exporter
│   │   ├── schemas.py               # Pydantic v2 request/response contracts
│   │   ├── state.py                 # Thread-safe AppState with inventory snapshot & reset
│   │   └── utils.py                 # JSON-safe finite float/int guards
│   ├── data/sample_retail_data.csv  # Generated default retail dataset template
│   ├── tests/                       # Pytest unit & FastAPI integration suite (10 tests)
│   └── requirements.txt
├── docs/screenshots/                # High-DPI dashboard screenshots
└── frontend/
    ├── src/
    │   ├── api/client.ts            # Typed REST API client
    │   ├── components/              # Overview, Forecast, Inventory, Replenishment, Rebalancing,
    │   │                            # NetworkMap, Simulator, DataTab, SeriesDrawer, CommandPalette
    │   ├── types/api.ts             # TypeScript API contracts
    │   ├── App.tsx                  # Command bar, dark mode & state orchestration
    │   └── index.css                # Tailwind v4 + dark variant + SVG dash animation
    ├── package.json
    └── vite.config.ts               # Proxies /api -> http://127.0.0.1:8000
```

---

## REST API Reference

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service readiness, series count & winning model |
| `GET` | `/api/overview` | Executive KPIs, intelligence feed, heatmap, stockout risks & cost breakdown |
| `GET` | `/api/forecast` | 4-model benchmark, conformal forecast (`horizon_days`, `promo_*`), seasonality & anomalies |
| `GET` | `/api/inventory` | ABC-XYZ matrix, `(s, Q)` & `(R, S)` policies, spoilage alerts & filters |
| `POST` | `/api/inventory/budget-optimize` | HiGHS LP capital-constrained PO allocation |
| `POST` | `/api/rebalancing/solve` | Solve HiGHS LP for warehouse + lateral transfers & geo-map nodes |
| `POST` | `/api/rebalancing/apply` | Commit solved rebalancing routes to live inventory |
| `POST` | `/api/rebalancing/reset` | Restore pre-rebalancing inventory snapshot |
| `POST` | `/api/simulate` | What-If KPIs, 80%–99% cost frontier & 50-run Monte Carlo trajectory |
| `POST` | `/api/data/generate` | Regenerate synthetic dataset & retrain pipeline |
| `POST` | `/api/data/upload` | Upload custom CSV (`date, store_id, sku_id, sales` + optional cols) & retrain |
| `GET` | `/api/data/template` | Download standard retail CSV template |
| `GET` | `/api/report/markdown` | Download Executive Operations Brief (`.md`) |

---

## Quick Start

### 1. Backend (Python 3.12 + FastAPI)

```bash
python3.12 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
backend/.venv/bin/uvicorn app.main:app --app-dir backend --reload --port 8000
```

### 2. Frontend (React + Vite + TypeScript)

```bash
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`** in your browser.

### 3. Run Verification Tests

```bash
# Backend unit + FastAPI integration tests (10/10 passing)
backend/.venv/bin/pytest -v backend/tests

# Frontend TypeScript check + production Vite bundle
npm --prefix frontend run build
```

---

## Custom CSV Schema

Upload any retail sales CSV in the **Data & CSV** tab:
- **Required columns**: `date`, `store_id`, `sku_id`, `sales`
- **Optional columns**: `store_name`, `region`, `lat`, `lon`, `sku_name`, `category`, `price`, `unit_cost`, `promo`, `discount_pct`, `on_hand`, `on_order`, `lead_time_days`, `lead_time_std`
- Missing calendar dates are automatically gap-filled with `0` sales, duplicate `(date, store_id, sku_id)` rows are aggregated, and missing inventory snapshots are deterministically inferred with ingestion warnings displayed in the UI.
