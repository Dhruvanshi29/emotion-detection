"""Best-effort acoustic feature extraction (plan §7).

- WAV (PCM): compute energy_rms, pause_ratio, and duration from the raw
  samples using stdlib only (no ffmpeg/librosa needed).
- Any other container (webm, mp3, m4a, etc.): return duration from STT
  segments if provided; leave acoustic fields None.

Pitch (F0) is intentionally NOT computed here — reliable pitch tracking
needs a numerical DSP stack. Marking it as future work per plan §7.
Raw audio bytes are consumed here and MUST NOT be persisted (§18).
"""
from __future__ import annotations

import io
import logging
import math
import struct
import sys
import wave
from array import array
from dataclasses import dataclass
from typing import Optional

logger = logging.getLogger(__name__)


@dataclass
class AcousticFeatures:
    features_available: bool
    duration_seconds: Optional[float] = None
    energy_rms: Optional[float] = None
    pause_ratio: Optional[float] = None
    # Frames scanned during analysis — useful for debugging without leaking audio.
    frame_count: Optional[int] = None


def extract_features(
    audio: bytes,
    *,
    content_type: str,
    stt_duration: Optional[float] = None,
) -> AcousticFeatures:
    ct = (content_type or "").lower()
    is_wav = ct.startswith("audio/wav") or ct.startswith("audio/x-wav") or ct.startswith(
        "audio/wave"
    )
    if not is_wav:
        # Sniff RIFF header as a fallback (browsers sometimes send audio/webm even
        # when the encoded content is actually a WAV).
        is_wav = len(audio) >= 12 and audio[:4] == b"RIFF" and audio[8:12] == b"WAVE"

    if not is_wav:
        return AcousticFeatures(
            features_available=False, duration_seconds=stt_duration
        )

    try:
        return _analyze_wav(audio)
    except (wave.Error, EOFError, struct.error, ValueError) as e:
        logger.warning("acoustic: WAV analysis failed: %s", e)
        return AcousticFeatures(
            features_available=False, duration_seconds=stt_duration
        )


_SAMPLE_CODES = {1: ("B", 128.0), 2: ("h", 32768.0), 4: ("i", float(1 << 31))}


def _analyze_wav(audio: bytes) -> AcousticFeatures:
    """Single pass over ~30 ms frames, so memory stays flat for long clips."""
    frame_energy: list[tuple[float, int]] = []  # (sum of squares, sample count)
    with wave.open(io.BytesIO(audio), "rb") as wf:
        n_channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        if framerate == 0 or wf.getnframes() == 0:
            return AcousticFeatures(features_available=False)
        if sampwidth not in _SAMPLE_CODES:
            return AcousticFeatures(
                features_available=False,
                duration_seconds=wf.getnframes() / float(framerate),
            )
        code, max_amp = _SAMPLE_CODES[sampwidth]
        frame_len = max(1, int(framerate * 0.03))
        while raw := wf.readframes(frame_len):
            values = array(code)
            values.frombytes(raw[: len(raw) - len(raw) % sampwidth])
            if sys.byteorder == "big":
                values.byteswap()  # WAV samples are little-endian.
            # 8-bit PCM is unsigned in WAV, centred on 128.
            samples = [v - 128 for v in values] if sampwidth == 1 else values
            if n_channels > 1:
                samples = [
                    sum(samples[i : i + n_channels]) / n_channels
                    for i in range(0, len(samples) - n_channels + 1, n_channels)
                ]
            if len(samples):
                frame_energy.append(
                    (sum(v * v for v in samples) / (max_amp * max_amp), len(samples))
                )

    total_samples = sum(n for _, n in frame_energy)
    if not total_samples:
        return AcousticFeatures(features_available=False)
    # Derived from what was actually read: a truncated upload, or a streaming
    # encoder's placeholder header, can declare far more frames than exist.
    duration = total_samples / float(framerate)
    rms = math.sqrt(sum(e for e, _ in frame_energy) / total_samples)

    # A pause threshold at 20% of RMS works reasonably across gain levels; if
    # the audio is silence RMS will be ~0 and we skip the ratio.
    threshold = max(rms * 0.2, 1e-4)
    pause_ratio: Optional[float] = None
    if rms > 1e-4:
        pauses = sum(1 for e, n in frame_energy if math.sqrt(e / n) < threshold)
        pause_ratio = pauses / len(frame_energy)

    return AcousticFeatures(
        features_available=True,
        duration_seconds=duration,
        energy_rms=rms,
        pause_ratio=pause_ratio,
        frame_count=len(frame_energy),
    )
