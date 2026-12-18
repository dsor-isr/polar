#!/usr/bin/env python3
"""Run the Polar Compose service and, with --rosbridge, a native rosbridge process group."""

import argparse
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import time


ROOT = Path(__file__).resolve().parent.parent
# Relative paths in the Compose file resolve from docker/. The fixed project name
# keeps the existing polar-gcs_gcs_data volume.
COMPOSE = ["docker", "compose", "--project-name", "polar-gcs",
           "-f", str(ROOT / "docker" / "compose.yaml")]


class Shutdown(Exception):
    def __init__(self, code):
        self.code = code


def interrupt(signum, _frame):
    raise Shutdown(128 + signum)


def signal_group(process, signum):
    try:
        os.killpg(process.pid, signum)
    except ProcessLookupError:
        pass


def require_free_port(port):
    # Bind rather than connect: an unrelated listener must never be reused or stopped.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        # Permit a quick restart after HTTP/WebSocket connections leave TIME_WAIT.
        # This still rejects ports belonging to a listening server.
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            listener.bind(("0.0.0.0", port))
        except OSError as error:
            raise RuntimeError(f"Port {port} is unavailable. Stop the existing service first: {error}") from error


def main():
    parser = argparse.ArgumentParser(description="Start Polar in Docker; Ctrl+C stops it.")
    parser.add_argument("--rosbridge", action="store_true",
                        help="also start rosbridge + rosapi natively (needs ROS 2 and Farol2 sourced)")
    with_bridge = parser.parse_args().rosbridge
    children = []
    compose_started = False
    exit_code = 0

    def start(command, capture=False):
        process = subprocess.Popen(command, cwd=ROOT, start_new_session=True,
                                   stdout=subprocess.PIPE if capture else None,
                                   stderr=subprocess.STDOUT if capture else None,
                                   text=True)
        children.append(process)
        return process

    def run(command, capture=False):
        process = start(command, capture)
        output, _ = process.communicate()
        if process.returncode:
            raise RuntimeError(f"Command failed: {' '.join(command)}" + (f"\n{output.strip()}" if output else ""))
        children.remove(process)
        return (output or "").strip()

    signal.signal(signal.SIGINT, interrupt)
    signal.signal(signal.SIGTERM, interrupt)
    try:
        if sys.platform != "linux":
            raise RuntimeError("The GCS launcher requires Linux (Docker host networking).")
        if not shutil.which("docker"):
            raise RuntimeError("Cannot find docker. Install Docker Engine with the Compose plugin.")
        if with_bridge and not shutil.which("ros2"):
            raise RuntimeError("Cannot find ros2. Source ROS and Farol2 (or configure gcs.local) to use --rosbridge.")
        try:
            port = int(os.environ.get("POLAR_PORT", "5180"))
        except ValueError as error:
            raise RuntimeError("POLAR_PORT must be an integer from 1 to 65535.") from error
        if not 1 <= port <= 65535 or port == 9090:
            raise RuntimeError("POLAR_PORT must be from 1 to 65535 and different from rosbridge port 9090.")
        run(["docker", "compose", "version"], capture=True)
        run(["docker", "info"], capture=True)
        if run(COMPOSE + ["ps", "--status", "running", "-q"], capture=True):
            raise RuntimeError("Polar's GCS container is already running. Stop its launcher before starting another.")
        if with_bridge:
            for package in ["rosbridge_server", "rosapi", "farol2_interfaces"]:
                try:
                    run(["ros2", "pkg", "prefix", package], capture=True)
                except RuntimeError as error:
                    raise RuntimeError(f"Cannot find ROS package {package}. Source ROS and Farol2, or set their setup paths in gcs.local.") from error
        # Without --rosbridge, port 9090 belongs to a bridge started elsewhere.
        ports = [9090, port] if with_bridge else [port]
        for required in ports:
            require_free_port(required)
        print("Building Polar (unchanged layers are cached)…", flush=True)
        run(COMPOSE + ["build", "polar"])
        # A build can take several minutes; check again before taking ownership.
        for required in ports:
            require_free_port(required)
        services = []
        if with_bridge:
            services.append(("rosbridge", start(["ros2", "launch", "rosbridge_server", "rosbridge_websocket_launch.xml"])))
        compose_started = True
        services.append(("Polar", start(COMPOSE + ["up", "--no-build", "--abort-on-container-exit", "--exit-code-from", "polar", "polar"])))
        print(f"Starting GCS: http://localhost:{port} (other machines: http://<gcs-ip>:{port}). Ctrl+C stops it.", flush=True)
        if not with_bridge:
            print("Polar expects rosbridge at ws://<this machine>:9090. Start one yourself, or rerun with --rosbridge.", flush=True)
        while True:
            for name, process in services:
                code = process.poll()
                if code is not None:
                    print(f"{name} exited ({code}); stopping GCS.", file=sys.stderr)
                    raise Shutdown(code if code >= 0 else 128 - code)
            time.sleep(0.1)
    except Shutdown as shutdown:
        exit_code = shutdown.code
    except (OSError, RuntimeError) as error:
        print(f"Cannot start GCS: {error}", file=sys.stderr)
        exit_code = 1
    finally:
        # A second Ctrl+C must not interrupt cleanup and orphan ROS descendants.
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        for process in children:
            signal_group(process, signal.SIGINT)
        if compose_started:
            try:
                # Containers belong to the Docker daemon, not the CLI process group.
                subprocess.run(COMPOSE + ["stop", "--timeout", "10", "polar"], cwd=ROOT, check=True, timeout=20)
            except (OSError, subprocess.SubprocessError) as error:
                print(f"Could not stop Polar container: {error}. Run docker compose -p polar-gcs -f docker/compose.yaml stop.", file=sys.stderr)
                exit_code = 1
        deadline = time.monotonic() + 10
        for process in children:
            try:
                process.wait(timeout=max(0, deadline - time.monotonic()))
            except subprocess.TimeoutExpired:
                pass
        for process in children:
            # Also remove descendants if their launcher exited before its nodes.
            signal_group(process, signal.SIGKILL)
            process.wait()
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
