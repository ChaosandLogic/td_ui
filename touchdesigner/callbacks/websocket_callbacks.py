# Paste into the WebSocket Client DAT's callback field,
# or sync a Text DAT to this file and point the WS DAT callbacks at it.

def onConnect(dat):
    bridge = parent().ext.HandoffBridgeExt
    bridge.onWSOpen()


def onDisconnect(dat):
    bridge = parent().ext.HandoffBridgeExt
    bridge.onWSClose()


def onReceiveText(dat, rowIndex, message):
    bridge = parent().ext.HandoffBridgeExt
    bridge.onWSReceiveText(message)


def onReceiveBinary(dat, contents):
    pass
