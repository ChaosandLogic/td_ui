# Touch Manager — Operations & Maintenance Manual

Touch Manager is the web control panel for the TouchDesigner show. From a browser you can change what the wall displays, save looks, run playlists and schedule them, and check that everything is healthy. You do not need to open TouchDesigner.

This manual has two parts: **operating** the web UI day to day, and **maintaining** the show PC.

---

## 1. Getting in

| Who | Address | Notes |
|---|---|---|
| End users | `http://<show PC IP>:8787/` | Simple screen. No sign-in. |
| Admins | `http://<show PC IP>:8787/admin` | Needs the admin PIN. |

The gear icon at the top right of the end-user screen opens the admin pages. **End-user view** in the admin menu goes back.

**Admin PIN**
- The first time anyone opens `/admin`, they are asked to set a PIN (4 or more characters). It protects every admin page.
- After that, `/admin` asks for the PIN. Five wrong tries in a minute locks that computer out for a minute.
- You stay signed in for 30 days, but **restarting the server signs everyone out**.
- There is no PIN-change screen. If the PIN is lost, ask the developer to reset it (it is stored, hashed, in the database).

**Health box** (bottom of the admin menu). Check it first when anything looks wrong:

| Light | Green means |
|---|---|
| Web | Your browser is connected to the server |
| TD | TouchDesigner is connected to the server |
| OSC | The server can send commands to TouchDesigner |
| Anim / Viz | Frames per second of the two previews |

---

## 2. The end-user screen

Shows a live preview of the wall and three tabs.

- **Live**
  - **Scenes** – tap one to switch the wall to it. Users can save what is showing as their own scene, and rename, update or delete *their own* scenes only.
  - **Source** – pick the animation (shown when there is more than one).
  - **Colour** – pick a palette, change the individual colours, or set the blend to Off / Add / Multiply.
  - **Controls** – the extra sliders for the current animation.
- **Playlists** – build and play sequences of scenes.
- **Schedule** – schedule playlists for set times.

End users can only change controls an admin has put on a **User** page, and only within the slider range. They cannot touch the admin pages, other people's scenes, or the installation settings.

---

## 3. The admin pages

### Live
Tune the show and see the result.

1. **Preview** – switch between **Animation** (the raw animation) and **Visualisation** (how it looks on the LED layout).
2. **Source** – choose the animation. Only animations wired into the TouchDesigner source switch are listed.
3. **Look** – all the controls for the chosen animation. Controls tagged **User** are also available to end users.
4. **Colour ramp** – the colour overlay on top of the animation.
   - Blend: **Off**, **Add** or **Multiply**.
   - **Speed** makes the colours cycle. **Stop** sets it to 0.
   - Each key has a position slider and a colour. **Add key** adds one; at least two must remain.
   - **Save colour** stores the ramp as a named colour preset. In the list, **Apply** loads it, **Delete** removes it, and **Public** offers it to end users as a palette.
5. **Look presets** – see the next section.

Changes go to the wall immediately. They are **not saved** until you save a preset.

### Presets
A preset is a saved look: the chosen animation, its Look and User settings, and the colour ramp. The transition times (Animation crossfade, Colour crossfade) are global and are not part of a preset.

- **Save a preset:** on **Live**, set the look, type a name, press **Save current**.
- **Recall:** press **Recall**. The wall crossfades to the saved animation. Some animations (Chromatic Ripples, Radial Expansion, Fibonacci Growth, Following the Sun, Expanding Lines, Dot Wave) always begin from the start of their animation when switched to, so they never appear half way through.
- **Change a preset:** recall it, adjust on **Live**, then press **Update “name”** in the green *Loaded preset* box. Other presets ask you to confirm before they are overwritten.
- **Edit** opens a window to change the name, animation and individual values without touching the live look.
- **Scene switch** – on means end users see the preset as a scene.
- **Delete** asks for confirmation. Playlist items that used it show “missing”.

### Playlists
A playlist plays presets in order, each for a set time (minimum 1 minute).

1. Type a name and press **Create**.
2. Select it, press **Add item**, choose a preset and set hours and minutes. Use the arrows to reorder and the bin to remove.
3. Turn **Loop** on to repeat. Press **Save** — edits are lost if you leave without saving.
4. Use **Play** (or the transport buttons: previous, pause / resume, next, stop).

The cards show what is playing, which item it is on, and the time remaining.

### Schedule
Decides what plays automatically.

- **Main playlist** – plays all the time (looping). Choose it at the top of the page.
- **Overrides** – a playlist that takes over during a time window. Set a name, playlist, **Once / Daily / Weekly**, the date or days, start and end time (24-hour), priority and timezone, then **Add override**.
  - If windows overlap, the one with the higher **priority** wins.
  - An end time earlier than the start time runs overnight into the next day.
  - One-off overrides delete themselves after they finish.
- **Next change** shows when the next switch will happen.

### Config
Installation settings that come from TouchDesigner (for example LED output brightness, gamma and the DDP routes table). Changes are remembered and re-applied if TouchDesigner restarts. Change these only when you mean to; they affect the real output.

### Status
Health tiles (web, TouchDesigner, OSC, frame rates, current animation, schedule, playlist) plus any metrics TouchDesigner reports.

---

## 4. How the wall decides what to show

Whatever happened **last** wins, with this order of events:

1. The **main playlist** runs by default.
2. A scheduled **override** takes over during its window.
3. A **manual action** (recalling a preset, playing or stopping a playlist) puts the schedule **on hold** until the next scheduled change. If nothing is scheduled the hold lasts one hour.
4. **Schedule → Manual override → Resume schedule** ends the hold straight away.

If the wall is not following the schedule, a manual hold is the usual reason. Check the *Manual override* card on the Schedule page.

---

## 5. Common tasks

| I want to… | Do this |
|---|---|
| Change the look for tonight | **Live** → adjust → **Save current** (new) or **Update** (existing) |
| Put a look on the end-user screen | **Presets** → turn on the **Scene** switch |
| Run a rotation all day | Build a playlist with **Loop** on → **Schedule** → set it as **Main playlist** |
| Run something special on Fridays 6–10pm | Build a playlist → **Schedule** → **Weekly**, tick Fri, 18:00–22:00 |
| Hand control back to the schedule | **Schedule** → **Resume schedule** |
| Add a colour palette for end users | **Live** → build the ramp → **Save colour** → turn **Public** on |
| Freeze the colour cycling | **Live** → Colour ramp → **Stop** |

---

## 6. Maintenance (show PC)

### Where things are
| What | Where |
|---|---|
| Program | `C:\Program Files\Handoff` |
| Database (presets, playlists, schedules, PIN) | `C:\ProgramData\Handoff\data\Handoff.db` |
| Settings | `C:\ProgramData\Handoff\config.json` |
| Backups made before each update | `C:\ProgramData\Handoff\backups\` |
| Logs | `C:\ProgramData\Handoff\logs\` |
| TouchDesigner project | the `toePath` in `config.json` |

### Services
- **Handoff Server** (Windows service; `services.msc`) – starts at boot and restarts itself if it fails. Restart it from `services.msc` if the web UI stops answering. Admins will need to sign in again afterwards.
- **Handoff TouchPlayer** (scheduled task) – starts the TouchDesigner show when the user signs in. The PC should be set to sign in automatically and not to sleep.
- The firewall allows TCP port **8787** on private and domain networks.

### Changing settings
Edit `config.json` (port, timezone such as `"Europe/London"` (the default), OSC address and port, kiosk page `uiUrl`, project path `toePath`, optional `playerExe`), then run **Install.cmd** again to apply it.

### Updating
1. Copy the new `Handoff-<version>.zip` to the PC and extract it (do not run it from inside the zip).
2. Double-click **Install.cmd** and accept the administrator prompt. Add `-RestartShow` (from a command prompt: `Install.cmd -RestartShow`) to restart TouchDesigner at the same time.
3. The installer backs up the database first, checks the web UI answers, and puts the old version back if the update fails.

Presets, playlists and schedules are kept across updates.

### Backups
The database is the only thing worth backing up. Copy `C:\ProgramData\Handoff\data\Handoff.db` somewhere safe (ideally with the service stopped, or copy a file from `backups\`). To restore, stop **Handoff Server**, put the file back, start it again.

### Removing
`Uninstall.cmd` removes the program but keeps the data. `Uninstall.cmd -RemoveData` deletes everything.

### TouchDesigner side (for the maintainer)
- The server talks to TouchDesigner through the *handoffBridge* component. Animations appear in the UI automatically once they are wired into the source switch.
- After changing the bridge script or the project, rebuild the release zip (`.\scripts\package-release.ps1`) so the show PC gets the change.
- Adding an animation that should start from the beginning each time: give it a `restart` Text DAT and add its name to `RESTART_ON_SWITCH` in `HandoffBridgeExt.py`. See `touchdesigner/README.md`.

---

## 7. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Page won't load | Is the PC on and signed in? Check **Handoff Server** in `services.msc`; restart it. Check the IP and port 8787. |
| Health says **Web offline** | Browser lost the server. Reload the page. If it persists, restart the service. |
| **TD disconnected** | TouchDesigner is closed or its bridge is not running. Start the show (sign in again, or `Install.cmd -RestartShow`). Controls will not affect the wall until it is back. |
| **OSC down** | The server cannot reach TouchDesigner on the OSC port. Check `oscHost` / `oscPort` in `config.json`. |
| Preview blank but TD is linked | Switch the preview to the other stream; reload the page; check the frame rates in the Health box. |
| No sources listed | The animation is not wired into the TouchDesigner source switch. |
| Wall ignores the schedule | A manual hold is active. **Schedule → Resume schedule**. Also check the timezone on the override and in `config.json`. |
| Schedule fires at the wrong hour | Timezone: fix it on the override, or `timezone` in `config.json`. |
| A playlist item says “missing” | Its preset was deleted. Choose another preset and **Save**. |
| Changes disappeared after reload | They were not saved as a preset (Live changes are temporary), or a playlist was not **Save**d. |
| Cannot sign in to admin | Check the PIN. Five wrong tries locks the computer out for a minute. Lost PIN: contact the developer. |
| Output looks wrong after changing **Config** | Put the Config values back by hand. Presets do not store Config, and Config changes are remembered across restarts. |

When reporting a problem, note the time, what you pressed, the Health box lights, and attach the latest file from `C:\ProgramData\Handoff\logs\`.
