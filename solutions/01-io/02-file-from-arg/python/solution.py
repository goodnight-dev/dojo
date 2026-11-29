# 01-io/02-file-from-arg: Read a File from an Argument
# Prompt: katas/01-io/02-file-from-arg/kata.md
# Run: python solution.py
import sys
from pathlib import Path

EXPECTED_ARGS = 2  # script name and filename


def main() -> None:
    if len(sys.argv) < EXPECTED_ARGS:
        sys.stderr.write("Usage: python solution.py <filename>\n")
        sys.exit(1)
    filename = sys.argv[1]
    try:
        sys.stdout.buffer.write(Path(filename).read_bytes())
    except FileNotFoundError, OSError:
        sys.stderr.write(f"Error: File '{filename}' not found.\n")
        sys.exit(1)


if __name__ == "__main__":
    main()
