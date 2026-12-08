# TouchDesigner Bridge

## Quick build (recommended)

From the TouchDesigner **Textport**, run:

```python
path = r'C:/Users/Glen-M/Handoff/touchdesigner/scripts/build_bridge.py'
__file__ = path
exec(open(path, encoding='utf-8').read(), globals())
build()                    # uses root /project1 from Textport
# or: build(parent_op=op('/project1'))
```

That creates `plugins/`, `outputs/`, `switch1`, and `handoffBridge/` with:

- `extHandoffBridge` Text DAT (synced to `HandoffBridgeExt.py`) + extension wired
- `websocket1`, `oscin1`, `execute1` (Frame Start → `cook()`)
- Optional `datexecOsc` / `parexec1` when your TD build allows creating those types from script
- OSC still works without DAT Execute — `cook()` calls `poll_osc()` on `oscin1`
- Callbacks filled from `touchdesigner/callbacks/`
- Bridge custom pars via `setup()`

Adjust the `path` if your repo lives elsewhere. Optional:

```python
build(bridge_py=r'C:/path/to/HandoffBridgeExt.py', server_host='127.0.0.1', osc_port=7000)
```

Check the Textport for `[handoff] ...` lines if anything needs a manual tweak (parameter names vary by TD version).

## Manual build

Extensions on a Base COMP do **not** load a `.py` path directly. They always point at a **Text DAT**. Keep `HandoffBridgeExt.py` as an external source of truth by syncing that DAT to the file.

1. Create a Base COMP named `handoffBridge`.
2. Inside it, create a **Text DAT** named `extHandoffBridge`.
3. On that Text DAT:
   - Turn on **Sync to File**
   - Point it at `HandoffBridgeExt.py`
   - Confirm the DAT contains `class HandoffBridgeExt:`
4. On `handoffBridge` → **Extensions** page:
   - Extension Object: `op('./extHandoffBridge').module.HandoffBridgeExt(me)`
   - Extension Name: `HandoffBridgeExt`
   - (A bare `op('./extHandoffBridge')` is wrong — that exposes the Text DAT, not the class instance.)
5. Re-init the extension after the DAT syncs.
6. Inside the bridge, add the operators below.
7. Call `op('handoffBridge').ext.HandoffBridgeExt.setup()` once.

Sibling structure:

```
project1/
  plugins/          # sources, effects, system .tox children
  outputs/          # output .tox children
  switch1           # Switch TOP — active source
  handoffBridge/
    extHandoffBridge   # Text DAT synced to HandoffBridgeExt.py
    websocket1
    oscin1
    datexecOsc
    parexec1
    execute1
```

### Why this pattern

| Piece | Role |
|-------|------|
| `HandoffBridgeExt.py` | Editable on disk / in git |
| Text DAT `extHandoffBridge` | What TD actually executes |
| Extension Object | Must be an OP reference like `op('./extHandoffBridge')`, not a file path |

---

## Operators inside `handoffBridge`

### WebSocket Client DAT (`websocket1`)

- Network → Active on, URL `ws://127.0.0.1:8787/td`
- Callbacks: paste / sync [`callbacks/websocket_callbacks.py`](callbacks/websocket_callbacks.py)

### OSC In DAT (`oscin1`) + DAT Execute (`datexecOsc`)

- OSC In listens on UDP `7000`
- DAT Execute → **DATs** = `oscin1`, enable table callbacks
- Callbacks: [`callbacks/osc_callbacks.py`](callbacks/osc_callbacks.py)

### Parameter Execute DAT (`parexec1`) — sync UI when TD params change

This is **not** a Text DAT you call yourself. Parameter Execute is a listener OP.

1. Add **Parameter Execute DAT** inside `handoffBridge`.
2. On its parameters:
   - **OPs** → drag in `../plugins` and `../outputs` (or type those paths).  
     It watches those COMPs and their children for custom parameter changes.
   - **Parameters** → `*` (all pars), or leave default if it already watches customs.
   - Enable **Value Change** (and **Pulse** if you use Pulse pars).
3. Open the DAT’s callback text and paste [`callbacks/parexec_callbacks.py`](callbacks/parexec_callbacks.py)  
   (or Sync to File to that script).

TD will call `onValueChange(par, prev)` for you. That function forwards to the extension:

```python
def onValueChange(par, prev):
	parent().ext.HandoffBridgeExt.onParamChange(par)
```

You never invent a `cook`-style hook here — only the Parameter Execute callbacks exist (`onValueChange`, `onPulse`, …).

### Execute DAT (`execute1`) — heartbeat + preview every frame

Do **not** use CHOP Execute for this. CHOP Execute has channel callbacks (`onValueChange`, `onOffToOn`, …), not `cook()` / Frame Start.

1. Add an **Execute DAT** (OP Create → DAT → Execute).
2. On it, turn **Frame Start** on.
3. Paste [`callbacks/execute_callbacks.py`](callbacks/execute_callbacks.py) into its callbacks (or Sync to File):

```python
def onFrameStart(frame):
	parent().ext.HandoffBridgeExt.cook()
```

`cook()` is a method **on our Python extension**, not a built-in TD callback. Frame Start is how TD invokes your code every frame; that code then calls `cook()`.

---

## Source selection (A/B Crossfade)

The web UI selects sources by plugin id; the server sends OSC **`/ho/active/index <n>`**. The bridge stores that on **`const_sourceIndex`**, then crossfades with an A/B pair of Switch TOPs and a **Cross TOP** so jumps like 1→3 never show input 2.

Suggested wire:

```text
plugins outs → switch1 (A) and switchB (B)   # Blend between Inputs = Off
switch1 + switchB → cross1                   # cross = trigger_xfade['xfade']
trigger_xfade (Trigger CHOP, attack = Crossfadeseconds, sustain hold)
cross1 → colour / preview / out
```

On change: set B to the new index, pulse `trigger_xfade`. When the envelope hits 1, snap A←B and `resetpulse`. Mid-fade cuts finish the previous dissolve first, then restart the trigger (`multitrigger = restart`). Prefer Trigger over Timer — no initialize/start race.

Each source in the schema includes `switchIndex` from how it is wired into switch1.

### Restart on switch

Plugins listed in `RESTART_ON_SWITCH` (top of `HandoffBridgeExt.py`) are restarted as a transition to them begins, so they are seen from the start of their animation rather than part way through. Each one has a Text DAT named `restart` inside its COMP; the bridge runs it, and you can run it by hand too. Re-selecting the source already showing (or already being crossfaded to) does not restart it.

To add a plugin: give its COMP a `restart` Text DAT and add its name to `RESTART_ON_SWITCH`.

### OSC reference (UDP `127.0.0.1:7000`)

| Address | Args | Effect |
|---|---|---|
| `/ho/active/index` | `int` | Set `const_sourceIndex` value (preferred) |
| `/ho/active/source` | `string` | Legacy: resolve plugin id → index |
| `/ho/<pluginId>/<ParName>` | value(s) | Set a Look/Config custom parameter |

Examples:

```text
/ho/active/index 1
/ho/active/index 2
/ho/fibonacciSpiral/Speed 0.5
```

Wire each source plugin (or its output TOP) into consecutive Switch inputs.

## Plugin convention

On each plugin COMP, create custom parameter pages named exactly:

| Page     | Audience                         |
|----------|----------------------------------|
| `Look`   | Creative controls (admins). Pages named `Look <anything>` (e.g. `Look Interference`) count as Look too. |
| `User`   | Creative controls end users may also change on the simplified screen (`/`). Admins see them alongside Look. End users are limited to each parameter's **slider range** (`normMin`/`normMax`); admins keep the hard `min`/`max`. The label is what end users see. |
| `Config` | Admin / install settings         |
| `Status` | Read-only health metrics         |

Look and User parameters are both captured by Look presets.

Add a custom menu/str `Plugintype` with values: `source`, `effect`, `system`, `output`.

## Colour ramp COMP

`colourRamp/` (sibling of `handoffBridge`, bridge par `Colourpath`) sits between `cross1` and the outputs and composites a ramp over the effect.

| Page | Purpose |
|------|---------|
| `Look` / `Config` / `Status` | Scanned like a plugin (type `colour`). `Look` pars render in the web UI's **Colour ramp** panel, are saved in Look presets, and set via `/ho/colourRamp/<ParName>`. |
| `Ramp` | `Mode` (off/add/multiply), `Speed`, `Speedscale`. Not scanned — `Mode` and `Speed` are written by the server's colour ramp state (and colour presets) through `setRampKeys`. |

The keys live in `colourRamp/keys` (`pos r g b a`), rewritten by the bridge on every ramp change. To add a control to the Colour ramp panel, add a custom par on the `Look` page and drive something inside the COMP from it (e.g. `Intensity` → `level_intensity.brightness1`).

## Preview (switched)

The Live UI shows **one** preview at a time (Animation / Visualisation toggle). The server tells TD which stream to encode via OSC **`/ho/preview/stream <id>`** (`0` animation, `1` visualisation, `-1` off), so only one JPEG is encoded per tick.

| Stream | Bridge par | Default TOP |
|---|---|---|
| Animation (`0`) | `Previewtop` | `preview_animation` ← `switch1` |
| Visualisation (`1`) | `Visualisationtop` | `preview_visualisation` |

Wire your LED / layout viz into `preview_visualisation`. Frames are JPEG bytes prefixed with a 1-byte stream id.

## TouchPlayer

Use `scripts/launch-touchplayer.ps1` to start the `.toe` in perform / player mode on boot.
