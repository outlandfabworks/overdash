#!/usr/bin/env python3
"""
Overdash pywebview launcher.
Starts the backend in a thread, then opens a pywebview window at localhost:8080.

Usage:
    python launch.py configs/vehicles/tdi_discovery.yaml [--debug]
"""
import argparse
import asyncio
import logging
import sys
import threading
import time
from pathlib import Path

import webview

from backend.config import load_config
from backend.data_bus import DataBus
from backend.sources.can_j1939 import J1939Source
from backend.sources.can_compushift import CompuShiftSource
from backend.sources.can_obd import CANOBDSource
from backend.sources.obd_kline import OBDKlineSource
from backend.sources.elm327 import ELM327Source
from backend.sources.gpio_inputs import GPIOInputSource
from backend.sources.gps_nmea import GPSNMEASource
from backend.sources.analog_adc import AnalogADCSource
from backend.sources.frequency_counter import FrequencyCounterSource
from backend.sources.megasquirt import MegasquirtSource
from backend.sources.mock_vehicle import MockVehicleSource
from backend.server.websocket import WebSocketServer
from backend.server.http_api import run_server as run_http, _load_or_create_token
from backend.processors.odometer import OdometerProcessor

_SOURCE_TYPES = {
    "can_j1939":         J1939Source,
    "can_compushift":    CompuShiftSource,
    "can_obd":           CANOBDSource,
    "obd_kline":         OBDKlineSource,
    "elm327":            ELM327Source,
    "gps_nmea":          GPSNMEASource,
    "analog_adc":        AnalogADCSource,
    "frequency_counter": FrequencyCounterSource,
    "gpio_inputs":       GPIOInputSource,
    "megasquirt":        MegasquirtSource,
    "mock_vehicle":      MockVehicleSource,
}

HOST = "127.0.0.1"
PORT = 8080
URL  = f"http://{HOST}:{PORT}/"


def _start_backend(config_path: str) -> None:
    project_root = Path(__file__).resolve().parent
    cfg          = load_config(config_path)
    bus          = DataBus()
    sim_registry: dict = {}

    sources = []
    for src_cfg in cfg.get("sources", []):
        cls = _SOURCE_TYPES.get(src_cfg["type"])
        if cls is None:
            logging.warning("Unknown source type: %s", src_cfg["type"])
            continue
        sources.append(cls(bus, src_cfg, sim_registry=sim_registry))

    if not sources:
        logging.warning("No data sources configured — dashboard will be static.")

    gpio_source = next((s for s in sources if isinstance(s, GPIOInputSource)), None)
    srv_cfg     = cfg.get("server", {})
    auth_token  = _load_or_create_token(project_root)
    ws          = WebSocketServer(bus, srv_cfg, auth_token=auth_token)
    odometer    = OdometerProcessor(bus, project_root,
                                    speed_signal=cfg.get("speed_signal", "vehicle_speed"))

    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    loop.run_until_complete(asyncio.gather(
        *[s.run() for s in sources],
        ws.run(),
        odometer.run(),
        run_http(bus, project_root, HOST, PORT,
                 odometer=odometer, gpio_source=gpio_source,
                 sources=sources),
    ))


def main() -> None:
    parser = argparse.ArgumentParser(description="Overdash pywebview launcher")
    parser.add_argument("config", help="Vehicle config YAML path")
    parser.add_argument("--debug", action="store_true")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args()

    logging.basicConfig(
        level=getattr(logging, args.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    backend_thread = threading.Thread(
        target=_start_backend, args=(args.config,), daemon=True
    )
    backend_thread.start()

    # Give the aiohttp server a moment to bind before pywebview tries to load it
    time.sleep(1.0)

    window = webview.create_window(
        "Overdash",
        URL,
        fullscreen=True,
        background_color="#0a0a0f",
    )
    webview.start(debug=args.debug, http_server=False)


if __name__ == "__main__":
    main()
