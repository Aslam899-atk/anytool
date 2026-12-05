#!/usr/bin/env python3
"""
AnyTool.io - Fast Wireless Game Boy / Joystick Receiver (v1.0)
Install deps:  pip install websockets pynput
Run:           python joystick-receiver.py
"""
import asyncio
import json
import socket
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

def get_local_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"

async def handler(websocket):
    print(f"[Joystick Connected] {websocket.remote_address}")
    try:
        async for message in websocket:
            data = json.loads(message)
            btn = data.get("button")
            action = data.get("action")  # "down" | "up"
            mapped = KEY_MAP.get(btn)
            if mapped:
                if action == "down":
                    kb.press(mapped)
                elif action == "up":
                    kb.release(mapped)
    except websockets.exceptions.ConnectionClosed:
        print("[Joystick Disconnected]")

async def main():
    ip = get_local_ip()
    port = 8766
    print("=" * 54)
    print("  AnyTool Wireless Game Boy / Joystick Receiver")
    print(f"  Enter this address on your phone:  ws://{ip}:{port}")
    print("  Default Mapping: D-Pad=Arrows, A=Z, B=X, X=A, Y=S, START=Enter")
    print("=" * 54)
    async with websockets.serve(handler, "0.0.0.0", port, ping_interval=None):
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())
