"""Build and validate a shareable source ZIP from a Git commit."""
import argparse
from pathlib import Path, PurePosixPath
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
PREFIX = "PharmaSense/"
FORBIDDEN_DIRECTORIES = {".git", ".venv", ".venv-win", "node_modules", "dist", "__pycache__"}
REQUIRED_FILES = {"package-lock.json", "backend/requirements.txt", "backend/.env.example",
                  "backend/database/pharmasense_updated.db"}


def verify(path):
    with ZipFile(path) as archive:
        if archive.testzip():
            raise ValueError("The source ZIP failed its checksum check.")
        names = {name.removeprefix(PREFIX) for name in archive.namelist()}
    for name in names:
        parts = PurePosixPath(name).parts
        if not parts:
            continue
        filename = parts[-1]
        if (FORBIDDEN_DIRECTORIES.intersection(parts) or
                ((filename.startswith(".env") or filename.endswith(".env")) and filename != ".env.example") or
                filename.startswith("pharmasense.sqlite3")):
            raise ValueError(f"Unsafe release archive entry: {name}")
    if not REQUIRED_FILES.issubset(names) or not all(
        any(name.startswith(directory) and name.endswith(extension) for name in names)
        for directory, extension in (("backend/tests/", ".py"), ("src/test/", ".jsx"))
    ):
        raise ValueError("The source ZIP is missing required release files.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--commit", default="HEAD")
    args = parser.parse_args()
    target = args.output.resolve()
    commit = subprocess.check_output(
        ["git", "rev-parse", "--verify", "--end-of-options", f"{args.commit}^{{commit}}"],
        cwd=ROOT, text=True,
    ).strip()
    with TemporaryDirectory(prefix=".pharmasense-source-", dir=target.parent) as temporary:
        staged = Path(temporary) / "source.zip"
        subprocess.run(["git", "archive", "--format=zip", f"--prefix={PREFIX}",
                        f"--output={staged}", commit], cwd=ROOT, check=True)
        verify(staged)
        target.hardlink_to(staged)
    print(f"Verified source ZIP for {commit[:12]}: {target}")


if __name__ == "__main__":
    main()
