#!/usr/bin/env python3
"""
AnyTool.io - Wireless Game Boy / Joystick Receiver (v2.0)
Supports:
  1. Direct WebSocket (Local Wi-Fi, USB adb reverse, Bluetooth PAN)
  2. HTTPS Cloud Relay (Works from https://any-tools.onrender.com over any Wi-Fi)

Install deps:  pip install websockets pynput
Run Local/USB/BT:  python joystick-receiver.py
Run Cloud Wi-Fi:   python joystick-receiver.py --room 482910
"""
import argparse
import asyncio
import json
import socket
import threading
import urllib.request
from pynput.keyboard import Controller, Key
import websockets

kb = Controller()

KEY_MAP = {
    "UP": Key.up,
    "DOWN": Key.down,
    "LEFT": Key.left,
    "RIGHT": Key.right,
    "A": "z",
    "B": "x",
    "X": "a",
    "Y": "s",
    "L1": "q",
    "R1": "e",
    "START": Key.enter,
    "SELECT": Key.shift_r,
}

def apply_input(data):
    btn = data.get("button")
    action = data.get("action")  # "down" | "up"
    mapped = KEY_MAP.get(btn)
    if mapped:
        if action == "down":
            kb.press(mapped)
        elif action == "up":
            kb.release(mapped)

def get_local_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"

async def ws_handler(websocket):
    print(f"[Direct Connected] {websocket.remote_address}")
    try:
        async for message in websocket:
            apply_input(json.loads(message))
    except websockets.exceptions.ConnectionClosed:
        print("[Direct Disconnected]")

def relay_loop(room, server_url):
    url = f"{server_url.rstrip('/')}/api/joystick/stream/{room}"
    print(f"[Cloud Relay] Listening on Room {room} ({url})")
    while True:
        try:
            req = urllib.request.Request(url, headers={"Accept": "text/event-stream"})
            with urllib.request.urlopen(req, timeout=60) as resp:
                for raw in resp:
                    line = raw.decode("utf-8", errors="ignore").strip()
                    if line.startswith("data: "):
                        payload = json.loads(line[6:])
                        if "button" in payload:
                            apply_input(payload)
        except Exception as e:
            print(f"[Cloud Relay] Reconnecting ({e})...")

async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--room", default="", help="6-digit Cloud Relay Room Code")
    parser.add_argument("--server", default="https://any-tools.onrender.com", help="Relay server URL")
    args = parser.parse_args()

    ip = get_local_ip()
    port = 8766
    print("=" * 58)
    print("  AnyTool Joystick Receiver v2.0 (Wi-Fi / USB / BT PAN)")
    print(f"  Direct WS (USB / Local / BT PAN):  ws://{ip}:{port}")
    print(f"  USB Command:  adb reverse tcp:{port} tcp:{port}")
    if args.room:
        print(f"  HTTPS Cloud Wi-Fi Room:  {args.room}")
        threading.Thread(target=relay_loop, args=(args.room, args.server), daemon=True).start()
    else:
        print("  Tip: Run with --room 123456 for HTTPS Wi-Fi Cloud Relay")
    print("=" * 58)

    async with websockets.serve(ws_handler, "0.0.0.0", port, ping_interval=None):
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())
