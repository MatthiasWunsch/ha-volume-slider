/**
 * Volume Slider Card for Home Assistant
 *
 * A large volume slider for one media player. It fills whatever space the card gets
 * (e.g. 6 rows in a sections view), uses the theme's colors, dims when the player is
 * inactive, can be capped at a maximum volume and sets the volume while you drag,
 * debounced (0.8 s by default).
 *
 *   type: custom:volume-slider-card
 *   entity: media_player.living_room
 *   name: Living room        # optional, default: the entity's name
 *   max: 50                  # optional, slider end = 50 % volume (default 100)
 *   step: 1                  # optional, in % volume (default 1)
 *   debounce: 800            # optional, ms of quiet before the volume is sent (default 800)
 *   orientation: auto        # optional: auto | vertical | horizontal (default auto)
 *   color: primary           # optional: theme color name or any CSS color
 *
 * No build step: plain web component, no dependencies.
 */

const VERSION = "1.0.0";

const DEFAULTS = {
  max: 100,
  step: 1,
  debounce: 800,
  orientation: "auto",
};

// States in which the player counts as inactive (dimmed, theme's inactive color).
const INACTIVE_STATES = ["off", "standby", "unavailable", "unknown"];
// States in which the slider can't be used at all.
const DISABLED_STATES = ["unavailable", "unknown"];

// How long we keep showing the value we sent while waiting for HA to report it back.
const PENDING_TIMEOUT = 3000;

// Color names HA's ui_color selector returns; they map to theme variables.
const THEME_COLORS = new Set([
  "primary", "accent", "disabled", "red", "pink", "purple", "deep-purple", "indigo",
  "blue", "light-blue", "cyan", "teal", "green", "light-green", "lime", "yellow",
  "amber", "orange", "deep-orange", "brown", "light-grey", "grey", "dark-grey",
  "blue-grey", "black", "white",
]);

const cssColor = (color) =>
  THEME_COLORS.has(color) ? `var(--${color}-color)` : color;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const STYLE = `
  :host {
    display: block;
    height: 100%;
  }
  ha-card {
    height: 100%;
    box-sizing: border-box;
    overflow: hidden;
  }
  .container {
    --vs-color: var(--state-media_player-active-color, var(--state-active-color, var(--primary-color)));
    --vs-inactive-color: var(--state-media_player-inactive-color, var(--state-inactive-color, var(--disabled-color, #bdbdbd)));
    --vs-radius: var(--control-slider-border-radius, var(--ha-card-border-radius, 12px));
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    min-height: 0;
    box-sizing: border-box;
    padding: 12px;
  }
  .container.inactive {
    --vs-color: var(--vs-inactive-color);
  }
  .header {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: none;
    cursor: pointer;
  }
  .icon {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    color: var(--vs-color);
    position: relative;
    --mdc-icon-size: 22px;
  }
  .icon::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--vs-color);
    opacity: 0.2;
  }
  .icon > * {
    position: relative;
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }
  .name {
    font-size: var(--ha-font-size-m, 14px);
    font-weight: var(--ha-font-weight-medium, 500);
    line-height: 20px;
    color: var(--primary-text-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .state {
    font-size: var(--ha-font-size-s, 12px);
    line-height: 16px;
    color: var(--secondary-text-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .value {
    flex: none;
    font-size: var(--ha-font-size-xl, 20px);
    font-weight: var(--ha-font-weight-medium, 500);
    font-variant-numeric: tabular-nums;
    color: var(--primary-text-color);
    white-space: nowrap;
  }
  .value .unit {
    font-size: 0.6em;
    color: var(--secondary-text-color);
    margin-left: 1px;
  }
  .inactive .value {
    color: var(--secondary-text-color);
  }

  /* Tall card: header stacks, value moves to the top line. */
  .vertical .header {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  .vertical .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .slider {
    position: relative;
    flex: 1;
    min-height: 36px;
    border-radius: var(--vs-radius);
    overflow: hidden;
    cursor: pointer;
    outline: none;
    touch-action: none;
    -webkit-tap-highlight-color: transparent;
    user-select: none;
  }
  .slider:focus-visible {
    box-shadow: 0 0 0 2px var(--vs-color);
  }
  .slider .bg {
    position: absolute;
    inset: 0;
    background: var(--vs-color);
    opacity: 0.2;
  }
  .slider .fill {
    position: absolute;
    background: var(--vs-color);
    transition: height 180ms ease-in-out, width 180ms ease-in-out, background-color 180ms;
  }
  .slider.dragging .fill {
    transition: none;
  }
  .vertical .slider .fill {
    left: 0; right: 0; bottom: 0;
    height: calc(var(--vs-pct) * 1%);
  }
  /* Small handle bar at the edge of the fill, as on HA's own sliders. */
  .slider .handle {
    position: absolute;
    background: var(--vs-handle-color, #fff);
    border-radius: 2px;
    opacity: 0.9;
    pointer-events: none;
    transition: bottom 180ms ease-in-out, left 180ms ease-in-out;
  }
  .slider.dragging .handle {
    transition: none;
  }
  .vertical .slider .handle {
    left: 50%;
    width: 36px;
    max-width: 40%;
    height: 4px;
    transform: translate(-50%, 50%);
    bottom: clamp(8px, calc(var(--vs-pct) * 1% - 8px), calc(100% - 8px));
  }
  /* Wide card: the whole card is the slider; icon, name, state and value sit inside it
     (like a big slider). A lighter fill keeps the text readable. */
  .horizontal.container {
    position: relative;
    padding: 0;
  }
  .horizontal .slider {
    position: absolute;
    inset: 0;
    min-height: 0;
    border-radius: var(--ha-card-border-radius, 12px);
    touch-action: pan-y;
  }
  .horizontal .slider:focus-visible {
    box-shadow: inset 0 0 0 2px var(--vs-color);
  }
  .horizontal .slider .bg {
    opacity: 0.12;
  }
  .horizontal .slider .fill {
    top: 0; bottom: 0; left: 0;
    width: calc(var(--vs-pct) * 1%);
    opacity: 0.45;
  }
  .horizontal .slider .handle {
    top: 50%;
    height: 50%;
    max-height: 32px;
    width: 4px;
    background: var(--vs-color);
    opacity: 1;
    transform: translate(-50%, -50%);
    left: clamp(6px, calc(var(--vs-pct) * 1% - 6px), calc(100% - 6px));
  }
  .horizontal .header {
    position: relative;
    z-index: 1;
    flex-direction: row;
    height: 100%;
    padding: 0 16px 0 12px;
    gap: 12px;
    pointer-events: none;
  }
  .horizontal .top {
    display: contents;
  }
  .horizontal .header .icon { order: 0; pointer-events: auto; cursor: pointer; }
  .horizontal .header .text { order: 1; }
  .horizontal .header .value { order: 2; }
  .horizontal .icon::before {
    background: var(--card-background-color, #fff);
    opacity: 0.7;
  }
  .disabled .slider {
    cursor: not-allowed;
    opacity: 0.5;
  }
  .disabled .slider .handle {
    display: none;
  }
  .warning {
    display: block;
    padding: 16px;
    color: var(--error-color, #db4437);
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
    this._orientation = "vertical";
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
          selector: { number: { min: 1, max: 100, step: 1, mode: "slider", unit_of_measurement: "%" } },
        },
        {
          type: "grid",
          name: "",
          schema: [
            {
              name: "orientation",
              selector: {
                select: {
                  mode: "dropdown",
                  options: [
                    { value: "auto", label: "Automatic" },
                    { value: "vertical", label: "Vertical" },
                    { value: "horizontal", label: "Horizontal" },
                  ],
                },
              },
            },
            { name: "color", selector: { ui_color: {} } },
            { name: "step", selector: { number: { min: 1, max: 10, step: 1, mode: "box", unit_of_measurement: "%" } } },
            { name: "debounce", selector: { number: { min: 0, max: 5000, step: 100, mode: "box", unit_of_measurement: "ms" } } },
          ],
        },
      ],
      computeLabel: (schema) =>
        ({
          entity: "Media player",
          name: "Name (optional)",
          max: "Maximum volume",
          orientation: "Orientation",
          color: "Color",
          step: "Step",
          debounce: "Debounce",
        })[schema.name],
      computeHelper: (schema) =>
        ({
          max: "The slider's end. With 50, a full slider sets the volume to 50 %.",
          debounce: "How long the slider waits after the last change before it sets the volume.",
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
    const max = Number(config.max ?? DEFAULTS.max);
    if (!(max > 0 && max <= 100)) {
      throw new Error("max must be between 1 and 100.");
    }
    const orientation = config.orientation ?? DEFAULTS.orientation;
    if (!["auto", "vertical", "horizontal"].includes(orientation)) {
      throw new Error("orientation must be auto, vertical or horizontal.");
    }
    this._config = {
      ...config,
      max,
      step: Math.max(0.1, Number(config.step ?? DEFAULTS.step)),
      debounce: Math.max(0, Number(config.debounce ?? DEFAULTS.debounce)),
      orientation,
    };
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

  // Sections view: default 6 rows tall, a quarter of the section wide; resizable.
  // Wide and short (e.g. 1 row, full width) turns into the horizontal slider.
  getGridOptions() {
    return { rows: 6, columns: 3, min_rows: 1, min_columns: 3 };
  }

  // Masonry view.
  getCardSize() {
    return 6;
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
          <div class="header">
            <div class="top">
              <div class="icon"></div>
              <div class="value"></div>
            </div>
            <div class="text">
              <div class="name"></div>
              <div class="state"></div>
            </div>
          </div>
          <div class="slider" role="slider" tabindex="0" aria-valuemin="0">
            <div class="bg"></div>
            <div class="fill"></div>
            <div class="handle"></div>
          </div>
        </div>
      </ha-card>
    `;
    this._els = {
      container: root.querySelector(".container"),
      header: root.querySelector(".header"),
      icon: root.querySelector(".icon"),
      name: root.querySelector(".name"),
      state: root.querySelector(".state"),
      value: root.querySelector(".value"),
      slider: root.querySelector(".slider"),
    };

    // Prefer HA's state icon (follows the entity's icon and state); fall back to ha-icon.
    const iconEl = document.createElement(customElements.get("ha-state-icon") ? "ha-state-icon" : "ha-icon");
    this._els.icon.appendChild(iconEl);
    this._els.iconEl = iconEl;

    const { slider, header } = this._els;
    slider.addEventListener("pointerdown", (e) => this._onPointerDown(e));
    slider.addEventListener("pointermove", (e) => this._onPointerMove(e));
    slider.addEventListener("pointerup", (e) => this._onPointerUp(e));
    slider.addEventListener("pointercancel", (e) => this._onPointerUp(e));
    slider.addEventListener("keydown", (e) => this._onKeyDown(e));
    header.addEventListener("click", () => this._moreInfo());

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

  _update() {
    if (!this._built || !this._hass || !this._config) return;
    const stateObj = this._stateObj();
    const { container, name, state, value, slider, iconEl } = this._els;

    if (!stateObj) {
      container.classList.add("inactive", "disabled");
      name.textContent = this._config.name ?? this._config.entity;
      state.textContent = "Entity not found";
      value.innerHTML = "";
      slider.style.setProperty("--vs-pct", 0);
      slider.setAttribute("aria-disabled", "true");
      return;
    }

    const st = stateObj.state;
    const inactive = INACTIVE_STATES.includes(st);
    const disabled = DISABLED_STATES.includes(st);
    container.classList.toggle("inactive", inactive);
    container.classList.toggle("disabled", disabled);

    // Theme color: config color, else HA's state color for this media player state.
    if (this._config.color) {
      container.style.setProperty("--vs-color", inactive ? "var(--vs-inactive-color)" : cssColor(this._config.color));
    } else if (!inactive) {
      container.style.setProperty(
        "--vs-color",
        `var(--state-media_player-${st}-color, var(--state-media_player-active-color, var(--state-active-color, var(--primary-color))))`
      );
    } else {
      container.style.removeProperty("--vs-color");
    }

    name.textContent = this._config.name || stateObj.attributes.friendly_name || this._config.entity;

    let stateText = this._hass.formatEntityState ? this._hass.formatEntityState(stateObj) : st;
    if (stateObj.attributes.is_volume_muted) stateText += " · Muted";
    state.textContent = stateText;

    // Icon
    if (iconEl.localName === "ha-state-icon") {
      iconEl.hass = this._hass;
      iconEl.stateObj = stateObj;
    } else {
      iconEl.icon = stateObj.attributes.icon || (stateObj.attributes.is_volume_muted ? "mdi:volume-off" : "mdi:speaker");
    }

    // Drop the locally held value once HA reports it (or after a timeout).
    const haVol = this._haVolume(stateObj);
    if (!this._dragging && !this._sendTimer && this._localValue !== null && haVol !== null) {
      if (Math.abs(haVol - this._localValue) < 0.6) this._clearPending();
    }

    const shown = this._localValue ?? haVol;
    this._render(shown, disabled);
  }

  _render(volume, disabled) {
    const { value, slider } = this._els;
    const max = this._config.max;
    if (volume === null || volume === undefined) {
      value.innerHTML = `–<span class="unit">%</span>`;
      slider.style.setProperty("--vs-pct", 0);
      slider.removeAttribute("aria-valuenow");
    } else {
      const pct = clamp((volume / max) * 100, 0, 100);
      value.innerHTML = `${Math.round(volume)}<span class="unit">%</span>`;
      slider.style.setProperty("--vs-pct", pct);
      slider.setAttribute("aria-valuenow", String(Math.round(volume)));
      slider.setAttribute("aria-valuetext", `${Math.round(volume)} %`);
    }
    slider.setAttribute("aria-valuemax", String(max));
    slider.setAttribute("aria-label", this._els.name.textContent);
    if (disabled) slider.setAttribute("aria-disabled", "true");
    else slider.removeAttribute("aria-disabled");
  }

  // ---------- Interaction ----------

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
    return this._snap(clamp(frac, 0, 1) * this._config.max);
  }

  _snap(volume) {
    const { step, max } = this._config;
    return clamp(Math.round(volume / step) * step, 0, max);
  }

  _onPointerDown(e) {
    if (this._isDisabled() || e.button > 0) return;
    this._dragging = true;
    this._timerBeforeDrag = this._sendTimer;
    this._els.slider.setPointerCapture?.(e.pointerId);
    this._els.slider.classList.add("dragging");
    this._setLocal(this._valueFromEvent(e));
  }

  _onPointerMove(e) {
    if (!this._dragging) return;
    this._setLocal(this._valueFromEvent(e));
  }

  _onPointerUp(e) {
    if (!this._dragging) return;
    this._dragging = false;
    this._els.slider.releasePointerCapture?.(e.pointerId);
    this._els.slider.classList.remove("dragging");
    if (e.type === "pointerup") {
      this._setLocal(this._valueFromEvent(e));
    } else if (!this._timerBeforeDrag) {
      // The browser took the gesture over (e.g. a vertical swipe on a horizontal slider
      // scrolls the page): don't change the volume.
      clearTimeout(this._sendTimer);
      this._sendTimer = null;
      this._clearPending();
      this._update();
    }
  }

  _onKeyDown(e) {
    if (this._isDisabled()) return;
    const { step, max } = this._config;
    const current = this._localValue ?? this._haVolume(this._stateObj()) ?? 0;
    let next;
    switch (e.key) {
      case "ArrowUp":
      case "ArrowRight":
        next = current + step;
        break;
      case "ArrowDown":
      case "ArrowLeft":
        next = current - step;
        break;
      case "PageUp":
        next = current + step * 10;
        break;
      case "PageDown":
        next = current - step * 10;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = max;
        break;
      default:
        return;
    }
    e.preventDefault();
    this._setLocal(this._snap(next));
  }

  // Show the new value at once; send it once the user has paused for `debounce` ms.
  _setLocal(volume) {
    if (volume === this._localValue && this._sendTimer) return;
    this._localValue = volume;
    clearTimeout(this._pendingTimer);
    this._pendingTimer = null;
    this._render(volume, false);
    clearTimeout(this._sendTimer);
    this._sendTimer = setTimeout(() => this._flush(), this._config.debounce);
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
    this._sentValue = null;
    clearTimeout(this._pendingTimer);
    this._pendingTimer = null;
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
    description: "A large volume slider for a media player, with a maximum and debounced updates.",
    preview: true,
    documentationURL: "https://github.com/MatthiasWunsch/ha-volume-slider",
  });
  console.info(`%c VOLUME-SLIDER-CARD %c ${VERSION} `, "color:#fff;background:#03a9f4;font-weight:700", "");
}
