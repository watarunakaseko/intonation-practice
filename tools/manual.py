#!/usr/bin/env python3
"""Generate the public guide, its PDF, and the versioned product projections."""
import argparse
from collections import Counter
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
PAGE_COUNT = 6 + len(BASICS_CHAPTERS)
APP_BLOCK = "DEVELOPMENT GUIDE"
HISTORY_BLOCK = "RELEASE HISTORY"
CHANGE_BLOCK = "RELEASE ENTRIES"
DEVELOPMENT_HEADING = "開発の仕組みと活用サービス"
FEATURES_HEADING = "ULTRA TUNEの機能"
LINKS_HEADING = "ULTRA TUNEへのアクセス"
WEB_URL = re.compile(r"""(?:https?://|(?<![:/])//(?=[\w-]+\.[\w.-]+)|\bwww\.)[^\s<>"'`\\)\]}]+""", re.I)
SVG_NAMESPACE = "http://www.w3.org/2000/svg"
SPEAKERS = {"教員": "teacher", "ChatGPT": "chat", "Codex": "code"}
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
    "preview": '''
    <rect class="art-ink" x="2" y="2" width="152" height="86" rx="12"/>
    <text class="art-white" x="78" y="16">リズム練習</text>
    <rect fill="white" x="13" y="26" width="130" height="30" rx="6"/>
    <path class="art-rule" d="M19 34h118m-118 6h118m-118 6h118"/>
    <path class="art-stroke" d="M34 46V32m20 14V32m29 14V32m19 14V32m24 14V32"/>
    <path class="art-ink" d="M34 45a4 3 0 1 0 0 3zm20 0a4 3 0 1 0 0 3zm29 0a4 3 0 1 0 0 3zm19 0a4 3 0 1 0 0 3zm24 0a4 3 0 1 0 0 3z"/>
    <path d="m18 65 9 5-9 5z" fill="white"/>
    <text class="art-white" x="54" y="70">60 BPM</text>
    <rect class="art-blue" x="82" y="61" width="61" height="18" rx="5"/>
    <text class="art-white" x="113" y="70">スタート</text>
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
    "publish": '''
    <rect class="art-panel" x="2" y="2" width="152" height="86" rx="12"/>
    <path class="art-rule" d="M3 19h150"/>
    <circle class="art-ink" cx="12" cy="11" r="2"/><circle class="art-ink" cx="20" cy="11" r="2"/>
    <circle class="art-teal" cx="78" cy="41" r="14"/>
    <path d="m71 41 5 5 9-10" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="78" y="68">公開完了</text>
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


def footer(page):
    return f'<footer><span>ULTRA TUNE ｜ 開発説明書</span><span>{page} / {PAGE_COUNT}</span></footer>'


def sheet(page, anchor, title, subtitle, body):
    return (f'<section class="sheet" id="{anchor}"><header><p class="kicker">ULTRA TUNE / DEVELOPMENT GUIDE</p>'
            f'<h2>{escape(title)}</h2><p class="subtitle">{escape(subtitle)}</p></header>'
            f'{body}{footer(page)}</section>')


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


def feature_details(model):
    return "<dl>" + "".join(
        f'<dt>{escape(item["title"])}</dt><dd>{escape(item["detail"])}</dd>'
        for item in model["features"]
    ) + "</dl>"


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


def cycle_handoff(handoff):
    steps = []
    for step in handoff["steps"]:
        highlight = ' class="cycle-sender"' if step["icon"] == "teacher" else ""
        detail = f'<span>{escape(step["text"])}</span>' if "text" in step else ""
        steps.append(f'<li{highlight}>{icon(step["icon"], "cycle-handoff-icon")}'
                     f'<strong>{escape(step["title"])}</strong>{detail}</li>')
    return (f'<section class="cycle-handoff"><h3>{escape(handoff["title"])}</h3>'
            f'<p>{escape(handoff["text"])}</p>'
            f'<ol class="cycle-route" role="list">{"".join(steps)}</ol></section>')


def cycle_html(development):
    stages = []
    for number, phase in enumerate(development["phases"], 1):
        art = CYCLE_ART[phase["illustration"]]
        stages.append(
            f'<li><div class="cycle-row"><div class="cycle-meta">'
            f'<div class="cycle-step-title"><span>{number:02}</span>{icon(phase["icon"], "cycle-step-icon")}'
            f'<h3>{escape(phase["title"])}</h3></div><p>{escape(phase["text"])}</p></div>'
            f'{dialogue_html(phase["dialogue"], illustrated=True)}'
            f'<svg class="cycle-art" viewBox="0 0 156 90" aria-hidden="true">{art}</svg></div>'
        )
        if number == 2:
            stages.append(cycle_handoff(development["handoff"]))
        if number == 4:
            stages.append(f'<p class="cycle-repeat">{icon("repeat", "cycle-repeat-icon")}'
                          f'{escape(development["iteration"])}</p>')
        stages.append("</li>")

    takeaway = development["takeaway"]
    points = "".join(f'<li>{escape(point)}</li>' for point in takeaway["points"])
    return ('<ol class="cycle" role="list">' + "".join(stages) + "</ol>"
            f'<section class="cycle-summary"><div><h3>{escape(takeaway["title"])}</h3>'
            f'<p>{escape(takeaway["text"])}</p></div><ul>{points}</ul></section>'
            f'<p class="cycle-note">※ {escape(development["exampleNote"])}</p>')


def service_group(group):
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
            '<div><p class="dev-owner-lead">スマートフォンから開発を進める</p>'
            f'<h3>{escape(d["owner"]["title"])}</h3><ul>{actions}</ul></div></section>'
            f'<div id="services">{arrow}{service_group(create)}'
            f'<p class="dev-connector dev-approval"><span aria-hidden="true">↓</span>{escape(d["publicationApproval"])}</p>'
            f'{service_group(publish)}{arrow}</div>'
            f'<section class="dev-app">{card(d["audience"])}'
            f'<p class="service-note">{escape(model["serviceNote"])}</p></section>')


def features_html(features):
    return '<ul class="feature-list" role="list">' + "".join(
        f'<li class="feature-card"><div class="feature-heading">{icon(item["icon"], "feature-icon")}'
        f'<div><h3>{escape(item["title"])}</h3><p class="feature-summary">{escape(item["summary"])}</p></div></div>'
        f'<p class="feature-detail">{escape(item["detail"])}</p></li>'
        for item in features
    ) + "</ul>"


def chapters(model):
    return [model["basicsGuide"][key] for key in BASICS_CHAPTERS]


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


def basics_help(model):
    return '<section data-help-panel="basics" hidden>' + "".join(
        f'<h3>{escape(section["title"])}</h3><p class="help-lead">{escape(section["subtitle"])}</p>'
        + chapter_body(section, "help-steps") for section in chapters(model)
    ) + "</section>"


def app_guide_href(model):
    # Only in-app navigation is build-specific. QR and copy keep the permanent URL.
    return f'./{escape(model["guidePath"])}?v={model["release"]["build"]}'


def guide_html(model):
    d, data = model["development"], model["dataPractices"]
    url = guide_url(model)
    brand, heading = model["title"].rsplit(" ", 1)
    cover = (f'<section class="sheet cover" id="cover">{icon("logo", "cover-mark")}'
             f'<h1><span>{escape(brand)}</span> {escape(heading)}</h1>'
             f'<p class="subtitle">{escape(model["summary"])}</p>'
             f'<nav class="guide-jumps" aria-label="ULTRA BASICSの目次"><strong>{baseline(model)}</strong>'
             + "".join(f'<a href="#{key}">{escape(item["title"])}</a>'
                       for key, item in zip(BASICS_CHAPTERS, chapters(model))) + '</nav></section>')
    practices = '<div class="split">' + card(d["owner"], "tint") + card(data["account"], "blue") + "</div>"
    practices += '<section class="data-block"><h3>利用端末のブラウザ内</h3><div class="flow">' + "".join(
        card(item) for item in data["flow"]
    ) + "</div></section>"
    practices += '<section class="data-block">' + card(data["storage"]) + "</section>"
    practices += '<section class="data-block">' + card(data["network"], "blue") + "</section>"
    practices += '<section class="data-block">' + card(data["safety"], "safety") + "</section>"
    practices += f'<section class="verification"><h3>確認基準</h3><p>{escape(baseline(model))}</p>'
    for heading, key in (("確認済み", "confirmed"), ("未確認", "unverified")):
        practices += f'<p><strong>{heading}</strong>　{escape(" ".join(model["verification"][key]))}</p>'
    practices += "</section>"
    references = '<ul class="references">' + "".join(
        ('<li class="reference" id="guide-qr">' if entry["url"] == url else '<li class="reference">')
        + qr(entry["url"], entry["label"])
        + f'<div><strong>{escape(entry["label"])}</strong>{link(entry["url"])}</div></li>'
        for entry in model["publicReferences"]
    ) + "</ul>"
    content = "\n".join([
        cover,
        sheet(2, "development", DEVELOPMENT_HEADING, "相談から動作確認、公開まで", development_html(model)),
        sheet(3, "cycle", "新しい機能ができるまで", "例｜リズムトレーニングの機能追加", cycle_html(d)),
        sheet(4, "features", FEATURES_HEADING, "現在の機能一覧｜概要と仕様", features_html(model["features"])),
        *(sheet(number, key, item["title"], item["subtitle"], chapter_body(item, "guide-steps"))
          for number, (key, item) in enumerate(zip(BASICS_CHAPTERS, chapters(model)), 5)),
        sheet(PAGE_COUNT - 1, "data", "学校での利用とデータの取扱い", "開発時のAI利用と、利用端末での処理", practices),
        sheet(PAGE_COUNT, "links", LINKS_HEADING, "Webアプリと開発説明書｜URL・QRコード", references),
    ])
    template = (ROOT / "tools/manual.html").read_text(encoding="utf-8")
    values = {"title": escape(model["title"]), "guide_url": escape(url, quote=True),
              "pdf_name": escape(pdf_name(model), quote=True), "pdf_href": quote(pdf_name(model)), "content": content}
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
    d, practices = model["development"], model["dataPractices"]
    idea, design, prototype, improve, publish = d["phases"]
    flow = [d["owner"], idea, design, d["handoff"], prototype, improve,
            {"title": "試作と改善の繰り返し", "text": d["iteration"]},
            publish, {"title": "公開の承認", "text": d["approval"]}]
    return [
        ("開発と公開", flow),
        ("利用サービス", [item for group in model["services"] for item in group["items"]]
         + [{"title": "開発時と利用時", "text": model["serviceNote"]}]),
        *((section["title"], section["items"]) for section in chapters(model)),
        ("データの取扱い", [practices["account"], *practices["flow"], practices["storage"], practices["network"], practices["safety"]]),
        ("確認したこと・未確認のこと", [
            {"title": "確認済み", "text": " ".join(model["verification"]["confirmed"])},
            {"title": "未確認", "text": " ".join(model["verification"]["unverified"])},
        ]),
    ]


def app_facts(model):
    sections = []
    for title, items in product_groups(model):
        summary = "".join(f'<li><strong>{escape(i["title"])}</strong>　{escape(i["text"])}</li>' for i in items)
        intro = next((f'<p>{escape(c["subtitle"])}</p>' for c in chapters(model) if c["title"] == title), "")
        sections.append(f"<details><summary>{escape(title)}</summary>{intro}<ul>{summary}</ul></details>")
    d = model["development"]
    examples = "".join(
        f'<li><strong>{escape(phase["title"])}</strong>{dialogue_html(phase["dialogue"])}'
        + (f'<p>{escape(d["handoff"]["text"])}</p>' if number == 2 else "") + "</li>"
        for number, phase in enumerate(d["phases"], 1)
    )
    more = f'<details><summary>リズムトレーニングの開発例</summary><ol>{examples}</ol><p>※ {escape(d["exampleNote"])}</p></details>'
    links = "<ul>" + "".join(f'<li>{link(r["url"], r["label"])}</li>' for r in model["publicReferences"]) + "</ul>"
    return (f'<section data-help-panel="development" hidden><h3>{escape(model["title"])}</h3>'
            f'<p>確認基準 {escape(baseline(model))}</p>'
            f'<p><a href="{app_guide_href(model)}">開発説明書を開く</a>（PDF・QRコード）</p>'
            f'<details><summary>機能と仕様</summary>{feature_details(model)}</details>'
            + "".join(sections) + more
            + f"<details><summary>{LINKS_HEADING}</summary>{links}</details></section>")


def releases(model):
    return [model["release"], *model.get("previousReleases", [])]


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
        (r'data-development-guide href="[^"]+"', f'data-development-guide href="{app_guide_href(model)}"'
         if not normalize else 'data-development-guide href="@guide-path"'),
    ]:
        source = replace_once(source, pattern, value)
    history = []
    if not normalize:
        for row in reversed(releases(model)):
            line = f'Ver.{row["version"]}（Build {row["build"]}） — {row["change"]}'
            history.append(f"addReleaseHistory({json.dumps(line, ensure_ascii=False)});")
    source = generated_block(source, HISTORY_BLOCK, "\n".join(history))
    source = generated_block(source, BASICS_BLOCK, "" if normalize else basics_help(model))
    return generated_block(source, APP_BLOCK, "" if normalize else app_facts(model))


def sync_worker(source, model, normalize=False):
    r = model["release"]
    version = "@version" if normalize else r["version"]
    build = "@build" if normalize else str(r["build"])
    source = replace_once(source, r"^/\* ULTRA TUNE [\d.]+ \(build \d+\)(?=[:,])", f"/* ULTRA TUNE {version} (build {build})")
    return replace_once(source, r"const CACHE_NAME = 'intonation-nav-v\d+';", f"const CACHE_NAME = 'intonation-nav-v{build}';")


def specification(model):
    lines = [
        "# ULTRA TUNE 現行仕様", "",
        f"基準は {baseline(model)}。開発説明書と共通の製品データから生成。", "",
        "## 構成", "", "| パス | 役割 |", "|---|---|",
        "| `index.html` | 画面、CSS、合成音源、練習・録音・分析、アプリ内ガイドと更新履歴 |",
        "| `audio/engine.js` | 共通クリック音源、独立したゲイン、共通の再生出力 |",
        "| `song-capture.js` | AudioWorklet でモノラル PCM を収集。マイク入力をスピーカーに流さない。 |",
        "| `sw.js` | HTTPS で登録。対象をネットワーク優先で取得し、通信障害時はキャッシュまたは再試行案内を返す。 |",
        "| `songs/` | 曲カタログ、MusicXML、譜面画像と位置情報 JSON |",
        "| `staff/`、`guide/` | 五線譜、音程判定例、色覚シミュレーション画像 |",
        "| `icon.svg`、`logo.svg`、`apple-touch-icon.png` | アイコン・ロゴ |",
        "| `development-guide/` | 開発説明書の公開ページと印刷用PDF |",
        "| `basics/` | 基礎合奏の教材データ、再生時計、練習・録音・提示の画面 |",
        "| `materials/` | 音楽教材の一覧、共通ビューア、教材ごとのページデータ・挿絵・原本PDF |", "",
        "## 現行コードで確認した機能", "", "| 画面・機能 | 動作 |", "|---|---|",
    ]
    lines.extend(f'| {i["title"]} | {i["detail"]} |' for i in model["features"])
    for title, items in product_groups(model):
        lines.extend(("", f"## {title}", ""))
        for section in chapters(model):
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
    sources["audio/spoken-count.js"] = (ROOT / "audio/spoken-count.js").read_text(encoding="utf-8")
    for language in ("ja", "en"):
        path = ROOT / "audio" / f"count-{language}.wav"
        sources[str(path.relative_to(ROOT))] = checksum(path.read_bytes())
    return checksum(json.dumps(sources, ensure_ascii=False, sort_keys=True).encode("utf-8"))


def render_pdf(html):
    from playwright.sync_api import sync_playwright

    browser = os.environ.get("CHROMIUM") or shutil.which("chromium") or shutil.which("google-chrome")
    if not browser:
        raise ValueError("Chromium or Google Chrome is required to generate the print PDF")
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=browser, args=["--disable-dev-shm-usage"])
        try:
            page = chromium.new_page()
            page.set_content(html.decode("utf-8"))
            page.evaluate("document.fonts.ready")
            return page.pdf(prefer_css_page_size=True, print_background=True)
        finally:
            chromium.close()


def validate_pdf(path, model):
    doc = PdfReader(path)
    if len(doc.pages) != PAGE_COUNT or doc.metadata.title != model["title"]:
        raise ValueError(f"Expected {PAGE_COUNT} pages and the official title, got {len(doc.pages)} and {doc.metadata.title}")
    for page in doc.pages:
        if abs(float(page.mediabox.width)-595.28) > 1 or abs(float(page.mediabox.height)-841.89) > 1:
            raise ValueError("PDF must use A4 portrait")
    extracted = subprocess.check_output(["pdftotext", "-layout", str(path), "-"], text=True, encoding="utf-8")
    expected = public_urls(model)
    validate_public_text(extracted, expected, "PDF text")
    texts = [re.sub(r"\s+", "", page) for page in extracted.split("\f") if page.strip()]
    normalize = lambda s: re.sub(r"\s+", "", s)
    for title, page in zip([model["title"], DEVELOPMENT_HEADING, "新しい機能ができるまで",
                            FEATURES_HEADING, *(c["title"] for c in chapters(model)),
                            "学校での利用とデータの取扱い", LINKS_HEADING], texts):
        if normalize(title) not in page or "\ufffd" in page:
            raise ValueError(f"Missing or malformed text on PDF page: {title}")
    if len(texts) != PAGE_COUNT:
        raise ValueError("Every PDF page must contain extractable text")
    raw = subprocess.check_output(["pdftotext", "-raw", str(path), "-"], text=True, encoding="utf-8")
    development_page, cycle_page, feature_page = map(normalize, raw.split("\f")[1:4])
    development = model["development"]
    development_text = [development["owner"]["title"], *development["ownerActions"],
                        development["publicationApproval"], development["audience"]["title"],
                        model["serviceNote"]]
    for group in model["services"]:
        development_text.extend([group["title"], group["role"], group["handoff"]])
        for item in group["items"]:
            development_text.extend([item["title"], item["text"]])
    for text in development_text:
        if normalize(text) not in development_page:
            raise ValueError(f"Missing text on PDF page 2: {text}")
    handoff, takeaway = development["handoff"], development["takeaway"]
    for phase in development["phases"]:
        for turn in phase["dialogue"]:
            if normalize(turn["speaker"] + turn["text"]) not in cycle_page:
                raise ValueError(f"Missing dialogue on PDF page 3: {phase['title']} / {turn['speaker']}")
    for text in [
        handoff["text"], *(step["title"] + step.get("text", "") for step in handoff["steps"]),
        development["iteration"], takeaway["title"], takeaway["text"],
        *takeaway["points"], development["exampleNote"],
    ]:
        if normalize(text) not in cycle_page:
            raise ValueError(f"Missing text on PDF page 3: {text}")
    for feature in model["features"]:
        for field in ("title", "summary", "detail"):
            if normalize(feature[field]) not in feature_page:
                raise ValueError(f"Missing feature text on PDF page 4: {feature['title']} / {field}")
    # Check actual content on the intended pages, including data practices.
    pages = [normalize(page) for page in raw.split("\f") if page.strip()]
    for number, section in enumerate(chapters(model), 5):
        expected_text = [section["subtitle"], *(i["title"] + i["text"] for i in section["items"])]
        for value in expected_text:
            if normalize(value) not in pages[number - 1]:
                raise ValueError(f"Missing PDF text on page {number}: {value}")
    for title, items in product_groups(model):
        if title in ("データの取扱い", "確認したこと・未確認のこと"):
            for item in items:
                if any(normalize(item[key]) not in pages[-2] for key in ("title", "text")):
                    raise ValueError(f"Missing PDF data practice or verification: {item['title']}")
    ref = normalize(baseline(model))
    if ref not in texts[-2] or any(ref in p for p in texts[:-2] + texts[-1:]):
        raise ValueError("The version and build belong in the verification section only")
    for number, page in enumerate(doc.pages, 1):
        annotations = Counter(
            str(entry.get_object().get("/A", {}).get("/URI", ""))
            for entry in page.get("/Annots", [])
        )
        if annotations != Counter(expected if number == PAGE_COUNT else ()):
            raise ValueError(f"Unexpected or missing PDF link annotations on page {number}: {annotations}")
    if not all(url in texts[-1] for url in expected) or any(url in text for text in texts[:-1] for url in expected):
        raise ValueError("Both public URLs must appear in print on the last page only")
    with tempfile.TemporaryDirectory() as tmp:
        for page in range(1, PAGE_COUNT + 1):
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
            if decoded != Counter(expected if page == PAGE_COUNT else ()):
                raise ValueError(f"Unexpected or missing QR codes on PDF page {page}: {decoded}")


def validate_model(model):
    for section in chapters(model):
        if not section["items"] or not all(value.strip() for value in chapter_text(section)):
            raise ValueError("Empty ULTRA BASICS guide content")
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


def check_review(base, model, paths):
    """A new checksum alone does not document a change in behavior."""
    runtime_changed = base["review"]["fingerprint"] != model["review"]["fingerprint"]
    released = base["release"] != model["release"]
    if not runtime_changed and not released:
        return
    if base["review"]["scope"].strip() == model["review"]["scope"].strip():
        raise ValueError("Describe this change in review.scope before recording the review")
    if released and model.get("previousReleases", [])[:1] != [base["release"]]:
        raise ValueError("Keep the previous release at the front of previousReleases")
    # Internal refactors may have no observable effect. Record why, per change.
    reason = model["review"].get("unchangedReason", "").strip()
    if reason and reason != base["review"].get("unchangedReason", "").strip():
        print("Review required: public behavior unchanged:", reason)
        return
    fields = ("features", "services", "serviceNote", "development", "dataPractices", "basicsGuide")
    if all(base.get(key) == model[key] for key in fields):
        raise ValueError("Update the public guide content, not just the version, notes or history")
    old = base.get("basicsGuide", {})
    changed = {key for key in BASICS_CHAPTERS if old.get(key) != model["basicsGuide"][key]}
    if any(path.startswith("basics/") and path.endswith((".mjs", ".json")) for path in paths) and not changed:
        raise ValueError("Review the affected ULTRA BASICS chapter in basicsGuide")
    sync_paths = {"basics/sync.mjs", "learning/peer-session.mjs", "learning/sync-links.mjs",
                  "learning/qr-camera.mjs", "learning/qr-worker.js", "learning/vendor/jsQR.js"}
    if sync_paths.intersection(paths) and not changed.intersection({"sync", "technology"}):
        raise ValueError("Update the sync or technology chapter for the connection change")


def check_against_commit(ref, model):
    commit = subprocess.check_output(
        ["git", "rev-parse", "--verify", "--end-of-options", ref + "^{commit}"], cwd=ROOT, text=True
    ).strip()
    base = json.loads(subprocess.check_output(["git", "show", commit + ":docs/product.json"], cwd=ROOT))
    paths = subprocess.check_output(["git", "diff", "--name-only", "-z", commit], cwd=ROOT, text=True).split("\0")
    check_review(base, model, paths)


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
    allowed = public_urls(model)
    for path, page_url in [(app, model["appUrl"]), (GUIDE / "index.html", guide_url(model))]:
        page = outputs[path].decode("utf-8")
        validate_public_text(page, allowed | {SVG_NAMESPACE}, path.name)
        PublicHTMLLinks(page_url, model["appUrl"]).feed(page)
    validate_public_text(outputs[ROOT / "SPECIFICATION.md"].decode("utf-8"), allowed, "Specification")
    # specificationNotes is for developer details. Verify the public projections independently.
    spec = outputs[ROOT / "SPECIFICATION.md"].decode("utf-8")
    projections = (app_facts(model), basics_help(model), html.decode("utf-8"))
    for section in chapters(model):
        for value in chapter_text(section):
            if value not in spec or any(escape(value) not in page for page in projections):
                raise ValueError(f"Missing ULTRA BASICS content: {value}")
    material_files = sync_materials(model)
    outputs.update(material_files)
    obsolete_qr = set(MATERIALS.glob("*/qr/*.svg")) - material_files.keys()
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
    manifest = {"model": checksum(MODEL.read_bytes()), "html": checksum(html), "pdf": checksum(pdf.read_bytes())}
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
