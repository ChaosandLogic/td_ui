# DAT Execute on OSC In DAT.
# Supports both split columns (address | args...) and single-column "/addr arg".

def onTableChange(dat):
    bridge = parent().ext.HandoffBridgeExt
    if dat.numRows < 2:
        return
    row = dat.numRows - 1
    cell0 = dat[row, 0].val
    if dat.numCols == 1:
        parts = str(cell0).strip().split()
        if not parts:
            return
        address = parts[0]
        args = []
        for tok in parts[1:]:
            try:
                args.append(float(tok))
            except ValueError:
                args.append(tok)
    else:
        address = cell0
        args = []
        for c in range(1, dat.numCols):
            cell = dat[row, c].val
            if cell == "" or cell is None:
                continue
            try:
                args.append(float(cell))
            except ValueError:
                args.append(cell)
    bridge.onOscMessage(address, *args)
