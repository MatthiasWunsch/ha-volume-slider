# Volume Slider Card

A large volume slider for one Home Assistant media player.

- Fills whatever space it gets: 6 rows tall by default in a sections view, resizable.
  Tall cards get a vertical slider, wide ones a horizontal one (or set `orientation`).
  The horizontal slider is the whole card, with icon, name, state and value inside it,
  so it fits in a single row.
- Uses the theme's colors: HA's media player state colors when active
  (`--state-media_player-<state>-color` → `--state-media_player-active-color` →
  `--state-active-color` → `--primary-color`), the inactive color when off.
- Active / inactive: `off` and `standby` dim the card; `unavailable` and `unknown` also lock the slider.
- `max` caps the slider: with `max: 50` a full slider is 50 % volume.
- Sets the volume while you drag, once you've paused for 0.8 s (`debounce`).
- Shows the entity's name (or `name`) and the volume in %.
- Click the icon (or, on the vertical slider, the name) to open the more-info dialog. Keyboard: arrow keys, Page Up/Down, Home/End.

![Preview](docs/preview.png)

## Configuration

```yaml
type: custom:volume-slider-card
entity: media_player.living_room
name: Living room      # optional, default: the entity's name
max: 50                # optional, 1–100, default 100
step: 1                # optional, % volume per step, default 1
debounce: 800          # optional, ms, default 800
orientation: auto      # optional: auto | vertical | horizontal
color: primary         # optional: theme color name (primary, red, …) or any CSS color
```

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
# http://localhost:8000/dev/preview.html   (…?theme=dark for dark)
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
