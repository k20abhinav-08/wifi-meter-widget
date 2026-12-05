/**
 * WiFi Meter Widget — Interactive Web Visual Demo
 * Mirrors the geometry, colors, 200ms polling cadence, 60fps easing,
 * 5-band conical "flowing electricity" gradient, and utilization/status logic
 * from wifi_meter.py without modifying any desktop source files.
 */

(() => {
  "use strict";

  // ----------------------------------------------------------------------
  // Configuration (exact constants from wifi_meter.py)
  // ----------------------------------------------------------------------
  const WIDGET_SIZE = 420;
  const POLL_INTERVAL_MS = 200;
  const RING_SCALE_MAX = 70;     // Mbps
  const UTILIZATION_CAP = 80;    // %
  const SMOOTHING = 0.15;        // per 60fps (~16.67ms) frame
  const GLOW_ROTATION_SPEED = 90; // deg/s

  // Qt: START_ANGLE = 225 (CCW from 3 o'clock), SPAN_ANGLE = -270 (CW)
  // Canvas: clockwise from 3 o'clock -> 135 deg start, +270 deg sweep
  const START_ANGLE_RAD = (135 * Math.PI) / 180;
  const SPAN_ANGLE_RAD = (270 * Math.PI) / 180;

  const DOWNLOAD_RGB = { r: 60, g: 170, b: 255 };
  const UPLOAD_RGB = { r: 90, g: 220, b: 120 };
  const TRACK_COLOR = "rgba(255, 255, 255, 0.0706)"; // alpha 18/255

  const STATUS_COLORS = {
    OFFLINE: "rgb(120, 120, 130)",
    IDLE: "rgb(120, 200, 255)",
    GOOD: "rgb(110, 230, 140)",
    HEAVY: "rgb(255, 90, 90)",
  };

  // ----------------------------------------------------------------------
  // Helpers
  // ----------------------------------------------------------------------
  const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rgba = ({ r, g, b }, a = 1) => `rgba(${r}, ${g}, ${b}, ${a})`;

  // ----------------------------------------------------------------------
  // DOM Elements
  // ----------------------------------------------------------------------
  const canvas = document.getElementById("meterCanvas");
  const ctx = canvas.getContext("2d");
  const widgetShell = document.getElementById("widgetShell");
  const desktopStage = document.getElementById("desktopStage");
  const closedOverlay = document.getElementById("closedOverlay");
  const relaunchBtn = document.getElementById("relaunchBtn");
  const resetPosBtn = document.getElementById("resetPosBtn");
  const burstBtn = document.getElementById("burstBtn");
  const presetGrid = document.getElementById("presetGrid");
  const dlSlider = document.getElementById("dlSlider");
  const ulSlider = document.getElementById("ulSlider");
  const dlTargetVal = document.getElementById("dlTargetVal");
  const ulTargetVal = document.getElementById("ulTargetVal");
  const modeTag = document.getElementById("modeTag");

  const widgetStatusDot = document.getElementById("widgetStatusDot");
  const telemetryStatus = document.getElementById("telemetryStatus");
  const telDlDisplay = document.getElementById("telDlDisplay");
  const telDlPct = document.getElementById("telDlPct");
  const telUlDisplay = document.getElementById("telUlDisplay");
  const telUlPct = document.getElementById("telUlPct");
  const telUtil = document.getElementById("telUtil");
  const telUtilFormula = document.getElementById("telUtilFormula");
  const telPhase = document.getElementById("telPhase");

  // ----------------------------------------------------------------------
  // Widget & Simulation State
  // ----------------------------------------------------------------------
  const state = {
    preset: "realistic",
    downloadTarget: 24.0,
    uploadTarget: 12.0,
    downloadDisplay: 0.0,
    uploadDisplay: 0.0,
    glowPhase: 0.0,
    simTime: 0.0,
    burstRemainingS: 0.0,
    burstDl: 0.0,
    burstUl: 0.0,
    isClosed: false,
    dragX: 0,
    dragY: 0,
  };

  // High-DPI canvas scaling
  function resizeCanvasForDPR() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = WIDGET_SIZE * dpr;
    canvas.height = WIDGET_SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resizeCanvasForDPR();
  window.addEventListener("resize", resizeCanvasForDPR);

  // ----------------------------------------------------------------------
  // Derived Values (exact logic from wifi_meter.py)
  // ----------------------------------------------------------------------
  function getUtilization() {
    const dlFrac = clamp(state.downloadDisplay / RING_SCALE_MAX, 0, 1);
    const ulFrac = clamp(state.uploadDisplay / RING_SCALE_MAX, 0, 1);
    const combined = (dlFrac + ulFrac) / 2.0;
    return Math.min(UTILIZATION_CAP, combined * 100.0);
  }

  function getStatus(utilization) {
    if (state.downloadDisplay < 0.05 && state.uploadDisplay < 0.05) {
      return "OFFLINE";
    }
    if (utilization < 30) {
      return "IDLE";
    }
    if (utilization < 70) {
      return "GOOD";
    }
    return "HEAVY";
  }

  // ----------------------------------------------------------------------
  // Network Polling Simulation (every 200ms like psutil)
  // ----------------------------------------------------------------------
  function pollSimulatedNetwork() {
    const intervalS = POLL_INTERVAL_MS / 1000.0;
    state.simTime += intervalS;

    if (state.burstRemainingS > 0) {
      state.burstRemainingS = Math.max(0, state.burstRemainingS - intervalS);
    }

    const t = state.simTime;
    let dl = state.downloadTarget;
    let ul = state.uploadTarget;

    switch (state.preset) {
      case "realistic": {
        // Organic wave + occasional micro-bursts
        const wave1 = Math.sin(t * 0.75) * 14 + Math.sin(t * 1.9) * 7;
        const wave2 = Math.cos(t * 0.55) * 8 + Math.sin(t * 2.6) * 4;
        const spike = Math.sin(t * 0.28) > 0.72 ? 24 : 0;
        dl = clamp(24 + wave1 + spike + (Math.random() - 0.5) * 4, 1.5, 76);
        ul = clamp(12 + wave2 + spike * 0.45 + (Math.random() - 0.5) * 2.5, 0.5, 65);
        break;
      }
      case "offline":
        dl = 0;
        ul = 0;
        break;
      case "idle":
        dl = clamp(6.5 + Math.sin(t * 1.2) * 3.5 + (Math.random() - 0.5) * 1.5, 0.4, 15);
        ul = clamp(2.0 + Math.cos(t * 0.9) * 1.0 + (Math.random() - 0.5) * 0.6, 0.2, 6);
        break;
      case "good":
        dl = clamp(34 + Math.sin(t * 1.1) * 7 + (Math.random() - 0.5) * 3, 18, 50);
        ul = clamp(18 + Math.cos(t * 1.3) * 4 + (Math.random() - 0.5) * 2, 8, 30);
        break;
      case "heavy":
        dl = clamp(66 + Math.sin(t * 2.1) * 6 + (Math.random() - 0.5) * 4, 54, 78);
        ul = clamp(58 + Math.cos(t * 1.8) * 7 + (Math.random() - 0.5) * 4, 42, 74);
        break;
      case "manual":
        dl = parseFloat(dlSlider.value);
        ul = parseFloat(ulSlider.value);
        break;
    }

    if (state.burstRemainingS > 0 && state.preset !== "offline") {
      dl = Math.max(dl, state.burstDl);
      ul = Math.max(ul, state.burstUl);
    }

    state.downloadTarget = dl;
    state.uploadTarget = ul;

    if (state.preset !== "manual") {
      dlSlider.value = dl.toFixed(1);
      ulSlider.value = ul.toFixed(1);
    }
    dlTargetVal.textContent = `${dl.toFixed(1)} Mbps`;
    ulTargetVal.textContent = `${ul.toFixed(1)} Mbps`;
  }

  setInterval(pollSimulatedNetwork, POLL_INTERVAL_MS);

  // ----------------------------------------------------------------------
  // Canvas Drawing (mirrors WifiMeterWidget.paintEvent / _draw_ring / _draw_center)
  // ----------------------------------------------------------------------
  function drawRing(rectX, rectY, rectSize, thickness, value, maxValue, rgb, cx, cy) {
    const radius = rectSize / 2;
    const fraction = clamp(value / maxValue, 0.0, 1.0);

    // Dim background track
    ctx.beginPath();
    ctx.arc(cx, cy, radius, START_ANGLE_RAD, START_ANGLE_RAD + SPAN_ANGLE_RAD, false);
    ctx.strokeStyle = TRACK_COLOR;
    ctx.lineWidth = thickness;
    ctx.lineCap = "butt";
    ctx.stroke();

    if (fraction <= 0.001) {
      return;
    }

    const endAngle = START_ANGLE_RAD + SPAN_ANGLE_RAD * fraction;

    // Flowing "electricity" 5-band conical gradient
    // Qt QConicalGradient rotates CCW with positive angle; Canvas createConicGradient is CW.
    const conicAngleRad = (-state.glowPhase * Math.PI) / 180;
    let strokeGradient;

    if (typeof ctx.createConicGradient === "function") {
      const grad = ctx.createConicGradient(conicAngleRad, cx, cy);
      const dim = rgba(rgb, 40 / 255);
      const bright = `rgba(${Math.min(255, rgb.r + 60)}, ${Math.min(255, rgb.g + 60)}, ${Math.min(255, rgb.b + 60)}, 1)`;
      const bands = 5;
      for (let i = 0; i < bands; i++) {
        const t0 = i / bands;
        const tMid = (i + 0.5) / bands;
        const t1 = (i + 1) / bands;
        grad.addColorStop(t0, dim);
        grad.addColorStop(Math.min(0.999, tMid), bright);
        grad.addColorStop(Math.min(1.0, t1), dim);
      }
      strokeGradient = grad;
    } else {
      strokeGradient = rgba(rgb, 0.9);
    }

    // Primary filled arc
    ctx.beginPath();
    ctx.arc(cx, cy, radius, START_ANGLE_RAD, endAngle, false);
    ctx.strokeStyle = strokeGradient;
    ctx.lineWidth = thickness;
    ctx.lineCap = "butt";
    ctx.stroke();

    // Soft glow overlay
    ctx.beginPath();
    ctx.arc(cx, cy, radius, START_ANGLE_RAD, endAngle, false);
    ctx.strokeStyle = rgba(rgb, 70 / 255);
    ctx.lineWidth = thickness * 1.6;
    ctx.lineCap = "butt";
    ctx.stroke();

    // Crisp redraw on top of glow
    ctx.beginPath();
    ctx.arc(cx, cy, radius, START_ANGLE_RAD, endAngle, false);
    ctx.strokeStyle = strokeGradient;
    ctx.lineWidth = thickness;
    ctx.lineCap = "butt";
    ctx.stroke();
  }

  function drawCenter(cx, cy, radius) {
    const utilization = getUtilization();
    const status = getStatus(utilization);
    const statusColor = STATUS_COLORS[status];

    // Radial backdrop
    const radial = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    radial.addColorStop(0.0, "rgba(25, 27, 32, 0.92)");
    radial.addColorStop(1.0, "rgba(10, 11, 14, 0.92)");

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = radial;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.098)";
    ctx.stroke();

    ctx.textBaseline = "middle";

    // "UTILIZATION" label
    const labelPx = Math.round(radius * 0.16);
    ctx.font = `500 ${labelPx}px "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = "rgb(180, 185, 195)";
    ctx.textAlign = "center";
    if ("letterSpacing" in ctx) {
      ctx.letterSpacing = "1.4px";
    }
    ctx.fillText("UTILIZATION", cx, cy - radius * 0.45);
    if ("letterSpacing" in ctx) {
      ctx.letterSpacing = "0px";
    }

    // Percentage
    const pctPx = Math.round(radius * 0.56);
    ctx.font = `700 ${pctPx}px "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = "rgb(240, 242, 245)";
    ctx.fillText(`${Math.round(utilization)}%`, cx, cy - radius * 0.02);

    // Status text
    const statusPx = Math.round(radius * 0.22);
    ctx.font = `600 ${statusPx}px "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = statusColor;
    ctx.fillText(status, cx, cy + radius * 0.30);

    // Download / Upload numeric readouts
    const readoutPx = Math.round(radius * 0.135);
    ctx.font = `500 ${readoutPx}px "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif`;

    const dlText = `\u2193 ${state.downloadDisplay.toFixed(1)} Mbps`;
    const ulText = `\u2191 ${state.uploadDisplay.toFixed(1)} Mbps`;
    const readoutY = cy + radius * 0.55;
    const xInset = radius * 0.76;

    ctx.textAlign = "left";
    ctx.fillStyle = rgba(DOWNLOAD_RGB, 1);
    ctx.fillText(dlText, cx - xInset, readoutY);

    ctx.textAlign = "right";
    ctx.fillStyle = rgba(UPLOAD_RGB, 1);
    ctx.fillText(ulText, cx + xInset, readoutY);
  }

  function renderFrame() {
    const side = WIDGET_SIZE;
    ctx.clearRect(0, 0, side, side);

    const margin = side * 0.06;
    const outerSize = side - 2 * margin;
    const ringGap = side * 0.018;
    const outerThickness = side * 0.075;
    const middleThickness = side * 0.06;

    const middleOffset = outerThickness + ringGap;
    const middleSize = outerSize - 2 * middleOffset;
    const cx = side / 2;
    const cy = side / 2;

    drawRing(
      margin, margin, outerSize, outerThickness,
      state.downloadDisplay, RING_SCALE_MAX, DOWNLOAD_RGB, cx, cy
    );
    drawRing(
      margin + middleOffset, margin + middleOffset, middleSize, middleThickness,
      state.uploadDisplay, RING_SCALE_MAX, UPLOAD_RGB, cx, cy
    );

    const innerRadius = middleSize / 2 - middleThickness - ringGap;
    drawCenter(cx, cy, innerRadius);
  }

  // ----------------------------------------------------------------------
  // Telemetry UI Update
  // ----------------------------------------------------------------------
  function updateTelemetryUI() {
    const dlFrac = clamp(state.downloadDisplay / RING_SCALE_MAX, 0, 1);
    const ulFrac = clamp(state.uploadDisplay / RING_SCALE_MAX, 0, 1);
    const util = getUtilization();
    const status = getStatus(util);
    const statusColor = STATUS_COLORS[status];

    telDlDisplay.textContent = `${state.downloadDisplay.toFixed(1)} Mbps`;
    telDlPct.textContent = `${Math.round(dlFrac * 100)}% of 70 Mbps ring`;

    telUlDisplay.textContent = `${state.uploadDisplay.toFixed(1)} Mbps`;
    telUlPct.textContent = `${Math.round(ulFrac * 100)}% of 70 Mbps ring`;

    telUtil.textContent = `${Math.round(util)}%`;
    telUtilFormula.textContent = `min(80, (${dlFrac.toFixed(2)} + ${ulFrac.toFixed(2)})/2 × 100)`;

    telPhase.textContent = `${Math.round(state.glowPhase)}°`;

    telemetryStatus.textContent = status;
    telemetryStatus.style.color = statusColor;
    widgetStatusDot.style.background = statusColor;
    widgetStatusDot.style.boxShadow = `0 0 8px ${statusColor}`;
  }

  // ----------------------------------------------------------------------
  // 60fps Animation Loop
  // ----------------------------------------------------------------------
  let lastTimestamp = performance.now();

  function tick(now) {
    const dtMs = Math.min(100, Math.max(0, now - lastTimestamp));
    lastTimestamp = now;
    const dtS = dtMs / 1000.0;

    // Frame-rate independent equivalent of SMOOTHING = 0.15 at 60fps (16.667ms)
    const alpha = 1 - Math.pow(1 - SMOOTHING, dtMs / 16.6667);

    state.downloadDisplay = lerp(state.downloadDisplay, state.downloadTarget, alpha);
    state.uploadDisplay = lerp(state.uploadDisplay, state.uploadTarget, alpha);

    if (state.downloadTarget === 0 && state.downloadDisplay < 0.05) {
      state.downloadDisplay = 0.0;
    }
    if (state.uploadTarget === 0 && state.uploadDisplay < 0.05) {
      state.uploadDisplay = 0.0;
    }

    state.glowPhase = (state.glowPhase + GLOW_ROTATION_SPEED * dtS) % 360.0;

    if (!state.isClosed) {
      renderFrame();
    }
    updateTelemetryUI();

    requestAnimationFrame(tick);
  }

  // Initialize first poll immediately so gauge starts alive
  pollSimulatedNetwork();
  requestAnimationFrame(tick);

  // ----------------------------------------------------------------------
  // Preset & Slider Interactions
  // ----------------------------------------------------------------------
  function setPreset(name) {
    state.preset = name;
    document.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.preset === name);
    });
    modeTag.textContent = name === "manual" ? "MANUAL CONTROL" : "SIMULATED (200ms)";
    pollSimulatedNetwork();
  }

  presetGrid.addEventListener("click", (e) => {
    const btn = e.target.closest(".preset-btn");
    if (!btn) return;
    setPreset(btn.dataset.preset);
  });

  function onSliderInput() {
    if (state.preset !== "manual") {
      setPreset("manual");
    }
    state.downloadTarget = parseFloat(dlSlider.value);
    state.uploadTarget = parseFloat(ulSlider.value);
    dlTargetVal.textContent = `${state.downloadTarget.toFixed(1)} Mbps`;
    ulTargetVal.textContent = `${state.uploadTarget.toFixed(1)} Mbps`;
  }

  dlSlider.addEventListener("input", onSliderInput);
  ulSlider.addEventListener("input", onSliderInput);

  burstBtn.addEventListener("click", () => {
    if (state.preset === "offline") {
      setPreset("realistic");
    }
    state.burstDl = 64 + Math.random() * 14;
    state.burstUl = 46 + Math.random() * 20;
    state.burstRemainingS = 2.4;
    if (state.preset === "manual") {
      dlSlider.value = state.burstDl.toFixed(1);
      ulSlider.value = state.burstUl.toFixed(1);
    }
    pollSimulatedNetwork();
  });

  // ----------------------------------------------------------------------
  // Backdrop & Widget Dragging / Close Simulation
  // ----------------------------------------------------------------------
  document.querySelectorAll(".pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".pill-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      desktopStage.dataset.backdrop = btn.dataset.backdrop;
    });
  });

  function applyWidgetTransform() {
    widgetShell.style.transform = `translate(${state.dragX}px, ${state.dragY}px)`;
  }

  resetPosBtn.addEventListener("click", () => {
    state.dragX = 0;
    state.dragY = 0;
    applyWidgetTransform();
  });

  let dragStart = null;

  widgetShell.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragStart = {
      pointerId: e.pointerId,
      startX: e.clientX - state.dragX,
      startY: e.clientY - state.dragY,
    };
    widgetShell.setPointerCapture(e.pointerId);
    widgetShell.classList.add("dragging");
  });

  widgetShell.addEventListener("pointermove", (e) => {
    if (!dragStart || e.pointerId !== dragStart.pointerId) return;
    const stageRect = desktopStage.getBoundingClientRect();
    const shellRect = widgetShell.getBoundingClientRect();
    const maxX = Math.max(0, (stageRect.width - shellRect.width) / 2 + 40);
    const maxY = Math.max(0, (stageRect.height - shellRect.height) / 2 + 24);

    state.dragX = clamp(e.clientX - dragStart.startX, -maxX, maxX);
    state.dragY = clamp(e.clientY - dragStart.startY, -maxY, maxY);
    applyWidgetTransform();
  });

  function endDrag(e) {
    if (!dragStart || e.pointerId !== dragStart.pointerId) return;
    widgetShell.releasePointerCapture(e.pointerId);
    widgetShell.classList.remove("dragging");
    dragStart = null;
  }

  widgetShell.addEventListener("pointerup", endDrag);
  widgetShell.addEventListener("pointercancel", endDrag);

  function closeWidgetPreview() {
    state.isClosed = true;
    closedOverlay.hidden = false;
  }

  widgetShell.addEventListener("dblclick", closeWidgetPreview);
  widgetShell.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    closeWidgetPreview();
  });

  relaunchBtn.addEventListener("click", () => {
    state.isClosed = false;
    closedOverlay.hidden = true;
    renderFrame();
  });
})();
