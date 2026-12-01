#!/usr/bin/env python3
"""Build ZukiMix updates from the published Native UI APK."""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

from android_binary import append_string_pool, chunk_header
from native_ui import AndroidXml, INTEGER, attr, signed_in_home_resources

PROJECT = Path(__file__).resolve().parent
MANIFEST = "AndroidManifest.xml"
SIGNATURE = re.compile(r"META-INF/[^/]+\.(?:RSA|DSA|EC|SF|MF)", re.IGNORECASE)


def verify_base(path, expected):
    with path.open("rb") as apk:
        if hashlib.file_digest(apk, "sha256").hexdigest() != expected:
            raise ValueError(f"ZukiMix base APK did not match the pinned SHA-256: {path}")


def patch_manifest(data, number):
    manifest = AndroidXml(data, chunk_header, append_string_pool)
    # The baseline's 32-bit versionCode is already at the signed integer limit.
    # Preserve versionName: the native client reads it for its network identity
    # (Ltuj.b -> Lsuh.f in the pinned APK). ZukiMix versions belong to release
    # tags and filenames; they are not YouTube Music protocol versions.
    manifest.set(
        "manifest",
        attr(0x0101021B, "versionCode", INTEGER, number),
        attr(0x01010576, "versionCodeMajor", INTEGER, 1),
    )
    return manifest.build()


def build_update(base_apk, output, patches, version, number, build_tools, publish_baseline):
    with ZipFile(base_apk) as original:
        entries = set(original.namelist())
        resources = signed_in_home_resources(original, chunk_header, append_string_pool)
        resources.update({name: path.read_bytes() for name, path in patches.items()})
        patches = {
            name: data for name, data in resources.items()
            if name not in entries or original.read(name) != data
        }
        if not patches and not publish_baseline:
            return False

        manifest = patch_manifest(original.read(MANIFEST), number)
        with tempfile.TemporaryDirectory(prefix="zukimix-update-") as directory:
            unaligned = Path(directory) / "update.apk"
            with ZipFile(unaligned, "w") as apk:
                for entry in original.infolist():
                    name = entry.filename
                    if SIGNATURE.fullmatch(name):
                        continue
                    if name == MANIFEST:
                        data = manifest
                    elif name in patches:
                        data = patches.pop(name)
                    else:
                        data = original.read(entry)
                    apk.writestr(entry, data)
                for name, data in patches.items():
                    apk.writestr(name, data)

            subprocess.run([build_tools / "zipalign", "-P", "16", "-f", "4", unaligned, output], check=True)
            subprocess.run([build_tools / "zipalign", "-c", "-P", "16", "4", output], check=True)
        return True


def main():
    baseline = json.loads((PROJECT / "base.json").read_text())
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-apk", type=Path, help="Local copy of the pinned APK")
    parser.add_argument("--output-dir", type=Path, default=Path("build/native"))
    parser.add_argument("--updates", type=Path, default=PROJECT / "updates")
    parser.add_argument("--build-number", type=int, default=baseline["first_zukimix_update"], help="Patch number in the ZukiMix 1.0.x series")
    parser.add_argument("--publish-baseline", action="store_true", help="Apply the ZukiMix release version even without entry changes")
    parser.add_argument("--build-tools", type=Path, required=True)
    parser.add_argument("--github-output", type=Path)
    args = parser.parse_args()
    if not 1 <= args.build_number <= 0x7FFFFFFF:
        parser.error("Build number must be a positive Android version code")

    baseline = json.loads((PROJECT / "base.json").read_text())
    version = f"1.0.{args.build_number}"
    args.output_dir.mkdir(parents=True, exist_ok=True)
    patches = {path.relative_to(args.updates).as_posix(): path for path in args.updates.rglob("*") if path.is_file()}
    for name in patches:
        if name == MANIFEST or name.startswith("META-INF/"):
            parser.error(f"APK manifest and signing metadata are managed by the build: {name}")

    with tempfile.TemporaryDirectory(prefix="zukimix-base-") as directory:
        base_apk = args.base_apk or (Path(directory) / baseline["name"])
        if args.base_apk is None:
            with urlopen(baseline["url"], timeout=45) as download, base_apk.open("wb") as output:
                shutil.copyfileobj(download, output)
        verify_base(base_apk, baseline["sha256"])
        subprocess.run([args.build_tools / "apksigner", "verify", base_apk], check=True)

        unsigned = args.output_dir / "ZukiMix-unsigned.apk"
        changed = build_update(base_apk, unsigned, patches, version, args.build_number, args.build_tools, args.publish_baseline)
        if changed:
            print(f"Native UI update ready to sign: {unsigned}")
        else:
            destination = args.output_dir / baseline["name"]
            if base_apk.resolve() != destination.resolve():
                shutil.copyfile(base_apk, destination)
            print(f"Verified the published Native UI baseline: {destination}")

    if args.github_output:
        with args.github_output.open("a") as output:
            print(f"publish={'true' if changed else 'false'}", file=output)
            print(f"version={version}", file=output)
            print(f"unsigned={unsigned}", file=output)


if __name__ == "__main__":
    main()
