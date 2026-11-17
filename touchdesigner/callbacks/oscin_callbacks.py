"""
OSC In DAT Callbacks — forward to HandoffBridgeExt.
"""

from typing import List, Any


def onReceiveOSC(
    dat: "oscinDAT",
    rowIndex: int,
    message: str,
    byteData: bytes,
    timeStamp: float,
    address: str,
    args: List[Any],
    peer: "Peer",
):
    bridge = parent().ext.HandoffBridgeExt
    bridge.onOscMessage(address, *args)
