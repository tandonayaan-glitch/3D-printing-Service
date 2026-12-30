import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SERVER_ONLY = ("fastapi", "uvicorn", "argon2", "cryptography", "defusedxml", "multipart", "pydantic")


def test_gateway_needs_only_its_own_requirements():
    """A gateway installs gateway/requirements.txt and nothing else."""
    code = (
        "import sys\n"
        f"sys.modules.update(dict.fromkeys({SERVER_ONLY!r}))\n"
        f"sys.path[:0] = [{str(ROOT / 'backend')!r}, {str(ROOT / 'gateway')!r}]\n"
        "import a1gateway.__main__, a1gateway.discovery\n"
        "from a1gateway.agent import build_drivers\n"
        "build_drivers({'simulate': True})\n"
        "build_drivers({'printer': {'host': '192.168.1.2', 'serial': 'A' * 15, 'access_code': '12345678'}})\n"
    )
    result = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
