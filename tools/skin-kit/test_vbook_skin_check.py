#!/usr/bin/env python3
"""
Independent QA/QC & Security contract tests for vbook_skin_check.py.
Uses Python stdlib only (unittest, tempfile, zipfile, subprocess, json, ast).
"""

from __future__ import annotations

import ast
import json
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from typing import Any

SCRIPT_PATH = Path(__file__).resolve().parent / "vbook_skin_check.py"


def make_valid_skin(**overrides: Any) -> dict[str, Any]:
    """Return a clean Level 1 skin dict that passes all checks with zero warnings."""
    skin: dict[str, Any] = {
        "schema": 1,
        "minApp": 1,
        "id": "qa_valid_skin",
        "version": 1,
        "name": {"en": "QA Paper", "vi": "Giấy QA"},
        "description": {"en": "Clean paper skin.", "vi": "Skin giấy sạch."},
        "author": "QA",
        "preview": "preview.jpg",
        "tokens": {
            "background": "#f4efe4",
            "text": "#2a2420",
            "ink": "#2a2420",
            "accent": "#a0522d",
        },
        "timeline": [
            {"at": "00:00", "tokens": {"background": "#1c1916", "text": "#e6dccb"}},
            {"at": "05:15", "tokens": {"background": "#1c1916", "text": "#e6dccb"}},
            {"at": "05:30", "tokens": {"background": "#f4efe4", "text": "#2a2420"}},
            {"at": "19:45", "tokens": {"background": "#f1e6d2", "text": "#2a2420"}},
            {"at": "20:00", "tokens": {"background": "#1c1916", "text": "#e6dccb"}},
        ],
        "palettes": [
            {"when": {"dark": True}, "tokens": {"background": "#1c1916", "text": "#e6dccb"}},
        ],
        "body": {"top": 96, "bottom": 60, "left": 28, "right": 28},
        "layers": [
            {
                "type": "text",
                "value": "{chapter.title}",
                "anchor": "top",
                "rect": {"left": 24, "right": 24, "top": 24, "height": 24},
                "size": 16,
                "color": "ink",
            },
        ],
    }
    skin.update(overrides)
    return skin


def run_cli(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SCRIPT_PATH), *args],
        capture_output=True,
        text=True,
        check=False,
    )


def run_check_json(target: Path) -> tuple[int, dict[str, Any]]:
    proc = run_cli("check", str(target), "--json")
    data = json.loads(proc.stdout)
    return proc.returncode, data


def write_skin_folder(
    root: Path,
    skin: dict[str, Any] | None,
    extra_files: dict[str, bytes] | None = None,
    include_preview: bool = True,
) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    if skin is not None:
        (root / "skin.json").write_text(json.dumps(skin, ensure_ascii=False, indent=2), encoding="utf-8")
    if include_preview:
        (root / "preview.jpg").write_bytes(b"\xff\xd8\xff\xd9")
    if extra_files:
        for rel, content in extra_files.items():
            dest = root / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(content)
    return root


class TestCheckValidPackages(unittest.TestCase):
    def test_valid_folder_passes_with_zero_errors_and_warnings(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            folder = write_skin_folder(Path(tmp) / "skin", make_valid_skin())
            code, data = run_check_json(folder)
            self.assertEqual(code, 0)
            self.assertTrue(data["ok"])
            self.assertEqual(data["errors"], [])
            self.assertEqual(data["warnings"], [])
            self.assertEqual(data["id"], "qa_valid_skin")

    def test_valid_root_zip_passes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            zip_path = Path(tmp) / "root_skin.zip"
            with zipfile.ZipFile(zip_path, "w") as zf:
                zf.writestr("skin.json", json.dumps(make_valid_skin()))
                zf.writestr("preview.jpg", b"\xff\xd8\xff\xd9")
            code, data = run_check_json(zip_path)
            self.assertEqual(code, 0)
            self.assertTrue(data["ok"])
            self.assertEqual(data["errors"], [])
            self.assertEqual(data["warnings"], [])

    def test_valid_single_folder_zip_passes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            zip_path = Path(tmp) / "wrapped_skin.zip"
            with zipfile.ZipFile(zip_path, "w") as zf:
                zf.writestr("my_skin/skin.json", json.dumps(make_valid_skin()))
                zf.writestr("my_skin/preview.jpg", b"\xff\xd8\xff\xd9")
            code, data = run_check_json(zip_path)
            self.assertEqual(code, 0)
            self.assertTrue(data["ok"])
            self.assertEqual(data["errors"], [])
            self.assertEqual(data["warnings"], [])


class TestCheckRejectsInvalidPackages(unittest.TestCase):
    def test_rejects_invalid_schema(self) -> None:
        for bad_schema in (0, 2, "1", True, None):
            with tempfile.TemporaryDirectory() as tmp:
                folder = write_skin_folder(Path(tmp) / "s", make_valid_skin(schema=bad_schema))
                code, data = run_check_json(folder)
                self.assertNotEqual(code, 0, f"schema={bad_schema!r} should fail")
                self.assertFalse(data["ok"])
                self.assertTrue(any("schema" in e.lower() for e in data["errors"]))

    def test_rejects_min_app_gt_2(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            folder = write_skin_folder(Path(tmp) / "s", make_valid_skin(minApp=3))
            code, data = run_check_json(folder)
            self.assertNotEqual(code, 0)
            self.assertFalse(data["ok"])
            self.assertTrue(any("minapp" in e.lower() for e in data["errors"]))

    def test_rejects_invalid_id(self) -> None:
        for bad_id in ("", "bad id", "bad/id", "bad.id", "a" * 65, 123):
            with tempfile.TemporaryDirectory() as tmp:
                folder = write_skin_folder(Path(tmp) / "s", make_valid_skin(id=bad_id))
                code, data = run_check_json(folder)
                self.assertNotEqual(code, 0, f"id={bad_id!r} should fail")
                self.assertFalse(data["ok"])
                self.assertTrue(any("id" in e.lower() for e in data["errors"]))

    def test_rejects_missing_skin_json_folder_and_zip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            empty_dir = Path(tmp) / "empty"
            empty_dir.mkdir()
            (empty_dir / "readme.txt").write_text("hi", encoding="utf-8")
            code, data = run_check_json(empty_dir)
            self.assertNotEqual(code, 0)
            self.assertFalse(data["ok"])
            self.assertTrue(any("skin.json" in e for e in data["errors"]))

            zip_path = Path(tmp) / "no_skin.zip"
            with zipfile.ZipFile(zip_path, "w") as zf:
                zf.writestr("readme.txt", "hello")
            code2, data2 = run_check_json(zip_path)
            self.assertNotEqual(code2, 0)
            self.assertFalse(data2["ok"])
            self.assertTrue(any("skin.json" in e for e in data2["errors"]))

    def test_rejects_multi_folder_zip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            zip_path = Path(tmp) / "multi.zip"
            with zipfile.ZipFile(zip_path, "w") as zf:
                zf.writestr("skinA/skin.json", json.dumps(make_valid_skin()))
                zf.writestr("skinA/preview.jpg", b"\xff\xd8\xff\xd9")
                zf.writestr("skinB/extra.txt", "unexpected")
            code, data = run_check_json(zip_path)
            self.assertNotEqual(code, 0)
            self.assertFalse(data["ok"])

    def test_rejects_unsafe_paths(self) -> None:
        unsafe_paths = [
            "../secret.png",
            "images/../../secret.png",
            "/abs/path.png",
            "C:/Windows/win.ini",
            "images\\icon.png",
        ]
        for bad_path in unsafe_paths:
            with tempfile.TemporaryDirectory() as tmp:
                skin = make_valid_skin(
                    layers=[{"type": "image", "src": bad_path, "anchor": "page", "rect": {}}]
                )
                folder = write_skin_folder(Path(tmp) / "s", skin)
                code, data = run_check_json(folder)
                self.assertNotEqual(code, 0, f"unsafe path {bad_path!r} should be rejected")
                self.assertFalse(data["ok"])
                self.assertTrue(
                    any("unsafe" in e.lower() for e in data["errors"]),
                    f"Expected unsafe path error for {bad_path!r}, got {data['errors']}",
                )

    def test_rejects_missing_static_referenced_image(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skin = make_valid_skin(
                layers=[{"type": "image", "src": "images/missing.png", "anchor": "page", "rect": {}}]
            )
            folder = write_skin_folder(Path(tmp) / "s", skin)
            code, data = run_check_json(folder)
            self.assertNotEqual(code, 0)
            self.assertFalse(data["ok"])
            self.assertTrue(any("images/missing.png" in e for e in data["errors"]))


class TestCheckWarnings(unittest.TestCase):
    def test_warns_on_group_depth_gt_4(self) -> None:
        # 5 nested groups (depth 5 > 4)
        layer: dict[str, Any] = {"type": "shape", "fill": "accent", "rect": {"width": 10, "height": 10}}
        for _ in range(5):
            layer = {"type": "group", "layers": [layer]}
        with tempfile.TemporaryDirectory() as tmp:
            skin = make_valid_skin(minApp=2, layers=[layer])
            folder = write_skin_folder(Path(tmp) / "s", skin)
            code, data = run_check_json(folder)
            self.assertEqual(code, 0, f"group depth > 4 should warn, not fail: errors={data['errors']}")
            self.assertTrue(
                any("depth" in w.lower() for w in data["warnings"]),
                f"Expected group depth warning, got warnings={data['warnings']} errors={data['errors']}",
            )

    def test_warns_on_group_children_gt_64(self) -> None:
        children = [
            {"type": "shape", "fill": "accent", "rect": {"left": i, "top": 0, "width": 2, "height": 2}}
            for i in range(65)
        ]
        with tempfile.TemporaryDirectory() as tmp:
            skin = make_valid_skin(minApp=2, layers=[{"type": "group", "layers": children}])
            folder = write_skin_folder(Path(tmp) / "s", skin)
            code, data = run_check_json(folder)
            self.assertEqual(code, 0, f"group children > 64 should warn, not fail: errors={data['errors']}")
            self.assertTrue(
                any("64" in w or "children" in w.lower() for w in data["warnings"]),
                f"Expected group children warning, got warnings={data['warnings']} errors={data['errors']}",
            )

    def test_warns_on_level2_features_with_minapp_1(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skin = make_valid_skin(
                minApp=1,
                body={"top": 96, "bottom": 60, "left": 28, "right": 28, "firstTop": 160},
            )
            folder = write_skin_folder(Path(tmp) / "s", skin)
            code, data = run_check_json(folder)
            self.assertEqual(code, 0, f"L2 features with minApp=1 should warn, not fail: errors={data['errors']}")
            self.assertTrue(
                any("level 2" in w.lower() or "minapp" in w.lower() for w in data["warnings"]),
                f"Expected Level 2 minApp warning, got warnings={data['warnings']} errors={data['errors']}",
            )

    def test_warns_on_wcag_contrast_base_timeline_midpoint_and_dark_palette(self) -> None:
        # 1. Base tokens contrast < 4.5:1
        with tempfile.TemporaryDirectory() as tmp:
            skin = make_valid_skin(tokens={"background": "#ffffff", "text": "#888888"})
            folder = write_skin_folder(Path(tmp) / "s", skin)
            code, data = run_check_json(folder)
            self.assertEqual(code, 0)
            self.assertTrue(any("4.5:1" in w and "base" in w.lower() for w in data["warnings"]))

        # 2. Timeline Oklab midpoint blend > 15 min apart
        with tempfile.TemporaryDirectory() as tmp:
            skin = make_valid_skin(
                timeline=[
                    {"at": "06:00", "tokens": {"background": "#f4efe4", "text": "#2a2420"}},
                    {"at": "20:00", "tokens": {"background": "#1c1916", "text": "#e6dccb"}},
                ]
            )
            folder = write_skin_folder(Path(tmp) / "s", skin)
            code, data = run_check_json(folder)
            self.assertEqual(code, 0)
            self.assertTrue(any("timeline blend" in w.lower() and "4.5:1" in w for w in data["warnings"]))

        # 3. Dark palette contrast < 4.5:1
        with tempfile.TemporaryDirectory() as tmp:
            skin = make_valid_skin(
                palettes=[
                    {"when": {"dark": True}, "tokens": {"background": "#222222", "text": "#444444"}},
                ]
            )
            folder = write_skin_folder(Path(tmp) / "s", skin)
            code, data = run_check_json(folder)
            self.assertEqual(code, 0)
            self.assertTrue(any("palette" in w.lower() and "4.5:1" in w for w in data["warnings"]))

    def test_warns_on_light_day_without_dark_palette(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skin = make_valid_skin(palettes=[])
            folder = write_skin_folder(Path(tmp) / "s", skin)
            code, data = run_check_json(folder)
            self.assertEqual(code, 0)
            self.assertTrue(any("dark palette" in w.lower() for w in data["warnings"]))

    def test_warns_on_header_text_top_lt_14(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skin = make_valid_skin(
                layers=[
                    {
                        "type": "text",
                        "value": "{book.name}",
                        "anchor": "top",
                        "rect": {"left": 20, "top": 8, "height": 16},
                    }
                ]
            )
            folder = write_skin_folder(Path(tmp) / "s", skin)
            code, data = run_check_json(folder)
            self.assertEqual(code, 0)
            self.assertTrue(any("14" in w and "top" in w.lower() for w in data["warnings"]))

    def test_warns_on_missing_en_vi_or_long_name(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skin = make_valid_skin(name={"en": "A Very Long Skin Name Over Twenty"})
            folder = write_skin_folder(Path(tmp) / "s", skin)
            code, data = run_check_json(folder)
            self.assertEqual(code, 0)
            self.assertTrue(any("'vi'" in w for w in data["warnings"]))
            self.assertTrue(any("20" in w for w in data["warnings"]))

    def test_warns_on_missing_preview_jpg(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            folder = write_skin_folder(Path(tmp) / "s", make_valid_skin(), include_preview=False)
            code, data = run_check_json(folder)
            self.assertEqual(code, 0)
            self.assertTrue(any("preview" in w.lower() for w in data["warnings"]))

    def test_warns_on_zip_over_150kb(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            zip_path = Path(tmp) / "big.zip"
            # Incompressible pseudo-random bytes so compressed zip > 150 KB
            payload = bytes((i * 73 + (i >> 3) * 19) & 0xFF for i in range(200 * 1024))
            with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_STORED) as zf:
                zf.writestr("skin.json", json.dumps(make_valid_skin()))
                zf.writestr("preview.jpg", payload)
            self.assertGreater(zip_path.stat().st_size, 150 * 1024)
            code, data = run_check_json(zip_path)
            self.assertEqual(code, 0)
            self.assertTrue(any("150 kb" in w.lower() for w in data["warnings"]))


class TestPackCommand(unittest.TestCase):
    def test_pack_excludes_junk_and_passes_check(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = write_skin_folder(
                Path(tmp) / "my_skin",
                make_valid_skin(),
                extra_files={
                    ".DS_Store": b"junk",
                    "Thumbs.db": b"junk",
                    "__pycache__/foo.pyc": b"bytecode",
                    ".git/HEAD": b"ref: refs/heads/main\n",
                    "images/deco.png": b"\x89PNG\r\n\x1a\n",
                },
            )
            out_zip = Path(tmp) / "dist" / "my_skin.zip"
            proc = run_cli("pack", str(src), str(out_zip))
            self.assertEqual(proc.returncode, 0, f"pack failed: {proc.stderr}")
            self.assertTrue(out_zip.is_file())

            with zipfile.ZipFile(out_zip, "r") as zf:
                names = set(zf.namelist())
            self.assertIn("skin.json", names)
            self.assertIn("preview.jpg", names)
            self.assertIn("images/deco.png", names)
            for forbidden in (".DS_Store", "Thumbs.db", "__pycache__/foo.pyc", ".git/HEAD"):
                self.assertNotIn(forbidden, names)

            code, data = run_check_json(out_zip)
            self.assertEqual(code, 0)
            self.assertTrue(data["ok"])
            self.assertEqual(data["errors"], [])


class TestMissingPillowHandling(unittest.TestCase):
    def _run_without_pillow(self, cli_args: list[str]) -> subprocess.CompletedProcess[str]:
        """Run vbook_skin_check.main(...) with PIL forcibly blocked from import."""
        wrapper = (
            "import sys\n"
            "sys.modules['PIL'] = None\n"
            "sys.modules['PIL.Image'] = None\n"
            f"sys.path.insert(0, {str(SCRIPT_PATH.parent)!r})\n"
            "import vbook_skin_check\n"
            f"sys.exit(vbook_skin_check.main({cli_args!r}))\n"
        )
        return subprocess.run(
            [sys.executable, "-c", wrapper],
            capture_output=True,
            text=True,
            check=False,
        )

    def test_render_handles_missing_pillow_with_exit_2(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            folder = write_skin_folder(Path(tmp) / "skin", make_valid_skin())
            out_dir = Path(tmp) / "renders"
            proc = self._run_without_pillow(["render", str(folder), "--out", str(out_dir)])
            self.assertEqual(proc.returncode, 2)
            self.assertIn("Pillow", proc.stderr)
            self.assertNotIn("Traceback", proc.stderr)

    def test_preview_handles_missing_pillow_with_exit_2(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            folder = write_skin_folder(Path(tmp) / "skin", make_valid_skin())
            out_jpg = Path(tmp) / "preview.jpg"
            proc = self._run_without_pillow(["preview", str(folder), "--out", str(out_jpg)])
            self.assertEqual(proc.returncode, 2)
            self.assertIn("Pillow", proc.stderr)
            self.assertNotIn("Traceback", proc.stderr)


class TestSecurityContracts(unittest.TestCase):
    def test_zip_path_traversal_entry_is_rejected_safely(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            zip_path = Path(tmp) / "evil.zip"
            with zipfile.ZipFile(zip_path, "w") as zf:
                zf.writestr("skin.json", json.dumps(make_valid_skin()))
                zf.writestr("preview.jpg", b"\xff\xd8\xff\xd9")
                zf.writestr("../../evil.png", b"pwned")
            code, data = run_check_json(zip_path)
            self.assertNotEqual(code, 0)
            self.assertFalse(data["ok"])
            self.assertTrue(
                any("unsafe" in e.lower() or "evil.png" in e for e in data["errors"]),
                f"Expected unsafe zip entry rejection, got {data['errors']}",
            )
            # Ensure nothing was written outside tmp
            self.assertFalse((Path(tmp).parent / "evil.png").exists())

    def test_no_eval_or_exec_calls_in_source(self) -> None:
        source = SCRIPT_PATH.read_text(encoding="utf-8")
        tree = ast.parse(source, filename=str(SCRIPT_PATH))
        forbidden_names = {"eval", "exec", "compile", "__import__"}
        forbidden_attrs = {"eval", "exec", "__import__"}
        found: list[tuple[int, str]] = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                if isinstance(node.func, ast.Name) and node.func.id in forbidden_names:
                    found.append((node.lineno, node.func.id))
                elif isinstance(node.func, ast.Attribute) and node.func.attr in forbidden_attrs:
                    found.append((node.lineno, node.func.attr))
        self.assertEqual(found, [], f"Forbidden dynamic execution calls found: {found}")


if __name__ == "__main__":
    unittest.main()
