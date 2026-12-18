#!/usr/bin/env python3
"""Own the local rosbridge process group and the Polar Compose service."""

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
COMPOSE = ["docker", "compose", "--project-name", "polar-gcs",
           "--project-directory", str(ROOT), "-f", str(ROOT / "compose.gcs.yaml")]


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
    parser = argparse.ArgumentParser(description="Start Polar in Docker and native rosbridge; Ctrl+C stops both.")
    parser.parse_args()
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
            raise RuntimeError("The GCS launcher requires Linux (Docker host networking and native ROS 2).")
        for command in ["docker", "ros2"]:
            if not shutil.which(command):
                raise RuntimeError(f"Cannot find {command}. Install Docker Compose and source ROS/Farol2 (or configure gcs.local).")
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
        for package in ["rosbridge_server", "rosapi", "farol2_interfaces"]:
            try:
                run(["ros2", "pkg", "prefix", package], capture=True)
            except RuntimeError as error:
                raise RuntimeError(f"Cannot find ROS package {package}. Source ROS and Farol2, or set their setup paths in gcs.local.") from error
        require_free_port(9090)
        require_free_port(port)
        print("Building Polar (unchanged layers are cached)…", flush=True)
        run(COMPOSE + ["build", "polar"])
        # A build can take several minutes; check again before taking ownership.
        require_free_port(9090)
        require_free_port(port)
        bridge = start(["ros2", "launch", "rosbridge_server", "rosbridge_websocket_launch.xml"])
        compose_started = True
        polar = start(COMPOSE + ["up", "--no-build", "--abort-on-container-exit", "--exit-code-from", "polar", "polar"])
        print(f"Starting GCS: http://localhost:{port} (other machines: http://<gcs-ip>:{port}). Ctrl+C stops both services.", flush=True)
        while True:
            for name, process in [("rosbridge", bridge), ("Polar", polar)]:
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
                print(f"Could not stop Polar container: {error}. Run docker compose -p polar-gcs -f compose.gcs.yaml stop.", file=sys.stderr)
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
