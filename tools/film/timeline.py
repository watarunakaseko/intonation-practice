"""Shared Japanese titles and optional sound descriptions."""
from pathlib import Path

titles = [
    (10, 13.5, 'まず、耳をすませる。'),
    (14, 20.9, '吹いて、音を重ねる。'),
    (22.03, 26.4, '拍を感じて。'),
    (27, 31.6, '拍にのって、吹いてみる。'),
    (32.15, 37.4, '同じ三音を、歌ってみる。'),
    (38.3, 41.8, '録音しながら、吹いてみる。'),
    (42.1, 44.8, '自分の音を聴き直す。'),
    (44.85, 47.15, '二つ目、少し短いかな。'),
    (47.3, 49.96, '二つ目を伸ばして、もう一度。'),
    (50.19, 54.84, '仲間と、息を合わせて。'),
]
closing = '毎日の練習を、もっと豊かに。'
sounds = [
    (.48, 2.65, '譜面を開く音'),
    (4, 5.5, '息を吸う音'),
    (10.2, 11.87, '基準音'),
    (13.8, 15.72, 'トロンボーンの伸ばす音'),
    (16.2, 20.35, '基準音に重なるトロンボーン'),
    (22.2, 26.95, '一定の拍と打音'),
    (27, 31.77, '拍に合わせた三つの音を２回'),
    (32.4, 34.72, 'シ♭、ド、シ♭'),
    (34.8, 37.15, '同じ三つの音を歌う声'),
    (39, 41.33, '二つ目が短く切れる'),
    (42.6, 44.93, '直前の演奏の再生音'),
    (47.4, 49.73, '二つ目を長くした演奏'),
    (52.2, 54.54, '三人の音が重なる'),
    (54.6, 56.3, '和音の余韻'),
]


def stamp(seconds):
    ms = round(seconds * 1000)
    return f'00:{ms//60000:02}:{ms//1000%60:02}.{ms%1000:03}'


def captions():
    # Lower thirds are already embedded. Keep the optional layer above them.
    return 'WEBVTT\n\n' + '\n\n'.join(
        f'{stamp(a)} --> {stamp(b)} line:0\n［{label}］' for a, b, label in sounds
    ) + '\n'


if __name__ == '__main__':
    (Path(__file__).resolve().parents[2] / 'development-guide/film/captions.vtt').write_text(captions())
