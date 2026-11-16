# Execute DAT callbacks (NOT CHOP Execute).
# Paste into an Execute DAT, or Sync to File → this script.
#
# Setup on the Execute DAT:
#   Frame Start = On
#   (leave Start/Create/Exit off unless you want them)


def onFrameStart(frame):
	parent().ext.HandoffBridgeExt.cook()
