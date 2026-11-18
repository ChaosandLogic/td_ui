"""
HandoffBridge — TouchDesigner Python extension.

Wire-up (extensions cannot point at a .py path directly):
  1. Base COMP named `handoffBridge`
  2. Child Text DAT `extHandoffBridge` with Sync to File → this .py
  3. Extension Object = op('./extHandoffBridge'), Name = HandoffBridgeExt

Expected network (siblings or children of the bridge):
  - plugins/   Base COMP — child COMPs are plugins (custom page Plugintype)
  - outputs/   Base COMP — child COMPs are outputs
  - switch1 / switchB   A/B Switch TOPs (no blend) selecting current / next source
  - cross1              Cross TOP — dissolves A→B (driven by trigger_xfade)
  - trigger_xfade       Trigger CHOP — xfade channel drives cross1.cross
  - const_sourceIndex   Constant CHOP — target source index
  - preview_animation / preview_visualisation  Null TOPs for dual web previews

Custom parameters on the bridge COMP (create manually or via setup()):
  Serverhost (Str)   default 127.0.0.1
  Serverport (Int)   default 8787
  Oscport    (Int)   default 7000  — OSC In listen port
  Previewfps (Float) default 15
  Previeww   (Int)   default 640
  Previewtop (TOP)   Animation preview (default ../preview_animation)
  Visualisationtop (TOP)  Visualisation preview (default ../preview_visualisation)
  Sourceindexchop (CHOP/Str)  default ../const_sourceIndex
  Switchbtop (Str)   default ../switchB
  Crosstop (Str)     default ../cross1
  Xfadetimer (Str)   default ../trigger_xfade  (Trigger CHOP)
  Crossfadeseconds (Float) default 1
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
        # Which preview to encode: 0=animation, 1=visualisation, -1=none
        self._preview_stream = 0
        self._xfading = False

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
            ("Previewtop", "Animation TOP", "appendStr", "../preview_animation"),
            ("Visualisationtop", "Visualisation TOP", "appendStr", "../preview_visualisation"),
            ("Switchtop", "Switch A TOP", "appendStr", "../switch1"),
            ("Switchbtop", "Switch B TOP", "appendStr", "../switchB"),
            ("Crosstop", "Cross TOP", "appendStr", "../cross1"),
            ("Xfadetimer", "Xfade Trigger", "appendStr", "../trigger_xfade"),
            ("Crossfadeseconds", "Crossfade Seconds", "appendFloat", 1),
            ("Sourceindexchop", "Source Index CHOP", "appendStr", "../const_sourceIndex"),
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
        # OP-type custom pars already eval() to an operator
        if hasattr(path, "OPType") or hasattr(path, "path"):
            try:
                return path if path.valid else None
            except Exception:
                return path
        try:
            return self.ownerComp.op(path)
        except Exception:
            return None

    def _plugins_root(self):
        return self._resolve(self._par("Pluginspath", "../plugins"))

    def _outputs_root(self):
        return self._resolve(self._par("Outputspath", "../outputs"))

    def _preview_top(self):
        """Animation preview TOP (legacy Previewtop par)."""
        return self._resolve_top_par("Previewtop", "../preview_animation")

    def _visualisation_top(self):
        return self._resolve_top_par("Visualisationtop", "../preview_visualisation")

    def _resolve_top_par(self, name, default_path):
        p = getattr(self.ownerComp.par, name, None)
        if p is not None:
            try:
                val = p.eval()
            except Exception:
                val = None
            if val is not None and val != "":
                resolved = self._resolve(val)
                if resolved is not None:
                    return resolved
            try:
                raw = p.val
                if raw:
                    resolved = self._resolve(raw)
                    if resolved is not None:
                        return resolved
            except Exception:
                pass
        return self._resolve(default_path)

    def _switch_top(self):
        """Bus A — currently showing source (integer index, no blend)."""
        return self._resolve(self._par("Switchtop", "../switch1"))

    def _switch_b_top(self):
        """Bus B — next source during an A→B crossfade."""
        return self._resolve(self._par("Switchbtop", "../switchB"))

    def _cross_top(self):
        return self._resolve(self._par("Crosstop", "../cross1"))

    def _xfade_trigger(self):
        """Trigger CHOP whose channel (usually 'xfade') drives cross1.cross."""
        return self._resolve(self._par("Xfadetimer", "../trigger_xfade"))

    def _xfade_level(self, trig=None):
        """Current 0..1 crossfade amount from the Trigger CHOP."""
        trig = trig or self._xfade_trigger()
        if trig is None or trig.numChans < 1:
            return 0.0
        try:
            if "xfade" in trig.chans():
                return float(trig["xfade"])
            return float(trig[0])
        except Exception:
            return 0.0

    def _source_index_chop(self):
        """Constant CHOP whose value is the target Switch index."""
        # CHOP custom par may eval to OP or empty; Str path also supported.
        p = getattr(self.ownerComp.par, "Sourceindexchop", None)
        if p is not None:
            try:
                val = p.eval()
            except Exception:
                val = None
            if val is not None and val != "":
                resolved = self._resolve(val)
                if resolved is not None:
                    return resolved
            # OP pars also expose .val as path string when unset/empty
            try:
                raw = p.val
                if raw:
                    resolved = self._resolve(raw)
                    if resolved is not None:
                        return resolved
            except Exception:
                pass
        return self._resolve("../const_sourceIndex")

    def _set_source_index_value(self, index):
        """Write target index into const_sourceIndex (const0value / matching channel)."""
        chop = self._source_index_chop()
        if chop is None:
            return False
        try:
            index = float(index)
        except (TypeError, ValueError):
            return False
        # Prefer named channel "index", else first constant slot.
        if hasattr(chop.par, "const0name") and str(chop.par.const0name.eval()).lower() == "index":
            chop.par.const0value = index
            return True
        for i in range(0, 32):
            name_par = getattr(chop.par, f"const{i}name", None)
            val_par = getattr(chop.par, f"const{i}value", None)
            if name_par is None or val_par is None:
                break
            if str(name_par.eval()).lower() in ("index", "source", "sourceindex", ""):
                val_par.val = index
                return True
        if hasattr(chop.par, "const0value"):
            chop.par.const0value = index
            return True
        return False

    def _read_source_index_value(self):
        """Target source index from Constant CHOP (falls back to switch.index)."""
        chop = self._source_index_chop()
        if chop is not None:
            try:
                if chop.numChans > 0:
                    return float(chop[0].eval())
            except Exception:
                pass
            try:
                return float(chop.par.const0value.eval())
            except Exception:
                pass
        switch = self._switch_top()
        if switch is None:
            return None
        try:
            return float(switch.par.index.eval())
        except Exception:
            return None

    def _plugin_id_for_op(self, node):
        """Map a TOP (e.g. switch input) to its owning plugins/ child COMP name."""
        plugins = self._plugins_root()
        if node is None or plugins is None:
            return None

        # Inside a plugin COMP (…/plugins/fibonacciSpiral/out1)
        cur = node
        while cur is not None:
            try:
                parent = cur.parent()
            except Exception:
                break
            if parent is plugins:
                if getattr(cur, "isCOMP", False):
                    return cur.name
                # Pass-through TOP sitting in plugins/ — walk inputs to find COMP
                return self._plugin_id_via_inputs(cur, plugins)
            if parent is not None and parent.parent() is plugins and getattr(parent, "isCOMP", False):
                return parent.name
            cur = parent
        return None

    def _plugin_id_via_inputs(self, top, plugins):
        seen = set()
        stack = [top]
        while stack:
            n = stack.pop()
            if n is None or id(n) in seen:
                continue
            seen.add(id(n))
            try:
                parent = n.parent()
            except Exception:
                parent = None
            if parent is plugins and getattr(n, "isCOMP", False):
                return n.name
            if parent is not None and parent.parent() is plugins and getattr(parent, "isCOMP", False):
                return parent.name
            try:
                for inp in n.inputs:
                    if inp is not None:
                        stack.append(inp)
            except Exception:
                pass
        return None

    def _active_source_index(self):
        """Target (pre-lag) Switch index from the Constant CHOP."""
        val = self._read_source_index_value()
        if val is None:
            return None
        try:
            return int(round(val))
        except Exception:
            return None

    def _active_source_id(self):
        switch = self._switch_top()
        if switch is None:
            return None
        try:
            idx = self._active_source_index()
            if idx is None:
                return None
            if 0 <= idx < len(switch.inputs) and switch.inputs[idx]:
                inp = switch.inputs[idx]
                return self._plugin_id_for_op(inp) or inp.name
        except Exception:
            return None
        return None

    def _switch_index_map(self):
        """plugin COMP id → Switch TOP input index for wired sources."""
        mapping = {}
        switch = self._switch_top()
        if switch is None:
            return mapping
        for i, inp in enumerate(switch.inputs):
            if not inp:
                continue
            pid = self._plugin_id_for_op(inp)
            if pid:
                mapping[pid] = i
        return mapping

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

    def _par_tuplet(self, par):
        """Return (tupletName, channel Pars) for multi-value params; else (name, [par])."""
        try:
            tuplet = getattr(par, "tuplet", None)
            if tuplet and len(tuplet) > 1:
                name = getattr(par, "tupletName", None) or par.name
                return name, list(tuplet)
        except Exception:
            pass
        return par.name, [par]

    def _par_style_and_size(self, par, channels):
        style = par.style
        size = len(channels)
        # TD may label a 3-channel color as RGBA — report what we actually have.
        if style in ("RGB", "RGBA"):
            style = "RGBA" if size >= 4 else "RGB"
        elif style in MULTI_STYLES:
            size = max(size, MULTI_STYLES[style])
        return style, size

    def _read_param(self, comp, par, page_name):
        name, channels = self._par_tuplet(par)
        style, size = self._par_style_and_size(par, channels)
        try:
            if size > 1:
                value = [ch.eval() for ch in channels[:size]]
                while len(value) < size:
                    value.append(1.0 if style == "RGBA" and len(value) == 3 else 0.0)
            else:
                value = channels[0].eval()
        except Exception:
            value = None

        entry = {
            "name": name,
            "label": par.label or name,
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

    def _read_table_dat(self, dat, label=None):
        """Serialize a tableDAT to {id, label, columns, rows} for the web UI."""
        if dat is None or getattr(dat, "OPType", None) != "tableDAT":
            return None
        try:
            if dat.numRows < 1 or dat.numCols < 1:
                return {
                    "id": dat.name,
                    "label": label or dat.name,
                    "columns": [],
                    "rows": [],
                }
            columns = [dat[0, x].val for x in range(dat.numCols)]
            rows = [
                [dat[y, x].val for x in range(dat.numCols)]
                for y in range(1, dat.numRows)
            ]
            return {
                "id": dat.name,
                "label": label or dat.name,
                "columns": columns,
                "rows": rows,
            }
        except Exception as e:
            print("[HandoffBridge] read table failed:", dat.path, e)
            return None

    def _plugin_tables(self, comp):
        """Extra read-only tables attached to a plugin/output COMP."""
        tables = []
        # DDP LED routing table docked under pixelControl
        routing = comp.op("Ddpout_routing")
        entry = self._read_table_dat(routing, label="DDP Routing")
        if entry is not None:
            tables.append(entry)
        return tables

    def _scan_comp(self, comp, forced_type=None):
        params = []
        for page in comp.customPages:
            if page.name not in PAGES:
                continue
            for par in page:
                # Multi-value pars appear once per channel (Colorr/g/b); keep primary only.
                vec = getattr(par, "vecIndex", None)
                if vec not in (0, None):
                    continue
                params.append(self._read_param(comp, par, page.name))
        payload = {
            "id": comp.name,
            "name": comp.name,
            "type": forced_type or self._plugin_type(comp),
            "path": comp.path,
            "params": params,
        }
        tables = self._plugin_tables(comp)
        if tables:
            payload["tables"] = tables
        return payload

    def _find_par(self, comp, par_name):
        """Resolve a schema param name to a Par (handles tuplet names like Color → Colorr)."""
        par = getattr(comp.par, par_name, None)
        if par is not None:
            return par
        # case-insensitive + tupletName match
        lowered = par_name.lower()
        for p in comp.customPars:
            if p.name.lower() == lowered:
                return p
            tname = getattr(p, "tupletName", None)
            if tname and str(tname).lower() == lowered and getattr(p, "vecIndex", 0) in (0, None):
                return p
        return None

    def _plugin_comps(self):
        """(comp, forced_type) for every plugin and output COMP, in schema order."""
        comps = []
        seen = set()
        root = self._plugins_root()
        if root:
            for child in root.findChildren(type=type(root), maxDepth=1):
                if child is root:
                    continue
                comps.append((child, None))
                seen.add(child.name)
            # also accept any COMP children
            for child in root.children:
                if child.name in seen or not hasattr(child, "customPages"):
                    continue
                comps.append((child, None))
                seen.add(child.name)

        out_root = self._outputs_root()
        if out_root:
            for child in out_root.children:
                if hasattr(child, "customPages"):
                    comps.append((child, "output"))
        return comps

    def build_schema(self):
        plugins = [self._scan_comp(c, forced_type=t) for c, t in self._plugin_comps()]

        idx_map = self._switch_index_map()
        for p in plugins:
            if p["id"] in idx_map:
                p["switchIndex"] = idx_map[p["id"]]
            elif p.get("type") == "source":
                p["switchIndex"] = None

        return {
            "type": "schema",
            "plugins": plugins,
            "activeSource": self._active_source_id(),
            "activeSourceIndex": self._active_source_index(),
            "ts": time.time(),
        }

    def build_status(self):
        """Status-page values + attached tables — runs every second."""
        plugins = []
        for comp, _ in self._plugin_comps():
            values = {}
            for page in comp.customPages:
                if page.name != "Status":
                    continue
                for par in page:
                    if getattr(par, "vecIndex", None) not in (0, None):
                        continue
                    entry = self._read_param(comp, par, "Status")
                    values[entry["name"]] = entry["value"]
            tables = self._plugin_tables(comp)
            if values or tables:
                entry = {"pluginId": comp.name, "values": values}
                if tables:
                    entry["tables"] = tables
                plugins.append(entry)
        return {
            "type": "status",
            "plugins": plugins,
            "activeSource": self._active_source_id(),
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

    def _send_preview_jpeg(self, top, stream_id, ws_dat):
        """Encode TOP as JPEG and send with 1-byte stream tag (0=anim, 1=viz)."""
        if top is None or ws_dat is None:
            return False
        try:
            data = top.saveByteArray(".jpg")
            if data is None:
                return False
            # bytes: [streamId][jpeg…]
            if isinstance(data, (bytes, bytearray)):
                payload = bytes([stream_id]) + bytes(data)
            else:
                payload = struct.pack("B", stream_id) + data
            if hasattr(ws_dat, "sendBinary"):
                ws_dat.sendBinary(payload)
            else:
                ws_dat.sendBytes(payload)
            return True
        except Exception as e:
            key = f"_preview_err_{stream_id}"
            if not hasattr(self, key):
                print("[HandoffBridge] preview encode stream", stream_id, ":", e)
                setattr(self, key, True)
            return False

    def set_preview_stream(self, stream_id):
        """Select which preview JPEG to encode (-1 disables)."""
        try:
            self._preview_stream = int(stream_id)
        except (TypeError, ValueError):
            self._preview_stream = 0

    def send_preview_frame(self):
        """Send only the active preview stream (animation or visualisation)."""
        ws_dat = self.ownerComp.op("websocket1") or self.ownerComp.op("webSocket1")
        if ws_dat is None:
            return False
        sid = getattr(self, "_preview_stream", 0)
        if sid < 0:
            return False
        if sid == 1:
            viz = self.ownerComp.op("previewFitViz")
            if viz is None:
                viz = self._visualisation_top()
            return self._send_preview_jpeg(viz, 1, ws_dat)
        anim = self.ownerComp.op("previewFitAnim") or self.ownerComp.op("previewFit")
        if anim is None:
            anim = self._preview_top()
        return self._send_preview_jpeg(anim, 0, ws_dat)

    # ------------------------------------------------------------------ OSC
    def onOscMessage(self, address, *args):
        """
        Wire OSC In DAT → DAT Execute → call this.
        Addresses:
          /ho/<plugin>/<par> <value...>
          /ho/active/index <int>     — preferred (Switch TOP index)
          /ho/active/source <name>   — legacy plugin-id / TOP name
          /ho/preview/stream <int>   — 0=animation, 1=visualisation, -1=off

        Once a callback has delivered a message, poll_osc stops reading the
        table so the same packet isn't applied again on a later frame.
        """
        self._osc_via_callback = True
        self._handle_osc(address, *args)

    def _handle_osc(self, address, *args):
        """Dedupes identical messages in the same frame (oscin + DAT Execute)."""
        try:
            frame = absTime.frame  # noqa: F821 — TD builtin
        except Exception:
            frame = time.time()
        msg_key = (str(address), tuple(args))
        if (
            msg_key == getattr(self, "_last_osc_msg", None)
            and frame == getattr(self, "_last_osc_frame", None)
        ):
            return
        self._last_osc_msg = msg_key
        self._last_osc_frame = frame

        parts = address.strip("/").split("/")
        if len(parts) < 2 or parts[0] != "ho":
            return

        if parts[1] == "preview" and len(parts) >= 3 and parts[2] == "stream":
            try:
                sid = int(float(args[0])) if args else 0
            except (TypeError, ValueError):
                return
            self.set_preview_stream(sid)
            return

        if parts[1] == "active" and len(parts) >= 3:
            if parts[2] == "index":
                try:
                    idx = int(float(args[0])) if args else 0
                except (TypeError, ValueError):
                    return
                self.set_active_source_index(idx)
                return
            if parts[2] == "source":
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
        par = self._find_par(comp, par_name)
        if par is None:
            return

        name, channels = self._par_tuplet(par)
        style, size = self._par_style_and_size(par, channels)
        try:
            if size > 1:
                for i, v in enumerate(args[:size]):
                    if i < len(channels):
                        channels[i].val = float(v)
                value = [ch.eval() for ch in channels[:size]]
            elif style == "Toggle":
                channels[0].val = 1 if float(args[0]) else 0
                value = channels[0].eval()
            elif style in ("Menu", "StrMenu"):
                channels[0].val = args[0]
                value = channels[0].eval()
            elif style == "Pulse":
                # Server sends 1 then 0 — only the rising edge should fire.
                if not args or not float(args[0]):
                    return
                channels[0].pulse()
                value = 1
            else:
                channels[0].val = args[0]
                value = channels[0].eval()
            self.send_param_changed(plugin_id, name, value)
        except Exception as e:
            print("[HandoffBridge] OSC apply failed:", e)

    def _switch_index_value(self, switch):
        if switch is None:
            return None
        try:
            return int(round(float(switch.par.index.eval())))
        except Exception:
            return None

    def _configure_xfade_trigger(self, trig):
        """Attack length = Crossfadeseconds; hold at 1 until we resetpulse."""
        secs = float(self._par("Crossfadeseconds", 1) or 1)
        if secs < 0.05:
            secs = 0.05
        try:
            if hasattr(trig.par, "attack"):
                trig.par.attack = secs
            if hasattr(trig.par, "attackunit"):
                trig.par.attackunit = "seconds"
            if hasattr(trig.par, "ashape"):
                trig.par.ashape = "linear"
            if hasattr(trig.par, "peak"):
                trig.par.peak = 1
            if hasattr(trig.par, "peaklen"):
                trig.par.peaklen = 0
            if hasattr(trig.par, "decay"):
                trig.par.decay = 0
            if hasattr(trig.par, "sustain"):
                trig.par.sustain = 1
            if hasattr(trig.par, "minsustain"):
                trig.par.minsustain = 9999
            if hasattr(trig.par, "minsustainunit"):
                trig.par.minsustainunit = "seconds"
            if hasattr(trig.par, "release"):
                trig.par.release = 0
            if hasattr(trig.par, "multitrigger"):
                trig.par.multitrigger = "restart"
            if hasattr(trig.par, "channame") and trig.par.channame.enable:
                trig.par.channame = "xfade"
            if hasattr(trig.par, "timeslice"):
                trig.par.timeslice = True
        except Exception as e:
            print("[HandoffBridge] configure trigger_xfade failed:", e)

    def _start_xfade(self):
        """Pulse trigger_xfade so Cross goes 0→1 over Crossfadeseconds."""
        trig = self._xfade_trigger()
        if trig is None:
            print("[HandoffBridge] trigger_xfade missing; set Bridge.Xfadetimer")
            self._xfading = False
            return False
        try:
            self._configure_xfade_trigger(trig)
            # Do NOT resetpulse here — same-frame reset+trigger often no-ops.
            # multitrigger=restart restarts a mid-fade; idle-at-0 just fires.
            if hasattr(trig.par, "trigger"):
                trig.par.trigger.pulse()
            self._xfading = True
            return True
        except Exception as e:
            print("[HandoffBridge] start xfade failed:", e)
            self._xfading = False
            return False

    def _complete_xfade(self):
        """Snap A to B and reset trigger to 0 (A==B so image stays put)."""
        switch_a = self._switch_top()
        switch_b = self._switch_b_top()
        trig = self._xfade_trigger()
        try:
            if switch_a is not None and switch_b is not None:
                switch_a.par.index = self._switch_index_value(switch_b)
            if trig is not None and hasattr(trig.par, "resetpulse"):
                trig.par.resetpulse.pulse()
        except Exception as e:
            print("[HandoffBridge] complete xfade failed:", e)
        self._xfading = False

    def _poll_xfade(self):
        """Finish A/B dissolve when trigger_xfade reaches ~1."""
        trig = self._xfade_trigger()
        if trig is None:
            self._xfading = False
            return
        # Recover if extension reloaded mid-fade: A!=B still needs a snap.
        switch_a = self._switch_top()
        switch_b = self._switch_b_top()
        a = self._switch_index_value(switch_a)
        b = self._switch_index_value(switch_b)
        pending = self._xfading or (
            a is not None and b is not None and a != b
        )
        if not pending:
            return
        if self._xfade_level(trig) >= 0.999:
            self._complete_xfade()

    def set_active_source_index(self, index):
        """
        Crossfade to a new source index via switch1 (A) → switchB (B) → cross1.
        Only A and B are mixed — no intermediate switch inputs appear.
        """
        switch_a = self._switch_top()
        switch_b = self._switch_b_top()
        try:
            index = int(index)
        except (TypeError, ValueError):
            return
        ref = switch_a or switch_b
        if ref is not None:
            if index < 0 or index >= len(ref.inputs) or not ref.inputs[index]:
                return
        if not self._set_source_index_value(index):
            print("[HandoffBridge] Source Index CHOP missing; set Bridge.Sourceindexchop")
            return

        current_a = self._switch_index_value(switch_a)
        current_b = self._switch_index_value(switch_b)

        def _notify():
            plugin_id = None
            if ref is not None and 0 <= index < len(ref.inputs) and ref.inputs[index]:
                plugin_id = (
                    self._plugin_id_for_op(ref.inputs[index]) or ref.inputs[index].name
                )
            self.send_json(
                {"type": "activeSource", "source": plugin_id, "ts": time.time()}
            )

        # Idle and already showing this source.
        if current_a == index and not self._xfading:
            if switch_b is not None and current_b != index:
                try:
                    switch_b.par.index = index
                except Exception:
                    pass
            _notify()
            return

        # Already crossfading toward this index — ignore duplicate OSC/UI events.
        # (Without this, a second call snaps A←B and aborts the dissolve.)
        if self._xfading and current_b == index:
            _notify()
            return

        # Mid-fade cut to a *different* target: finish previous dissolve (A←B),
        # then start a new dissolve to the new B.
        if self._xfading and switch_a is not None and switch_b is not None:
            try:
                switch_a.par.index = current_b
            except Exception:
                pass

        if switch_b is not None:
            try:
                switch_b.par.index = index
            except Exception as e:
                print("[HandoffBridge] set switchB failed:", e)
                return

        # Same A and B already — snap without a fade
        if self._switch_index_value(switch_a) == index:
            if switch_a is not None:
                switch_a.par.index = index
            trig = self._xfade_trigger()
            if trig is not None and hasattr(trig.par, "resetpulse"):
                trig.par.resetpulse.pulse()
            self._xfading = False
        else:
            self._start_xfade()

        _notify()

    def set_active_source(self, name):
        """Legacy: select by plugin COMP id (or exact TOP name). Prefer index."""
        switch = self._switch_top() or self._switch_b_top()
        if switch is None:
            return
        for i, inp in enumerate(switch.inputs):
            if not inp:
                continue
            plugin_id = self._plugin_id_for_op(inp)
            if plugin_id == name or inp.name == name:
                self.set_active_source_index(i)
                return

    # ------------------------------------------------------------------ callbacks
    def onWSOpen(self):
        self._connected = True
        self.send_schema()
        self.send_heartbeat()

    def onWSClose(self):
        self._connected = False
        self._schema_sent = False

    def apply_ramp_keys(self, keys, operand=None, speed=None):
        """
        Write colour ramp keys into ../colourRamp_keys (pos r g b a),
        keep colourRamp.par.dat pointed at that table, and optionally
        set compColour mode: off (bypass), add, or multiply.
        speed (cycles/sec) drives ../const_rampSpeed; colourRamp.par.phase
        reads it as (absTime.seconds * speed * 2) % 2.
        """
        parent = self.ownerComp.parent()
        keys_dat = None
        ramp = None
        comp = None
        speed_chop = None
        if parent is not None:
            keys_dat = parent.op("colourRamp_keys")
            ramp = parent.op("colourRamp")
            comp = parent.op("compColour")
            speed_chop = parent.op("const_rampSpeed")
        if speed is not None:
            if speed_chop is None:
                print("[HandoffBridge] const_rampSpeed missing")
            else:
                try:
                    speed_chop.par.const0value = float(speed)
                except Exception as e:
                    print("[HandoffBridge] set ramp speed failed:", e)
        if keys_dat is None:
            keys_dat = self.ownerComp.op("../colourRamp_keys")
        if ramp is None:
            ramp = self.ownerComp.op("../colourRamp")
        if comp is None:
            comp = self.ownerComp.op("../compColour")
        if keys_dat is None:
            print("[HandoffBridge] colourRamp_keys missing")
            return False
        try:
            rows = [["pos", "r", "g", "b", "a"]]
            for k in keys or []:
                rows.append(
                    [
                        str(float(k.get("pos", 0))),
                        str(float(k.get("r", 0))),
                        str(float(k.get("g", 0))),
                        str(float(k.get("b", 0))),
                        str(float(k.get("a", 1))),
                    ]
                )
            if len(rows) < 3:
                rows = [
                    ["pos", "r", "g", "b", "a"],
                    ["0", "0", "0", "0", "1"],
                    ["1", "1", "1", "1", "1"],
                ]
            keys_dat.clear()
            keys_dat.appendRows(rows)
            if ramp is not None and hasattr(ramp.par, "dat"):
                ramp.par.dat = keys_dat.path
            if comp is not None and operand in ("off", "add", "multiply"):
                # Bypass passes input 0 (effect) through — colour has no effect.
                if operand == "off":
                    comp.bypass = True
                else:
                    comp.bypass = False
                    if hasattr(comp.par, "operand"):
                        comp.par.operand = operand
            return True
        except Exception as e:
            print("[HandoffBridge] apply_ramp_keys failed:", e)
            return False

    def onWSReceiveText(self, message):
        try:
            msg = json.loads(message)
        except Exception:
            return
        if msg.get("type") == "hello":
            self.send_schema()
        elif msg.get("type") == "ping":
            self.send_heartbeat()
        elif msg.get("type") == "setRampKeys":
            self.apply_ramp_keys(
                msg.get("keys") or [], msg.get("operand"), msg.get("speed")
            )
        elif msg.get("type") == "setPreviewStream":
            stream = msg.get("stream")
            if stream in (1, "1", "visualisation"):
                self.set_preview_stream(1)
            elif stream in (0, "0", "animation"):
                self.set_preview_stream(0)
            else:
                self.set_preview_stream(-1)

    def onParamChange(self, par):
        """Parameter Execute DAT → call with the changed Par."""
        page = None
        try:
            page = par.page.name
        except Exception:
            return
        if page not in PAGES:
            return
        # Collapse RGB/XYZ etc. to one event on the primary channel.
        if getattr(par, "vecIndex", 0) not in (0, None):
            return
        comp = par.owner
        plugin_id = comp.name
        name, channels = self._par_tuplet(par)
        style, size = self._par_style_and_size(par, channels)
        try:
            if size > 1:
                value = [ch.eval() for ch in channels[:size]]
            else:
                value = channels[0].eval()
        except Exception:
            value = None
        self.send_param_changed(plugin_id, name, value)

    def poll_osc(self):
        """
        Read oscin1 without a DAT Execute (some TD builds don't expose datexecDAT to scripts).
        Processes the newest table row when it changes.

        oscinDAT often stores a single column: "/ho/active/index 1"
        Prefer oscin1_callbacks.onReceiveOSC when available (parsed address+args).
        """
        if getattr(self, "_osc_via_callback", False):
            return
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

        # Single-column message form: "/address arg0 arg1"
        if len(sig) == 1:
            parts = str(sig[0]).strip().split()
            if not parts:
                return
            address = parts[0]
            args = []
            for tok in parts[1:]:
                try:
                    args.append(float(tok))
                except (TypeError, ValueError):
                    args.append(tok)
            self._handle_osc(address, *args)
            return

        address = sig[0]
        args = []
        for cell in sig[1:]:
            if cell == "" or cell is None:
                continue
            try:
                args.append(float(cell))
            except (TypeError, ValueError):
                args.append(cell)
        self._handle_osc(address, *args)

    def cook(self, frame_time=None):
        """Call from Execute DAT Frame Start each frame."""
        now = time.time()
        self.poll_osc()
        self._poll_xfade()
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
