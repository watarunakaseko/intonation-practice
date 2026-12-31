#!/usr/bin/env python3
"""Generate the public guide, its PDF, and the versioned product projections."""
import argparse
from collections import Counter
from functools import lru_cache
from hashlib import sha256
from html import escape
from html.parser import HTMLParser
from itertools import groupby
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.parse import quote, urljoin, urlsplit

import qrcode
from PIL import Image
from pypdf import PdfReader
import zxingcpp

ROOT = Path(__file__).resolve().parents[1]
MODEL = ROOT / "docs/product.json"
GUIDE = ROOT / "development-guide"
MATERIALS = ROOT / "materials"
MANIFEST = ROOT / "docs/manual-artifacts.json"
BASICS_BLOCK = "BASICS HELP"
BASICS_CHAPTERS = ("practice", "sync", "technology")
ROUTES = (("A", "normal"), ("B", "lab"))
COMMANDS = {"normal": "【開発】", "lab": "【LAB】", "implement": "【実装】"}
APP_BLOCK = "DEVELOPMENT GUIDE"
HISTORY_BLOCK = "RELEASE HISTORY"
CHANGE_BLOCK = "RELEASE ENTRIES"
DEVELOPMENT_HEADING = "開発体制と使用サービス"
FEATURES_HEADING = "主な機能と学びのねらい"
LINKS_HEADING = "ULTRA TUNEへのアクセス"
WEB_URL = re.compile(r"""(?:https?://|(?<![:/])//(?=[\w-]+\.[\w.-]+)|\bwww\.)[^\s<>"'`\\)\]}]+""", re.I)
SVG_NAMESPACE = "http://www.w3.org/2000/svg"
SPEAKERS = {"教員": "teacher", "ChatGPT": "chat", "Dot": "check", "Codex": "code"}
ICON_PATHS = {
    "document": '<path d="M11 4h17l9 9v31H11zM28 4v10h9M17 22h14m-14 6h14m-14 6h9"/>',
    "repeat": '<path d="M40 19a16 16 0 0 0-28-7l-5 6m0-9v9h9m-8 11a16 16 0 0 0 28 7l5-6m0 9v-9h-9"/>',
    "logo": '<path d="M11 5v17a13 13 0 0 0 26 0V5M24 35v9" stroke-width="5"/>',
    "teacher": '<circle cx="24" cy="12" r="8"/><path d="M9 43V33c0-9 7-13 15-13s15 4 15 13v10M16 34v9m16-9v9"/>',
    "phone": '<rect x="13" y="3" width="22" height="42" rx="4"/><path d="M13 10h22M13 37h22m-13 4h4M19 22h10m-5-5v10"/>',
    "chat": '<path d="M8 7h32a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H22L12 43v-8H8a4 4 0 0 1-4-4V11a4 4 0 0 1 4-4z"/><path d="M14 21h2m7 0h2m7 0h2"/>',
    "code": '<rect x="4" y="5" width="40" height="37" rx="5"/><path d="M4 15h40m-26 7-6 5 6 5m12-10 6 5-6 5m-4-12-4 14"/>',
    "repository": '<path d="M8 7h28a5 5 0 0 1 5 5v19H13a5 5 0 0 0 0 10h29M8 7v28m8-21h17m-17 8h17m-17 14h25"/>',
    "web": '<rect x="4" y="7" width="40" height="34" rx="5"/><path d="M4 16h40m-34-4h1m5 0h1m-4 13 5 7 6-9 6 9 5-7"/>',
    "music": '<path d="M7 35h34M7 41h34M23 29V6l15 5v6l-15-4"/><ellipse cx="17" cy="30" rx="6" ry="4"/>',
    "mic": '<rect x="17" y="3" width="14" height="27" rx="7"/><path d="M11 21v2a13 13 0 0 0 26 0v-2M24 36v8m-8 0h16"/>',
    "wave": '<path d="M4 24h4m4-7v14m6-21v28m6-34v40m6-34v28m6-21v14m4-7h4"/>',
    "keyboard": '<rect x="4" y="9" width="40" height="30" rx="3"/><path d="M14 25v14m10-14v14m10-14v14"/><path d="M11 9h6v17h-6zm10 0h6v17h-6zm10 0h6v17h-6z" fill="currentColor"/>',
    "staff": '<path d="M5 10h38M5 17h38M5 24h38M5 31h38M5 38h38m-15-7V10"/><ellipse cx="23" cy="31" rx="6" ry="4" fill="currentColor"/>',
    "tuner": '<rect x="5" y="7" width="38" height="34" rx="5"/><path d="M11 27a13 13 0 0 1 26 0m-13 2 7-11m-13 16h12"/>',
    "brass": '<path d="M4 20h5m0 1h17c7 0 12-3 17-7v20c-5-4-10-7-17-7H9zm8 6v6a4 4 0 0 0 4 4h10a4 4 0 0 0 4-4v-5M16 16v5m6-5v5m6-5v5"/>',
    "practice": '<rect x="9" y="5" width="30" height="38" rx="4"/><path d="M16 16h16m-16 8h8m4 9 3 3 6-7"/>',
    "metronome": '<path d="M12 40h24l-7-31H19zm4-6h16m-8 0 12-22m-5 5 6 3"/>',
    "sliders": '<path d="M5 12h11m7 0h20M5 24h22m7 0h9M5 36h8m7 0h23"/><circle cx="19" cy="12" r="3.5"/><circle cx="31" cy="24" r="3.5"/><circle cx="16" cy="36" r="3.5"/>',
    "graph": '<rect x="4" y="6" width="40" height="36" rx="4"/><path d="M9 34l8-9 8 4 10-13 4 6M9 37h30"/>',
    "globe": '<circle cx="24" cy="24" r="19"/><ellipse cx="24" cy="24" rx="9" ry="19"/><path d="M6 18h36M6 30h36"/>',
    "check": '<rect x="7" y="6" width="34" height="36" rx="4"/><path d="m15 23 6 6 12-13m-18 20h18"/>',
}

CYCLE_ART = {
    "note": '''
    <rect class="art-panel" x="2" y="2" width="152" height="86" rx="12"/>
    <path class="art-rule" d="M23 16h110m-110 7h110m-110 7h110m-110 7h110m-110 7h110"/>
    <ellipse class="art-ink" cx="74" cy="36" rx="7" ry="4" transform="rotate(-22 74 36)"/>
    <path class="art-stroke" d="M80 34V14"/>
    <rect class="art-blue" x="26" y="54" width="104" height="23" rx="11"/>
    <text class="art-white" x="72" y="66">長押し</text>
    <path class="art-panel" d="m109 70-4-11a3 3 0 0 1 6-2l3 6 4-2 5 1 7 8-2 9-12 5-6-7-9-3a3 3 0 0 1 3-5z"/>
    ''',
    "duration": '''
    <rect class="art-panel" x="2" y="2" width="152" height="86" rx="12"/>
    <path class="art-rule" d="M94 12v65m23-65v65m23-65v65M14 45h128"/>
    <ellipse class="art-ink" cx="22" cy="29" rx="5" ry="3" transform="rotate(-22 22 29)"/>
    <ellipse class="art-panel" cx="22" cy="66" rx="5" ry="3" transform="rotate(-22 22 66)"/>
    <path class="art-stroke" d="M26 28V15m0 50V52"/>
    <text x="52" y="25">1拍</text><text x="52" y="62">2拍</text>
    <rect class="art-teal" x="94" y="19" width="23" height="12" rx="4"/>
    <rect class="art-blue" x="94" y="56" width="46" height="12" rx="4"/>
    ''',
    "playback": '''
    <rect class="art-panel" x="2" y="2" width="152" height="86" rx="12"/>
    <rect class="art-tint" x="11" y="11" width="134" height="19" rx="5"/>
    <rect class="art-tint" x="11" y="35" width="134" height="19" rx="5"/>
    <rect class="art-blue" x="11" y="59" width="134" height="19" rx="5"/>
    <path class="art-ink" d="m19 16 8 5-8 5zm0 24 8 5-8 5z"/>
    <path fill="white" d="m19 64 8 5-8 5z"/>
    <text x="87" y="21">お手本</text><text x="87" y="45">自分の演奏</text>
    <text class="art-white" x="87" y="69">同時に再生</text>
    ''',
}


def icon(name, css="icon"):
    return (f'<svg class="{css}" viewBox="0 0 48 48" aria-hidden="true" '
            'fill="none" stroke="currentColor" stroke-width="2.4" '
            f'stroke-linecap="round" stroke-linejoin="round">{ICON_PATHS[name]}</svg>')


def card(item, css="", heading="h3"):
    picture = icon(item["icon"]) if "icon" in item else ""
    return (f'<div class="card {css}">{picture}<div><{heading}>{escape(item["title"])}</{heading}>'
            f'<p>{escape(item["text"])}</p></div></div>')


def link(url, text=None):
    return f'<a href="{escape(url, quote=True)}">{escape(text or url)}</a>'


def qr(url, label):
    encoder = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=4)
    encoder.add_data(url)
    encoder.make(fit=True)
    matrix = encoder.get_matrix()
    span = len(matrix)
    runs = []
    for y, row in enumerate(matrix):
        for dark, group in groupby(enumerate(row), key=lambda cell: cell[1]):
            cells = list(group)
            if dark:
                x = cells[0][0]
                w = len(cells)
                runs.append(f"M{x} {y}h{w}v1h-{w}z")
    path = "".join(runs)
    return (f'<svg viewBox="0 0 {span} {span}" role="img" '
            f'aria-label="{escape(label, quote=True)} のQRコード" shape-rendering="crispEdges">'
            f'<path fill="#fff" d="M0 0h{span}v{span}H0z"/><path d="{path}"/></svg>')


def sheet(page, total, anchor, title, subtitle, body):
    number = f'　／　{page - 2:02}' if page > 2 else ""
    return (f'<section class="sheet" id="{anchor}"><header><p class="kicker">ULTRA TUNE / DEVELOPMENT GUIDE{number}</p>'
            f'<h2>{escape(title)}</h2><p class="subtitle">{escape(subtitle)}</p></header>'
            f'{body}<footer><span>ULTRA TUNE ｜ 開発説明書</span><span>{page} / {total}</span></footer></section>')


def guide_plan(model):
    """One chapter order for web, print, navigation and the in-app digest."""
    guide = model["guide"]

    def chapter(key):
        return key, guide[key]["title"], guide[key]["subtitle"]

    return [
        chapter("purpose"),
        ("features", FEATURES_HEADING, "音程・リズム・歌唱から、合奏と授業での活用まで"),
        ("development", DEVELOPMENT_HEADING, "教員とAIの役割分担、開発環境、資料の更新"),
        ("cycle", "新しい機能ができるまで", "リズム練習の例で見る三つの指示と公開までの流れ"),
        chapter("technology"),
        chapter("sync"),
        ("data", "個人情報とデータの取扱い", "端末に残るもの、接続相手や外部サービスに伝わるもの"),
        ("safety", "学校での確認事項と検証状況", "利用前の確認、検証の範囲、アプリと説明書へのアクセス"),
    ]


def contents_html(plan):
    rows = []
    for page, (key, title, subtitle) in enumerate(plan, 3):
        label = (f'<span class="chapter-no">{page - 2:02}</span>'
                 f'<span><strong>{escape(title)}</strong><small>{escape(subtitle)}</small></span>'
                 f'<b>{page}</b>')
        # Print the same entry as plain text. Only the final page carries PDF links.
        rows.append(f'<li><a href="#{key}">{label}</a><div>{label}</div></li>')
    return '<nav aria-label="目次"><ol class="contents">' + "".join(rows) + '</ol></nav>'


def guide_url(model):
    return urljoin(model["appUrl"], model["guidePath"])


def materials_url(model):
    return urljoin(model["appUrl"], "materials/")


def sync_materials(model):
    url = materials_url(model)
    page = MATERIALS / "index.html"
    html = replace_once(page.read_text(encoding="utf-8"), r'<link rel="canonical" href="[^"]+">',
                        f'<link rel="canonical" href="{escape(url, quote=True)}">')
    validate_public_text(html, public_urls(model) | {url}, "Materials")
    PublicHTMLLinks(url, model["appUrl"]).feed(html)
    outputs = {page: html.encode()}
    catalog = json.loads((MATERIALS / "index.json").read_text(encoding="utf-8"))
    if not isinstance(catalog, list) or len(catalog) != len(set(catalog)):
        raise ValueError("The materials catalog must contain unique IDs")
    for key in catalog:
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key):
            raise ValueError(f"Invalid material ID: {key}")
        folder = MATERIALS / key
        data = json.loads((folder / "material.json").read_text(encoding="utf-8"))
        pages = data["pages"]
        if not pages or not 1 <= data["coverPage"] <= len(pages):
            raise ValueError(f"Invalid material pages or cover: {key}")
        editions = data.get("defaultEdition")
        if editions:
            names = [page.get("edition", "") for page in pages]
            if (editions not in names or len(names) != len(set(names)) or "material" in names or
                    any(not isinstance(name, str) or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", name) for name in names) or
                    any(len(page.get("illustrations", [])) != 1 for page in pages) or not data.get("thumbnail")):
                raise ValueError(f"Invalid material editions, thumbnail or illustrations: {key}")

        resources = [art["src"] for page in pages for art in page.get("illustrations", [])]
        if data.get("thumbnail"):
            resources.append(data["thumbnail"]["src"])
        pdfs = {data["pdf"]: len(pages)} if data.get("pdf") else {}
        if editions:
            pdfs.update({page["pdf"]: 1 for page in pages if page.get("pdf")})
        resources.extend(pdfs)
        for resource in resources:
            if (not re.fullmatch(r"(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+", resource)
                    or not (folder / resource).is_file()):
                raise ValueError(f"Missing or invalid material resource: {key}/{resource}")
        for file, count in pdfs.items():
            doc = PdfReader(folder / file)
            if len(doc.pages) != count:
                raise ValueError(f"Web and PDF page counts differ for {key}/{file}")
            for page in doc.pages:
                if "pdfPageSize" in data:
                    width, height = data["pdfPageSize"]
                    if (abs(float(page.mediabox.width) - width) > 1 or
                            abs(float(page.mediabox.height) - height) > 1 or page.rotation != 0):
                        raise ValueError(f"Incorrect paper size or rotation for {key}/{file}")
                for entry in page.get("/Annots", []):
                    uri = entry.get_object().get("/A", {}).get("/URI")
                    if uri and not str(uri).startswith(model["appUrl"]):
                        raise ValueError(f"External link in material PDF: {key}")
        targets = [("material", f"{url}?id={key}", data["title"])] if editions else []
        for number, page in enumerate(pages, 1):
            if not page["title"].strip() or not (editions or page["blocks"]):
                raise ValueError(f"Material title or text missing: {key}/{number}")
            if editions:
                edition = page["edition"]
                targets.append((edition, f"{url}?id={key}&edition={edition}", f"{data['title']} {page['title']}"))
            else:
                targets.append((number, f"{url}?id={key}&page={number}", f"{data['title']} {number}ページ"))
        for name, target, label in targets:
            svg = qr(target, label)
            outputs[folder / "qr" / f"{name}.svg"] = svg.replace("<svg ", f'<svg xmlns="{SVG_NAMESPACE}" ', 1).encode()
    return outputs


def public_urls(model):
    return {model["appUrl"], guide_url(model)}


def validate_public_text(text, allowed, source):
    unexpected = set(WEB_URL.findall(text)) - allowed
    if unexpected:
        raise ValueError(f"{source} contains URLs outside the public materials: {sorted(unexpected)}")


class PublicHTMLLinks(HTMLParser):
    def __init__(self, page_url, app_url):
        super().__init__()
        self.page_url = page_url
        self.app_url = app_url

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name in {"href", "src", "action", "formaction", "poster"} and value:
                if not urljoin(self.page_url, value).startswith(self.app_url):
                    raise ValueError(f"{self.page_url} contains a link outside ULTRA TUNE: {value}")


def pdf_name(model):
    return f'ULTRA_TUNE_Ver.{model["release"]["version"]}_開発説明書.pdf'


def baseline(model):
    r = model["release"]
    return f'Ver.{r["version"]}（Build {r["build"]}）'




def dialogue_html(dialogue, illustrated=False):
    turns = []
    for turn in dialogue:
        speaker = turn["speaker"]
        role = SPEAKERS[speaker]
        picture = icon(role, "cycle-speaker-icon") if illustrated else ""
        turns.append(
            f'<div class="cycle-turn {role}"><dt>{picture}{escape(speaker)}</dt>'
            f'<dd>{escape(turn["text"])}</dd></div>'
        )
    return '<dl class="cycle-dialogue">' + "".join(turns) + "</dl>"


def route_label(letter, key, routes):
    commands = routes[key]["command"]
    if key == "lab":
        commands += " → 承認後" + routes["implement"]["command"]
    return f'{letter}　{commands}'


def workflow_items(d):
    *start, follow = d["phases"]
    instructions = [{"title": route["command"] + route["title"], "text": route["text"]}
                    for route in (d["routes"][key] for key in COMMANDS)]
    return [*start, *instructions, *d["checks"], d["publish"], follow,
            {"title": "指示のルール", "text": d["exampleNote"]}]


def workflow_text(d):
    for phase in d["phases"]:
        yield phase["title"]
        yield phase["text"]
        for turn in phase.get("dialogue", []):
            yield turn["text"]
    for letter, key in ROUTES:
        yield route_label(letter, key, d["routes"])
    for route in d["routes"].values():
        yield route["text"]
        yield route["command"] + route["example"]
    yield d["recommendation"]
    yield d["report"]
    yield d["publish"]["title"]
    yield d["publish"]["text"]
    yield d["exampleNote"]


def cycle_html(d, illustrated=True):
    stages = []
    for number, phase in enumerate(d["phases"], 1):
        title = f'<div class="cycle-step-title"><span>{number:02}</span><h3>{escape(phase["title"])}</h3></div>'
        intro = f'<div class="cycle-meta">{title}<p>{escape(phase["text"])}</p></div>'
        if "dialogue" in phase:
            art = CYCLE_ART[phase["illustration"]]
            image = (f'<svg class="cycle-art" viewBox="0 0 156 90" aria-hidden="true">{art}</svg>'
                     if illustrated else "")
            dialogue = dialogue_html(phase["dialogue"], illustrated)
            body = f'<div class="cycle-row">{intro}{dialogue}{image}</div>'
        elif number == 3:
            choices = "".join(
                f'<strong class="branch {key}">{escape(route_label(letter, key, d["routes"]))}</strong>'
                for letter, key in ROUTES
            )
            body = f'{intro}<div class="branches">{choices}</div>'
        else:
            body = intro + dialogue_html([{"speaker": "ChatGPT", "text": d["recommendation"]}], illustrated)
            paths = []
            for letter, key in ROUTES:
                route = d["routes"][key]
                steps = [route] if key == "normal" else [route, d["routes"]["implement"]]
                items = []
                for step in steps:
                    request = {"speaker": "教員", "text": step["command"] + step["example"]}
                    items.append(f'<p>{escape(step["text"])}</p>' + dialogue_html([request], illustrated))
                if key == "normal":
                    items.append(dialogue_html([{"speaker": "Dot", "text": d["report"]}], illustrated))
                paths.append(f'<section class="branch {key}"><h4>{letter}　{escape(route["title"])}</h4>'
                             + "".join(items) + '</section>')
            publish = d["publish"]
            body += ('<div class="branches">' + "".join(paths) + '</div>'
                     f'<div class="publish"><strong>{escape(publish["title"])}</strong>'
                     f'<p>{escape(publish["text"])}</p></div>')
        stages.append(f'<li>{body}</li>')
    return ('<ol class="cycle" role="list">' + "".join(stages) + "</ol>"
            f'<p class="cycle-note">※ {escape(d["exampleNote"])}</p>')


def service_group(group):
    if len(group["items"]) == 3:
        cards = "".join(card(item, heading="h4") for item in group["items"])
        return (f'<section class="service-group {escape(group["tone"])}">'
                f'<h3>{escape(group["title"])} <small>{escape(group["role"])}</small></h3>'
                f'<div class="service-track team">{cards}</div>'
                f'<p class="delegation">{escape(group["handoff"])}</p></section>')
    first, second = group["items"]
    return (f'<section class="service-group {escape(group["tone"])}">'
            f'<h3>{escape(group["title"])} <small>{escape(group["role"])}</small></h3>'
            f'<div class="service-track">{card(first, heading="h4")}'
            f'<p class="service-handoff">{escape(group["handoff"])}</p>'
            f'{card(second, heading="h4")}</div></section>')


def development_html(model):
    d = model["development"]
    create, publish = model["services"]
    actions = "".join(f'<li>{escape(action)}</li>' for action in d["ownerActions"])
    arrow = '<div class="dev-connector" aria-hidden="true">↓</div>'
    return (f'<section class="dev-owner">{icon("phone", "dev-phone")}'
            '<div><p class="dev-owner-lead">授業で気づいた課題から始める</p>'
            f'<h3>{escape(d["owner"]["title"])}</h3><ul>{actions}</ul></div></section>'
            f'<div id="services">{arrow}{service_group(create)}'
            f'<p class="dev-connector dev-approval"><span aria-hidden="true">↓</span>{escape(d["publicationApproval"])}</p>'
            f'{service_group(publish)}{arrow}</div>'
            f'<section class="dev-app">{card(d["audience"])}'
            f'<p class="service-note">{escape(model["serviceNote"])}</p></section>'
            f'<section class="maintenance"><h3>{escape(d["coordination"]["title"])}</h3>'
            f'<p>{escape(d["coordination"]["text"])}</p></section>'
            f'<section class="maintenance"><h3>{escape(d["maintenance"]["title"])}</h3>'
            f'<p>{escape(d["maintenance"]["text"])}</p></section>')


def feature_text(feature, field):
    return feature[field] + feature.get("notice", "")


def features_html(features):
    rows = []
    for item in features:
        anchor = f' id="{escape(item["anchor"])}"' if "anchor" in item else ""
        notice = f'<p class="feature-summary">{escape(item["notice"])}</p>' if "notice" in item else ""
        rows.append(f'<li class="feature-card"{anchor}><div class="feature-heading">{icon(item["icon"], "feature-icon")}'
                    f'<h3>{escape(item["title"])}</h3></div><p class="feature-detail">{escape(item["summary"])}</p>'
                    f'{notice}</li>')
    return '<ul class="feature-list" role="list">' + "".join(rows) + '</ul>'


def passage(item, css=""):
    return (f'<section class="passage {css}"><h3>{escape(item["title"])}</h3>'
            f'<p>{escape(item["text"])}</p></section>')


def purpose_html(section):
    return "".join(f'<p>{escape(text)}</p>' for text in section["paragraphs"])


def technology_html(section):
    pitch, analysis, rhythm, timing, display, audio = section["items"]
    clock, sound, screen = section["timeline"]
    return ('<div class="tech-stack">' + card(pitch) + card(analysis, "tint") + card(rhythm) + '</div>'
            + passage(timing)
            + f'<figure class="clock-map"><strong>{escape(clock)}</strong><div>'
            + f'<span>{icon("wave")}{escape(sound)}</span><span>{icon("metronome")}{escape(screen)}</span>'
            + '</div></figure>' + passage(display) + card(audio, "tint"))


def sync_html(section, preparation):
    practice, score, parts, correction, output, limits = section["items"]
    host, beat, signals, guest, keys = section["exchange"]
    stages = "".join(f'<li>{escape(text)}</li>' for text in preparation.split(" → "))
    return (f'<div id="practice">{card(practice, "tint")}</div>' + card(score) + passage(parts)
            + '<figure class="sync-map">'
            + f'<div>{icon("metronome")}<strong>{escape(host)}</strong><span>{escape(beat)}</span></div>'
            + f'<div class="exchange">{escape(signals)}<span aria-hidden="true">⇄</span></div>'
            + f'<div>{icon("keyboard")}<strong>{escape(guest)}</strong><span>{escape(keys)}</span></div>'
            + f'<ol>{stages}</ol></figure>'
            + passage(correction) + passage(output) + passage(limits, "aside"))


def practice_groups(model):
    data = model["dataPractices"]
    return {
        "data": [data["account"], *data["flow"], data["storage"], data["camera"], data["sharing"],
                 data["network"], data["peers"]],
        "safety": [data["school"], data["limits"], data["safety"]],
    }


def verification_items(model):
    return [{"title": title, "text": " ".join(model["verification"][key])}
            for title, key in (("確認済み", "confirmed"), ("未確認", "unverified"))]


def data_html(data):
    return (card(data["account"], "blue") + '<div class="flow">'
            + "".join(card(item, "tint") for item in data["flow"]) + '</div>'
            + passage(data["storage"]) + passage(data["camera"]) + passage(data["sharing"])
            + card(data["network"], "blue") + passage(data["peers"]))


def safety_html(model):
    url = guide_url(model)
    school, limits, safety = practice_groups(model)["safety"]
    checks = "".join(passage(item) for item in verification_items(model))
    references = "".join(
        ('<li class="reference" id="guide-qr">' if entry["url"] == url else '<li class="reference">')
        + qr(entry["url"], entry["label"])
        + f'<div><strong>{escape(entry["label"])}</strong>{link(entry["url"])}'
        + ('<small>Web版の「紹介動画」から視聴できます。</small>' if entry["url"] == url else '')
        + '</div></li>'
        for entry in model["publicReferences"]
    )
    return (card(school, "tint") + card(limits) + card(safety, "safety")
            + f'<section class="verification"><h3>検証の範囲　{escape(baseline(model))}</h3>{checks}</section>'
            + f'<section id="links"><h3>{LINKS_HEADING}</h3><ul class="references">{references}</ul></section>')


def chapters(model):
    return [model["basicsGuide"][key] for key in BASICS_CHAPTERS]


def instruction_sections(model):
    return {"metronome": model["metronomeGuide"], **dict(zip(BASICS_CHAPTERS, chapters(model)))}


def chapter_text(section):
    yield section["title"]
    yield section["subtitle"]
    for item in section["items"]:
        yield item["title"]
        yield item["text"]


def chapter_body(chapter, css):
    steps = "".join(
        f'<li><strong>{escape(item["title"])}</strong><p>{escape(item["text"])}</p></li>'
        for item in chapter["items"]
    )
    return f'<ol class="{css}">{steps}</ol>'


def metronome_help(model):
    section = model["metronomeGuide"]
    return ('<section data-help-panel="metro" hidden>'
            f'<h3>{escape(section["title"])}</h3><p class="help-lead">{escape(section["subtitle"])}</p>'
            + chapter_body(section, "help-steps") + "</section>")


def basics_help(model):
    return '<section data-help-panel="basics" hidden>' + "".join(
        f'<h3>{escape(section["title"])}</h3><p class="help-lead">{escape(section["subtitle"])}</p>'
        + chapter_body(section, "help-steps") for section in chapters(model)
    ) + "</section>"


def app_guide_href(model):
    # Documentation can change independently of the application release.
    revision = checksum(guide_html(model).encode("utf-8"))[:12]
    return f'./{model["guidePath"]}?v={model["release"]["build"]}&doc={revision}'


@lru_cache(maxsize=1)
def media_metadata():
    """A sparse, documentation-only CI run compares Git trees without fetching media."""
    base = os.environ.get("UT_MANUAL_BASE")
    if base:
        if not manual_only(base):
            raise ValueError("Media-free CI requires a documentation-only diff")
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        previous = json.loads(subprocess.check_output(["git", "show", base + ":docs/manual-artifacts.json"], cwd=ROOT))
        if manifest["film"] != previous["film"]:
            raise ValueError("Film changed during a documentation-only revision")
        if "media" in previous and previous["media"] != manifest["media"]:
            raise ValueError("Media metadata changed without a media update")
        return {**manifest["media"], "movie": manifest["film"]["ultra-tune.mp4"]}
    movie = GUIDE / "film/ultra-tune.mp4"
    return {"movie": checksum(movie.read_bytes()), "bytes": movie.stat().st_size,
            "counts": {lang: checksum((ROOT / f"audio/count-{lang}.wav").read_bytes()) for lang in ("ja", "en")}}


def film_assets():
    return {"poster.jpg": checksum((GUIDE / "film/poster.jpg").read_bytes()),
            "ultra-tune.mp4": media_metadata()["movie"],
            "captions.vtt": checksum((GUIDE / "film/captions.vtt").read_bytes())}


def guide_html(model):
    d, data = model["development"], model["dataPractices"]
    url = guide_url(model)
    brand, heading = model["title"].rsplit(" ", 1)
    cover = (f'<section class="sheet cover" id="cover">{icon("logo", "cover-mark")}'
             f'<h1><span>{escape(brand)}</span> {escape(heading)}</h1>'
             f'<p class="cover-version">{escape(baseline(model))}</p></section>')
    plan = guide_plan(model)
    guide = model["guide"]
    bodies = {
        "purpose": purpose_html(guide["purpose"]), "features": features_html(model["features"]),
        "development": development_html(model), "cycle": cycle_html(d),
        "technology": technology_html(guide["technology"]),
        "sync": sync_html(guide["sync"], model["basicsGuide"]["sync"]["subtitle"]),
        "data": data_html(data), "safety": safety_html(model),
    }

    if Counter(key for key, _, _ in plan) != Counter(bodies.keys()):
        raise ValueError("Every chapter needs one matching body and contents entry")
    total = len(plan) + 2
    content = "\n".join([
        cover,
        sheet(2, total, "contents", "目次", "教育の目的、開発と技術、学校での利用", contents_html(plan)),
        *(sheet(page, total, key, title, subtitle, bodies[key])
          for page, (key, title, subtitle) in enumerate(plan, 3)),
    ])
    template = (ROOT / "tools/manual.html").read_text(encoding="utf-8")
    revision = checksum((template + content).encode("utf-8"))[:12]
    film = model["film"]
    media_key = checksum(json.dumps(film_assets(), sort_keys=True).encode())[:12]
    size = media_metadata()["bytes"]
    values = {"film_key": media_key, "film_size": f"{size / 1_000_000:.1f}",
              "film_duration": "%d:%02d" % divmod(film["seconds"], 60),
              "film_credit": escape(film["credit"]),
              "film_version": escape(f'Ver.{film["version"]}（Build {film["build"]}）'),
              "title": escape(model["title"]), "guide_url": escape(url, quote=True),
              "pdf_name": escape(pdf_name(model), quote=True), "pdf_href": quote(pdf_name(model)) + "?doc=" + revision, "content": content}
    return re.sub(r"\{\{(\w+)\}\}", lambda match: values[match[1]], template)


def generated_block(text, name, value):
    start = f"<!-- BEGIN GENERATED {name} -->" if name != HISTORY_BLOCK else f"// BEGIN GENERATED {name}"
    end = f"<!-- END GENERATED {name} -->" if name != HISTORY_BLOCK else f"// END GENERATED {name}"
    return replace_once(text, re.escape(start) + r".*?" + re.escape(end), f"{start}\n{value}\n{end}", re.S)


def replace_once(text, pattern, substitution, flags=0):
    result, count = re.subn(pattern, lambda _: substitution, text, flags=flags)
    if count != 1:
        raise ValueError(f"Expected one match for {pattern!r}, found {count}")
    return result


def product_groups(model):
    d = model["development"]
    flow = [d["owner"], d["coordination"], *workflow_items(d), d["maintenance"]]
    return [
        ("開発と公開", flow),
        ("利用サービス", [item for group in model["services"] for item in group["items"]]
         + [{"title": "開発時と利用時", "text": model["serviceNote"]}]),
        *((section["title"], section["items"]) for section in instruction_sections(model).values()),
        ("データの取扱い", practice_groups(model)["data"]),
        ("学校での確認事項", practice_groups(model)["safety"]),
        ("確認したこと・未確認のこと", verification_items(model)),
    ]


def app_facts(model):
    # The existing expandable summaries use the guide's reading order and brief text.
    # The dedicated help panels and the specification keep the complete procedures.
    d = model["development"]
    texts = {
        **{key: section["items"] for key, section in model["guide"].items() if "items" in section},
        "features": [{"title": f["title"], "text": feature_text(f, "summary")} for f in model["features"]],
        "development": [d["owner"], *(item for group in model["services"] for item in group["items"]),
                        {"title": "開発時と利用時", "text": model["serviceNote"]}, d["coordination"], d["maintenance"]],
        **practice_groups(model),
    }
    texts["safety"] += verification_items(model)
    sections = []
    for key, title, subtitle in guide_plan(model):
        if key == "purpose":
            body = ('<div style="text-wrap:balance;word-break:auto-phrase">'
                    f'<p style="word-break:keep-all;overflow-wrap:anywhere"><strong>{escape(subtitle)}</strong></p>'
                    + purpose_html(model["guide"][key]) + '</div>')
        elif key == "cycle":
            body = cycle_html(d, illustrated=False)
        else:
            body = "<ul>" + "".join(f'<li><strong>{escape(i["title"])}</strong>　{escape(i["text"])}</li>'
                                    for i in texts[key]) + "</ul>"
        sections.append(f'<details><summary>{escape(title)}</summary>{body}</details>')
    links = "<ul>" + "".join(f'<li>{link(r["url"], r["label"])}</li>' for r in model["publicReferences"]) + "</ul>"
    return (f'<section data-help-panel="development" hidden><h3>{escape(model["title"])}</h3>'
            f'<p>確認基準 {escape(baseline(model))}</p>'
            f'<p><a href="{escape(app_guide_href(model))}">開発説明書を開く</a>（PDF・QRコード）</p>'
            + "".join(sections) + f"<details><summary>{LINKS_HEADING}</summary>{links}</details></section>")


def releases(model):
    return [model["release"], *model.get("previousReleases", [])]


def live_labs(model):
    programs = model["featureAvailability"]["lab"]
    ids = {p["id"] for p in programs}
    views = [v["id"] for p in programs for v in p["views"]]
    if (len(ids) != len(programs) or len(set(views)) != len(views) or "lab" in views
            or any(not re.fullmatch("[a-z][a-z0-9-]*", key) for key in [*ids, *views])
            or any(p["status"] not in {"公開", "評価", "採用", "不採用", "終了"} for p in programs)):
        raise ValueError("Check LAB identifiers and states")
    return [p for p in programs if p["status"] in {"公開", "評価"}]


def lab_files(model):
    folder = ROOT / "lab"
    programs = live_labs(model)
    base = model["appUrl"] + "lab/"
    entries = {"lab": "ULTRA LAB"}
    for program in programs:
        entries.update({v["id"]: v["name"] for v in program["views"]})
    data = {"programs": programs, "base": base, "release": baseline(model)}
    registry = "".join(f"export const {k} = {json.dumps(v, ensure_ascii=False, indent=2)};\n" for k, v in data.items())
    files = {folder / "registry.mjs": registry.encode()}
    for key, title in entries.items():
        url = base if key == "lab" else base + "?view=" + key
        svg = qr(url, title).replace("<svg ", f'<svg xmlns="{SVG_NAMESPACE}" ')
        files[folder / "qr" / (key + ".svg")] = svg.encode()
    return files


def sync_app(source, model, normalize=False):
    release = model["release"]
    version = "@version" if normalize else release["version"]
    build = "@build" if normalize else release["build"]
    v = r"(?:\d+\.\d+\.\d+|@version)"
    b = r"(?:\d+|@build)"
    for pattern, value in [
        (rf'<meta name="app-version" content="{b}">', f'<meta name="app-version" content="{build}">'),
        (rf'<meta name="app-release" content="{v}">', f'<meta name="app-release" content="{version}">'),
        (rf'<!-- PROTOTYPE v{b}: legacy update detection marker \(internal build\) -->',
         f'<!-- PROTOTYPE v{build}: legacy update detection marker (internal build) -->'),
        (rf'<div class="utSplashVersion">Ver\.{v}</div>', f'<div class="utSplashVersion">Ver.{version}</div>'),
        (rf'<span class="brand-version">{v}</span>', f'<span class="brand-version">{version}</span>'),
        (rf'<span>ULTRA TUNE · Ver\.{v}</span>', f'<span>ULTRA TUNE · Ver.{version}</span>'),
        (rf"const APP_RELEASE='{v}';", f"const APP_RELEASE='{version}';"),
        (rf"const APP_BUILD={b};", f"const APP_BUILD={build};"),
        (r"const SIGHT_SINGING_PUBLIC=(?:true|false);",
         f"const SIGHT_SINGING_PUBLIC={json.dumps(model['featureAvailability']['sightSinging'])};"),
        (r"const publicAppURL='[^']+';", f"const publicAppURL='{model['appUrl']}';"
         if not normalize else "const publicAppURL='@public-url';"),
        (r'data-development-guide href="[^"]+"', f'data-development-guide href="{escape(app_guide_href(model))}"'
         if not normalize else 'data-development-guide href="@guide-path"'),
    ]:
        source = replace_once(source, pattern, value)
    labs = live_labs(model)
    entry = ""
    if labs:
        entry = ('<h2 class="ut-home-heading">実験公開</h2>\n'
                 '<a class="home-card" href="./lab/"><span class="home-icon">'
                 '<svg class="ui-icon" viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" '
                 'stroke-linecap="round" stroke-linejoin="round" stroke-width="3">'
                 '<path d="M15 5h18M19 5v14L6 39q-2 4 4 4h28q6 0 4-4L29 19V5M13 29h22"/>'
                 '<circle cx="24" cy="35" r="2"/></svg></span><span class="home-copy"><strong>ULTRA LAB</strong>'
                 '<span>' + escape("・".join(p["title"] for p in labs)) + 'の実験と比較</span></span>'
                 '<span class="home-arrow" aria-hidden="true">›</span></a>')
    source = generated_block(source, "LAB ENTRY", entry)
    history = []
    if not normalize:
        for row in reversed(releases(model)):
            line = f'Ver.{row["version"]}（Build {row["build"]}） — {row["change"]}'
            history.append(f"addReleaseHistory({json.dumps(line, ensure_ascii=False)});")
    source = generated_block(source, HISTORY_BLOCK, "\n".join(history))
    source = generated_block(source, "METRONOME HELP", "" if normalize else metronome_help(model))
    source = generated_block(source, BASICS_BLOCK, "" if normalize else basics_help(model))
    return generated_block(source, APP_BLOCK, "" if normalize else app_facts(model))


def sync_worker(source, model, normalize=False):
    r = model["release"]
    version = "@version" if normalize else r["version"]
    build = "@build" if normalize else str(r["build"])
    source = replace_once(source, r"^/\* ULTRA TUNE [\d.]+ \(build \d+\)(?=[:,])", f"/* ULTRA TUNE {version} (build {build})")
    return replace_once(source, r"const CACHE_NAME = 'intonation-nav-v\d+';", f"const CACHE_NAME = 'intonation-nav-v{build}';")


def tonguing_sources(build):
    # Relative imports do not inherit the entry URL's query string.
    dependency = re.compile(r"""((?:from|@import)\s+['"]\./[\w-]+\.(?:mjs|css))(?:\?v=\d+)?(?=['"])""")
    for path in (ROOT / "technique/tonguing").glob("*"):
        if path.suffix in (".mjs", ".css") and not path.name.startswith("test-"):
            yield path, dependency.sub(rf"\g<1>?v={build}", path.read_text(encoding="utf-8"))


def specification(model):
    lines = [
        "# ULTRA TUNE 現行仕様", "",
        f"基準は {baseline(model)}。開発説明書と共通の製品データから生成。", "",
        "## 構成", "", "| パス | 役割 |", "|---|---|",
        "| `index.html` | 画面、CSS、合成音源、練習・録音・分析、アプリ内ガイドと更新履歴 |",
        "| `audio/output-timing.mjs` | 振り子と端末間同期で参照する音声出力の時刻 |",
        "| `audio/metronome.js` | 四分音符の分割、音量の合成、振り子の位置と合流時刻 |",
        "| `audio/pendulum.js` | 振り子の目盛・固定端点とテンポのおもり |",
        "| `audio/engine.js` | 共通クリック音源、独立したゲイン、共通の再生出力 |",
        "| `song-capture.js` | AudioWorklet でモノラル PCM を収集。マイク入力をスピーカーに流さない。 |",
        "| `sw.js` | HTTPS で登録。対象をネットワーク優先で取得し、通信障害時はキャッシュまたは再試行案内を返す。 |",
        "| `songs/` | 曲カタログ、MusicXML、譜面画像と位置情報 JSON |",
        "| `staff/`、`guide/` | 五線譜、音程判定例、色覚シミュレーション画像 |",
        "| `icon.svg`、`logo.svg`、`apple-touch-icon.png` | アイコン・ロゴ |",
        "| `development-guide/` | 開発説明書の公開ページと印刷用PDF |",
        "| `lab/` | 実験専用の画面・クリック・振り子・直接アクセス用QR |",
        "| `technique/tonguing/` | タンギングのパターン、練習時間、先読み、設定と操作画面 |",
        "| `basics/` | 基礎合奏の教材データ、再生時計、練習・録音・提示の画面 |",
        "| `materials/` | 音楽教材の一覧、共通ビューア、教材ごとのページデータ・挿絵・原本PDF |", "",
        "## 現行コードで確認した機能", "", "| 画面・機能 | 動作 |", "|---|---|",
    ]
    lines.extend(f'| {i["title"]} | {feature_text(i, "detail")} |' for i in model["features"])
    for title, items in product_groups(model):
        lines.extend(("", f"## {title}", ""))
        for section in instruction_sections(model).values():
            if section["title"] == title:
                lines.extend((section["subtitle"], ""))
        lines.extend(f'- **{i["title"]}**　{i["text"]}' for i in items)
    lines.extend(("", f"## {LINKS_HEADING}", ""))
    lines.extend(f'- [{r["label"]}]({r["url"]})' for r in model["publicReferences"])
    lines.extend(("", model["specificationNotes"], ""))
    return "\n".join(lines)


def sync_documents(model, outputs):
    r = model["release"]
    version_match = r"Ver\.\d+\.\d+\.\d+（Build \d+）"
    next_version = f'Ver.{r["nextVersion"]}（Build {r["nextBuild"]}）'
    published = baseline(model)
    for name, pattern, text in [
        ("AGENTS.md", rf"- 現在の正式版は \*\*{version_match}\*\*。次回の機能修正は \*\*{version_match}\*\* を使用する。",
         f"- 現在の正式版は **{published}**。次回の機能修正は **{next_version}** を使用する。"),
        ("ROADMAP.md", rf"現行の正式版は {version_match}。次回の開発は {version_match}から開始する。",
         f"現行の正式版は {published}。次回の開発は {next_version}から開始する。"),
        ("TESTING.md", rf"対象は {version_match}を基準とする。", f"対象は {published}を基準とする。"),
        ("CHANGELOG.md", rf"基準は {version_match}。", f"基準は {published}。"),
    ]:
        path = ROOT / name
        source = replace_once(path.read_text(encoding="utf-8"), pattern, text)
        if name == "AGENTS.md":
            d = model["development"]
            rules = "\n".join(f'- **{item["title"]}**　{item["text"]}' for item in
                              [d["owner"], *model["services"][0]["items"], d["coordination"], *workflow_items(d)])
            source = generated_block(source, "WORKFLOW", rules)
        if name == "CHANGELOG.md":
            entries = "\n".join(f'| {i["version"]}（Build {i["build"]}） | {i["change"]} | 共通データ・アプリ内履歴 |'
                                for i in releases(model))
            source = generated_block(source, CHANGE_BLOCK, "| バージョン | 変更内容 | 確認元 |\n|---|---|---|\n" + entries)
        outputs[path] = source.encode("utf-8")


def checksum(content):
    return sha256(content).hexdigest()


def validate_conductor(model):
    folder = ROOT / "basics"
    score = json.loads((folder / "score.json").read_text(encoding="utf-8"))
    manifest = json.loads((folder / "conductor.json").read_text(encoding="utf-8"))
    if manifest["file"] != "conductor.pdf" or manifest["playbackRevision"] != score["revision"]:
        raise ValueError("Conductor metadata does not match the keyboard data")
    path = folder / manifest["file"]
    original = path.read_bytes()
    if len(original) != manifest["bytes"] or checksum(original) != manifest["sha256"]:
        raise ValueError("Conductor PDF changed. Regenerate the page mapping from the formal PDF.")
    pdf = PdfReader(path)
    if len(pdf.pages) != manifest["pageCount"]:
        raise ValueError("Conductor PDF page count differs from the page mapping")
    pages = manifest["pages"]
    measures = [entry["first"] for entry in pages]
    physical = [entry["page"] for entry in pages]
    if (not pages or measures[0] != 1 or measures != sorted(set(measures)) or measures[-1] > len(score["measures"])
            or [entry["number"] for entry in pages] != list(range(1, len(pages)+1))
            or physical != sorted(set(physical)) or not 1 <= manifest["contents"] < physical[0]
            or physical[-1] > len(pdf.pages)):
        raise ValueError("Invalid printed page or measure order in the conductor mapping")
    guide = json.loads((folder / "conductor-guides.json").read_text(encoding="utf-8"))
    if (guide["schema"] != 2 or guide["pdfSha256"] != manifest["sha256"]
            or guide["playbackRevision"] != score["revision"]
            or set(guide["measures"]) != {str(i) for i in range(1, len(score["measures"])+1)}):
        raise ValueError("Conductor guide revision or measure coverage differs from the score")
    for number, measure in enumerate(score["measures"], 1):
        entry = guide["measures"][str(number)]
        expected_page = next(page["page"] for page in reversed(pages) if page["first"] <= number)
        x0, y0, x1, y1 = entry["box"]
        left, top, right, bottom = entry["crop"]
        points = entry["points"]
        label = entry.get("numberBox")
        if label and not (left <= label[0] < label[2] <= x1 and top <= label[1] < label[3] <= y0):
            raise ValueError(f"Invalid printed number geometry at measure {number}")
        if (entry["page"] != expected_page or entry["system"] < 1
                or not 0 <= left <= x0 < x1 <= right <= 1 or not 0 <= top <= y0 < y1 <= bottom <= 1
                or (points and (len(points) < 2 or points[-1] != [measure[1], x1]
                                or any(not (0 <= t <= measure[1] and x0 <= x <= x1) for t, x in points)
                                or any(a[0] >= b[0] or a[1] >= b[1] for a, b in zip(points, points[1:]))))):
            raise ValueError(f"Invalid conductor guide geometry at measure {number}")
    page_refs = {page.indirect_reference.idnum: i for i, page in enumerate(pdf.pages, 1)}
    toc_targets = set()
    for i, page in enumerate(pdf.pages, 1):
        for reference in page.get("/Annots", []):
            annotation = reference.get_object()
            action = annotation.get("/A", {})
            if action.get("/S") == "/URI":
                if str(action.get("/URI")) != model["appUrl"]:
                    raise ValueError("Conductor PDF contains a link outside ULTRA TUNE")
                continue
            if not action and not annotation.get("/Dest"):
                continue
            target = action.get("/D") if action.get("/S") == "/GoTo" else annotation.get("/Dest")
            if isinstance(target, str):
                destination = pdf.named_destinations.get(target)
                number = pdf.get_destination_page_number(destination)+1 if destination else None
            elif target:
                number = page_refs.get(getattr(target[0], "idnum", None))
            else:
                number = None
            if number is None or not 1 <= number <= len(pdf.pages):
                raise ValueError("Unsupported or broken link in the conductor PDF")
            if i == manifest["contents"]:
                toc_targets.add(number)
    category_pages = {
        next(entry["page"] for entry in reversed(pages) if entry["first"] <= category["first"])
        for category in score["categories"]
    }
    if not category_pages.issubset(toc_targets):
        raise ValueError("Conductor contents links differ from the category page mapping")
    print(f"Conductor PDF checksum and contents checked ({len(pdf.pages)} pages).")


def runtime_fingerprint(model):
    sources = {
        "index.html": sync_app((ROOT / "index.html").read_text(encoding="utf-8"), model, normalize=True),
        "sw.js": sync_worker((ROOT / "sw.js").read_text(encoding="utf-8"), model, normalize=True),
        "song-capture.js": (ROOT / "song-capture.js").read_text(encoding="utf-8"),
        "audio/output-timing.mjs": (ROOT / "audio/output-timing.mjs").read_text(encoding="utf-8"),
        "audio/metronome.js": (ROOT / "audio/metronome.js").read_text(encoding="utf-8"),
        "audio/pendulum.js": (ROOT / "audio/pendulum.js").read_text(encoding="utf-8"),
        "audio/engine.js": (ROOT / "audio/engine.js").read_text(encoding="utf-8"),
        "audio/pa-mixer.css": (ROOT / "audio/pa-mixer.css").read_text(encoding="utf-8"),
        "songs/catalog.json": (ROOT / "songs/catalog.json").read_text(encoding="utf-8"),
        "materials/pdf-viewer.mjs": (MATERIALS / "pdf-viewer.mjs").read_text(encoding="utf-8"),
        "materials/pdf-links.mjs": (MATERIALS / "pdf-links.mjs").read_text(encoding="utf-8"),
        "materials/reader.js": (MATERIALS / "reader.js").read_text(encoding="utf-8"),
    }
    sources.update({str(path.relative_to(ROOT)): path.read_text(encoding="utf-8")
                    for pattern in ("*.js", "*.mjs", "*.css", "vendor/*.js") for path in (ROOT / "learning").glob(pattern)})
    sources.update({str(path.relative_to(ROOT)): path.read_text(encoding="utf-8")
                    for pattern in ("*.mjs", "*.css", "*.json") for path in (ROOT / "basics").glob(pattern)})
    sources["basics/home-icon.png"] = checksum((ROOT / "basics" / "home-icon.png").read_bytes())
    sources.update({str(path.relative_to(ROOT)): path.read_text(encoding="utf-8")
                    for path in (ROOT / "solfege").glob("sight*") if path.suffix in (".mjs", ".css")})
    sources.update({str(path.relative_to(ROOT)): source for path, source in tonguing_sources("@build")})
    sources.update({str(p.relative_to(ROOT)): p.read_text(encoding="utf-8")
                    for p in (ROOT / "lab").rglob("*")
                    if p.suffix in (".html", ".mjs", ".css") and p.name != "registry.mjs"})
    sources["lab/settings"] = json.dumps(model["featureAvailability"]["lab"], sort_keys=True)
    sources["audio/spoken-count.js"] = (ROOT / "audio/spoken-count.js").read_text(encoding="utf-8")
    for language in ("ja", "en"):
        path = ROOT / "audio" / f"count-{language}.wav"
        sources[str(path.relative_to(ROOT))] = media_metadata()["counts"][language]
    return checksum(json.dumps(sources, ensure_ascii=False, sort_keys=True).encode("utf-8"))


def render_pdf(html):
    from playwright.sync_api import sync_playwright

    browser = os.environ.get("CHROMIUM") or shutil.which("chromium") or shutil.which("google-chrome")
    if not browser:
        raise ValueError("Chromium or Google Chrome is required to generate the print PDF")
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=browser, args=["--disable-dev-shm-usage"])
        try:
            page = chromium.new_page(java_script_enabled=False)
            page.route("**/*", lambda route: route.abort())
            page.set_content(html.decode("utf-8"))
            page.evaluate("document.fonts.ready")
            return page.pdf(prefer_css_page_size=True, print_background=True)
        finally:
            chromium.close()


def guide_text(model, diagrams=True):
    """Required copy, grouped by destination. The app digest omits illustrations."""
    def pairs(items):
        return [value for item in items for value in (item["title"], item["text"])]

    d = model["development"]
    sections = {key: pairs(section["items"]) for key, section in model["guide"].items() if "items" in section}
    purpose = model["guide"]["purpose"]
    sections["purpose"] = [purpose["subtitle"], *purpose["paragraphs"]]
    sections["cycle"] = list(workflow_text(d))
    sections["features"] = [f[k] for f in model["features"] for k in ("title", "summary", "notice") if k in f]
    team = [d["owner"]["title"], *pairs([d["coordination"], d["maintenance"]]), model["serviceNote"]]
    if diagrams:
        team.extend([*d["ownerActions"], d["publicationApproval"], *pairs([d["audience"]])])
        for key, field in (("technology", "timeline"), ("sync", "exchange")):
            sections[key].extend(model["guide"][key][field])
        sections["sync"].extend(model["basicsGuide"]["sync"]["subtitle"].split(" → "))
    else:
        team.append(d["owner"]["text"])
    for group in model["services"]:
        if diagrams:
            team.extend([group["title"], group["role"], group["handoff"]])
        team.extend(pairs(group["items"]))
    sections["development"] = team
    sections.update({key: pairs(items) for key, items in practice_groups(model).items()})
    sections["safety"].extend(pairs(verification_items(model)))
    return sections


def validate_pdf(path, model):
    doc = PdfReader(path)
    plan = guide_plan(model)
    total = len(plan) + 2
    if len(doc.pages) != total or doc.metadata.title != model["title"]:
        raise ValueError(f"Expected {total} pages and the official title, got {len(doc.pages)} and {doc.metadata.title}")
    for page in doc.pages:
        if abs(float(page.mediabox.width)-595.28) > 1 or abs(float(page.mediabox.height)-841.89) > 1:
            raise ValueError("PDF must use A4 portrait")
    extracted = subprocess.check_output(["pdftotext", "-layout", str(path), "-"], text=True, encoding="utf-8")
    expected = public_urls(model)
    validate_public_text(extracted, expected, "PDF text")
    texts = [re.sub(r"\s+", "", page) for page in extracted.split("\f") if page.strip()]
    normalize = lambda s: re.sub(r"\s+", "", s)
    raw = subprocess.check_output(["pdftotext", "-raw", str(path), "-"], text=True, encoding="utf-8")
    pages = [normalize(page) for page in raw.split("\f") if page.strip()]
    if len(texts) != total or len(pages) != total or "\ufffd" in raw:
        raise ValueError("Every PDF page must contain extractable text")
    if pages[0] != normalize(model["title"] + baseline(model)):
        raise ValueError("PDF cover text must contain only the title and version")
    if "目次" not in pages[1] or not texts[1].endswith(f"2/{total}"):
        raise ValueError("Missing contents page")
    if any(normalize(title) in pages[0] for _, title, _ in plan):
        raise ValueError("Chapter navigation belongs on the contents page")
    toc = "".join(f"{n-2:02}{normalize(title + subtitle)}{n}" for n, (_, title, subtitle) in enumerate(plan, 3))
    if toc not in pages[1]:
        raise ValueError("Incorrect contents order, headings or page numbers")
    by_key = {}
    for page, (key, title, subtitle) in enumerate(plan, 3):
        heading = f"{page - 2:02}" + normalize(title + subtitle)
        body = pages[page - 1]
        if heading not in body or not texts[page - 1].endswith(f"説明書{page}/{total}"):
            raise ValueError(f"Incorrect heading or footer on page {page}: {title}")
        by_key[key] = body
    for key, values in guide_text(model).items():
        for value in values:
            if normalize(value) not in by_key[key]:
                raise ValueError(f"Missing PDF text in {key}: {value}")
    for value in (baseline(model), LINKS_HEADING, *(r["label"] for r in model["publicReferences"])):
        if normalize(value) not in by_key["safety"]:
            raise ValueError(f"Missing verification or reference: {value}")
    for number, page in enumerate(doc.pages, 1):
        annotations = Counter(
            str(entry.get_object().get("/A", {}).get("/URI", ""))
            for entry in page.get("/Annots", [])
        )
        if annotations != Counter(expected if number == total else ()):
            raise ValueError(f"Unexpected or missing PDF link annotations on page {number}: {annotations}")
    if not all(url in texts[-1] for url in expected) or any(url in text for text in texts[:-1] for url in expected):
        raise ValueError("Both public URLs must appear in print on the last page only")
    with tempfile.TemporaryDirectory() as tmp:
        for page in range(1, total + 1):
            prefix = Path(tmp) / f"page-{page}"
            subprocess.run(["pdftoppm", "-png", "-r", "220", "-f", str(page), "-l", str(page),
                            "-singlefile", str(path), str(prefix)], check=True, capture_output=True)
            with Image.open(prefix.with_suffix(".png")) as image:
                # Dense Japanese type can be mistaken for numeric GS1 DataBar symbols.
                # Check all QR variants and reject URLs in any other barcode as well.
                formats = zxingcpp.BarcodeFormat
                qr_types = {formats.QRCode, formats.MicroQRCode, formats.RMQRCode}
                decoded = Counter(c.text for c in zxingcpp.read_barcodes(image)
                                  if c.format in qr_types or WEB_URL.search(c.text))
            if decoded != Counter(expected if page == total else ()):
                raise ValueError(f"Unexpected or missing QR codes on PDF page {page}: {decoded}")


def validate_separation(model, page):
    details = [item["text"] for section in instruction_sections(model).values() for item in section["items"]]
    details.extend(f["detail"] for f in model["features"])
    for value in details:
        if escape(value) in page:
            raise ValueError(f"Keep detailed help and settings out of the development guide: {value}")


def validate_model(model):
    development = model["development"]
    stages = development["phases"]
    routes = development["routes"]
    if (len(stages) != 5 or [i for i, stage in enumerate(stages, 1) if stage.get("dialogue")] != [1, 2, 5]
            or {key: item["command"] for key, item in routes.items()} != COMMANDS
            or [i["title"] for i in model["services"][0]["items"]] != ["ChatGPT", "Dot（AIアシスタント）", "Codex"]
            or not all(term in stages[2]["text"] for term in ("担当", "開発経路", "推奨モデル", "思考量", "実行時期", "並行"))
            or not all(term in stages[3]["text"] for term in ("教員が明示", "Dot", "承認範囲", "Codex Cloudに直接委任"))
            or not all(term in routes["lab"]["text"] for term in ("ULTRA LAB", "実験公開", "公開確認", "通常モードには採用しません"))
            or "承認したLAB" not in routes["implement"]["text"]
            or "最終検証" not in routes["implement"]["text"]
            or "一括" not in routes["normal"]["text"]
            or any("正式公開" not in routes[key]["text"] or "公開確認" not in routes[key]["text"]
                   for key in ("normal", "implement"))
            or not all(term in development["checks"][0]["text"] for term in ("委任直前", "mainのSHA", "起動時のHEAD"))
            or not all(term in development["checks"][1]["text"] for term in ("承認対象", "最新main", "競合"))
            or not all(term in development["publish"]["text"] for term in ("PR", "main", "GitHub Pages"))
            or not all(value.strip() for value in workflow_text(development))):
        raise ValueError("Check the development workflow, handoff, lab and publication instructions")
    for value in public_copy([development, model["services"], model["serviceNote"]]):
        if re.search(r"【プレビュー】|Codexプレビュー|[「【]Codex[」】]|サポーター", value):
            raise ValueError("Use the public roles and current workflow instructions")
    for section in instruction_sections(model).values():
        if not section["items"] or not all(value.strip() for value in chapter_text(section)):
            raise ValueError("Empty guide content")
    plan = guide_plan(model)
    headings = {title for _, title, _ in plan}
    if len(headings) != len(plan) or headings.intersection(i["title"] for i in instruction_sections(model).values()):
        raise ValueError("Duplicate chapter or detailed instructions in the guide plan")
    content = guide_text(model)
    if set(content) != {key for key, _, _ in plan} or any(
            not items or not all(v.strip() for v in items) for items in content.values()):
        raise ValueError("Missing guide chapter or empty copy")
    if not model["guide"]["purpose"]["paragraphs"]:
        raise ValueError("Missing introduction to the learning process")
    paragraphs = [*public_copy(content["purpose"]),
                  *public_copy([f["summary"] for f in model["features"]]),
                  *public_copy([i["text"] for section in model["guide"].values() for i in section.get("items", [])])]
    if len(set(paragraphs)) != len(paragraphs):
        raise ValueError("Duplicate paragraph in feature summaries or explanatory chapters")
    pending = any("新曲視唱" in f.get("notice", "") and "準備中" in f["notice"] for f in model["features"])
    if pending == model["featureAvailability"]["sightSinging"]:
        raise ValueError("Check the sight-singing availability notice")
    version = model["release"]
    if (not all(re.fullmatch(r"\d+\.\d+\.\d+", version[key]) for key in ("version", "nextVersion"))
            or not version["change"].strip() or version["nextBuild"] != version["build"] + 1):
        raise ValueError("Invalid release version, build, or change summary")
    if not isinstance(model["featureAvailability"]["sightSinging"], bool):
        raise ValueError("Sight-singing availability must be a boolean")
    if model["guidePath"] != "development-guide/":
        raise ValueError("The public manual route is development-guide/")
    urls = [entry["url"] for entry in model["publicReferences"]]
    if Counter(urls) != Counter(public_urls(model)):
        raise ValueError("Public references must link only to ULTRA TUNE and its guide, once each")
    for url in urls:
        parts = urlsplit(url)
        if parts.scheme != "https" or not parts.hostname or parts.username or not parts.path.endswith("/") or parts.query or parts.fragment:
            raise ValueError(f"Use a canonical HTTPS URL without parameters: {url}")
    validate_public_text(json.dumps(model, ensure_ascii=False), public_urls(model), "Product data")


def public_copy(value):
    """Ignore visual metadata and whitespace when reviewing public text changes."""
    if isinstance(value, dict):
        for key, item in value.items():
            if key not in ("icon", "tone", "illustration", "anchor"):
                yield from public_copy(item)
    elif isinstance(value, list):
        for item in value:
            yield from public_copy(item)
    elif isinstance(value, str):
        yield re.sub(r"\s+", "", value)


def check_review(base, model, paths, data_changed=False):
    """A new checksum alone does not document a change in behavior."""
    runtime_changed = base["review"]["fingerprint"] != model["review"]["fingerprint"]
    released = base["release"] != model["release"]
    fields = ("features", "services", "serviceNote", "development", "dataPractices", "guide",
              "verification", "basicsGuide", "metronomeGuide")
    updated = {key for key in fields if list(public_copy(base.get(key))) != list(public_copy(model[key]))}
    if not runtime_changed and not released and not updated and not data_changed:
        return
    if base["review"]["scope"].strip() == model["review"]["scope"].strip():
        raise ValueError("Describe this change in review.scope before recording the review")
    if released and model.get("previousReleases", [])[:1] != [base["release"]]:
        raise ValueError("Keep the previous release at the front of previousReleases")
    if data_changed and "dataPractices" not in updated:
        raise ValueError("Review dataPractices for changes to inputs, storage or communication")
    # Internal refactors may have no observable effect. Record why, per change.
    reason = model["review"].get("unchangedReason", "").strip()
    if reason and reason != base["review"].get("unchangedReason", "").strip():
        print("Review required: public behavior unchanged:", reason)
        return
    if not updated:
        raise ValueError("Update the public guide content, not just the version, notes or history")
    if "audio/metronome.js" in paths and "metronomeGuide" not in updated:
        raise ValueError("Review the metronomeGuide chapter for the metronome change")
    old = base.get("basicsGuide", {})
    changed = {key for key in BASICS_CHAPTERS
               if list(public_copy(old.get(key))) != list(public_copy(model["basicsGuide"][key]))}
    if any(path.startswith("basics/") and path.endswith((".mjs", ".json")) for path in paths) and not changed:
        raise ValueError("Review the affected ULTRA BASICS chapter in basicsGuide")
    sync_paths = {"audio/output-timing.mjs", "basics/sync.mjs", "basics/output-timing.mjs", "basics/calibration.mjs",
                  "learning/peer-session.mjs", "learning/sync-links.mjs",
                  "learning/qr-camera.mjs", "learning/qr-worker.js", "learning/vendor/jsQR.js"}
    if sync_paths.intersection(paths) and not changed.intersection({"sync", "technology"}):
        raise ValueError("Update the sync or technology chapter for the connection change")

    if not (runtime_changed or released):
        return

    # Consult what the development guide actually displays, independently of the
    # full help/specification copy. A changed icon, version or test note is insufficient.
    def summaries(data):
        return {f["title"]: [f["summary"], f.get("notice", "")] for f in data["features"]}

    before, after = summaries(base), summaries(model)
    features = {key for key in before.keys() | after.keys()
                if list(public_copy(before.get(key))) != list(public_copy(after.get(key)))}
    sections = {key for key, section in model["guide"].items()
                if list(public_copy(base.get("guide", {}).get(key))) != list(public_copy(section))}
    visible = bool(features or sections or updated & {"development", "services", "serviceNote", "dataPractices"})
    if "audio/metronome.js" in paths:
        visible &= "technology" in sections or "メトロノーム" in features
    if sync_paths.intersection(paths):
        visible &= bool(sections & {"sync", "technology"} or "ULTRA BASICS" in features or "dataPractices" in updated)
    if not visible:
        reason = model["review"].get("guideUnchangedReason", "").strip()
        details = updated & {"basicsGuide", "metronomeGuide", "features"}
        if not details or not reason or reason == base["review"].get("guideUnchangedReason", "").strip():
            raise ValueError("Update the relevant public guide or justify an operation-only change in guideUnchangedReason")
        print("Review required: only detailed help/specification changed:", reason)


def manual_only(base):
    """Only the development help and its revision link may differ in the application."""
    def without_guide(source):
        source = generated_block(source, APP_BLOCK, "")
        return replace_once(source, r'data-development-guide href="[^"]+"', 'data-development-guide href=""')

    paths = subprocess.check_output(["git", "diff", "--no-renames", "--name-only", "-z", base, "HEAD"],
                                    cwd=ROOT, text=True).split("\0")
    allowed = {"", "index.html", "AGENTS.md", "TESTING.md", "SPECIFICATION.md", "ROADMAP.md", "CHANGELOG.md",
               "docs/product.json", "docs/manual-artifacts.json", "development-guide/index.html",
               "tools/manual.html", "tools/manual.py", "tools/test-manual-browser.py", "tools/test-manual-review.py",
               ".github/workflows/manual-consistency.yml"}
    model = json.loads(MODEL.read_text(encoding="utf-8"))
    if not set(paths) <= allowed | {"development-guide/" + pdf_name(model)}:
        return False
    previous = json.loads(subprocess.check_output(["git", "show", base + ":docs/product.json"], cwd=ROOT))
    if any(model[key] != previous[key] for key in ("release", "film", "featureAvailability")):
        return False
    before = subprocess.check_output(["git", "show", base + ":index.html"], cwd=ROOT, text=True)
    return without_guide(before) == without_guide((ROOT / "index.html").read_text(encoding="utf-8"))


def check_against_commit(ref, model):
    commit = subprocess.check_output(
        ["git", "rev-parse", "--verify", "--end-of-options", ref + "^{commit}"], cwd=ROOT, text=True
    ).strip()
    base = json.loads(subprocess.check_output(["git", "show", commit + ":docs/product.json"], cwd=ROOT))
    paths = subprocess.check_output(["git", "diff", "--name-only", "-z", commit], cwd=ROOT, text=True).split("\0")
    # Check added and removed API calls; semantics still require review of the full diff.
    diff = subprocess.check_output(
        ["git", "diff", "--no-color", "--unified=0", commit, "--", "index.html", "sw.js", "song-capture.js",
         "audio/*.js", "audio/*.mjs", "learning/*.js", "learning/*.mjs", "basics/*.mjs", "materials/*.js", "solfege/*.mjs", "technique/tonguing/*.mjs", "lab/*.mjs", "lab/*.html"],
        cwd=ROOT, text=True)
    sensitive = re.compile(r"^[+-].*?\b(?:getUserMedia|setItem|indexedDB|RTCPeerConnection|sendBeacon|fetch|"
                           r"WebSocket|XMLHttpRequest|navigator\.share)\b", re.M)
    check_review(base, model, paths, data_changed=bool(sensitive.search(diff)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--write", action="store_true", help="Regenerate outputs and the print PDF")
    action.add_argument("--check", action="store_true", help="Verify all generated outputs and PDF links/QR codes")
    parser.add_argument("--record-review", action="store_true", help="Record a completed runtime/description review (with --write)")
    parser.add_argument("--base", help="Compare the documented changes with a base Git commit")
    args = parser.parse_args()
    if args.record_review and not args.write:
        parser.error("--record-review requires --write")
    model = json.loads(MODEL.read_text(encoding="utf-8"))
    validate_model(model)
    validate_conductor(model)
    fingerprint = runtime_fingerprint(model)
    if args.record_review:
        model["review"]["fingerprint"] = fingerprint
    if args.base:
        check_against_commit(args.base, model)
    if not model["review"]["scope"].strip() or model["review"]["fingerprint"] != fingerprint:
        raise ValueError("Runtime changed: review the shared description, then run --write --record-review")

    app = ROOT / "index.html"
    worker = ROOT / "sw.js"
    html = guide_html(model).encode("utf-8")
    outputs = {
        app: sync_app(app.read_text(encoding="utf-8"), model).encode("utf-8"),
        worker: sync_worker(worker.read_text(encoding="utf-8"), model).encode("utf-8"),
        ROOT / "SPECIFICATION.md": specification(model).encode("utf-8"),
        GUIDE / "index.html": html,
    }
    outputs.update({path: source.encode("utf-8") for path, source in tonguing_sources(model["release"]["build"])})
    allowed = public_urls(model)
    for path, page_url in [(app, model["appUrl"]), (GUIDE / "index.html", guide_url(model))]:
        page = outputs[path].decode("utf-8")
        validate_public_text(page, allowed | {SVG_NAMESPACE}, path.name)
        PublicHTMLLinks(page_url, model["appUrl"]).feed(page)
    validate_public_text(outputs[ROOT / "SPECIFICATION.md"].decode("utf-8"), allowed, "Specification")
    # specificationNotes is for developer details. Verify the public projections independently.
    spec = outputs[ROOT / "SPECIFICATION.md"].decode("utf-8")
    digest, guide = app_facts(model), html.decode("utf-8")
    for key, section in instruction_sections(model).items():
        help_panel = metronome_help(model) if key == "metronome" else basics_help(model)
        for value in chapter_text(section):
            if value not in spec or escape(value) not in help_panel:
                raise ValueError(f"Missing instruction content: {value}")
    for feature in model["features"]:
        if feature_text(feature, "detail") not in spec:
            raise ValueError(f"Missing specification: {feature['title']}")
    for page, illustrated in ((digest, False), (guide, True)):
        for key, values in guide_text(model, illustrated).items():
            for value in values:
                if escape(value) not in page:
                    raise ValueError(f"Missing guide text in {key}: {value}")
        validate_separation(model, page)
    for item in workflow_items(model["development"]):
        if item["title"] not in spec or item["text"] not in spec:
            raise ValueError(f"Missing workflow in specification: {item['title']}")
    material_files = sync_materials(model)
    outputs.update(material_files)
    obsolete_qr = set(MATERIALS.glob("*/qr/*.svg")) - material_files.keys()
    labs = lab_files(model)
    outputs.update(labs)
    obsolete_qr.update(set((ROOT / "lab" / "qr").glob("*.svg")) - labs.keys())
    if obsolete_qr and args.check:
        raise ValueError("Regenerate to remove obsolete material QR codes")
    sync_documents(model, outputs)
    pdf = GUIDE / pdf_name(model)
    if args.write:
        GUIDE.mkdir(exist_ok=True)
        data = render_pdf(html)
        with tempfile.TemporaryDirectory() as tmp:
            candidate = Path(tmp) / "candidate.pdf"
            candidate.write_bytes(data)
            validate_pdf(candidate, model)
        if args.record_review:
            MODEL.write_text(json.dumps(model, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        pdf.write_bytes(data)
        for old in GUIDE.glob("ULTRA_TUNE_Ver.*_開発説明書.pdf"):
            if old != pdf:
                old.unlink()
    if not pdf.is_file():
        raise ValueError(f"Missing PDF: {pdf.relative_to(ROOT)}")
    expected_pdf = {p.name for p in GUIDE.glob("ULTRA_TUNE_Ver.*_開発説明書.pdf")}
    if expected_pdf != {pdf.name}:
        raise ValueError("Regenerate to remove obsolete PDF versions")
    media = {key: media_metadata()[key] for key in ("counts", "bytes")}
    manifest = {"film": film_assets(), "media": media, "model": checksum(MODEL.read_bytes()),
                "html": checksum(html), "pdf": checksum(pdf.read_bytes())}
    outputs[MANIFEST] = (json.dumps(manifest, indent=2) + "\n").encode("utf-8")
    if args.write:
        for path, content in outputs.items():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
        for path in obsolete_qr:
            path.unlink()
        print("Generated Web guide, A4 PDF, app release data, specification, and release history.")
        return
    changed = [str(path.relative_to(ROOT)) for path, content in outputs.items()
               if not path.is_file() or path.read_bytes() != content]
    if changed:
        raise ValueError("Stale generated output: " + ", ".join(changed) + ". Run --write.")
    validate_pdf(pdf, model)
    print("Product, app, documentation and PDF agree. A4, links and printed QR codes checked.")


if __name__ == "__main__":
    main()
