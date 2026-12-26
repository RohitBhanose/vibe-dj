"""Stem separation for VIBE DJ.

Reads one JSON command per line on standard input and answers with one JSON event per line on standard output.
  {"cmd": "separate", "id": "...", "pcm": "raw 16-bit stereo 44.1 kHz file", "out": "folder"}
  {"cmd": "pause", "on": true}
Cancelling is done by ending this process.
"""
import json
import sys
import threading
import time
from pathlib import Path

import numpy as np

RUN = threading.Event()
RUN.set()


def say(**event):
    sys.stdout.write(json.dumps(event) + "\n")
    sys.stdout.flush()


def load(device):
    from demucs.api import Separator

    # One pass over 7.8 second pieces stays near 2 GB, well inside the 6 GB of the laptop GPU.
    return Separator(model="htdemucs", device=device, shifts=1, overlap=0.25, split=True)


def separate(separator, job):
    import soundfile
    import torch

    raw = np.fromfile(job["pcm"], dtype=np.int16).reshape(-1, 2)
    wave = torch.from_numpy(raw.T.astype(np.float32) / 32767.0)

    def on_segment(state):
        RUN.wait()
        if state["state"] == "end":
            done = min(1.0, (state["segment_offset"] + 1) / max(1, state["audio_length"]))
            say(event="progress", id=job["id"], progress=round(done, 3))

    separator.update_parameter(callback=on_segment)
    _, parts = separator.separate_tensor(wave, 44100)
    names = {"vocal": "vocals", "drums": "drums", "bass": "bass"}
    out = Path(job["out"])
    out.mkdir(parents=True, exist_ok=True)
    rest = raw.astype(np.int32)
    for name, source in names.items():
        part = np.clip(np.round(parts[source].cpu().numpy().T * 32767.0), -32768, 32767).astype(np.int16)
        soundfile.write(out / f"{name}.flac", part, 44100, subtype="PCM_16")
        rest -= part
    # Whatever is left is the melody, so the four parts always add up to the original.
    soundfile.write(out / "melody.flac", np.clip(rest, -32768, 32767).astype(np.int16), 44100, subtype="PCM_16")


def main():
    import torch

    device = "cuda" if torch.cuda.is_available() else "cpu"
    separator = load(device)
    say(event="ready", engine="gpu" if device == "cuda" else "cpu", device=torch.cuda.get_device_name(0) if device == "cuda" else "CPU")
    jobs = []
    wake = threading.Condition()

    def listen():
        for line in sys.stdin:
            command = json.loads(line)
            if command["cmd"] == "pause":
                (RUN.clear if command["on"] else RUN.set)()
            else:
                with wake:
                    jobs.append(command)
                    wake.notify()
        with wake:
            jobs.append(None)
            wake.notify()

    threading.Thread(target=listen, daemon=True).start()
    while True:
        with wake:
            wake.wait_for(lambda: jobs)
            job = jobs.pop(0)
        if job is None:
            return
        started = time.time()
        try:
            try:
                separate(separator, job)
            except torch.cuda.OutOfMemoryError:
                torch.cuda.empty_cache()
                say(event="note", id=job["id"], message="The graphics card ran out of memory, so this one runs on the processor.")
                device = "cpu"
                separator = load(device)
                separate(separator, job)
            say(event="done", id=job["id"], seconds=round(time.time() - started, 1), device=device)
        except Exception as error:  # reported to the app, which falls back to the rough split
            say(event="failed", id=job["id"], message=f"{type(error).__name__}: {error}")


if __name__ == "__main__":
    main()
