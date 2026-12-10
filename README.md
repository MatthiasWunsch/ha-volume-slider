# Volume Slider Card

A volume slider for one Home Assistant media player.

- The whole card is the slider; icon, name and volume sit inside it.
  Horizontal and 1 row × 6 columns by default in a sections view, resizable.
  `orientation: vertical` (6 rows × 3 columns by default) or `auto` (by card shape) also work.
- Theme colors: active uses the theme's slider color (`--slider-color`, HA default: primary),
  inactive uses the theme's inactive colors (`--state-inactive-color`, `--state-icon-color`).
  Radius, icon chip and fonts follow the theme too (Refine's `--rf-*` tokens when present).
- Active / inactive: `active_states` picks the player states that count as active
  (default: playing, paused, buffering, on); all others are inactive.
  `unavailable` and `unknown` also lock the slider.
- `max` caps the slider: with `max: 50` a full slider is 50 % volume.
- Shows the entity's name (or `name`) and, below it, the volume in % (bold while it's being changed).

Interaction:
- Drag or tap anywhere on the card. The fill follows your finger directly and smoothly;
  only the % value (shown and sent) is rounded to whole numbers.
- The volume is sent 50 ms after the last change while you drag (fixed), and at once on a tap.
- The icon (mdi:volume-*) follows the selected value: low, medium, high, off at 0 or when muted.
  Tap it to mute or unmute, hold it to open the more-info dialog.
- Haptics (Companion App only): a light tick at every tenth of the slider, a firmer one at
  both ends. Resting on a mark doesn't buzz (the finger has to pass it by 2 %), and ticks
  closer than 70 ms are skipped. Off when Profile → Vibrate is off.
- Keyboard: arrow keys, Page Up/Down, Home/End.

![Preview in Refine Atelier](docs/preview.png)

## Configuration

```yaml
type: custom:volume-slider-card
entity: media_player.living_room
name: Living room        # optional, default: the entity's name
max: 50                  # optional, 1–100, default 100
active_states:           # optional, default: playing, paused, buffering, on
  - playing
  - paused
orientation: horizontal  # optional: horizontal | vertical | auto
color: primary           # optional: theme color name or any CSS color for the active state
```

All options are also in the visual editor.

The value shown is the player's real volume. If it's above `max` (set elsewhere),
the slider shows full and the number shows the real value.

## Files
- `www/volume-slider-card.js` – the card (plain web component, no build step)
- `deploy.sh` – brings the card into the production instance (see below)
- `scripts/update_resource.py` – used by `deploy.sh` to update the dashboard resource
- `dev/preview.html` – preview with fake entities, no Home Assistant needed

## Preview
```bash
python3 -m http.server 8000
# http://localhost:8000/dev/preview.html   (?theme=atelier or ?theme=atelier-day for Refine Atelier)
```
Service calls are logged below the cards.

## Production

### One-time setup
Prerequisite: the **Advanced SSH & Web Terminal** add-on (ships with `git` and `python3`).

1. **Clone the repo.** If it's private, the instance needs a read-only deploy key
   (same as for the theme; a second key, since GitHub deploy keys are per repo):
   ```bash
   ssh-keygen -t ed25519 -N "" -f /config/.ssh/volume_slider_deploy
   cat /config/.ssh/volume_slider_deploy.pub
   ```
   Add the printed key on GitHub under Repo → Settings → Deploy keys (read-only). Then:
   ```bash
   cd /config
   GIT_SSH_COMMAND="ssh -i /config/.ssh/volume_slider_deploy" git clone git@github.com:MatthiasWunsch/ha-volume-slider.git
   git -C ha-volume-slider config core.sshCommand "ssh -i /config/.ssh/volume_slider_deploy"
   ```
2. **First deployment:** `cd /config/ha-volume-slider && ./deploy.sh`
   This also adds the dashboard resource `/local/volume-slider-card.js?v=<commit>`
   (Settings → Dashboards → ⋮ → Resources). No restart needed.
3. Reload the browser, then add the card: Edit dashboard → Add card → “Volume Slider”.

### Updates
```bash
cd /config/ha-volume-slider && ./deploy.sh
```
The script pulls, copies the card to `/config/www/`, and points the resource at the new
commit (`?v=<commit>`), so browsers fetch the new file. Then reload the browser
(Companion App: reload frontend).

If the resource can't be updated automatically (no `python3`, no Supervisor token, or
dashboards in YAML mode), the script prints the URL to set by hand.
