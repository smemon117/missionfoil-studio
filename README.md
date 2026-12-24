# MissionFoil Studio

A browser tool for early design of small drones and UAVs. No build step and nothing to install.

Start by choosing what the aircraft does and which of nine types it is. The app opens empty until you do. Then work through five steps, in order or in any order:

1. **Mission**: the limits it must meet, cruise speed, payload, platform and motors.
2. **Aerofoil**: rank NACA 4-digit sections by endurance, stability and stall speed on your aircraft, compare polars, watch the section in a live 2D tunnel.
3. **Geometry**: reshape the fuselage, wing, tail and propulsion with sliders, numbers or by dragging in 3D.
4. **Wind tunnel**: a live 2D tunnel past the side view of the aircraft, a 3D panel method, or a 3D flow simulation on the graphics chip (WebGPU). The 3D solvers offer smoke, streamlines, particles, flowlines, surface pressure (panel method) and velocity, pressure and vorticity fields.
5. **Performance**: battery, mass, flight time, range, stall speed, design checks, polar export and a design report with every formula.

## Run it

Browsers block the data file when the page is opened directly from disk, so use a small server:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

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
