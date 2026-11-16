"""
HandoffBridge — TouchDesigner Python extension.

Wire-up (extensions cannot point at a .py path directly):
  1. Base COMP named `handoffBridge`
  2. Child Text DAT `extHandoffBridge` with Sync to File → this .py
  3. Extension Object = op('./extHandoffBridge'), Name = HandoffBridgeExt

Expected network (siblings or children of the bridge):
  - plugins/   Base COMP — child COMPs are plugins (custom page Plugintype)
  - outputs/   Base COMP — child COMPs are outputs
  - switch1    Switch TOP selecting active source
  - preview    TOP to encode for web preview (optional; defaults to switch1)

Custom parameters on the bridge COMP (create manually or via setup()):
  Serverhost (Str)   default 127.0.0.1
  Serverport (Int)   default 8787
  Oscport    (Int)   default 7000  — OSC In listen port
  Previewfps (Float) default 15
  Previeww   (Int)   default 640
"""

from __future__ import annotations

import json
import struct
import time

try:
    import websocket  # type: ignore  # optional; TD WebSocket DAT preferred
except Exception:
    websocket = None


PAGES = ("Look", "Config", "Status")
MULTI_STYLES = {
    "RGB": 3,
    "RGBA": 4,
    "XY": 2,
    "XYZ": 3,
    "UV": 2,
    "UVW": 3,
}


class HandoffBridgeExt:
    def __init__(self, ownerComp):
        self.ownerComp = ownerComp
        self._ws = None  # WebSocket DAT or python client
        self._last_status = 0.0
        self._last_preview = 0.0
        self._connected = False
        self._schema_sent = False

    # ------------------------------------------------------------------ setup
    def setup(self):
        """Create recommended custom parameters on the bridge (TD Page.append* API)."""
        page = self.ownerComp.appendCustomPage("Bridge")
        # (name, label, append_method, default)
        specs = (
            ("Serverhost", "Server Host", "appendStr", "127.0.0.1"),
            ("Serverport", "Server Port", "appendInt", 8787),
            ("Oscport", "OSC Port", "appendInt", 7000),
            ("Previewfps", "Preview FPS", "appendFloat", 15),
            ("Previeww", "Preview Width", "appendInt", 640),
            ("Pluginspath", "Plugins Path", "appendStr", "../plugins"),
            ("Outputspath", "Outputs Path", "appendStr", "../outputs"),
            ("Previewtop", "Preview TOP", "appendStr", "../switch1"),
            ("Switchtop", "Switch TOP", "appendStr", "../switch1"),
        )
        for name, label, method, default in specs:
            if hasattr(self.ownerComp.par, name):
                continue
            append = getattr(page, method)
            p = append(name, label=label)
            try:
                p[0].default = default
                p[0].val = default
            except Exception:
                pass

    # ------------------------------------------------------------------ helpers
    def _par(self, name, default=None):
        p = getattr(self.ownerComp.par, name, None)
        return p.eval() if p is not None else default

    def _resolve(self, path):
        if not path:
            return None
        try:
            return self.ownerComp.op(path)
        except Exception:
            return None

    def _plugins_root(self):
        return self._resolve(self._par("Pluginspath", "../plugins"))

    def _outputs_root(self):
        return self._resolve(self._par("Outputspath", "../outputs"))

    def _preview_top(self):
        return self._resolve(self._par("Previewtop", "../switch1"))

    def _switch_top(self):
        return self._resolve(self._par("Switchtop", "../switch1"))

    # ------------------------------------------------------------------ schema
    def _plugin_type(self, comp):
        for attr in ("Plugintype", "plugintype", "Type"):
            p = getattr(comp.par, attr, None)
            if p is not None:
                return str(p.eval()).lower()
        # infer from parent
        parent = comp.parent()
        if parent and parent.name.lower().startswith("output"):
            return "output"
        return "source"

    def _read_param(self, comp, par, page_name):
        style = par.style
        size = MULTI_STYLES.get(style, getattr(par, "size", 1) or 1)
        try:
            if size > 1:
                value = [par[i].eval() for i in range(size)]
            else:
                value = par.eval()
        except Exception:
            value = None

        entry = {
            "name": par.name,
            "label": par.label or par.name,
            "style": style,
            "page": page_name,
            "value": value,
        }
        try:
            entry["min"] = float(par.min)
            entry["max"] = float(par.max)
        except Exception:
            pass
        try:
            entry["clampMin"] = bool(par.clampMin)
            entry["clampMax"] = bool(par.clampMax)
        except Exception:
            pass
        try:
            if style in ("Menu", "StrMenu"):
                entry["menuNames"] = list(par.menuNames)
                entry["menuLabels"] = list(par.menuLabels)
        except Exception:
            pass
        if page_name == "Status":
            entry["readOnly"] = True
        entry["size"] = size
        return entry

    def _scan_comp(self, comp, forced_type=None):
        params = []
        for page in comp.customPages:
            if page.name not in PAGES:
                continue
            for par in page:
                params.append(self._read_param(comp, par, page.name))
        return {
            "id": comp.name,
            "name": comp.name,
            "type": forced_type or self._plugin_type(comp),
            "path": comp.path,
            "params": params,
        }

    def build_schema(self):
        plugins = []
        root = self._plugins_root()
        if root:
            for child in root.findChildren(type=type(root), maxDepth=1):
                if child is root:
                    continue
                plugins.append(self._scan_comp(child))
            # also accept any COMP children
            for child in root.children:
                if child in [p.get("_op") for p in []]:
                    continue
                if any(p["id"] == child.name for p in plugins):
                    continue
                if hasattr(child, "customPages"):
                    plugins.append(self._scan_comp(child))

        out_root = self._outputs_root()
        if out_root:
            for child in out_root.children:
                if hasattr(child, "customPages"):
                    plugins.append(self._scan_comp(child, forced_type="output"))

        active = None
        switch = self._switch_top()
        if switch is not None:
            try:
                idx = int(switch.par.index.eval())
                if 0 <= idx < len(switch.inputs) and switch.inputs[idx]:
                    active = switch.inputs[idx].name
            except Exception:
                pass

        return {
            "type": "schema",
            "plugins": plugins,
            "activeSource": active,
            "ts": time.time(),
        }

    def build_status(self):
        schema = self.build_schema()
        plugins = []
        for p in schema["plugins"]:
            values = {
                par["name"]: par["value"]
                for par in p["params"]
                if par["page"] == "Status"
            }
            if values:
                plugins.append({"pluginId": p["id"], "values": values})
        return {
            "type": "status",
            "plugins": plugins,
            "activeSource": schema.get("activeSource"),
            "ts": time.time(),
        }

    # ------------------------------------------------------------------ send
    def send_json(self, payload):
        data = json.dumps(payload)
        ws_dat = self.ownerComp.op("websocket1") or self.ownerComp.op("webSocket1")
        if ws_dat is not None:
            try:
                ws_dat.sendText(data)
                return True
            except Exception as e:
                print("[HandoffBridge] sendText failed:", e)
        return False

    def send_schema(self):
        ok = self.send_json(self.build_schema())
        if ok:
            self._schema_sent = True
        return ok

    def send_status(self):
        return self.send_json(self.build_status())

    def send_param_changed(self, plugin_id, name, value):
        return self.send_json(
            {
                "type": "paramChanged",
                "pluginId": plugin_id,
                "name": name,
                "value": value,
                "ts": time.time(),
            }
        )

    def send_heartbeat(self):
        return self.send_json({"type": "heartbeat", "ts": time.time()})

    def send_preview_frame(self):
        top = self._preview_top()
        ws_dat = self.ownerComp.op("websocket1") or self.ownerComp.op("webSocket1")
        if top is None or ws_dat is None:
            return False
        try:
            w = int(self._par("Previeww", 640))
            # Fit width while preserving aspect via a Null TOP named previewFit if present
            fit = self.ownerComp.op("previewFit")
            src = fit if fit is not None else top
            # saveByteArray available on TOP in recent TD builds
            data = src.saveByteArray(".jpg")
            if data is None:
                return False
            # WebSocket DAT binary send
            if hasattr(ws_dat, "sendBinary"):
                ws_dat.sendBinary(data)
            else:
                ws_dat.sendBytes(data)
            return True
        except Exception as e:
            # Fallback: skip quietly; operator can wire Movie File Out → reader
            if not hasattr(self, "_preview_err_logged"):
                print("[HandoffBridge] preview encode:", e)
                self._preview_err_logged = True
            return False

    # ------------------------------------------------------------------ OSC
    def onOscMessage(self, address, *args):
        """
        Wire OSC In DAT → DAT Execute → call this.
        Addresses:
          /ho/<plugin>/<par> <value...>
          /ho/active/source <name>
        """
        parts = address.strip("/").split("/")
        if len(parts) < 2 or parts[0] != "ho":
            return

        if parts[1] == "active" and len(parts) >= 3 and parts[2] == "source":
            name = str(args[0]) if args else ""
            self.set_active_source(name)
            return

        if len(parts) < 3:
            return
        plugin_id, par_name = parts[1], parts[2]
        root = self._plugins_root()
        out_root = self._outputs_root()
        comp = None
        if root:
            comp = root.op(plugin_id)
        if comp is None and out_root:
            comp = out_root.op(plugin_id)
        if comp is None:
            return
        par = getattr(comp.par, par_name, None)
        if par is None:
            # case-insensitive fallback
            for p in comp.customPars:
                if p.name.lower() == par_name.lower():
                    par = p
                    break
        if par is None:
            return

        style = par.style
        size = MULTI_STYLES.get(style, getattr(par, "size", 1) or 1)
        try:
            if size > 1:
                for i, v in enumerate(args[:size]):
                    par[i].val = float(v)
                value = [par[i].eval() for i in range(size)]
            elif style == "Toggle":
                par.val = 1 if float(args[0]) else 0
                value = par.eval()
            elif style in ("Menu", "StrMenu"):
                par.val = args[0]
                value = par.eval()
            elif style == "Pulse":
                par.pulse()
                value = 1
            else:
                par.val = args[0]
                value = par.eval()
            self.send_param_changed(plugin_id, par.name, value)
        except Exception as e:
            print("[HandoffBridge] OSC apply failed:", e)

    def set_active_source(self, name):
        switch = self._switch_top()
        if switch is None:
            return
        for i, inp in enumerate(switch.inputs):
            if inp and inp.name == name:
                switch.par.index = i
                self.send_json(
                    {"type": "activeSource", "source": name, "ts": time.time()}
                )
                return

    # ------------------------------------------------------------------ callbacks
    def onWSOpen(self):
        self._connected = True
        self.send_schema()
        self.send_heartbeat()

    def onWSClose(self):
        self._connected = False
        self._schema_sent = False

    def onWSReceiveText(self, message):
        try:
            msg = json.loads(message)
        except Exception:
            return
        if msg.get("type") == "hello":
            self.send_schema()
        elif msg.get("type") == "ping":
            self.send_heartbeat()

    def onParamChange(self, par):
        """Parameter Execute DAT → call with the changed Par."""
        page = None
        try:
            page = par.page.name
        except Exception:
            return
        if page not in PAGES:
            return
        comp = par.owner
        plugin_id = comp.name
        style = par.style
        size = MULTI_STYLES.get(style, getattr(par, "size", 1) or 1)
        try:
            if size > 1:
                # only fire once for multi-value (use first channel)
                if getattr(par, "vecIndex", 0) not in (0, None):
                    return
                value = [par.owner.par[par.name][i].eval() for i in range(size)]
            else:
                value = par.eval()
        except Exception:
            value = None
        self.send_param_changed(plugin_id, par.name, value)

    def poll_osc(self):
        """
        Read oscin1 without a DAT Execute (some TD builds don't expose datexecDAT to scripts).
        Processes the newest table row when it changes.
        """
        osc = self.ownerComp.op("oscin1")
        if osc is None or osc.numRows < 2:
            return
        row = osc.numRows - 1
        try:
            sig = tuple(osc[row, c].val for c in range(osc.numCols))
        except Exception:
            return
        if sig == getattr(self, "_last_osc_sig", None):
            return
        self._last_osc_sig = sig
        address = sig[0]
        args = []
        for cell in sig[1:]:
            if cell == "" or cell is None:
                continue
            try:
                args.append(float(cell))
            except (TypeError, ValueError):
                args.append(cell)
        self.onOscMessage(address, *args)

    def cook(self, frame_time=None):
        """Call from Execute DAT Frame Start each frame."""
        now = time.time()
        self.poll_osc()
        if self._connected and now - self._last_status >= 1.0:
            self.send_status()
            self.send_heartbeat()
            self._last_status = now

        fps = float(self._par("Previewfps", 15) or 15)
        if fps > 0 and self._connected and now - self._last_preview >= 1.0 / fps:
            self.send_preview_frame()
            self._last_preview = now


# Module-level convenience for Text DAT callbacks without extension wiring
_ext = None


def get_ext(op_path="handoffBridge"):
    global _ext
    if _ext is None:
        try:
            _ext = op(op_path).ext.HandoffBridgeExt  # noqa: F821 — COMP path, not .py
        except Exception:
            pass
    return _ext
