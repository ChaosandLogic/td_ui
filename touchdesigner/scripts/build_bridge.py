"""
Handoff — build the TouchDesigner bridge network.

From the Textport:

    path = r'C:/Users/Glen-M/Handoff/touchdesigner/scripts/build_bridge.py'
    __file__ = path
    exec(open(path, encoding='utf-8').read(), globals())
    build()
    # or: build(parent_op=op('/project1'))

Or sync this file to a Text DAT named `buildBridge`, then:

    mod('buildBridge').build()
"""

from __future__ import annotations

import os
import builtins

try:
    import td as _td
except Exception:
    _td = None


def _script_dir():
    if "__file__" in globals() and __file__:
        return os.path.dirname(os.path.abspath(__file__))
    return None


def _default_td_dir():
    sd = _script_dir()
    if sd:
        return os.path.dirname(sd)
    candidate = r"C:\Users\Glen-M\Handoff\touchdesigner"
    if os.path.isdir(candidate):
        return candidate
    return None


def _read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def _op_type(*names):
    """Resolve a TD OP class from td module / builtins / globals."""
    pools = []
    if _td is not None:
        pools.append(_td)
    pools.append(builtins)
    pools.append(globals())
    for name in names:
        for pool in pools:
            try:
                obj = getattr(pool, name, None)
            except Exception:
                obj = None
            if obj is not None:
                return obj
        # bare name in TD Textport sometimes only via eval in local scope
        try:
            obj = eval(name, globals(), {})  # noqa: S307
            if obj is not None:
                return obj
        except Exception:
            pass
    raise NameError(
        "OP type not found: tried "
        + ", ".join(names)
        + ". Create that node manually or update the type name for your TD build."
    )


def _discover_types(*needles):
    """List td module attribute names matching all needles (case-insensitive)."""
    if _td is None:
        return []
    found = []
    for n in dir(_td):
        low = n.lower()
        if all(s.lower() in low for s in needles):
            found.append(n)
    return found


def _ensure(parent, name, *type_names, required=True):
    existing = parent.op(name)
    if existing is not None:
        return existing
    last_err = None
    # Also try any discovered td names that look related
    discovered = []
    for t in type_names:
        # e.g. datexecDAT → search "datexec" or "exec"
        stem = t.replace("DAT", "").replace("CHOP", "").replace("TOP", "")
        if len(stem) >= 4:
            discovered.extend(_discover_types(stem[:4]))
    candidates = list(type_names) + [d for d in discovered if d not in type_names]

    for type_name in candidates:
        try:
            cls = _op_type(type_name)
            return parent.create(cls, name)
        except Exception as e:
            last_err = e
            try:
                return parent.create(type_name, name)
            except Exception as e2:
                last_err = e2
    msg = f"Could not create {name} (tried {candidates}): {last_err}"
    hint = _discover_types("exec")
    if hint:
        msg += f" | td names containing 'exec': {hint}"
    if required:
        raise RuntimeError(msg)
    print(f"[handoff] SKIP {name}: {msg}")
    return None


def _set_par(n, name, value):
    p = getattr(n.par, name, None)
    if p is None:
        return False
    try:
        p.val = value
        return True
    except Exception as e:
        print(f"[handoff] could not set {n.path}.par.{name}: {e}")
        return False


def _set_par_first(n, names, value):
    for name in names:
        if _set_par(n, name, value):
            return name
    return None


def _write_text(n, text):
    try:
        n.clear()
    except Exception:
        pass
    n.text = text


def _default_parent():
    """Resolve a COMP to build under. Prefer /project1 over bare root '/'."""
    for path in ("/project1",):
        try:
            o = op(path)  # noqa: F821
            if o is not None:
                return o
        except Exception:
            pass
    try:
        p = parent()  # noqa: F821
        if p is not None and getattr(p, "path", None) not in (None, "/"):
            return p
    except Exception:
        pass
    try:
        if root is not None and getattr(root, "path", None) not in (None, "/"):  # noqa: F821
            return root
    except Exception:
        pass
    try:
        if root is not None:  # noqa: F821
            return root
    except Exception:
        pass
    raise RuntimeError(
        "Could not resolve parent COMP. Call build(parent_op=op('/project1'))"
    )


def build(
    parent_op=None,
    bridge_py=None,
    server_host="127.0.0.1",
    server_port=8787,
    osc_port=7000,
    force_callbacks=True,
):
    """
    Create plugins/, outputs/, switch1, and handoffBridge with wired children.
    """
    if parent_op is None:
        parent_op = _default_parent()

    td_dir = _default_td_dir()
    if bridge_py is None:
        if not td_dir:
            raise ValueError(
                "Pass bridge_py=r'C:/path/to/HandoffBridgeExt.py' "
                "(set __file__ = path before exec, or sync this script to a Text DAT)."
            )
        bridge_py = os.path.join(td_dir, "HandoffBridgeExt.py")

    bridge_py = os.path.normpath(bridge_py)
    if not os.path.isfile(bridge_py):
        raise FileNotFoundError(f"Bridge extension not found: {bridge_py}")

    cb_dir = os.path.join(os.path.dirname(bridge_py), "callbacks")

    print(f"[handoff] building under {parent_op.path}")
    print(f"[handoff] extension file: {bridge_py}")

    # --- siblings ----------------------------------------------------------
    plugins = _ensure(parent_op, "plugins", "baseCOMP")
    outputs = _ensure(parent_op, "outputs", "baseCOMP")
    switch1 = _ensure(parent_op, "switch1", "switchTOP")
    _set_par(switch1, "index", 0)

    bridge = _ensure(parent_op, "handoffBridge", "baseCOMP")

    # --- extension Text DAT -----------------------------------------------
    ext_dat = _ensure(bridge, "extHandoffBridge", "textDAT")
    _set_par_first(ext_dat, ("file", "file0"), bridge_py)
    if not _set_par_first(ext_dat, ("syncfile", "sync", "fileSync"), True):
        print("[handoff] enable Sync to File manually on extHandoffBridge if needed")
    for pulse_name in ("loadonstartpulse", "refresh", "pulseloadeditor"):
        p = getattr(ext_dat.par, pulse_name, None)
        if p is not None:
            try:
                p.pulse()
            except Exception:
                pass

    if "class HandoffBridgeExt" not in (ext_dat.text or ""):
        print("[handoff] Sync empty — writing HandoffBridgeExt.py into Text DAT")
        _write_text(ext_dat, _read(bridge_py))

    # --- Extensions page ---------------------------------------------------
    wired = False
    if getattr(bridge.par, "ext0object", None) is not None:
        # Must be an instance expression — bare op('./dat') exposes the DAT, not the class
        bridge.par.ext0object = "op('./extHandoffBridge').module.HandoffBridgeExt(me)"
        if getattr(bridge.par, "ext0name", None) is not None:
            bridge.par.ext0name = "HandoffBridgeExt"
        if getattr(bridge.par, "ext0promote", None) is not None:
            bridge.par.ext0promote = True
        wired = True
    elif getattr(bridge.par, "extension1", None) is not None:
        bridge.par.extension1.expr = (
            "op('./extHandoffBridge').module.HandoffBridgeExt(me)"
        )
        if getattr(bridge.par, "extensionname1", None) is not None:
            bridge.par.extensionname1 = "HandoffBridgeExt"
        wired = True

    if not wired:
        print(
            "[handoff] WARNING: set Extension Object = op('./extHandoffBridge'), "
            "Name = HandoffBridgeExt — Object must be "
            "op('./extHandoffBridge').module.HandoffBridgeExt(me)"
        )

    reinit = getattr(bridge.par, "reinitextensions", None)
    if reinit is not None:
        try:
            reinit.pulse()
        except Exception:
            pass

    # --- WebSocket Client DAT ---------------------------------------------
    ws = _ensure(bridge, "websocket1", "webSocketDAT", "websocketDAT")
    _set_par(ws, "active", True)
    url = f"ws://{server_host}:{server_port}/td"
    if not _set_par_first(ws, ("websocket", "url", "address", "networkaddress"), url):
        _set_par_first(ws, ("networkaddress", "address", "host"), server_host)
        _set_par_first(ws, ("port", "networkport"), server_port)
    ws_cb = os.path.join(cb_dir, "websocket_callbacks.py")
    if force_callbacks and os.path.isfile(ws_cb):
        _write_text(ws, _read(ws_cb))
        print("[handoff] wrote websocket callbacks")

    # --- OSC In DAT -------------------------------------------------------
    oscin = _ensure(bridge, "oscin1", "oscinDAT", "oscDAT")
    _set_par(oscin, "active", True)
    _set_par_first(oscin, ("port", "netport", "oscport"), osc_port)
    _set_par_first(oscin, ("protocol",), "udp")

    # --- DAT Execute → OSC (optional) -------------------------------------
    # Many Textport/exec contexts can't construct datexecDAT. OSC is also
    # polled from HandoffBridgeExt.cook() → poll_osc(), so this is optional.
    datexec = _ensure(
        bridge, "datexecOsc", "datexecDAT", "datExecuteDAT", required=False
    )
    if datexec is not None:
        _set_par_first(datexec, ("dat", "dats", "executedat"), "oscin1")
        _set_par_first(datexec, ("tablechange", "ondatchange"), True)
        osc_cb = os.path.join(cb_dir, "osc_callbacks.py")
        if force_callbacks and os.path.isfile(osc_cb):
            _write_text(datexec, _read(osc_cb))
            print("[handoff] wrote OSC DAT Execute callbacks")
    else:
        print("[handoff] OSC via cook()/poll_osc() (no DAT Execute)")

    # --- Parameter Execute (optional — create manually if skipped) --------
    parexec = _ensure(
        bridge,
        "parexec1",
        "parameterexecuteDAT",
        "parexecDAT",
        "paramExecuteDAT",
        required=False,
    )
    if parexec is not None:
        if not _set_par_first(parexec, ("ops", "op", "operands"), "../plugins ../outputs"):
            print("[handoff] set parexec1 OPs to ../plugins and ../outputs manually")
        _set_par_first(parexec, ("pars", "parameters", "parameter"), "*")
        _set_par_first(parexec, ("valuechange", "onvaluechange"), True)
        _set_par_first(parexec, ("pulse", "onpulse"), True)
        parexec_cb = os.path.join(cb_dir, "parexec_callbacks.py")
        if force_callbacks and os.path.isfile(parexec_cb):
            _write_text(parexec, _read(parexec_cb))
            print("[handoff] wrote Parameter Execute callbacks")
    else:
        print(
            "[handoff] Create Parameter Execute DAT manually (OP Create → DAT → "
            "Parameter Execute), OPs=../plugins ../outputs, paste callbacks/"
            "parexec_callbacks.py"
        )

    # --- Execute DAT (Frame Start) ----------------------------------------
    execute = _ensure(bridge, "execute1", "executeDAT", "execDAT")
    _set_par_first(execute, ("framestart", "frameStart", "start"), True)
    exec_cb = os.path.join(cb_dir, "execute_callbacks.py")
    if force_callbacks and os.path.isfile(exec_cb):
        _write_text(execute, _read(exec_cb))
        print("[handoff] wrote Execute DAT Frame Start callbacks")

    # --- extension.setup() ------------------------------------------------
    try:
        if reinit is not None:
            reinit.pulse()
        ext = bridge.ext.HandoffBridgeExt
        ext.setup()
        if hasattr(bridge.par, "Pluginspath"):
            bridge.par.Pluginspath = "../plugins"
        if hasattr(bridge.par, "Outputspath"):
            bridge.par.Outputspath = "../outputs"
        if hasattr(bridge.par, "Previewtop"):
            bridge.par.Previewtop = "../preview_animation"
        if hasattr(bridge.par, "Visualisationtop"):
            bridge.par.Visualisationtop = "../preview_visualisation"
        if hasattr(bridge.par, "Switchtop"):
            bridge.par.Switchtop = "../switch1"
        if hasattr(bridge.par, "Sourceindexchop"):
            bridge.par.Sourceindexchop = "../const_sourceIndex"
        if hasattr(bridge.par, "Serverhost"):
            bridge.par.Serverhost = server_host
        if hasattr(bridge.par, "Serverport"):
            bridge.par.Serverport = server_port
        if hasattr(bridge.par, "Oscport"):
            bridge.par.Oscport = osc_port
        print("[handoff] extension.setup() OK")
    except Exception as e:
        print(f"[handoff] extension not ready yet ({e}). Re-Init Extensions, then:")
        print("         op('handoffBridge').ext.HandoffBridgeExt.setup()")

    print("[handoff] done.")
    print(f"         bridge:  {bridge.path}")
    print(f"         plugins: {plugins.path}")
    print(f"         outputs: {outputs.path}")
    return bridge


def onPulse(par):  # noqa: N802
    if par.name.lower() in ("build", "pulse", "create"):
        build(parent())  # noqa: F821
