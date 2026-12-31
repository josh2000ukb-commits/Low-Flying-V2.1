"""Archive a game version in Documentation/V1.x.zip."""
import argparse
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PROJECT_FILES = ("index.html", "start.bat", "server.py", "package.json",
                 "DECISIONS.md", "QUESTIONS.md", "STATUS.md", "TESTS.md")
PROJECT_DIRS = ("css", "js", "docs", "tests", "old")


def archive_version(version):
    if not re.fullmatch(r"V\d+\.\d+", version):
        raise ValueError("Use a version such as V1.6")
    destination = ROOT / "Documentation" / f"{version}.zip"
    destination.parent.mkdir(exist_ok=True)
    files = [ROOT / name for name in PROJECT_FILES if (ROOT / name).is_file()]
    for name in PROJECT_DIRS:
        directory = ROOT / name
        if directory.is_dir():
            files.extend(p for p in directory.rglob("*") if p.is_file()
                         and "__pycache__" not in p.parts and p.suffix != ".pyc")
    # Exclusive creation protects earlier snapshots from accidental overwrite.
    with zipfile.ZipFile(destination, "x", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in sorted(files):
            archive.write(path, f"{version}/{path.relative_to(ROOT).as_posix()}")
    return destination


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("version")
    print(archive_version(parser.parse_args().version))
