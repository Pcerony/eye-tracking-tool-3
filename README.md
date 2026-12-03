# Browser Eye Tracking Tool

A static browser-based eye tracking experiment tool powered by WebGazer.js. The current project uses one webcam, runs entirely in the browser, and maps gaze estimates onto a printed landscape A4 paper coordinate system.

## Features

- Single-webcam WebGazer tracking
- Printed landscape A4 paper 9-point calibration with operator confirmation
- Camera preview step before calibration for eye-position alignment
- Participant ID input
- Up to five preloaded stimulus images
- Multi-image tracking sessions under one calibration
- A4-mapped heatmap, gaze path, and CSV export
- Time-range filtering for heatmaps and gaze paths
- Transparent PNG layer export for heatmaps and gaze paths
- Participant archive import and export

## Project Structure & Modules

- **Eye Tracking Experiment App (Root — v4 sole active web entry point)**:
  - `index.html`, `style.css`, `app.js`, and `iris-engine.js` contain the latest v4 browser eye-tracking workflow (linear Group-LOO Ridge calibration, soft viewport clamp, 4-round counterbalanced stimulus sequence, head-still perimeter guidance, and local archive export).
  - `webgazer.js` is the local WebGazer bundle; `mediapipe/face_mesh/` is required through `faceMeshSolutionPath`.
  - `stimuli/` stores the canonical botanical sign stimulus images (`A1.png`–`B2.png`) and `aoi_definitions.json`.
  - The previous v3 tracker is archived under `legacy/tracker-v3/`.
- **Recruitment & Survey Web App (`eye-study-recruitment/`)**:
  - Independent nested Git repository (Vite + Convex + React) for participant recruitment, booking, surveys, and researcher management; ignored by the root repository.
- **Recruitment Posters & Graphic Materials (`materials/recruitment/`)**:
  - Version-controlled duplex print PDF, bilingual recruitment/referral poster HTML sources, previews, QR code, and 2D transparent illustrations.
- **Documentation (`docs/`)**:
  - Indexed centrally in [`docs/INDEX.md`](docs/INDEX.md). Operational rules and folder ownership live in [`docs/maintenance/folder-map.md`](docs/maintenance/folder-map.md) and [`AGENTS.md`](AGENTS.md).

## Presentation Slide Deck

The repository also includes the master's research presentation deck:

- Install dependencies: `npm ci`
- Build the deck: `npm run build`
- Output artifact: `dist/index.html` (generated standalone HTML bundle, do not edit directly)
- Development server: `npm start`

## GitHub Pages

This project is a static site. Publish the repository from the `main` branch and the repository root.
