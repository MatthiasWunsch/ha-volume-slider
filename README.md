# Volume Slider Card

A volume slider for Home Assistant media players: the whole card is the slider.

[![Open in the Home Assistant Marketplace](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=MatthiasWunsch&repository=ha-volume-slider&category=plugin)

<img src="https://raw.githubusercontent.com/MatthiasWunsch/ha-volume-slider/main/docs/preview-light.png" alt="Volume Slider Card, light mode" width="49%"> <img src="https://raw.githubusercontent.com/MatthiasWunsch/ha-volume-slider/main/docs/preview-dark.png" alt="Volume Slider Card, dark mode" width="49%">

## Features

- **The whole card is the slider.** Drag or tap anywhere. The icon, name and volume sit inside it.
- **Follows your finger.** The volumes moves smoothly while you drag.
- **Gentle on your speakers.** While you drag, the volume is sent 50 ms after the last change. A tap sends it at once.
- **Optional volume cap.** Set a max volume for the slide. Example: `max: 50`, a full slider means 50 % volume.
- **Mute on the icon.** Tap the icon to mute or unmute. Hold it to open the more-info dialog.
- **Fits your theme.** It uses your theme's slider, state and radius colors, so there's nothing to style.
- **Haptics** in the Companion App: one light tick per volume change sent.
- **Keyboard:** arrow keys, Page Up/Down, Home/End.
- **Visual editor:** every option can be set without YAML.
- Horizontal by default (1 row × 6 columns in a sections view), vertical, or automatic by card shape.

## Installation

### Marketplace (recommended)

1. Click the button above, or open **Marketplace** in Home Assistant and search for **Volume Slider Card**.
2. Click **Install**. The dashboard resource is added for you.
3. Reload the browser, or restart the Companion App.

### Manual

1. Download `volume-slider-card.js` from the [latest release](https://github.com/MatthiasWunsch/ha-volume-slider/releases/latest).
2. Copy it to `/config/www/`.
3. Add the resource under **Settings → Dashboards → ⋮ → Resources**: URL `/local/volume-slider-card.js`, type **JavaScript module**.
4. Reload the browser.

## Usage

Edit a dashboard → **Add card** → **Volume Slider Card**. Or in YAML:

```yaml
type: custom:volume-slider-card
entity: media_player.living_room
```

| Option | Default | Description |
|---|---|---|
| `entity` | – | **Required.** A `media_player` entity. |
| `name` | entity name | Name shown on the card. |
| `max` | `100` | Volume (1–100) at a full slider. |
| `active_states` | `playing`, `paused`, `buffering`, `on` | Player states shown as active. |
| `orientation` | `horizontal` | `horizontal`, `vertical` or `auto`. |
| `color` | `primary` | Active color: a theme color name or any CSS color. |

The card always shows the player's real volume. If it is above `max` (set elsewhere), the slider shows full and the number shows the real value. `unavailable` and `unknown` lock the slider.

## Theming

The card uses your theme's variables, so it needs no setup:

- Active: `--slider-color` (Home Assistant's default is the primary color), or `color`.
- Inactive: `--state-inactive-color` and `--state-icon-color`.
- Radius, icon chip and fonts follow the theme's card settings.

A theme can also fine-tune the card with these optional variables:

| Variable | Default | What it changes |
|---|---|---|
| `volume-slider-name-weight` | `--ha-font-weight-medium` (500) | Font weight of the name |
| `volume-slider-icon-gap` | `10px` | Space between the icon and the text |
| `volume-slider-ease` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | Easing of color changes |
| `volume-slider-duration` | `260ms` | Duration of color changes |

## Compatibility

- Home Assistant 2024.11 or later.
- Any `media_player` that supports `volume_set`. Mute needs `volume_mute`.

## Development

There is no build step. The card is a single plain web component in `dist/volume-slider-card.js`.

```bash
python3 -m http.server 8000
# open http://localhost:8000/dev/preview.html (add ?theme=dark for dark mode)
```

The preview runs the card against fake entities, without Home Assistant, and logs the service calls below the cards.

## How this card was made (AI use)

<!-- Starting point, rewrite in your own words. -->

This card was built together with an AI coding assistant (Claude by Anthropic). I described the behavior I wanted, the assistant wrote most of the code, and I reviewed it, tested it on my own Home Assistant and phone, and decided what shipped. Every change goes through me before it is released.

Contributions are welcome, AI-assisted ones included. If you use AI tools, please make sure you understand and have tested what you submit.

## License

[MIT](LICENSE)
