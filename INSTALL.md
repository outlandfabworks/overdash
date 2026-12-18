# Installation Guide

## Requirements

- Raspberry Pi 4 (2 GB RAM minimum) or Pi 5
- Raspberry Pi OS Lite (64-bit recommended)
- Python 3.11+
- CAN bus interface (e.g. PiCAN2, Waveshare CAN HAT) for J1939/CompuShift data
- USB-to-serial adapter or UART for K-line OBD-II
- Overdash Input HAT (optional) for GPIO warning light inputs

## ⚠️ Safety — Read First

Before you install, read [LEGAL.md](LEGAL.md) in full. Key points:

1. Retain your vehicle's original cluster as the primary instrument
2. Configure everything before driving — do not operate the touchscreen while moving
3. Check roadworthiness / inspection requirements in your country
4. Inform your insurer of the modification

## Quick Start

```bash
# Clone the repository
git clone https://github.com/outlandfabworks/overdash.git
cd overdash

# Create a virtual environment and install dependencies
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# Copy and edit the vehicle config for your setup
cp configs/vehicles/tdi_discovery.yaml configs/vehicles/my_vehicle.yaml
# Edit my_vehicle.yaml to match your CAN interface, baud rate, serial ports, etc.

# Test with the mock vehicle source (no hardware required)
.venv/bin/python -m backend.main configs/vehicles/mock.yaml

# Open http://<pi-ip>:8080 in a browser
```

## Install as a System Service (Auto-start on Boot)

```bash
sudo bash scripts/install-service.sh
```

This installs a systemd service that:
- Starts Overdash automatically at boot
- Restarts it within 5 seconds if it crashes
- Logs to the system journal (`sudo journalctl -u overdash -f`)

## Network Security

The HTTP API and WebSocket both listen on `0.0.0.0` by default — meaning the
dashboard, and its write API (layout changes, simulation mode, odometer),
are reachable from *any* device on the same WiFi network or hotspot the Pi
is connected to, not just the touchscreen itself.

Write access is gated by a bearer token, but that token is only handed to
requests coming from the Pi's own loopback interface (127.0.0.1) — the
kiosk touchscreen gets it automatically with no login step, same as always.
A different device on the same network can still *view* read-only data
(current signals, the active layout) but cannot silently obtain write
access just by loading the page.

Even so:
- **Use a dedicated/isolated network** for the Pi rather than joining your
  home or a public WiFi network, if practical — a hidden hotspot the Pi
  itself hosts, or a network with no other untrusted devices on it.
- Anyone with physical access to the touchscreen already has full control
  by design (that's the intended local-device trust model) — this is about
  limiting exposure to devices that *aren't* the dashboard itself.

## Power Loss & SD Card Corruption

The Pi is powered from the vehicle's ignition-switched 12V, which means
there is normally **no graceful OS shutdown** — power can cut at any
moment when the key turns off. Config writes (layout saves, GPIO input
config, uploaded gauge face images, the odometer) all use an atomic
write-then-rename pattern specifically so a power cut mid-write can't
leave a half-written, corrupted file behind. Two things still worth doing:

- Use a good-quality, A2-rated SD card (or boot from a USB SSD if your Pi
  model supports it) — cheap cards are more prone to corruption/wear under
  frequent power-cycling in general, independent of the write-safety above.
- Consider a small UPS/supercap hat if you want an actual graceful shutdown
  sequence rather than a hard cut — not required, but reduces wear further.

## CAN Bus Setup (Raspberry Pi)

```bash
# Add to /etc/network/interfaces or use a .conf in /etc/network/interfaces.d/
auto can0
iface can0 inet manual
    pre-up ip link set can0 type can bitrate 250000
    up ip link set can0 up
    down ip link set can0 down
```

Or using a systemd-networkd `.link` file — see your CAN HAT documentation.

## Touchscreen Auto-Launch (Chromium Kiosk Mode)

Add to `/etc/xdg/lxsession/LXDE-pi/autostart`:

```
@chromium-browser --kiosk --disable-infobars --disable-session-crashed-bubble \
  --noerrdialogs http://localhost:8080
```

## Configuration

Vehicle configs live in `configs/vehicles/`. Layout configs live in
`configs/layouts/`. You can edit layouts visually using the in-browser editor
(click the pencil icon on the dashboard) or by editing the JSON directly.

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Dashboard shows OFFLINE | Check that the backend service is running: `sudo systemctl status overdash` |
| Gauges show STALE | A data source (CAN, K-line, GPIO) has stopped responding — check wiring and `journalctl -u overdash` |
| CAN bus not working | Ensure `can0` is up: `ip link show can0` |
| Permission denied on serial port | Add your user to the `dialout` group: `sudo usermod -aG dialout pi` |
