import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def locked_versions(path: str) -> dict[str, str]:
    versions = {}
    for raw in (ROOT / path).read_text().splitlines():
        if not raw or raw.startswith(("#", " ", "--")):
            continue
        name, separator, version = raw.partition("==")
        assert separator, f"{path} contains an unpinned requirement: {raw}"
        versions[name] = version.strip().rstrip("\\").strip()
    return versions


def test_backend_locks_pin_every_transitive_dependency() -> None:
    full = locked_versions("requirements.txt")
    vercel = locked_versions("requirements-vercel.txt")
    assert len(full) > len(vercel)
    assert full["rapidocr-onnxruntime"] == "1.4.4"
    assert "rapidocr-onnxruntime" not in vercel
    assert "onnxruntime" not in vercel
    assert "opencv-python" not in vercel


def test_vercel_lock_matches_full_lock_for_shared_packages() -> None:
    full = locked_versions("requirements.txt")
    vercel = locked_versions("requirements-vercel.txt")
    assert set(vercel) <= set(full)
    assert {name: vercel[name] for name in vercel} == {
        name: full[name] for name in vercel
    }


def test_lock_inputs_differ_only_by_the_worker_ocr_dependency() -> None:
    full_input = (ROOT / "requirements.in").read_text().splitlines()
    vercel_input = (ROOT / "requirements-vercel.in").read_text().splitlines()
    filtered = [line for line in full_input if not line.startswith("rapidocr-onnxruntime==")]
    assert filtered == vercel_input


def test_vercel_mirror_installs_its_own_locked_requirements() -> None:
    config = json.loads((ROOT / "vercel.json").read_text())
    assert config["installCommand"] == "pip install -r requirements-vercel.txt"
