"""Exercise supervisor lifecycle with stand-in processes, never the live ROS graph."""

import importlib.util
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest


LAUNCHER = Path(__file__).resolve().parents[1] / "scripts/runGcs.py"
# Bypass only port reservations in subprocess lifecycle tests so they can run
# beside an operational GCS. Real socket collision checking is tested separately.
BOOTSTRAP = (
    "import importlib.util,sys; "
    "spec=importlib.util.spec_from_file_location('gcs',sys.argv[1]); "
    "gcs=importlib.util.module_from_spec(spec); spec.loader.exec_module(gcs); "
    "gcs.require_free_port=lambda port: None; sys.argv=sys.argv[1:]; "
    "sys.exit(gcs.main())"
)
FAKE_COMMAND = r'''
import json, os, signal, subprocess, sys, time
from pathlib import Path
name = Path(sys.argv[0]).name
args = sys.argv[1:]
def record(event, **details):
    with open(os.environ['GCS_TEST_LOG'], 'a') as log:
        log.write(json.dumps(dict(event=event, name=name, args=args, pid=os.getpid(), **details)) + '\n')
record('call')
if 'ps' in args and os.environ.get('GCS_TEST_EXISTING'):
    print('existing-container')
    sys.exit(0)
if name == 'ros2' and args[0] == 'pkg' and os.environ.get('GCS_TEST_MISSING_PACKAGE') == args[-1]:
    sys.exit(1)
if 'build' in args:
    sys.exit(int(os.environ.get('GCS_TEST_BUILD_EXIT', '0')))
if 'up' in args or (name == 'ros2' and args[0] == 'launch'):
    signal.signal(signal.SIGINT, lambda *_: sys.exit(0))
    child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)'])
    record('started', child=child.pid)
    if os.environ.get('GCS_TEST_CRASH') == name:
        time.sleep(0.3)
        sys.exit(7)
    while True:
        time.sleep(0.1)
'''


class GcsLifecycleTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.directory = Path(self.temporary.name)
        self.log = self.directory / "calls.jsonl"
        for name in ["docker", "ros2"]:
            path = self.directory / name
            path.write_text(f"#!{sys.executable}\n" + FAKE_COMMAND)
            path.chmod(0o755)
        self.process = None
        self.output = open(self.directory / "output", "w+")

    def tearDown(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            self.process.wait(timeout=15)
        self.output.close()
        self.temporary.cleanup()

    def events(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def launch(self, *arguments, **environment):
        env = dict(os.environ, PATH=f"{self.directory}:{os.environ['PATH']}",
                   GCS_TEST_LOG=str(self.log), POLAR_PORT="5180", **environment)
        self.process = subprocess.Popen([sys.executable, "-B", "-c", BOOTSTRAP, str(LAUNCHER), *arguments],
                                        env=env, stdout=self.output, stderr=self.output)

    def wait_started(self, services=2):
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            if len([event for event in self.events() if event['event'] == 'started']) == services:
                return
            if self.process.poll() is not None:
                break
            time.sleep(0.02)
        self.fail(f"GCS did not start {services} service(s)")

    def assert_clean(self):
        events = self.events()
        for event in events:
            if event['event'] != 'started':
                continue
            for pid in [event['pid'], event['child']]:
                stat = Path(f"/proc/{pid}/stat")
                self.assertTrue(not stat.exists() or stat.read_text().split(') ')[1].startswith('Z'),
                                f"Process {pid} survived shutdown")
        self.assertTrue(any('stop' in event['args'] for event in events))
        self.assertFalse(any('down' in event['args'] or '-v' in event['args'] for event in events))

    def test_default_starts_only_polar_and_never_uses_ros(self):
        self.launch()
        self.wait_started(services=1)
        self.process.send_signal(signal.SIGINT)
        self.assertEqual(self.process.wait(timeout=15), 130)
        self.assert_clean()
        self.assertFalse(any(event['name'] == 'ros2' for event in self.events()))

    def test_ctrl_c_stops_both_and_their_descendants(self):
        self.launch("--rosbridge")
        self.wait_started()
        self.process.send_signal(signal.SIGINT)
        self.assertEqual(self.process.wait(timeout=15), 130)
        self.assert_clean()

    def test_sigterm_stops_both(self):
        self.launch("--rosbridge")
        self.wait_started()
        self.process.terminate()
        self.assertEqual(self.process.wait(timeout=15), 143)
        self.assert_clean()

    def test_either_service_failure_stops_sibling(self):
        for name in ['ros2', 'docker']:
            with self.subTest(service=name):
                self.log.unlink(missing_ok=True)
                self.launch("--rosbridge", GCS_TEST_CRASH=name)
                self.assertEqual(self.process.wait(timeout=15), 7)
                self.assert_clean()

    def test_failed_build_never_starts_ros_or_container(self):
        self.launch("--rosbridge", GCS_TEST_BUILD_EXIT="9")
        self.assertEqual(self.process.wait(timeout=5), 1)
        self.assertFalse(any(event['event'] == 'started' for event in self.events()))

    def test_missing_package_never_builds_or_starts(self):
        self.launch("--rosbridge", GCS_TEST_MISSING_PACKAGE="farol2_interfaces")
        self.assertEqual(self.process.wait(timeout=5), 1)
        self.assertFalse(any('build' in event['args'] or event['event'] == 'started' for event in self.events()))

    def test_existing_gcs_is_never_started_or_stopped(self):
        self.launch(GCS_TEST_EXISTING="1")
        self.assertEqual(self.process.wait(timeout=5), 1)
        self.assertFalse(any('build' in event['args'] or 'stop' in event['args'] or event['event'] == 'started'
                             for event in self.events()))

    def test_port_collision_is_rejected(self):
        spec = importlib.util.spec_from_file_location('gcs', LAUNCHER)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind(('127.0.0.1', 0))
            listener.listen()
            with self.assertRaisesRegex(RuntimeError, 'unavailable'):
                module.require_free_port(listener.getsockname()[1])

    def test_port_can_be_reused_after_connection_closes(self):
        spec = importlib.util.spec_from_file_location('gcs', LAUNCHER)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind(('127.0.0.1', 0))
            port = listener.getsockname()[1]
            listener.listen()
            with socket.create_connection(('127.0.0.1', port)) as client:
                connection, _ = listener.accept()
                connection.close()
                self.assertEqual(client.recv(1), b'')
        module.require_free_port(port)
