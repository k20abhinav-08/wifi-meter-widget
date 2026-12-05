# wifi-meter-widget

A circular desktop network-activity gauge inspired by analog VU meters, built with **PySide6** and **psutil**.

[![WiFi Meter Widget Interactive Demo](docs/preview.svg)](https://k20abhinav-08.github.io/wifi-meter-widget/)

> **Live Interactive Demo:** [Open the interactive GitHub Pages demo](https://k20abhinav-08.github.io/wifi-meter-widget/) to drag the frameless gauge, test traffic presets (`OFFLINE`, `IDLE`, `GOOD`, `HEAVY`), trigger bursts, and drive Download/Upload speeds manually in your browser.
>
> *(GitHub strips JavaScript/Canvas inside `README.md` for security, so clicking the preview model above launches the live interactive version in [`docs/`](docs/).)*

---

## Visual Design

- **Outer Ring (Blue):** Download speed on a `0–70 Mbps` scale (`270°` clockwise sweep) with a rotating 5-band conical "flowing electricity" glow.
- **Middle Ring (Green):** Upload speed on a `0–70 Mbps` scale.
- **Center Disc:** Combined utilization percentage (capped at `80%`) and status readout:
  - `OFFLINE` — `< 0.05 Mbps` on both rings
  - `IDLE` — utilization `< 30%`
  - `GOOD` — utilization `< 70%`
  - `HEAVY` — utilization `≥ 70%`

---

## Run the Desktop Widget

Because browsers cannot access OS-level network counters via `psutil.net_io_counters()`, run [`wifi_meter.py`](wifi_meter.py) locally to monitor live system traffic:

```bash
pip install -r requirements.txt
python wifi_meter.py
```

- **Move:** Left-click and drag anywhere on the circular widget.
- **Close:** Right-click or double-click the widget.

---

## Repository Layout

- [`wifi_meter.py`](wifi_meter.py) — PySide6 desktop widget implementation (`200 ms` `psutil` polling, `~60 fps` eased rendering).
- [`requirements.txt`](requirements.txt) — Python dependencies (`PySide6>=6.5`, `psutil>=5.9`).
- [`docs/`](docs/) — Static HTML/CSS/Canvas interactive visual demo for GitHub Pages.
