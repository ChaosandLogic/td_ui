# Sample plugins for the example project

Create these COMPs under `plugins/` with the listed custom pages.

## gradient (source)

Look: `Speed` Float 0–5, `Colora` RGB, `Colorb` RGB  
Config: `Resolution` Menu 720p/1080p/4k  
Status: `Fps` Float (drive from perform CHOP)

Wire a Ramp/Noise TOP → Null named `gradient`.

## noise (source)

Look: `Scale` Float, `Seed` Int  
Status: `Gpu` Float

## blur (effect)

Look: `Amount` Float 0–1, `Enable` Toggle  
Insert after the Switch TOP in the effect chain.

## ledwall (output) under `outputs/`

Config: `Brightness` Float 0–1  
Status: `Connected` Toggle
