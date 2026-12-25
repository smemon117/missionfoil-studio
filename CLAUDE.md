# MissionFoil Studio: notes for Claude Code

Static site in plain JavaScript. No bundler, no framework, no npm dependencies. Keep it that way unless asked.

## Files

| File | Role |
|---|---|
| `airflow.html`, `app.js` | Wind tunnel step, shown in an iframe as `airflow.html?embed`. It was the separate Studio page, so `app.js` still holds its other panels, which are no longer reachable. The `.embed` rules match it to `guide.css` |
| `guide.html`, `studio.html` | Redirects for old links |
| `index.html`, `landing.css`, `landing.js` | Landing page. The scroll story uses `core.js` and `scene.js` on real designs. Chapters, camera positions and what is on stage are in `landing.js` (`K`, `frame`) |
| `story.json`, `tools/story.js` | Numbers and smoke lines for the story. Run `node tools/story.js v` after changing `core.js` or `presets.js`, then update the matching text in `index.html` |
| `app.html`, `guide.css`, `guide.js` | The app: start page, then Mission, Aerofoil, Predictor, Geometry, Wind tunnel, Performance. Every slider, number box, 3D handle and chart drag goes through `edit()`. Shares the engine and the open aircraft (`mfstudio1` in localStorage) with `airflow.html` |
| `core.js` | All maths, no DOM. Runs in the page, in a Web Worker and in Node |
| `lbm.js` | WebGPU flow solver (`Sim.create`). WGSL is generated from strings |
| `scene.js` | three.js r128 lighting, materials and meshes (`Stage`) |
| `presets.js` | Nine starting aircraft and seven body styles |
| `gp.json` | Gaussian-process polar model from MissionFoil |
| `library.json` | 73 XFOIL sections from MissionFoil, Reynolds 200k to 600k, already cleaned. `S.foilSrc` (`ml` or `lib`) picks the source; sections not in it use the predictor |
| `tunnel.html` | MissionFoil's 2D tunnel (Ambystoma Technologies, MIT) in an iframe, driven by postMessage. Two later fixes from the upstream repo are ported: weaker forced wake shedding and a zero pressure gradient at the inlet |
| `tunnel2d.js` | `Tunnel2D(host, title)`: the only code that talks to `tunnel.html`. Shows a section or the aircraft side view (`Core.sideView`). The view buttons for both pages come from `Tunnel2D.strip` |
| `report.js` | Design report (`Report.html`) and its formula list (`Report.steps`), used by the Performance step. A new calculation in `core.js` needs a row here |
| `tip.js` | Chart readout for both pages: one tooltip with every series, touch, arrow keys |
| `favicon.svg` | The mark: an M drawn as an aircraft seen from the front. Also inline in the header |

## Conventions

- Axes: x aft, y right, z up. Design state `S` is in mm and kg; `core.js` computes in metres.
- `S` is the aircraft (undo, save). `A` is wind tunnel settings. `V` is view settings.
- Change flow: edit `S`, call `update()`, then `commit()` for undo and autosave, then `panel()`.
- Saved projects are merged onto preset defaults in `load()`. New fields need a default in `presets.js`; do not rename existing ones.
- Load order in `airflow.html` matters: three, core, presets, lbm, tunnel2d, scene, tip, report, app.
- No aircraft exists until the user picks a platform (`had` in `guide.js`). Until then the 3D view is empty, the other steps are closed (except Predictor) and nothing is saved. Do not preselect a mission or platform.
- Saved aircraft: `mfstudio1-list` holds every one as `{ id, t, S, base, tun }`. `mfstudio1` is a copy of the open one for the tunnel iframe. Go through `open()` to switch aircraft; never replace `S` with another aircraft and `commit()`, that would overwrite the open one. `S.id` is unique per aircraft.
- Mission limits live in `MISSIONS` in `guide.js`. Only the user or choosing a mission changes `S.goal`. Never raise a limit so that a starting aircraft passes.
- Each setting has one home: requirements, speed, altitude, payload, platform and motor layout in Mission; sizes and positions in Geometry; propeller position in both, through `propPos()`; battery, airframe mass and drive in Performance. Other steps link there.
- When the app changes something the user did not touch, say so with `toast(text, label, fn)` or `undoable(text)`.
- The tunnel iframe reads pass or fail from `parent.mfPass()`, opens fixes with `parent.mfFix()` and leaves solved conditions in `A.tun`. The report shows them only while `sig(S)` still matches.
- Controls: sliders only for sizes and conditions worth sweeping. Limits, catalogue values and settings are typed or stepped; both pages list them in `TYPED`.
- Slow solves report real progress from 1 to 100 (`tick` in `flow3d`, `simProg` for the simulation).

## Charts

- `chart()` in `guide.js` (SVG), `plot()` in `app.js` (canvas), `plot()` in `report.js` (static, for print).
- Line colours are blue plus `--c2` to `--c4` (`--d1` to `--d3` in `airflow.html`, light and dark). They were checked as a set for colour blindness; check again before changing one. An aerofoil keeps its colour while it stays plotted (`tone`).
- Limits are dashed neutral lines labelled with name and number. Text stays in ink colours. Two or more lines need names (`n`), which feed the legend, the tooltip and the table.

## core.js entry points

`build` (state to geometry), `skin` (surface points), `analyse` (all performance numbers), `vlm` (vortex lattice), `flow3d` (panel airflow), `voxels` and `actuators` (simulation inputs), `checks` (design checks, used by both pages), `polar` and `rank` (aerofoils), `seeds` (smoke positions).

## Vortex lattice

- Cosine-spaced strips, control points at the middle angle, vortices on the flat chord plane. Do not go back to even spacing or cambered vortex positions: induced drag then changes with strip count.
- Wakes of another part are softened (`soft`), otherwise the neutral point spikes when a tail is level with the wing.
- Cruise induced drag is trimmed: `vlm.at(a, b, d)` takes a control deflection (tail, front wing or elevons, see `ctl`), and `analyse().trim` gives the deflection for zero moment.

## Aerofoil ranking

- `C.rank(S)` flies every section on the current aircraft, so platform, size, speed and weight all matter. Do not go back to peak Cl/Cd: it is reached far from cruise and put NACA 5613 first with 17 min less endurance than 4412.
- Score = `S.rankW` (endurance, stability, low stall speed). Stability = 40 % pitching moment, 35 % angle left before the stall, 25 % gentle stall (`C.stallDrop`, always from XFOIL). Static margin is left out because the battery position sets it.
- Sections that miss `S.goal` limits or cannot be trimmed rank below those that meet them (`tier`, `why`).
- `S.weights` is the old three-value score, kept only so saved files load.

## Aerofoil and Predictor screens

- Aerofoil: `inspect()` draws the section in use with four views (`TABS`), `foilList()` the ranking as cards, table or trade-off chart. The 2D tunnel runs only in its own view.
- Predictor: `predict()` reads `Q`, never `S`. Only "Use on my aircraft" changes the aircraft. `C.trained()` lists the 128 training sections. No fake progress: the model answers at once.

## 2D tunnel handles

- The handles live in the last script of `tunnel.html`. `lay()` always rebuilds the body from its standard shape (`base`) with size `K`, shift `DX`, `DY` and angle, so nothing drifts and all parts move as one. The engine's own mouse handling stays off, because it moves parts one by one and can stretch a section.
- `Tunnel2D.HOME` is MissionFoil's standard: chord 4 of 16 tunnel units, centred at 5.5, 4.5. `A.at1` (aerofoil) and `A.at2` (aircraft) hold `{ k, x, y }` against it. They change the picture only, never a result. The turn handle does change the test angle.

## Motors

- `C.drive(S)` reads the setup (`n`, `push`, `lift`) and `C.setDrive(S, {...})` changes it. Do not write `S.motor.type` directly: it keeps the older single choice so saved files load, with `push` and `vt` added.
- Pullers add slipstream friction (`cr.slip`, momentum theory). Pushers lose 3 % of drive efficiency (`WAKE`, an assumption). Drive efficiency itself is entered by the user, so propeller size and number do not change it.
- `S.motor.dx`, `dz` move the cruise props from their standard place, `y2` sets the outer pair, `l1`, `l2` move the lift pairs. All are offsets in mm (`y2` is a distance), and 0 must give exactly the standard aircraft. `C.pylon(s)` puts a single prop above the wing. The interface shows real distances from the nose and fuselage axis (`px`, `pz` in `F`).
- A moved prop gets a longer pod and a strut (a surface with part `motor`). `dz` adds a nose-down moment `trim.cT`, measured from the standard height.
- `checks` reports propellers that hit the fuselage, wing, tail, a boom or each other.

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
2. Test the simulation on more graphics hardware. It runs at about 32 million cell updates a second on one laptop.
3. Phones have the 2D tunnel and the panel method, not the 3D simulation.
