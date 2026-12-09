#!/usr/bin/env python3
"""Points the dashboard resource for the Volume Slider card at a new version.

Called by deploy.sh. Talks to Home Assistant's WebSocket API through the Supervisor
proxy (ws://supervisor/core/websocket) with $SUPERVISOR_TOKEN, which the SSH add-on
provides. Standard library only: the add-on has no websocket package.

    update_resource.py /local/volume-slider-card.js 1a2b3c4

Finds the resource whose URL starts with the given path, changes its URL to
"<path>?v=<version>" (browsers then fetch the new file), or creates it if missing.
Exit code 0 on success, 1 on any problem (deploy.sh then prints manual steps).
"""

import base64
import json
import os
import socket
import struct
import sys

HOST = os.environ.get("HA_WS_HOST", "supervisor")
PORT = int(os.environ.get("HA_WS_PORT", "80"))
PATH = os.environ.get("HA_WS_PATH", "/core/websocket")


class WebSocket:
    """Just enough of RFC 6455 for short JSON messages to Home Assistant."""

    def __init__(self, host, port, path):
        self.sock = socket.create_connection((host, port), timeout=15)
        key = base64.b64encode(os.urandom(16)).decode()
        request = (
            f"GET {path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\n"
            f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(request.encode())
        response = b""
        while b"\r\n\r\n" not in response:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise ConnectionError("connection closed during handshake")
            response += chunk
        head, self.buffer = response.split(b"\r\n\r\n", 1)
        if b" 101 " not in head.split(b"\r\n", 1)[0]:
            raise ConnectionError(head.split(b"\r\n", 1)[0].decode(errors="replace"))

    def _read(self, n):
        while len(self.buffer) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("connection closed")
            self.buffer += chunk
        data, self.buffer = self.buffer[:n], self.buffer[n:]
        return data

    def send(self, obj):
        payload = json.dumps(obj).encode()
        header = bytearray([0x81])  # FIN + text frame
        n = len(payload)
        if n < 126:
            header.append(0x80 | n)
        elif n < 65536:
            header.append(0x80 | 126)
            header += struct.pack("!H", n)
        else:
            header.append(0x80 | 127)
            header += struct.pack("!Q", n)
        mask = os.urandom(4)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + mask + masked)

    def close(self):
        try:
            self.sock.sendall(bytes([0x88, 0x80]) + os.urandom(4))  # masked close frame
        except OSError:
            pass
        self.sock.close()

    def recv(self):
        message = b""
        while True:
            b1, b2 = self._read(2)
            opcode = b1 & 0x0F
            n = b2 & 0x7F
            if n == 126:
                n = struct.unpack("!H", self._read(2))[0]
            elif n == 127:
                n = struct.unpack("!Q", self._read(8))[0]
            mask = self._read(4) if b2 & 0x80 else None
            data = self._read(n)
            if mask:
                data = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
            if opcode == 0x8:
                raise ConnectionError("server closed the connection")
            if opcode in (0x9, 0xA):  # ping/pong: ignore
                continue
            message += data
            if b1 & 0x80:
                return json.loads(message)


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        return 1
    base_url, version = sys.argv[1], sys.argv[2]
    token = os.environ.get("SUPERVISOR_TOKEN") or os.environ.get("HA_TOKEN")
    if not token:
        print("  No SUPERVISOR_TOKEN (run this in the SSH add-on).")
        return 1

    ws = WebSocket(HOST, PORT, PATH)
    try:
        return run(ws, token, base_url, version)
    finally:
        ws.close()


def run(ws, token, base_url, version):
    if ws.recv().get("type") != "auth_required":
        print("  Unexpected greeting from Home Assistant.")
        return 1
    ws.send({"type": "auth", "access_token": token})
    if ws.recv().get("type") != "auth_ok":
        print("  Authentication failed.")
        return 1

    msg_id = 0

    def call(**payload):
        nonlocal msg_id
        msg_id += 1
        ws.send({"id": msg_id, **payload})
        while True:
            reply = ws.recv()
            if reply.get("id") == msg_id:
                return reply

    reply = call(type="lovelace/resources")
    if not reply.get("success"):
        print(f"  Could not list resources: {reply.get('error')}")
        return 1

    new_url = f"{base_url}?v={version}"
    matches = [r for r in reply["result"] if r.get("url", "").split("?", 1)[0] == base_url]

    if not matches:
        reply = call(type="lovelace/resources/create", res_type="module", url=new_url)
        action = "Added"
    elif matches[0]["url"] == new_url:
        print(f"  Resource already at {new_url}")
        return 0
    else:
        reply = call(
            type="lovelace/resources/update",
            resource_id=matches[0]["id"],
            res_type="module",
            url=new_url,
        )
        action = "Updated"

    if not reply.get("success"):
        # Typical cause: dashboards in YAML mode, where resources can't be edited via the API.
        print(f"  Could not change the resource: {reply.get('error')}")
        return 1
    print(f"  {action} resource {new_url}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError) as err:
        print(f"  {err}")
        sys.exit(1)
