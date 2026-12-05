#!/usr/bin/env python3
"""
AnyTool.io - Fast PC Mouse & Keyboard Wireless Receiver (v1.0)
Install deps:  pip install websockets pyautogui
Run:           python pc-mouse-keyboard-receiver.py
"""
import asyncio
import json
import socket
import pyautogui
import websockets

pyautogui.FAILSAFE = False
pyautogui.PAUSE = 0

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
    print(f"[Connected] Phone connected from {websocket.remote_address}")
    try:
        async for message in websocket:
            data = json.loads(message)
            t = data.get("type")
            if t == "move":
                dx = float(data.get("dx", 0))
                dy = float(data.get("dy", 0))
                pyautogui.moveRel(dx, dy, _pause=False)
            elif t == "click":
                btn = data.get("button", "left")
                pyautogui.click(button=btn, _pause=False)
            elif t == "scroll":
                pyautogui.scroll(int(data.get("dy", 0)), _pause=False)
            elif t == "text":
                txt = data.get("text", "")
                if txt:
                    pyautogui.write(txt, interval=0)
            elif t == "key":
                k = data.get("key", "")
                if k:
                    pyautogui.press(k, _pause=False)
            elif t == "hotkey":
                keys = data.get("keys", [])
                if keys:
                    pyautogui.hotkey(*keys, _pause=False)
    except websockets.exceptions.ConnectionClosed:
        print("[Disconnected] Phone disconnected.")

async def main():
    ip = get_local_ip()
    port = 8765
    print("=" * 54)
    print("  AnyTool PC Mouse & Keyboard Receiver (FAST MODE)")
    print(f"  Enter this address on your phone:  ws://{ip}:{port}")
    print("  (USB mode: adb reverse tcp:8765 tcp:8765 -> ws://127.0.0.1:8765)")
    print("=" * 54)
    async with websockets.serve(handler, "0.0.0.0", port, ping_interval=None):
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())
