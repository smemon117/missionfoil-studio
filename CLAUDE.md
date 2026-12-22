# MissionFoil Studio: notes for Claude Code

Static site in plain JavaScript. No bundler, no framework, no npm dependencies. Keep it that way unless asked.

## Files

| File | Role |
|---|---|
| `index.html` | Layout and all CSS (tokens in `:root`, light and dark) |
| `app.js` | State, panels, charts, camera, drag handles, files, simulation loop |
| `core.js` | All maths, no DOM. Runs in the page, in a Web Worker and in Node |
| `lbm.js` | WebGPU flow solver (`Sim.create`). WGSL is generated from strings |
| `scene.js` | three.js r128 lighting, materials and meshes (`Stage`) |
| `presets.js` | Nine starting aircraft and seven body styles |
| `gp.json` | Gaussian-process polar model from MissionFoil |
| `tunnel.html` | Third-party 2D tunnel in an iframe, driven by postMessage |

## Conventions

- Axes: x aft, y right, z up. Design state `S` is in mm and kg; `core.js` computes in metres.
- `S` is the aircraft (undo, save). `A` is wind tunnel settings. `V` is view settings.
- Change flow: edit `S`, call `update()`, then `commit()` for undo and autosave, then `panel()`.
- Saved projects are merged onto preset defaults in `load()`. New fields need a default in `presets.js`; do not rename existing ones.
- Load order matters: three, core, presets, lbm, scene, app.

## core.js entry points

`build` (state to geometry), `skin` (surface points), `analyse` (all performance numbers), `vlm` (vortex lattice), `flow3d` (panel airflow), `voxels` and `actuators` (simulation inputs), `polar` and `rank` (aerofoils), `seeds` (smoke positions).

## Flow simulation

- D3Q19 lattice Boltzmann, regularised collision, Smagorinsky model. Bodies are solid with slip walls.
- Wings and tails are actuator slices using predictor polars, with a tip smearing correction. Resolving the wing skin was tried and gave false leading-edge separation at laptop grid sizes; do not go back to it without grid refinement.
- Keep the relaxation time floor at 0.503. Lower brings back a checkerboard ripple.
- Reported fuselage drag comes from the friction estimate, because the coarse grid overstates it.
- Lift was mostly within about 15 % of the panel method in tests.

## Checks

```
node tests/check.js
```

Prints predictor, 2D, vortex lattice and per-aircraft results. Expect thin-wing lift slopes near 4.3 per radian at aspect ratio 6, and no NaN.

`tests/export-grid.js` and `tests/solver-reference.c` are a CPU copy of the solver for validation:

```
node tests/export-grid.js fixed 64
gcc -O3 -march=native -ffast-math -fopenmp tests/solver-reference.c -o /tmp/solver -lm
T0=.503 /tmp/solver 4 200000 1000 .0169 0 .9
```

The arguments are angle, Reynolds number, steps, turbulence constant, wall option (0) and wall slip.

## Not done yet

1. Smooth the wing-to-body join, which looks lumpy from the side, then make a true joined solid.
2. Test the simulation on real graphics hardware. So far it has only run in slow software emulation.
3. Phones use the panel method only.
