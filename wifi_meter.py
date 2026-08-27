"""
WiFi Meter Widget - Core Version
=================================
A circular desktop network-activity gauge inspired by analog VU meters.

Layers (per design spec v1.0):
  1. Outer ring  -> Download speed  (blue, 0-70 Mbps scale)
  2. Middle ring -> Upload speed    (green, 0-70 Mbps scale)
  3. Center      -> Utilization % (capped at 80%) + status text

Data source: Windows network byte counters via psutil, sampled every ~200ms.
No raw network/radio access is used.

Run:  python wifi_meter.py
Drag with left mouse button. Right-click (or double-click) to close.
"""

import sys
import math
import psutil

from PySide6.QtCore import Qt, QTimer, QRectF, QPointF, QElapsedTimer
from PySide6.QtGui import (
    QPainter, QColor, QPen, QBrush, QConicalGradient, QRadialGradient,
    QFont, QPainterPath, QLinearGradient
)
from PySide6.QtWidgets import QApplication, QWidget

# ----------------------------------------------------------------------
# Configuration
# ----------------------------------------------------------------------
WIDGET_SIZE = 420          # pixels, square
POLL_INTERVAL_MS = 200     # how often we read network counters
FRAME_INTERVAL_MS = 16     # ~60 fps render/animation loop
RING_SCALE_MAX = 70        # Mbps, per spec: scale marked 0,10,...70
UTILIZATION_CAP = 80       # percent, per spec: never exceeds 80%
SMOOTHING = 0.15           # 0..1, lower = smoother/slower easing toward target
GLOW_ROTATION_SPEED = 90   # degrees per second, "flowing electricity" speed

START_ANGLE = 225          # degrees, Qt convention (0 = 3 o'clock, CCW positive)
SPAN_ANGLE = -270          # degrees, negative = sweep clockwise

DOWNLOAD_COLOR = QColor(60, 170, 255)     # blue
UPLOAD_COLOR = QColor(90, 220, 120)       # green
TRACK_COLOR = QColor(255, 255, 255, 18)   # dim background track

STATUS_COLORS = {
    "OFFLINE": QColor(120, 120, 130),
    "IDLE":    QColor(120, 200, 255),
    "GOOD":    QColor(110, 230, 140),
    "HEAVY":   QColor(255, 90, 90),
}


def clamp(value, lo, hi):
    return max(lo, min(hi, value))


def lerp(a, b, t):
    return a + (b - a) * t


class WifiMeterWidget(QWidget):
    def __init__(self):
        super().__init__()

        # --- window setup: frameless, transparent, always-on-top gadget ---
        self.setWindowFlags(
            Qt.FramelessWindowHint
            | Qt.WindowStaysOnTopHint
            | Qt.Tool  # keeps it off the taskbar, like a desktop gadget
        )
        self.setAttribute(Qt.WA_TranslucentBackground)
        self.setAttribute(Qt.WA_NoSystemBackground)
        self.resize(WIDGET_SIZE, WIDGET_SIZE)

        # --- network sampling state ---
        self._prev_counters = psutil.net_io_counters()
        self._download_target = 0.0   # Mbps, most recent measured value
        self._upload_target = 0.0

        self._download_display = 0.0  # Mbps, eased value used for drawing
        self._upload_display = 0.0

        # --- animation state ---
        self._glow_phase = 0.0        # degrees, rotates for flowing effect
        self._frame_clock = QElapsedTimer()
        self._frame_clock.start()

        # --- timers ---
        self._poll_timer = QTimer(self)
        self._poll_timer.timeout.connect(self._poll_network)
        self._poll_timer.start(POLL_INTERVAL_MS)

        self._render_timer = QTimer(self)
        self._render_timer.timeout.connect(self._on_frame)
        self._render_timer.start(FRAME_INTERVAL_MS)

        # --- dragging support (no titlebar, so we implement it manually) ---
        self._drag_offset = None

    # ------------------------------------------------------------------
    # Data acquisition
    # ------------------------------------------------------------------
    def _poll_network(self):
        counters = psutil.net_io_counters()
        interval_s = POLL_INTERVAL_MS / 1000.0

        sent_delta = counters.bytes_sent - self._prev_counters.bytes_sent
        recv_delta = counters.bytes_recv - self._prev_counters.bytes_recv
        self._prev_counters = counters

        # bytes -> megabits per second
        self._download_target = max(0.0, (recv_delta * 8) / 1_000_000 / interval_s)
        self._upload_target = max(0.0, (sent_delta * 8) / 1_000_000 / interval_s)

    # ------------------------------------------------------------------
    # Animation loop
    # ------------------------------------------------------------------
    def _on_frame(self):
        dt_ms = self._frame_clock.restart()
        dt_s = max(0.0, dt_ms / 1000.0)

        # Ease displayed values toward the latest measured targets so the
        # needle-less "electricity" glow moves smoothly instead of jumping.
        self._download_display = lerp(self._download_display, self._download_target, SMOOTHING)
        self._upload_display = lerp(self._upload_display, self._upload_target, SMOOTHING)

        # Snap tiny residuals to zero so the glow fully fades out at rest.
        if self._download_target == 0 and self._download_display < 0.05:
            self._download_display = 0.0
        if self._upload_target == 0 and self._upload_display < 0.05:
            self._upload_display = 0.0

        self._glow_phase = (self._glow_phase + GLOW_ROTATION_SPEED * dt_s) % 360.0

        self.update()

    # ------------------------------------------------------------------
    # Derived values
    # ------------------------------------------------------------------
    def _utilization(self):
        """Utilization % based on how full each ring is, capped at 80%."""
        dl_frac = clamp(self._download_display / RING_SCALE_MAX, 0.0, 1.0)
        ul_frac = clamp(self._upload_display / RING_SCALE_MAX, 0.0, 1.0)
        combined = (dl_frac + ul_frac) / 2.0
        return min(UTILIZATION_CAP, combined * 100.0)

    def _status(self, utilization):
        if self._download_display < 0.05 and self._upload_display < 0.05:
            return "OFFLINE"
        if utilization < 30:
            return "IDLE"
        if utilization < 70:
            return "GOOD"
        return "HEAVY"

    # ------------------------------------------------------------------
    # Painting
    # ------------------------------------------------------------------
    def paintEvent(self, event):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing)

        side = min(self.width(), self.height())
        painter.translate((self.width() - side) / 2, (self.height() - side) / 2)

        margin = side * 0.06
        outer_rect = QRectF(margin, margin, side - 2 * margin, side - 2 * margin)

        ring_gap = side * 0.018
        outer_thickness = side * 0.075
        middle_thickness = side * 0.06

        middle_rect = outer_rect.adjusted(
            outer_thickness + ring_gap, outer_thickness + ring_gap,
            -(outer_thickness + ring_gap), -(outer_thickness + ring_gap)
        )

        center = QPointF(side / 2, side / 2)

        self._draw_ring(
            painter, outer_rect, outer_thickness,
            self._download_display, RING_SCALE_MAX, DOWNLOAD_COLOR, center
        )
        self._draw_ring(
            painter, middle_rect, middle_thickness,
            self._upload_display, RING_SCALE_MAX, UPLOAD_COLOR, center
        )

        inner_radius = (middle_rect.width() / 2) - middle_thickness - ring_gap
        self._draw_center(painter, center, inner_radius)

    def _draw_ring(self, painter, rect, thickness, value, max_value, color, center):
        fraction = clamp(value / max_value, 0.0, 1.0)

        pen_track = QPen(TRACK_COLOR, thickness, Qt.SolidLine, Qt.FlatCap)
        painter.setPen(pen_track)
        painter.drawArc(rect, int(START_ANGLE * 16), int(SPAN_ANGLE * 16))

        if fraction <= 0.001:
            return

        filled_span = SPAN_ANGLE * fraction

        # Flowing "electricity" gradient: a conical gradient rotating over
        # time, masked to the filled portion of the arc by only drawing
        # that arc segment.
        gradient = QConicalGradient(center, self._glow_phase)
        base = color
        dim = QColor(base.red(), base.green(), base.blue(), 40)
        bright = QColor(
            min(255, base.red() + 60),
            min(255, base.green() + 60),
            min(255, base.blue() + 60),
            255,
        )
        mid = QColor(base.red(), base.green(), base.blue(), 160)

        # Repeat dim->bright->dim bands around the circle for a flowing look.
        bands = 5
        for i in range(bands):
            t0 = i / bands
            t_mid = (i + 0.5) / bands
            t1 = (i + 1) / bands
            gradient.setColorAt(t0, dim)
            gradient.setColorAt(min(0.999, t_mid), bright)
            gradient.setColorAt(min(1.0, t1), dim)

        pen_fill = QPen(QBrush(gradient), thickness, Qt.SolidLine, Qt.FlatCap)
        painter.setPen(pen_fill)
        painter.drawArc(rect, int(START_ANGLE * 16), int(filled_span * 16))

        # Soft glow overlay: slightly thicker, low-alpha stroke of the base
        # color for a bloom effect near the filled tip.
        glow_pen = QPen(QColor(base.red(), base.green(), base.blue(), 70),
                         thickness * 1.6, Qt.SolidLine, Qt.FlatCap)
        painter.setPen(glow_pen)
        painter.drawArc(rect, int(START_ANGLE * 16), int(filled_span * 16))

        # Redraw the crisp fill on top of the glow so it stays sharp.
        painter.setPen(pen_fill)
        painter.drawArc(rect, int(START_ANGLE * 16), int(filled_span * 16))

    def _draw_center(self, painter, center, radius):
        utilization = self._utilization()
        status = self._status(utilization)
        status_color = STATUS_COLORS[status]

        # Subtle radial backdrop for the center disc.
        radial = QRadialGradient(center, radius)
        radial.setColorAt(0.0, QColor(25, 27, 32, 235))
        radial.setColorAt(1.0, QColor(10, 11, 14, 235))
        painter.setBrush(QBrush(radial))
        painter.setPen(QPen(QColor(255, 255, 255, 25), 1))
        painter.drawEllipse(center, radius, radius)

        # Utilization label
        label_font = QFont("Segoe UI", int(radius * 0.13))
        label_font.setLetterSpacing(QFont.PercentageSpacing, 110)
        painter.setFont(label_font)
        painter.setPen(QColor(180, 185, 195))
        label_rect = QRectF(center.x() - radius, center.y() - radius * 0.62,
                             radius * 2, radius * 0.35)
        painter.drawText(label_rect, Qt.AlignCenter, "UTILIZATION")

        # Percentage
        pct_font = QFont("Segoe UI", int(radius * 0.46), QFont.Bold)
        painter.setFont(pct_font)
        painter.setPen(QColor(240, 242, 245))
        pct_rect = QRectF(center.x() - radius, center.y() - radius * 0.32,
                           radius * 2, radius * 0.75)
        painter.drawText(pct_rect, Qt.AlignCenter, f"{utilization:.0f}%")

        # Status text
        status_font = QFont("Segoe UI", int(radius * 0.19), QFont.DemiBold)
        painter.setFont(status_font)
        painter.setPen(status_color)
        status_rect = QRectF(center.x() - radius, center.y() + radius * 0.14,
                              radius * 2, radius * 0.3)
        painter.drawText(status_rect, Qt.AlignCenter, status)

        # Download / Upload numeric readout
        readout_font = QFont("Segoe UI", int(radius * 0.15))
        painter.setFont(readout_font)

        dl_text = f"\u2193 {self._download_display:.1f} Mbps"
        ul_text = f"\u2191 {self._upload_display:.1f} Mbps"

        readout_rect = QRectF(center.x() - radius, center.y() + radius * 0.46,
                               radius * 2, radius * 0.3)
        painter.setPen(DOWNLOAD_COLOR)
        painter.drawText(readout_rect, Qt.AlignLeft | Qt.AlignVCenter, "  " + dl_text)
        painter.setPen(UPLOAD_COLOR)
        painter.drawText(readout_rect, Qt.AlignRight | Qt.AlignVCenter, ul_text + "  ")

    # ------------------------------------------------------------------
    # Manual window dragging (no OS titlebar on a frameless gadget)
    # ------------------------------------------------------------------
    def mousePressEvent(self, event):
        if event.button() == Qt.LeftButton:
            self._drag_offset = event.globalPosition().toPoint() - self.frameGeometry().topLeft()

    def mouseMoveEvent(self, event):
        if self._drag_offset is not None and event.buttons() & Qt.LeftButton:
            self.move(event.globalPosition().toPoint() - self._drag_offset)

    def mouseReleaseEvent(self, event):
        self._drag_offset = None

    def mouseDoubleClickEvent(self, event):
        self.close()

    def contextMenuEvent(self, event):
        # Right-click closes the widget (stand-in for a proper tray menu).
        self.close()


def main():
    app = QApplication(sys.argv)
    widget = WifiMeterWidget()
    widget.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
