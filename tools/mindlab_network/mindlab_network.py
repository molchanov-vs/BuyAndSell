#!/usr/bin/env python3
import argparse
import ipaddress
import os
import re
import signal
import socket
import struct
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlparse


DHCP_SERVER_PORT = 67
DHCP_CLIENT_PORT = 68
DNS_PORT = 53
HTTP_PORT = 80
MAGIC_COOKIE = b"\x63\x82\x53\x63"
IP_BOUND_IF = 25
KNOWN_GAME_ETHERNET_MACS = {"c8:a3:62:ea:16:13"}
SKIP_INTERFACE_PREFIXES = (
    "lo",
    "gif",
    "stf",
    "utun",
    "awdl",
    "llw",
    "bridge",
    "ap",
    "anpi",
)


def ip_bytes(ip):
    return socket.inet_aton(ip)


def mac_text(raw):
    return ":".join(f"{byte:02x}" for byte in raw)


def parse_options(data):
    options = {}
    if len(data) < 240 or data[236:240] != MAGIC_COOKIE:
        return options

    index = 240
    while index < len(data):
        code = data[index]
        index += 1
        if code == 255:
            break
        if code == 0:
            continue
        if index >= len(data):
            break
        length = data[index]
        index += 1
        value = data[index:index + length]
        index += length
        options[code] = value
    return options


def option(code, value):
    return bytes([code, len(value)]) + value


def build_dhcp_reply(packet, yiaddr, server_ip, dns_ip, lease_seconds, message_type):
    xid = packet[4:8]
    flags = packet[10:12]
    chaddr = packet[28:44]

    bootp = bytearray(236)
    bootp[0] = 2
    bootp[1] = 1
    bootp[2] = 6
    bootp[3] = 0
    bootp[4:8] = xid
    bootp[8:10] = b"\x00\x00"
    bootp[10:12] = flags
    bootp[16:20] = ip_bytes(yiaddr)
    bootp[20:24] = ip_bytes(server_ip)
    bootp[28:44] = chaddr

    options = [
        option(53, bytes([message_type])),
        option(54, ip_bytes(server_ip)),
        option(51, struct.pack("!I", lease_seconds)),
        option(1, ip_bytes("255.255.255.0")),
        option(3, ip_bytes(server_ip)),
        option(6, ip_bytes(dns_ip)),
        option(15, b"lan"),
        option(28, ip_bytes("10.10.0.255")),
        option(58, struct.pack("!I", lease_seconds // 2)),
        option(59, struct.pack("!I", int(lease_seconds * 0.875))),
        option(252, b"http://mindlab.lan/wpad.dat\x00"),
        b"\xff",
    ]

    reply = bytes(bootp) + MAGIC_COOKIE + b"".join(options)
    return reply.ljust(300, b"\x00")


class DHCPServer(threading.Thread):
    def __init__(self, interface, server_ip, dns_ip, pool_start, pool_end, lease_seconds):
        super().__init__(daemon=True)
        self.interface = interface
        self.server_ip = server_ip
        self.dns_ip = dns_ip
        self.broadcast_ip = str(ipaddress.IPv4Network(f"{server_ip}/24", strict=False).broadcast_address)
        self.pool_start = int(ipaddress.IPv4Address(pool_start))
        self.pool_end = int(ipaddress.IPv4Address(pool_end))
        self.lease_seconds = lease_seconds
        self.leases = {}
        self.next_ip = self.pool_start
        self.running = True
        self.sock = None

    def stop(self):
        self.running = False
        if self.sock:
            self.sock.close()

    def allocate_ip(self, mac):
        if mac in self.leases:
            return self.leases[mac]

        for _ in range(self.pool_start, self.pool_end + 1):
            candidate = str(ipaddress.IPv4Address(self.next_ip))
            self.next_ip += 1
            if self.next_ip > self.pool_end:
                self.next_ip = self.pool_start
            if candidate not in self.leases.values():
                self.leases[mac] = candidate
                return candidate

        raise RuntimeError("DHCP pool is full")

    def run(self):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock = sock
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        bind_to_interface(sock, self.interface)
        sock.bind(("", DHCP_SERVER_PORT))

        print(f"DHCP: выдаю адреса планшетам {ipaddress.IPv4Address(self.pool_start)}-{ipaddress.IPv4Address(self.pool_end)}")

        while self.running:
            try:
                packet, _ = sock.recvfrom(2048)
            except OSError:
                break

            if len(packet) < 240:
                continue

            options = parse_options(packet)
            message = options.get(53, b"\x00")[0]
            mac = mac_text(packet[28:34])
            offered_ip = self.allocate_ip(mac)

            if message == 1:
                reply_type = 2
                label = "DISCOVER"
            elif message == 3:
                reply_type = 5
                label = "REQUEST"
            else:
                continue

            reply = build_dhcp_reply(
                packet=packet,
                yiaddr=offered_ip,
                server_ip=self.server_ip,
                dns_ip=self.dns_ip,
                lease_seconds=self.lease_seconds,
                message_type=reply_type,
            )
            try:
                sock.sendto(reply, (self.broadcast_ip, DHCP_CLIENT_PORT))
            except OSError:
                sock.sendto(reply, ("255.255.255.255", DHCP_CLIENT_PORT))
            print(f"DHCP: {label} от {mac} -> {offered_ip}")


def decode_dns_name(data, offset):
    labels = []
    jumped = False
    original_offset = offset

    while offset < len(data):
        length = data[offset]
        if length == 0:
            offset += 1
            break
        if length & 0xC0 == 0xC0:
            if offset + 1 >= len(data):
                break
            pointer = ((length & 0x3F) << 8) | data[offset + 1]
            if not jumped:
                original_offset = offset + 2
            offset = pointer
            jumped = True
            continue
        offset += 1
        labels.append(data[offset:offset + length].decode("ascii", "ignore"))
        offset += length

    return ".".join(labels), (original_offset if jumped else offset)


class DNSServer(threading.Thread):
    def __init__(self, bind_ip, answer_ip):
        super().__init__(daemon=True)
        self.bind_ip = bind_ip
        self.answer_ip = answer_ip
        self.running = True
        self.sock = None

    def stop(self):
        self.running = False
        if self.sock:
            self.sock.close()

    def run(self):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock = sock
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind((self.bind_ip, DNS_PORT))
        print(f"DNS: mindlab.lan и проверки интернета ведут на {self.answer_ip}")

        while self.running:
            try:
                data, address = sock.recvfrom(512)
            except OSError:
                break

            if len(data) < 12:
                continue

            transaction_id = data[:2]
            flags = b"\x81\x80"
            qdcount = struct.unpack("!H", data[4:6])[0]
            if qdcount < 1:
                continue

            name, question_end = decode_dns_name(data, 12)
            question = data[12:question_end + 4]
            qtype = struct.unpack("!H", data[question_end:question_end + 2])[0]

            answer = b""
            ancount = 0
            if qtype in (1, 255):
                answer = (
                    b"\xc0\x0c"
                    + struct.pack("!HHI", 1, 1, 30)
                    + struct.pack("!H", 4)
                    + ip_bytes(self.answer_ip)
                )
                ancount = 1

            header = (
                transaction_id
                + flags
                + struct.pack("!HHHH", 1, ancount, 0, 0)
            )
            sock.sendto(header + question + answer, address)
            if name:
                print(f"DNS: {name} -> {self.answer_ip}")


class PortalHandler(BaseHTTPRequestHandler):
    game_url = "http://mindlab.lan:3000"

    def log_message(self, fmt, *args):
        print(f"HTTP: {self.client_address[0]} {self.path}")

    def do_GET(self):
        parsed_path = urlparse(self.path)
        query = parse_qs(parsed_path.query)
        if parsed_path.path == "/success" or query.get("mindlab") == ["success"]:
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(b"<HTML><HEAD><TITLE>Success</TITLE></HEAD><BODY>Success</BODY></HTML>")
            return

        game_ready = game_available(self.game_url)
        status_text = (
            "Wi-Fi подключен. Нажмите кнопку, чтобы войти в игру."
            if game_ready
            else "Wi-Fi подключен. Игра еще запускается."
        )
        button_text = "Подключиться к игре" if game_ready else "Проверить игру"
        hint_text = (
            "Игра откроется в браузере Chrome."
            if game_ready
            else "Страница обновится автоматически."
        )
        android_url = android_chrome_intent_url(self.game_url)
        refresh_meta = "" if game_ready else '<meta http-equiv="refresh" content="3">'

        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        html = f"""<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>MindLab</title>
  <style>
    body {{
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #f5f7fb;
      color: #172033;
    }}
    main {{
      width: min(92vw, 420px);
      padding: 28px;
      border: 1px solid #d9e0ec;
      border-radius: 8px;
      background: white;
      text-align: center;
      box-shadow: 0 12px 32px rgba(20, 35, 60, 0.12);
    }}
    h1 {{
      margin: 0 0 12px;
      font-size: 28px;
      line-height: 1.15;
    }}
    p {{
      margin: 0 0 22px;
      font-size: 16px;
      line-height: 1.45;
      color: #4b5565;
    }}
    a {{
      display: inline-flex;
      min-height: 48px;
      align-items: center;
      justify-content: center;
      padding: 0 18px;
      border-radius: 6px;
      background: #1167d8;
      color: white;
      font-size: 17px;
      font-weight: 700;
      text-decoration: none;
    }}
    .secondary {{
      margin-top: 12px;
      background: #e7edf7;
      color: #172033;
    }}
    .hint {{
      margin: 14px 0 0;
      font-size: 14px;
      color: #687083;
    }}
  </style>
  {refresh_meta}
</head>
<body>
  <main>
    <h1>MindLab</h1>
    <p>{status_text}</p>
    <a id="game-link" href="{self.game_url}" data-android-url="{android_url}">{button_text}</a>
    <p class="hint">{hint_text}</p>
  </main>
  <script>
    const link = document.getElementById("game-link");
    if (/Android/i.test(navigator.userAgent)) {{
      link.href = link.dataset.androidUrl;
    }}
  </script>
</body>
</html>"""
        self.wfile.write(html.encode("utf-8"))

    def do_POST(self):
        self.do_GET()


class HTTPPortal(threading.Thread):
    def __init__(self, bind_ip, game_url):
        super().__init__(daemon=True)
        self.bind_ip = bind_ip
        self.game_url = game_url
        self.server = None

    def stop(self):
        if self.server:
            self.server.shutdown()

    def run(self):
        PortalHandler.game_url = self.game_url
        self.server = ThreadingHTTPServer((self.bind_ip, HTTP_PORT), PortalHandler)
        print(f"Портал: http://mindlab.lan -> {self.game_url}")
        self.server.serve_forever()


def android_chrome_intent_url(game_url):
    parsed = urlparse(game_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return game_url

    target = parsed.netloc + (parsed.path or "/")
    if parsed.query:
        target += f"?{parsed.query}"

    fallback = quote(game_url, safe="")
    return (
        f"intent://{target}"
        f"#Intent;scheme={parsed.scheme};"
        f"package=com.android.chrome;"
        f"action=android.intent.action.VIEW;"
        f"category=android.intent.category.BROWSABLE;"
        f"S.browser_fallback_url={fallback};end"
    )


def game_available(game_url):
    parsed = urlparse(game_url)
    port = parsed.port
    if not port:
        port = 443 if parsed.scheme == "https" else 80

    candidates = ["127.0.0.1"]
    if parsed.hostname and parsed.hostname not in ("mindlab.lan", "localhost"):
        candidates.append(parsed.hostname)

    for host in candidates:
        try:
            with socket.create_connection((host, port), timeout=0.25):
                return True
        except OSError:
            continue
    return False


def is_connectivity_check(path):
    normalized = path.lower()
    return normalized in {
        "/hotspot-detect.html",
        "/library/test/success.html",
        "/success.txt",
        "/connecttest.txt",
        "/ncsi.txt",
    } or normalized.startswith("/generate_204")


def interface_details(interface):
    try:
        return subprocess.check_output(["/sbin/ifconfig", interface], text=True, stderr=subprocess.DEVNULL)
    except subprocess.CalledProcessError:
        return ""


def interface_exists(interface):
    return bool(interface_details(interface))


def interface_is_active(details):
    return "status: active" in details


def score_game_interface(interface, internet_interface, require_active):
    if interface == internet_interface or interface.startswith(SKIP_INTERFACE_PREFIXES):
        return None
    if not re.match(r"^en\d+$", interface):
        return None

    details = interface_details(interface)
    if "ether " not in details:
        return None

    score = 0
    mac_match = re.search(r"\bether\s+([0-9a-f:]{17})", details, re.IGNORECASE)
    mac = mac_match.group(1).lower() if mac_match else ""
    if mac in KNOWN_GAME_ETHERNET_MACS:
        score += 100

    active = interface_is_active(details)
    if active:
        score += 50
    elif require_active or mac not in KNOWN_GAME_ETHERNET_MACS:
        return None

    if any(marker in details for marker in ("1000baseT", "100baseTX", "10baseT", "<full-duplex>")):
        score += 20
    if "media: autoselect" in details:
        score += 10

    return score


def resolve_game_interface(interface, internet_interface, require_active=True):
    if interface and interface != "auto":
        details = interface_details(interface)
        if details and (not require_active or interface_is_active(details)):
            return interface
        print("")
        if details:
            print(f"Стоп: интерфейс {interface} найден, но Ethernet-link сейчас не активен.")
        else:
            print(f"Стоп: интерфейс {interface} сейчас не найден.")
        print("Отключите и снова подключите USB-C хаб, затем кабель в LAN-порт Archer.")
        print("Если macOS выдаст новый номер, можно запустить так: MINDLAB_INTERFACE=enX ./tools/mindlab_network/start_mindlab_network.command")
        sys.exit(1)

    candidates = []
    for _, name in socket.if_nameindex():
        score = score_game_interface(name, internet_interface, require_active)
        if score is not None:
            candidates.append((score, name))

    if candidates:
        candidates.sort(reverse=True)
        selected = candidates[0][1]
        print(f"Сеть: игровой Ethernet найден автоматически: {selected}")
        return selected

    print("")
    print("Стоп: игровой USB-Ethernet сейчас не найден или Ethernet-link не активен.")
    print("Проверьте, что USB-C хаб подключен к MacBook, а кабель идет из хаба в LAN-порт Archer.")
    print("После переподключения подождите 5 секунд и запустите команду еще раз.")
    sys.exit(1)


def parse_default_route():
    try:
        output = subprocess.check_output(["/sbin/route", "-n", "get", "default"], text=True)
    except subprocess.CalledProcessError:
        return None, None

    gateway = None
    interface = None
    for line in output.splitlines():
        line = line.strip()
        if line.startswith("gateway:"):
            gateway = line.split(":", 1)[1].strip()
        elif line.startswith("interface:"):
            interface = line.split(":", 1)[1].strip()
    return interface, gateway


def remove_interface_default_routes(interface):
    for _ in range(5):
        current_interface, current_gateway = parse_default_route()
        if current_interface != interface or not current_gateway:
            return
        print(f"Сеть: убираю ошибочный интернет-маршрут через {interface} -> {current_gateway}")
        subprocess.run(["/sbin/route", "delete", "default", current_gateway], check=False)


def ensure_default_route(original_interface, original_gateway):
    current_interface, current_gateway = parse_default_route()
    if current_interface == original_interface and current_gateway == original_gateway:
        print(f"Интернет ведущего: остался через {current_interface} -> {current_gateway}")
        return

    if not original_gateway:
        print("Внимание: не удалось проверить основной интернет-маршрут.")
        return

    print(
        "Внимание: основной маршрут изменился. "
        f"Возвращаю интернет ведущего через {original_interface} -> {original_gateway}"
    )
    subprocess.run(["/sbin/route", "change", "default", original_gateway], check=False)


def bind_to_interface(sock, interface):
    if not interface:
        return
    index = socket.if_nametoindex(interface)
    try:
        sock.setsockopt(socket.IPPROTO_IP, IP_BOUND_IF, struct.pack("I", index))
    except OSError:
        pass


def configure_interface(interface, host_ip):
    remove_interface_default_routes(interface)
    print(f"Сеть: назначаю {interface} адрес {host_ip}")
    subprocess.run(
        ["/sbin/ifconfig", interface, "inet", host_ip, "netmask", "255.255.255.0", "up"],
        check=True,
    )
    remove_interface_default_routes(interface)


def require_root():
    if os.geteuid() != 0:
        print("Этот запуск должен идти с правами администратора.")
        print("Закройте окно и запустите start_mindlab_network.command.")
        sys.exit(1)


def main():
    parser = argparse.ArgumentParser(description="MindLab classroom captive portal")
    parser.add_argument("--interface", default="auto")
    parser.add_argument("--host-ip", default="10.10.0.1")
    parser.add_argument("--pool-start", default="10.10.0.100")
    parser.add_argument("--pool-end", default="10.10.0.220")
    parser.add_argument("--game-url", default="http://mindlab.lan:3000")
    parser.add_argument("--lease-seconds", type=int, default=3600)
    parser.add_argument("--internet-interface", default="en0")
    parser.add_argument("--configure-only", action="store_true")
    parser.add_argument("--print-interface", action="store_true")
    args = parser.parse_args()

    if args.print_interface:
        print(resolve_game_interface(args.interface, args.internet_interface))
        return

    require_root()

    args.interface = resolve_game_interface(
        args.interface,
        args.internet_interface,
        require_active=not args.configure_only,
    )

    default_interface, default_gateway = parse_default_route()
    if default_interface:
        print(f"Интернет ведущего до запуска: {default_interface} -> {default_gateway}")
    if default_interface and default_interface != args.internet_interface:
        print("")
        print(f"Стоп: основной интернет сейчас не через Wi‑Fi {args.internet_interface}, а через {default_interface}.")
        print("Не запускаю игровую сеть, чтобы не сбить интернет ведущего.")
        sys.exit(1)

    configure_interface(args.interface, args.host_ip)
    ensure_default_route(default_interface, default_gateway)

    if args.configure_only:
        print("")
        print(f"Готово: {args.interface} настроен как игровой порт {args.host_ip}.")
        return

    servers = [
        DHCPServer(
            interface=args.interface,
            server_ip=args.host_ip,
            dns_ip=args.host_ip,
            pool_start=args.pool_start,
            pool_end=args.pool_end,
            lease_seconds=args.lease_seconds,
        ),
        DNSServer(bind_ip=args.host_ip, answer_ip=args.host_ip),
        HTTPPortal(bind_ip=args.host_ip, game_url=args.game_url),
    ]

    stop = threading.Event()

    def handle_stop(_signum, _frame):
        stop.set()

    signal.signal(signal.SIGINT, handle_stop)
    signal.signal(signal.SIGTERM, handle_stop)

    for server in servers:
        server.start()

    print("")
    print("Готово: подключите планшет к Wi-Fi Archer.")
    print("Если окно не открылось само, откройте на планшете http://mindlab.lan")
    print("Для остановки нажмите Ctrl+C или закройте это окно.")
    print("")

    try:
        while not stop.is_set():
            time.sleep(0.5)
    finally:
        for server in servers:
            server.stop()
        print("Сеть MindLab остановлена.")


if __name__ == "__main__":
    main()
