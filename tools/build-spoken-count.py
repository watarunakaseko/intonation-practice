#!/usr/bin/env python3
"""Create the two local PCM count packs from VOICEVOX Nemo and Kokoro."""
import argparse
import io
from pathlib import Path
import wave

import numpy as np
import soundfile as sf

RATE = 24000
SLOT = 11040
WORDS = {
    'ja': 'イチ ニ サン シ ゴ ロク ナナ ハチ キュウ ジュウ ジュウイチ ジュウニ'.split(),
    'en': 'one two three four five six seven eight nine ten eleven twelve'.split(),
}


def edit(samples):
    window = 120
    energy = np.sqrt(np.convolve(samples**2, np.ones(window)/window, 'same'))
    onset = np.flatnonzero(energy > np.max(energy)*.038)
    if not onset.size:
        raise ValueError('No voice detected')
    clip = samples[max(0,onset[0]-48):min(samples.size,onset[-1]+144)].copy()
    rms = np.sqrt(np.mean(clip**2))
    clip *= min(.17/rms, .86/np.max(np.abs(clip)))
    clip[:96] *= np.linspace(0,1,96)
    clip[-144:] *= np.linspace(1,0,144)
    if clip.size >= SLOT:
        raise ValueError(f'Count word exceeds slot ({clip.size/RATE:.3f} s).')
    return np.pad(clip,(0,SLOT-clip.size))


def japanese(root):
    from voicevox_core import blocking
    runtime = next(root.glob('voicevox_onnxruntime-linux-*/lib/libvoicevox_onnxruntime.so'))
    synthesizer = blocking.Synthesizer(blocking.Onnxruntime.load_once(filename=str(runtime)),
                                      blocking.OpenJtalk(str(root/'open_jtalk_dic_utf_8-1.11')),
                                      acceleration_mode='CPU',cpu_num_threads=2)
    style = 10001
    with blocking.VoiceModelFile.open(root/'n0.vvm') as model:
        synthesizer.load_voice_model(model)
    for word in WORDS['ja']:
        query = synthesizer.create_audio_query(word,style)
        query.speed_scale = 1.32
        query.intonation_scale = .85
        query.pre_phoneme_length = query.post_phoneme_length = .06
        query.output_sampling_rate = RATE
        samples, _ = sf.read(io.BytesIO(synthesizer.synthesis(query,style,enable_interrogative_upspeak=False)))
        yield samples


def english(root):
    from kokoro_onnx import Kokoro
    model = Kokoro(str(root/'kokoro-v1.0.int8.onnx'),str(root/'voices-v1.0.bin'))
    for word in WORDS['en']:
        samples, rate = model.create(word,voice='am_michael',speed=1.3,lang='en-us')
        if rate != RATE:
            raise ValueError('Unexpected Kokoro sample rate')
        yield samples


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('assets',type=Path)
    parser.add_argument('--language',choices=['ja','en'])
    args = parser.parse_args()
    audio = Path(__file__).resolve().parents[1]/'audio'
    for language, generate in [('ja',japanese),('en',english)]:
        if args.language and args.language != language:
            continue
        entries = [edit(samples) for samples in generate(args.assets)]
        with wave.open(str(audio/f'count-{language}.wav'),'wb') as output:
            output.setparams((1,2,RATE,0,'NONE','not compressed'))
            output.writeframes(np.round(np.concatenate(entries)*32767).astype('<i2').tobytes())
        print(language, [round((np.flatnonzero(entry)[-1]+1)/RATE,3) for entry in entries])


if __name__ == '__main__':
    main()
