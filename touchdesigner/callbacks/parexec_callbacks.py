# Parameter Execute DAT callbacks.
# Paste into the Parameter Execute DAT, or Sync to File → this script.
#
# Setup on the Parameter Execute DAT:
#   OPs          =  ../plugins ../outputs
#                   (or drag those Base COMPs onto the OPs parameter)
#   Parameters   =  *
#   Value Change =  On
#   (optional) also enable Pulse if you use Pulse-style pars


def onValueChange(par, prev):
	parent().ext.HandoffBridgeExt.onParamChange(par)


def onPulse(par):
	parent().ext.HandoffBridgeExt.onParamChange(par)
