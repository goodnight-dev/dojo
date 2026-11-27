# 01-io/01-read-a-file: Read a File
# Prompt: katas/01-io/01-read-a-file/kata.md
# Run: python solution.py
from pathlib import Path
from sys import stdout


def main() -> None:
    stdout.buffer.write(Path("input.txt").read_bytes())


if __name__ == "__main__":
    main()
