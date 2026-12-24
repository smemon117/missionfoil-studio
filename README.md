# MissionFoil Studio

A browser tool for early design of small drones and UAVs. No build step and nothing to install.

1. **Aerofoil**: rank NACA 4-digit sections by endurance, stability and stall speed on your aircraft, compare polars, watch the section in a live 2D tunnel.
2. **Geometry**: choose one of nine layouts and reshape the body, wing and tail in 3D.
3. **Wind tunnel**: a live 2D tunnel past the side view of the aircraft, a 3D panel method, or a 3D flow simulation on the graphics chip (WebGPU). The 3D solvers offer smoke, streamlines, particles, flowlines, surface pressure (panel method) and velocity, pressure and vorticity fields.
4. **Performance**: battery, mass, flight time, range, stall speed and design checks.

## Run it

Browsers block the data file when the page is opened directly from disk, so use a small server:

```
python3 -m http.server 8000
```

Then open http://localhost:8000 for the step-by-step workbench (`guide.html`). The full Studio is at http://localhost:8000/studio.html.

**GitHub Pages:** push these files to the repository root, then Settings > Pages > Deploy from a branch > `main` and `/ (root)`.

The simulation needs a WebGPU browser, such as current Chrome or Edge, over https or localhost. Everything else runs without it. An internet connection is needed for three.js (cdnjs) and the font (Google Fonts).

## Limits

- Early-design estimates only. Verify before building or flying.
- The polar predictor covers NACA 4-digit sections, camber 0 to 8 %, thickness 6 to 21 %, Reynolds 200,000 to 600,000.
- The XFOIL library has 73 sections. Four thin ones (0006, 1408, 2406, 4409) carry older values at Reynolds 300,000 that were not re-verified.
- In the simulation, wings act through slices that use the predictor's lift, drag and stall. Flow separating from the wing surface itself is not resolved.
- Wing and body are overlapping surfaces, not one joined solid.

## Credits

- Aerofoil predictor and mission ranking: MissionFoil, S M Emon Rashid.
- 2D aerofoil tunnel (`tunnel.html`): 2D Fluid Dynamics & Wind Tunnel Simulator, Ambystoma Technologies, MIT licence, as adapted in MissionFoil Module D. https://ambystomatechnologies.github.io/wind-tunnel-simulator/
- 3D graphics: three.js r128, MIT licence.
