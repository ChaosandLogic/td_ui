# DAT Execute on OSC In DAT — table format with address + args columns.
# Keep this code in the DAT Execute (or Sync to File); do not set it as a Base extension.

def onTableChange(dat):
    bridge = parent().ext.HandoffBridgeExt
    if dat.numRows < 2:
        return
    # Assume row 1 is newest: col0=address, col1..=args
    address = dat[1, 0].val
    args = []
    for c in range(1, dat.numCols):
        cell = dat[1, c].val
        try:
            args.append(float(cell))
        except ValueError:
            args.append(cell)
    bridge.onOscMessage(address, *args)
