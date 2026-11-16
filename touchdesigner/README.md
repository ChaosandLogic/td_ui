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

## Plugin convention

On each plugin COMP, create custom parameter pages named exactly:

| Page     | Audience                         |
|----------|----------------------------------|
| `Look`   | Creative controls (operators)    |
| `Config` | Admin / install settings         |
| `Status` | Read-only health metrics         |

Add a custom menu/str `Plugintype` with values: `source`, `effect`, `system`, `output`.

## Preview

Wire the Switch TOP into a Null TOP named `previewFit` (optional scale to 640px wide). The bridge encodes JPEG via `TOP.saveByteArray('.jpg')` and sends binary frames over the same WebSocket.

## TouchPlayer

Use `scripts/launch-touchplayer.ps1` to start the `.toe` in perform / player mode on boot.
