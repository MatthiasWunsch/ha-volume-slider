/**
 * Volume Slider Card for Home Assistant
 *
 * A volume slider for one media player. The whole card is the slider: icon, name and
 * volume sit inside it. Horizontal, 1 row × 6 columns by default; resizable, also
 * vertical. Colors come from the theme (its slider color when active, its inactive color
 * otherwise). The fill follows your finger directly; the volume is sent while you drag,
 * 50 ms after the last change, and at once on a tap.
 *
 *   type: custom:volume-slider-card
 *   entity: media_player.living_room
 *   name: Living room        # optional, default: the entity's name
 *   max: 50                  # optional, slider end = 50 % volume (default 100)
 *   active_states:           # optional, states shown as active (default below)
 *     - playing
 *     - paused
 *     - buffering
 *     - on
 *   orientation: horizontal  # optional: horizontal | vertical | auto (default horizontal)
 *   color: primary           # optional: theme color name or any CSS color for the active state
 *
 * Interaction: drag or tap anywhere to set the volume; arrow keys work too.
 * Tap the icon to mute/unmute, hold it to open the more-info dialog.
 *
 * No build step: plain web component, no dependencies.
 */

const VERSION = "3.0.0";

const DEBOUNCE = 50; // ms after the last change during a drag before the volume is sent (a tap sends at once)
const PENDING_TIMEOUT = 3000; // ms we keep showing our value while HA catches up
const HOLD_TIME = 500; // ms on the icon that opens more-info
const STEP = 1; // % volume per keyboard step and drag snap

// Haptics (Companion App): a "selection" tick each tenth of the slider, "medium" at both ends.
const TICK_ZONE = 10; // % of the slider between ticks
const TICK_HYSTERESIS = 2; // % of the slider the finger must pass a mark by, so it can't buzz on it
const TICK_MIN_GAP = 70; // ms between two haptics; faster ones are skipped, not queued

const DEFAULT_ACTIVE_STATES = ["playing", "paused", "buffering", "on"];
const DISABLED_STATES = ["unavailable", "unknown"];
const MEDIA_PLAYER_STATES = ["on", "playing", "paused", "buffering", "idle", "standby", "off"];

const SUPPORT_VOLUME_MUTE = 8;

// Color names HA's ui_color selector returns; they map to theme variables.
const THEME_COLORS = new Set([
  "primary", "accent", "disabled", "red", "pink", "purple", "deep-purple", "indigo",
  "blue", "light-blue", "cyan", "teal", "green", "light-green", "lime", "yellow",
  "amber", "orange", "deep-orange", "brown", "light-grey", "grey", "dark-grey",
  "blue-grey", "black", "white",
]);

const cssColor = (color) => (THEME_COLORS.has(color) ? `var(--${color}-color)` : color);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const STYLE = `
  :host {
    display: block;
    height: 100%;
    /* Theme hooks. Refine's --rf-* tokens are used when present, HA's defaults otherwise. */
    --vs-ease: var(--rf-ease, cubic-bezier(0.2, 0.8, 0.2, 1));
    --vs-dur: var(--rf-dur-base, 260ms);
  }
  ha-card {
    display: block;
    position: relative;
    height: 100%;
    box-sizing: border-box;
    overflow: hidden;
  }

  .container {
    /* Active: the theme's slider color (HA default: primary). Inactive: the theme's inactive color. */
    --vs-active-color: var(--slider-color, var(--ha-slider-indicator-color, var(--primary-color)));
    --vs-inactive-color: var(--state-inactive-color, var(--disabled-color, #9e9e9e));
    --vs-color: var(--vs-active-color);
    --vs-fill-alpha: 22%;
    position: absolute;
    inset: 0;
    border-radius: inherit;
  }
  .container.inactive {
    --vs-color: var(--vs-inactive-color);
    --vs-fill-alpha: 14%;
  }
  .container.dragging {
    --vs-fill-alpha: 32%;
  }
  .container.inactive.dragging {
    --vs-fill-alpha: 22%;
  }

  /* ---------- Slider (the whole card) ---------- */
  .slider {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    cursor: pointer;
    outline: none;
    touch-action: pan-y;
    -webkit-tap-highlight-color: transparent;
    user-select: none;
    -webkit-user-select: none;
  }
  .vertical .slider {
    touch-action: none;
  }
  .slider:focus-visible {
    box-shadow: inset 0 0 0 2px var(--vs-color);
  }
  .fill {
    position: absolute;
    background: color-mix(in srgb, var(--vs-color) var(--vs-fill-alpha), transparent);
    transition: width 120ms ease-out, height 120ms ease-out, background-color var(--vs-dur) var(--vs-ease);
    pointer-events: none;
  }
  /* Under the finger: no transition at all, the fill sits exactly where you touch. */
  .dragging .fill {
    transition: background-color var(--vs-dur) var(--vs-ease);
  }
  .horizontal .fill {
    top: 0; bottom: 0; left: 0;
    width: calc(var(--vs-pct) * 1%);
  }
  .vertical .fill {
    left: 0; right: 0; bottom: 0;
    height: calc(var(--vs-pct) * 1%);
  }
  .disabled .slider { cursor: not-allowed; }

  /* ---------- Content inside the slider ---------- */
  .content {
    position: absolute;
    inset: 0;
    display: flex;
    pointer-events: none;
    box-sizing: border-box;
  }
  .horizontal .content {
    align-items: center;
    gap: var(--rf-media-chip-gap, 10px);
    padding: 0 16px 0 10px;
  }
  .vertical .content {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
  }

  /* Icon chip as on tiles: 36px, the theme's tile icon radius, its color at 20 %. */
  .icon {
    flex: none;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: var(--ha-tile-icon-border-radius, 50%);
    color: var(--vs-color);
    pointer-events: auto;
    cursor: pointer;
    --mdc-icon-size: 22px;
    transition: color var(--vs-dur) var(--vs-ease);
    -webkit-tap-highlight-color: transparent;
  }
  .inactive .icon {
    color: var(--state-icon-color, var(--vs-inactive-color));
  }
  .icon::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: currentColor;
    opacity: 0.2;
    transition: opacity var(--vs-dur) var(--vs-ease);
  }
  .icon:hover::before { opacity: 0.28; }
  .icon > ha-icon { position: relative; }

  .text {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
    max-width: 100%;
    flex: 1;
  }
  .vertical .text { flex: none; }
  .name {
    font-size: var(--ha-font-size-m, 14px);
    font-weight: var(--rf-media-name-weight, var(--ha-font-weight-medium, 500));
    line-height: 20px;
    letter-spacing: 0.1px;
    color: var(--primary-text-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The volume, where a tile shows its state. Bold while it's being changed. */
  .value {
    font-size: var(--ha-font-size-s, 12px);
    line-height: 16px;
    font-weight: var(--ha-font-weight-normal, 400);
    font-variant-numeric: tabular-nums;
    color: var(--secondary-text-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .changing .value {
    font-weight: var(--ha-font-weight-bold, 700);
    color: var(--primary-text-color);
  }
`;

class VolumeSliderCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = null;
    this._hass = null;
    this._dragging = false;
    this._localValue = null; // volume % chosen by the user, shown until HA confirms it
    this._sentValue = null;
    this._sendTimer = null;
    this._pendingTimer = null;
    this._orientation = "horizontal";
    this._built = false;
  }

  // ---------- Lovelace API ----------

  static getStubConfig(hass) {
    const entity = Object.keys(hass?.states ?? {}).find((id) => id.startsWith("media_player."));
    return { entity: entity ?? "media_player.example" };
  }

  static getConfigForm() {
    return {
      schema: [
        { name: "entity", required: true, selector: { entity: { domain: "media_player" } } },
        { name: "name", selector: { text: {} } },
        {
          name: "max",
          default: 100,
          selector: { number: { min: 1, max: 100, step: 1, mode: "slider", unit_of_measurement: "%" } },
        },
        {
          name: "active_states",
          default: DEFAULT_ACTIVE_STATES,
          selector: {
            select: {
              multiple: true,
              mode: "list",
              options: MEDIA_PLAYER_STATES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })),
            },
          },
        },
        {
          type: "grid",
          name: "",
          schema: [
            {
              name: "orientation",
              default: "horizontal",
              selector: {
                select: {
                  mode: "dropdown",
                  options: [
                    { value: "horizontal", label: "Horizontal" },
                    { value: "vertical", label: "Vertical" },
                    { value: "auto", label: "Automatic (by card shape)" },
                  ],
                },
              },
            },
            { name: "color", selector: { ui_color: {} } },
          ],
        },
      ],
      computeLabel: (schema) =>
        ({
          entity: "Media player",
          name: "Name (optional)",
          max: "Maximum volume",
          active_states: "Active states",
          orientation: "Orientation",
          color: "Color (optional)",
        })[schema.name],
      computeHelper: (schema) =>
        ({
          max: "The slider's end. With 50, a full slider sets the volume to 50 %.",
          active_states: "The card uses the active color in these states and the theme's inactive color in all others.",
          color: "Default: the theme's slider color.",
        })[schema.name],
    };
  }

  setConfig(config) {
    if (!config || !config.entity) {
      throw new Error("Please set an entity (a media_player).");
    }
    if (!config.entity.startsWith("media_player.")) {
      throw new Error("The entity must be a media_player.");
    }
    const max = Number(config.max ?? 100);
    if (!(max > 0 && max <= 100)) {
      throw new Error("max must be between 1 and 100.");
    }
    const orientation = config.orientation ?? "horizontal";
    if (!["auto", "vertical", "horizontal"].includes(orientation)) {
      throw new Error("orientation must be horizontal, vertical or auto.");
    }
    let activeStates = config.active_states ?? DEFAULT_ACTIVE_STATES;
    if (typeof activeStates === "string") activeStates = [activeStates];
    if (!Array.isArray(activeStates)) {
      throw new Error("active_states must be a list of states.");
    }
    this._config = { ...config, max, orientation, active_states: activeStates };
    this._built = false;
    this._build();
    this._update();
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
  }

  get hass() {
    return this._hass;
  }

  // Sections view: 1 row × 6 columns (half a section) by default, resizable.
  getGridOptions() {
    if (this._config?.orientation === "vertical") {
      return { rows: 6, columns: 3, min_rows: 2, min_columns: 2 };
    }
    return { rows: 1, columns: 6, min_rows: 1, min_columns: 3 };
  }

  // Masonry view.
  getCardSize() {
    return this._config?.orientation === "vertical" ? 6 : 1;
  }

  connectedCallback() {
    if (!this._resizeObserver) {
      this._resizeObserver = new ResizeObserver(() => this._applyOrientation());
    }
    this._resizeObserver.observe(this);
    this._applyOrientation();
  }

  disconnectedCallback() {
    this._resizeObserver?.disconnect();
    // Don't lose a change the user just made.
    if (this._sendTimer) this._flush();
  }

  // ---------- DOM ----------

  _build() {
    if (this._built || !this._config) return;
    const root = this.shadowRoot;
    root.innerHTML = `
      <style>${STYLE}</style>
      <ha-card>
        <div class="container">
          <div class="slider" role="slider" tabindex="0" aria-valuemin="0">
            <div class="fill"></div>
          </div>
          <div class="content">
            <div class="icon" role="button" tabindex="0"><ha-icon></ha-icon></div>
            <div class="text">
              <div class="name"></div>
              <div class="value"></div>
            </div>
          </div>
        </div>
      </ha-card>
    `;
    this._els = {
      card: root.querySelector("ha-card"),
      container: root.querySelector(".container"),
      icon: root.querySelector(".icon"),
      iconEl: root.querySelector("ha-icon"),
      name: root.querySelector(".name"),
      value: root.querySelector(".value"),
      slider: root.querySelector(".slider"),
    };

    const { slider, icon } = this._els;
    slider.addEventListener("pointerdown", (e) => this._onPointerDown(e));
    slider.addEventListener("pointermove", (e) => this._onPointerMove(e));
    slider.addEventListener("pointerup", (e) => this._onPointerUp(e));
    slider.addEventListener("pointercancel", (e) => this._onPointerUp(e));
    slider.addEventListener("keydown", (e) => this._onKeyDown(e));

    icon.addEventListener("pointerdown", (e) => this._onIconDown(e));
    icon.addEventListener("pointerup", () => this._onIconUp());
    icon.addEventListener("pointerleave", () => this._onIconCancel());
    icon.addEventListener("pointercancel", () => this._onIconCancel());
    icon.addEventListener("contextmenu", (e) => e.preventDefault());
    icon.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        this._toggleMute();
      }
    });

    this._built = true;
    this._applyOrientation();
  }

  _applyOrientation() {
    if (!this._els || !this._config) return;
    let o = this._config.orientation;
    if (o === "auto") {
      const { width, height } = this.getBoundingClientRect();
      // Before layout (0×0) keep the previous choice.
      if (width && height) o = height > width * 0.9 ? "vertical" : "horizontal";
      else o = this._orientation;
    }
    this._orientation = o;
    this._els.container.classList.toggle("vertical", o === "vertical");
    this._els.container.classList.toggle("horizontal", o === "horizontal");
    this._els.slider.setAttribute("aria-orientation", o);
  }

  _stateObj() {
    return this._hass && this._config ? this._hass.states[this._config.entity] : undefined;
  }

  _haVolume(stateObj) {
    const level = stateObj?.attributes?.volume_level;
    return typeof level === "number" ? Math.round(level * 1000) / 10 : null; // % with one decimal
  }

  _isActive(stateObj) {
    return !!stateObj && this._config.active_states.includes(stateObj.state);
  }

  _update() {
    if (!this._built || !this._hass || !this._config) return;
    const stateObj = this._stateObj();
    const { container, name, value } = this._els;

    if (!stateObj) {
      container.classList.add("inactive", "disabled");
      name.textContent = this._config.name ?? this._config.entity;
      value.textContent = "Entity not found";
      this._render(null, true);
      return;
    }

    const inactive = !this._isActive(stateObj);
    const disabled = DISABLED_STATES.includes(stateObj.state);
    container.classList.toggle("inactive", inactive);
    container.classList.toggle("disabled", disabled);
    if (this._config.color) {
      container.style.setProperty("--vs-active-color", cssColor(this._config.color));
    } else {
      container.style.removeProperty("--vs-active-color");
    }

    name.textContent = this._config.name || stateObj.attributes.friendly_name || this._config.entity;

    // Drop the locally held value once HA reports it.
    const haVol = this._haVolume(stateObj);
    if (!this._dragging && !this._sendTimer && this._localValue !== null && haVol !== null) {
      if (Math.abs(haVol - this._localValue) < 0.6) this._clearPending();
    }

    this._render(this._localValue ?? haVol, disabled);
  }

  _render(volume, disabled) {
    const { container, slider, iconEl } = this._els;
    const max = this._config.max;
    const stateObj = this._stateObj();
    const muted = !!stateObj?.attributes?.is_volume_muted;

    container.classList.toggle("changing", this._dragging || this._localValue !== null);

    let text;
    if (volume === null || volume === undefined) {
      slider.style.setProperty("--vs-pct", 0);
      slider.removeAttribute("aria-valuenow");
      text = disabled && stateObj ? this._stateText(stateObj) : "– %";
    } else {
      const pct = this._localValue !== null && this._rawPct != null ? this._rawPct : (volume / max) * 100;
      slider.style.setProperty("--vs-pct", clamp(pct, 0, 100));
      slider.setAttribute("aria-valuenow", String(Math.round(volume)));
      slider.setAttribute("aria-valuetext", `${Math.round(volume)} %`);
      text = `${Math.round(volume)} %`;
    }
    if (muted) text += " · Muted";
    this._els.value.textContent = stateObj ? text : "Entity not found";
    slider.setAttribute("aria-valuemax", String(max));
    slider.setAttribute("aria-label", this._els.name.textContent);
    if (disabled) slider.setAttribute("aria-disabled", "true");
    else slider.removeAttribute("aria-disabled");

    // Icon follows the selected value, relative to the slider's range.
    const level = volume ? volume / max : 0;
    let icon = "mdi:volume-high";
    if (!stateObj || DISABLED_STATES.includes(stateObj.state) || muted) icon = "mdi:volume-off";
    else if (level <= 0) icon = "mdi:volume-variant-off";
    else if (level < 1 / 3) icon = "mdi:volume-low";
    else if (level < 2 / 3) icon = "mdi:volume-medium";
    iconEl.icon = icon;
    iconEl.setAttribute("icon", icon);
  }

  _stateText(stateObj) {
    return this._hass?.formatEntityState ? this._hass.formatEntityState(stateObj) : stateObj.state;
  }

  // ---------- Slider interaction ----------

  _isDisabled() {
    const stateObj = this._stateObj();
    return !stateObj || DISABLED_STATES.includes(stateObj.state);
  }

  _valueFromEvent(e) {
    const rect = this._els.slider.getBoundingClientRect();
    const frac =
      this._orientation === "vertical"
        ? (rect.bottom - e.clientY) / rect.height
        : (e.clientX - rect.left) / rect.width;
    // The fill follows the finger exactly; only the value (shown and sent) is rounded.
    this._rawPct = clamp(frac, 0, 1) * 100;
    return this._snap(clamp(frac, 0, 1) * this._config.max);
  }

  _snap(volume) {
    return clamp(Math.round(volume / STEP) * STEP, 0, this._config.max);
  }

  _onPointerDown(e) {
    if (this._isDisabled() || e.button > 0) return;
    this._dragging = true;
    this._timerBeforeDrag = this._sendTimer;
    this._els.slider.setPointerCapture?.(e.pointerId);
    this._els.container.classList.add("dragging");
    this._downX = e.clientX;
    this._downY = e.clientY;
    this._moved = false;
    const value = this._valueFromEvent(e);
    this._dragHaptics(this._rawPct, true);
    this._setLocal(value);
  }

  _onPointerMove(e) {
    if (!this._dragging) return;
    if (Math.hypot(e.clientX - this._downX, e.clientY - this._downY) > 6) this._moved = true;
    const value = this._valueFromEvent(e);
    this._dragHaptics(this._rawPct);
    this._setLocal(value);
  }

  _onPointerUp(e) {
    if (!this._dragging) return;
    this._dragging = false;
    this._els.slider.releasePointerCapture?.(e.pointerId);
    this._els.container.classList.remove("dragging");
    if (e.type === "pointerup") {
      this._setLocal(this._valueFromEvent(e));
      // A tap (no drag) sets the volume right away.
      if (!this._moved) this._flush();
    } else if (!this._timerBeforeDrag) {
      // The browser took the gesture over (e.g. a vertical swipe scrolls the page):
      // don't change the volume.
      clearTimeout(this._sendTimer);
      this._sendTimer = null;
      this._clearPending();
      this._update();
    }
  }

  _onKeyDown(e) {
    if (this._isDisabled()) return;
    const max = this._config.max;
    const current = this._localValue ?? this._haVolume(this._stateObj()) ?? 0;
    const next = {
      ArrowUp: current + STEP,
      ArrowRight: current + STEP,
      ArrowDown: current - STEP,
      ArrowLeft: current - STEP,
      PageUp: current + STEP * 10,
      PageDown: current - STEP * 10,
      Home: 0,
      End: max,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    this._rawPct = null;
    this._setLocal(this._snap(next));
  }

  // Show the new value at once; send it once the user has paused for the debounce time.
  _setLocal(volume) {
    // Same value as already scheduled or sent: nothing to do.
    if (volume === this._localValue && (this._sendTimer || this._sentValue === volume)) {
      this._render(volume, false); // the fill still follows the finger between whole numbers
      return;
    }
    this._localValue = volume;
    clearTimeout(this._pendingTimer);
    this._pendingTimer = null;
    this._render(volume, false);
    clearTimeout(this._sendTimer);
    this._sendTimer = setTimeout(() => this._flush(), DEBOUNCE);
  }

  // Called with the raw finger position (0–100 % of the slider) on every move.
  // Zones are tenths of the slider; the zone only changes once the finger is TICK_HYSTERESIS
  // past a mark, so wobbling on a mark gives one tick, not a burst. Skipping several marks
  // in one move gives one tick. Reaching an end gives one "medium" until you leave it.
  _dragHaptics(pct, start = false) {
    if (start) {
      this._tickZone = Math.floor(pct / TICK_ZONE);
      this._atEnd = pct <= 0 || pct >= 100;
      return;
    }
    const atEnd = pct <= 0 || pct >= 100;
    if (atEnd && !this._atEnd) {
      this._atEnd = true;
      this._tickZone = Math.floor(pct / TICK_ZONE);
      this._fireHaptic("medium");
      return;
    }
    this._atEnd = atEnd;
    const zone = this._tickZone;
    const lower = zone * TICK_ZONE - TICK_HYSTERESIS;
    const upper = (zone + 1) * TICK_ZONE + TICK_HYSTERESIS;
    if (pct < lower || pct > upper) {
      this._tickZone = Math.floor(pct / TICK_ZONE);
      if (!atEnd) this._fireHaptic("selection");
    }
  }

  _fireHaptic(type) {
    if (this._hass?.vibrate === false) return; // Profile → Vibrate is off
    const now = performance.now();
    if (this._lastHaptic && now - this._lastHaptic < TICK_MIN_GAP && type === "selection") return;
    this._lastHaptic = now;
    window.dispatchEvent(new CustomEvent("haptic", { detail: type }));
  }

  _flush() {
    clearTimeout(this._sendTimer);
    this._sendTimer = null;
    const volume = this._localValue;
    if (volume === null || !this._hass) return;
    if (volume !== this._sentValue || Math.abs((this._haVolume(this._stateObj()) ?? -1) - volume) >= 0.6) {
      this._sentValue = volume;
      this._hass
        .callService("media_player", "volume_set", {
          entity_id: this._config.entity,
          volume_level: Math.round(volume * 10) / 1000,
        })
        .catch((err) => {
          console.error("volume-slider-card: volume_set failed", err);
          this._clearPending();
          this._update();
        });
    }
    // Keep showing our value until HA reports it, but not forever.
    clearTimeout(this._pendingTimer);
    this._pendingTimer = setTimeout(() => {
      if (this._dragging || this._sendTimer) return;
      this._clearPending();
      this._update();
    }, PENDING_TIMEOUT);
  }

  _clearPending() {
    this._localValue = null;
    this._rawPct = null;
    this._sentValue = null;
    clearTimeout(this._pendingTimer);
    this._pendingTimer = null;
    this._els?.container.classList.remove("changing");
  }

  // ---------- Icon: tap = mute, hold = more-info ----------

  _onIconDown(e) {
    if (e.button > 0) return;
    this._els.icon.classList.add("pressed");
    this._held = false;
    clearTimeout(this._holdTimer);
    this._holdTimer = setTimeout(() => {
      this._held = true;
      this._els.icon.classList.remove("pressed");
      this._fireHaptic("medium");
      this._moreInfo();
    }, HOLD_TIME);
  }

  _onIconUp() {
    if (!this._els.icon.classList.contains("pressed") && !this._held) return;
    clearTimeout(this._holdTimer);
    this._els.icon.classList.remove("pressed");
    if (!this._held) this._toggleMute();
    this._held = false;
  }

  _onIconCancel() {
    clearTimeout(this._holdTimer);
    this._els.icon.classList.remove("pressed");
  }

  _toggleMute() {
    const stateObj = this._stateObj();
    if (!stateObj || DISABLED_STATES.includes(stateObj.state)) return;
    const features = stateObj.attributes.supported_features ?? 0;
    if (!(features & SUPPORT_VOLUME_MUTE)) {
      this._moreInfo();
      return;
    }
    this._fireHaptic("light");
    this._hass.callService("media_player", "volume_mute", {
      entity_id: this._config.entity,
      is_volume_muted: !stateObj.attributes.is_volume_muted,
    });
  }

  _moreInfo() {
    this.dispatchEvent(
      new CustomEvent("hass-more-info", {
        bubbles: true,
        composed: true,
        detail: { entityId: this._config.entity },
      })
    );
  }
}

if (!customElements.get("volume-slider-card")) {
  customElements.define("volume-slider-card", VolumeSliderCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "volume-slider-card",
    name: "Volume Slider",
    description: "A volume slider for a media player, with a maximum and theme colors.",
    preview: true,
    documentationURL: "https://github.com/MatthiasWunsch/ha-volume-slider",
  });
  console.info(`%c VOLUME-SLIDER-CARD %c ${VERSION} `, "color:#fff;background:#03a9f4;font-weight:700", "");
}
