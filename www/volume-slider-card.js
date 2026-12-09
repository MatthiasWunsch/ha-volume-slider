/**
 * Volume Slider Card for Home Assistant
 *
 * A volume slider for one media player. The whole card is the slider: icon, name, state
 * and value sit inside it. Horizontal, 1 row × 6 columns by default; resizable, also
 * vertical. Colors come from the theme (its slider color when active, its inactive color
 * otherwise). Sets the volume while you drag (debounced: 100 ms down or slowly up, 300 ms
 * fast up); a tap sets it at once.
 * While you drag, a marker follows your finger and the fill shows the player's actual volume.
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

const VERSION = "2.0.0";

// Debounce during a drag (a tap sends at once), by direction and speed of the change:
// turning down, or up slowly, sends quickly; turning up fast waits a bit longer.
const DEBOUNCE_QUICK = 100; // ms: volume down, or volume up at ≤ FAST_UP_SPEED
const DEBOUNCE_FAST_UP = 300; // ms: volume up faster than FAST_UP_SPEED
const FAST_UP_SPEED = 4; // % volume per second
const SPEED_WINDOW = 300; // ms of recent movement the speed is measured over

// Fill animation: it eases toward its target at a rate per second (exponential approach).
// While the debounce runs it creeps toward the marker (it's responding), once the volume
// is sent it catches up fast.
const FILL_RATE_CREEP = 0.9; // ~9 % of the gap in 100 ms, ~24 % in 300 ms
const FILL_RATE_FAST = 14; // ~75 % of the gap in 100 ms
const PENDING_TIMEOUT = 3000; // ms we keep showing our value while HA catches up
const HOLD_TIME = 500; // ms on the icon that opens more-info
const STEP = 1; // % volume per keyboard step and drag snap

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
    /* Position is animated in JS (_animateFill): slow creep during the debounce, fast after. */
    transition: background-color var(--vs-dur) var(--vs-ease);
    pointer-events: none;
  }
  .horizontal .fill {
    top: 0; bottom: 0; left: 0;
    width: calc(var(--vs-fill-pct) * 1%);
  }
  .vertical .fill {
    left: 0; right: 0; bottom: 0;
    height: calc(var(--vs-fill-pct) * 1%);
  }
  /* The edge of the fill: a solid bar that grows and glows while you drag. */
  .edge {
    position: absolute;
    border-radius: 2px;
    background: var(--vs-color);
    pointer-events: none;
    transition: left var(--vs-dur) var(--vs-ease), bottom var(--vs-dur) var(--vs-ease),
      height var(--vs-dur) var(--vs-ease), width var(--vs-dur) var(--vs-ease),
      box-shadow var(--vs-dur) var(--vs-ease), opacity var(--vs-dur) var(--vs-ease);
  }
  .horizontal .edge {
    top: 50%;
    width: 3px;
    height: 44%;
    transform: translate(-50%, -50%);
    left: clamp(4px, calc(var(--vs-pct) * 1%), calc(100% - 4px));
  }
  .vertical .edge {
    left: 50%;
    height: 3px;
    width: 44%;
    transform: translate(-50%, 50%);
    bottom: clamp(4px, calc(var(--vs-pct) * 1%), calc(100% - 4px));
  }
  /* The fill shows the player's volume and glides there; the edge follows the finger. */
  .dragging .edge {
    transition-duration: 0ms, 0ms, var(--vs-dur), var(--vs-dur), var(--vs-dur), var(--vs-dur);
  }
  .horizontal.dragging .edge { height: 72%; }
  .vertical.dragging .edge { width: 72%; }
  .dragging .edge {
    box-shadow: 0 0 14px 2px color-mix(in srgb, var(--vs-color) 55%, transparent);
  }
  /* Sent, waiting for the player to confirm: the edge breathes. */
  .pending:not(.dragging) .edge {
    animation: vs-breathe 1.1s var(--vs-ease) infinite;
  }
  @keyframes vs-breathe {
    50% { opacity: 0.3; }
  }
  /* At rest the fill speaks for itself; the edge shows up while you drag. */
  .edge { opacity: 0; }
  .dragging .edge, .pending .edge { opacity: 1; }
  .disabled .edge { display: none; }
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
    align-items: stretch;
    gap: 8px;
    padding: 10px 12px;
  }
  .vertical .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .horizontal .top {
    display: contents;
  }
  .vertical .text { flex: none; }
  .horizontal .icon { order: 0; }
  .horizontal .text { order: 1; }
  .horizontal .value { order: 2; }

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
    flex: 1;
  }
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
    font-size: var(--ha-font-size-l, 16px);
    font-weight: var(--rf-number-weight, var(--ha-font-weight-bold, 700));
    letter-spacing: var(--rf-number-tracking, 0);
    font-variant-numeric: tabular-nums;
    color: var(--primary-text-color);
    white-space: nowrap;
    transform-origin: right center;
    transition: transform var(--vs-dur) var(--vs-ease), color var(--vs-dur) var(--vs-ease);
  }
  .value .unit {
    font-size: 0.75em;
    font-weight: var(--ha-font-weight-normal, 400);
    color: var(--secondary-text-color);
    margin-left: 1px;
  }
  .dragging .value {
    transform: scale(1.6);
    color: var(--vs-color);
  }
  .inactive .value { color: var(--secondary-text-color); }
  .inactive.dragging .value { color: var(--primary-text-color); }
  .vertical .value { font-size: var(--ha-font-size-xl, 20px); }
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
    this._shownValue = null; // number currently on screen (for the count animation)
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
            <div class="edge"></div>
          </div>
          <div class="content">
            <div class="top">
              <div class="icon" role="button" tabindex="0"><ha-icon></ha-icon></div>
              <div class="value"></div>
            </div>
            <div class="text">
              <div class="name"></div>
              <div class="state"></div>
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
      state: root.querySelector(".state"),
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
    const { container, name, state } = this._els;

    if (!stateObj) {
      container.classList.add("inactive", "disabled");
      name.textContent = this._config.name ?? this._config.entity;
      state.textContent = "Entity not found";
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

    let stateText = this._hass.formatEntityState ? this._hass.formatEntityState(stateObj) : stateObj.state;
    if (stateObj.attributes.is_volume_muted) stateText += " · Muted";
    state.textContent = stateText;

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

    container.classList.toggle("pending", this._localValue !== null && !this._dragging);

    // Fill: heads for the chosen value (creeping during the debounce, fast once sent),
    // otherwise shows what the player reports. Edge and number: what the user is choosing.
    const haVol = this._haVolume(stateObj);
    const fillTarget = this._localValue ?? haVol ?? volume ?? 0;
    this._fillTarget = clamp((fillTarget / max) * 100, 0, 100);
    this._animateFill();

    if (volume === null || volume === undefined) {
      slider.style.setProperty("--vs-pct", 0);
      slider.removeAttribute("aria-valuenow");
      this._setShownValue(null);
    } else {
      slider.style.setProperty("--vs-pct", clamp((volume / max) * 100, 0, 100));
      slider.setAttribute("aria-valuenow", String(Math.round(volume)));
      slider.setAttribute("aria-valuetext", `${Math.round(volume)} %`);
      // Count to the new value when it changes on its own; follow the finger directly.
      this._setShownValue(Math.round(volume), !this._dragging && this._localValue === null);
    }
    slider.setAttribute("aria-valuemax", String(max));
    slider.setAttribute("aria-label", this._els.name.textContent);
    if (disabled) slider.setAttribute("aria-disabled", "true");
    else slider.removeAttribute("aria-disabled");

    // Icon follows the level, like a speaker's own display.
    let icon = "mdi:volume-high";
    if (!stateObj || DISABLED_STATES.includes(stateObj.state)) icon = "mdi:speaker-off";
    else if (muted) icon = "mdi:volume-off";
    else if (!volume) icon = "mdi:volume-low";
    else if (volume < 34) icon = "mdi:volume-low";
    else if (volume < 67) icon = "mdi:volume-medium";
    iconEl.icon = icon;
    iconEl.setAttribute("icon", icon);
  }

  _animateFill() {
    if (this._fillFrame) return;
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (this._fillPos === undefined) this._fillPos = this._fillTarget;
      const rate = this._sendTimer ? FILL_RATE_CREEP : FILL_RATE_FAST;
      const gap = this._fillTarget - this._fillPos;
      this._fillPos = Math.abs(gap) < 0.05 ? this._fillTarget : this._fillPos + gap * (1 - Math.exp(-rate * dt));
      this._els.slider.style.setProperty("--vs-fill-pct", this._fillPos.toFixed(2));
      this._fillFrame = this._fillPos === this._fillTarget ? null : requestAnimationFrame(step);
    };
    this._fillFrame = requestAnimationFrame(step);
  }

  _setShownValue(target, animate = false) {
    const valueEl = this._els.value;
    const write = (v) => {
      valueEl.innerHTML = v === null ? `–<span class="unit">%</span>` : `${v}<span class="unit">%</span>`;
    };
    cancelAnimationFrame(this._countFrame);
    const from = this._shownValue;
    this._shownValue = target;
    if (!animate || from === null || target === null || from === target) {
      write(target);
      return;
    }
    const start = performance.now();
    const duration = 420;
    const tick = (now) => {
      const t = clamp((now - start) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      write(Math.round(from + (target - from) * eased));
      if (t < 1) this._countFrame = requestAnimationFrame(tick);
    };
    this._countFrame = requestAnimationFrame(tick);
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
    this._lastTick = null;
    this._samples = [];
    this._downX = e.clientX;
    this._downY = e.clientY;
    this._moved = false;
    this._setLocal(this._valueFromEvent(e));
  }

  _onPointerMove(e) {
    if (!this._dragging) return;
    if (Math.hypot(e.clientX - this._downX, e.clientY - this._downY) > 6) this._moved = true;
    this._setLocal(this._valueFromEvent(e));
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
    this._setLocal(this._snap(next));
  }

  // Show the new value at once; send it once the user has paused for the debounce time.
  _setLocal(volume) {
    if (volume === this._localValue && this._sendTimer) return;
    const delay = this._debounceFor(volume);
    this._haptics(volume);
    this._localValue = volume;
    clearTimeout(this._pendingTimer);
    this._pendingTimer = null;
    this._render(volume, false);
    clearTimeout(this._sendTimer);
    this._sendTimer = setTimeout(() => this._flush(), delay);
  }

  // Up = above the player's current volume. Speed = how fast the value moved over the
  // last SPEED_WINDOW ms, in % volume per second.
  _debounceFor(volume) {
    const now = performance.now();
    this._samples = (this._samples ?? []).filter((s) => now - s.t <= SPEED_WINDOW);
    this._samples.push({ t: now, v: volume });
    const first = this._samples[0];
    const dt = (now - first.t) / 1000;
    const speed = dt > 0 ? Math.abs(volume - first.v) / dt : 0;
    const reference = this._haVolume(this._stateObj()) ?? this._sentValue ?? volume;
    const up = volume > reference;
    this._lastDebounce = up && speed > FAST_UP_SPEED ? DEBOUNCE_FAST_UP : DEBOUNCE_QUICK;
    return this._lastDebounce;
  }

  // A light tick every tenth of the slider and at both ends (Companion App).
  _haptics(volume) {
    const tenth = Math.floor((volume / this._config.max) * 10 + 1e-9);
    if (this._lastTick !== null && this._lastTick !== undefined && tenth !== this._lastTick) {
      const atEnd = volume <= 0 || volume >= this._config.max;
      this._fireHaptic(atEnd ? "medium" : "selection");
    }
    this._lastTick = tenth;
  }

  _fireHaptic(type) {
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
    if (!this._dragging) this._els.container.classList.add("pending");
  }

  _clearPending() {
    this._localValue = null;
    this._sentValue = null;
    clearTimeout(this._pendingTimer);
    this._pendingTimer = null;
    this._els?.container.classList.remove("pending");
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
