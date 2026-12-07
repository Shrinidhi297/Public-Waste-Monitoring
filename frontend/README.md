# 🌿 Public Waste Collection Monitoring — Civic Frontend

A production-grade, accessible municipal frontend linking citizen waste reports, operational dispatches, photographic proof of collection, and administrative sign-offs into a single, verifiable audit chain.

Built to prevent unserviced bins and eliminate "ghost collections" across municipal wards.

---

## 🛠 Technology Stack

- **Framework**: React 18 + Vite + TypeScript
- **3D Hero Feature**: Three.js, `@react-three/fiber`, `@react-three/drei`
- **Styling & Tokens**: Tailwind CSS with CSS custom properties (`--bg`, `--ink`, `--muted`, `--accent`, `--ground`, `--road`, `--glass`, `--line`, `--accent-contrast`)
- **Typography**: Unbounded (500/700, tracking -0.03em) for headlines, Manrope for body text
- **Routing & State**: React Router 6, TanStack Query 5
- **Authentication**: `@clerk/clerk-react` JWT Bearer token integration + Session Role Simulator
- **Backend Connectivity**: Express 5 REST API + Supabase Edge Functions behind a unified typed API client (`src/lib/api.ts`) with Realtime pub-sub.

---

## 🚀 Getting Started

### Prerequisites
- Node.js >= 20.0.0
- npm >= 9.0.0

### Installation
From the repository root or the `/frontend` directory:
```bash
# From repository root
npm run frontend

# Or from within /frontend
cd frontend
npm install
npm run dev
```

The Vite dev server will start at: `http://localhost:5173/`

### Production Build
```bash
npm run frontend:build
# Or inside /frontend
npm run build
```

---

## ⚙️ Environment Variables

Create or configure `.env` in the `frontend/` directory (see `.env.example`):

| Variable | Description | Default / Example |
| :--- | :--- | :--- |
| `VITE_CLERK_PUBLISHABLE_KEY` | Clerk Publishable Key for JWT auth | `pk_test_sample_clerk_key` |
| `VITE_API_BASE_URL` | Edge Functions / Express REST endpoint | `http://localhost:5000/api/v1` |
| `VITE_FALLBACK_API_BASE_URL` | Optional local development fallback URL | `http://localhost:5000/api/v1` |

---

## 📐 Design & Architectural Decisions

### 1. Living Green City 3D Control Board
- **Persistent Fixed Canvas**: Fixed behind all pages, lazy-loaded with a static poster fallback if WebGL fails.
- **Raycasted Interactive 3D Objects**:
  - **Wheelie Bins**: 12 perimeter bins cycling through the 4 states every ~3.4s with smooth lerp; verified bins emit expanding halos. Clickable to open screen-projected anchored card with stage advancement and "Report missed".
  - **Garbage Trucks**: Two compactor trucks driving opposite directions along ring road tangents with true "Pause truck" / "Resume route" toggle.
  - **Central Depot**: Hexagonal base with glass tower and spinning lime ring. Opens "Admin Command Desk" with live proof count and "Verify all proofs".
  - **46 Translucent Glass Buildings**: Seeded deterministic placement with glowing mint edge lines. Clickable to report a missed bin at nearest curb receptacle.
- **Scroll-Driven Camera Orbit**: Camera smoothly orbits (`angle = 0.75 + scrollProgress * PI * 1.15`), heights ease down, and pointer parallax adds subtle depth with damping (~0.06).
- **Desktop/Mobile Adaptation**: On desktop, the city is offset to the right so it never obstructs the left 36rem text column. On mobile, it centers and scales down while content rests in semi-opaque panels.
- **Accessible Control List**: Keyboard and screen-reader accessible drawer ("Bins, trucks and depot") to trigger all 3D actions without mouse.
- **Reduced Motion Support**: Automatically checks `prefers-reduced-motion` and pauses truck animation, camera damping, halo pulses, and hops.

### 2. Strict Unidirectional State Machine
A bin report advances strictly in order:
$$\text{Reported} \longrightarrow \text{Assigned} \longrightarrow \text{Proof uploaded} \longrightarrow \text{Verified}$$
- **Photo Requirement**: A stop cannot advance past *Assigned* without mandatory photographic evidence.
- **Audit Requirement**: A pickup only formally counts as collected once an administrator verifies the before/after photos and signs off.

### 3. Administrative Governance & Spatial Ward Views
- Administrators have global municipal authority across all wards (`ward-01`, `ward-02`, etc.) with integrated verification and collections management.
- The `RouteGuard` enforces strict role boundaries: citizens cannot access admin command views.

### 4. Typed Realtime API Client (`src/lib/api.ts`)
- Calls the Express 5 backend or Supabase Edge Functions with Bearer JWT tokens.
- Automatically handles offline or local development scenarios via persistent reactive storage and an event pub-sub bus (`api.subscribe(...)`).
- Mutations (e.g., submitting collection proof or approving collection) immediately notify the UI and synchronize the 3D scene.
