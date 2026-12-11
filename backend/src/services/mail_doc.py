"""메일 본문 문서 — 어드민 에디터(Tiptap) JSON 을 메일 HTML · 글 본문(text/plain)으로 그린다.

쓸 수 있는 것: 문단(줄바꿈) · 소제목 1~3 · 글머리/번호 목록 · 인용(왼쪽 보라 선) · 구분선 · 버튼(mailButton) ·
사진(mailImage — 올린 사진 또는 콜라보 브랜드 사진) · 굵게 · 기울임 · 밑줄 · 링크(http(s) · mailto).
그 밖의 형식은 저장할 때(clean) 막는다.
#{변수}는 글자 조각마다 한 번에 바꾼다 — 값은 escape 하고, 값이 빈 변수가 든 줄은 통째로 뺀다(카카오톡과 같은 규칙).
문단에 변수 하나만 있고 그 값이 묶음(block)이면 그 자리에 묶음 HTML(목록 등)을 넣는다.
HTML 은 메일 앱이 그대로 그리게 표 · 인라인 style 만 쓴다.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from html import escape

from src.services.biz_license_mail import FONT, LINE, PURPLE

VAR_RE = re.compile(r"#\{([^{}\s]+)\}")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
LINK_RE = re.compile(r"^(https?://|mailto:)[^\s\"'<>]+$")
# 올린 사진 주소 — 운영은 S3(https), 로컬 저장은 /uploads/….
IMAGE_SRC_RE = re.compile(r"^(https://[^\s\"'<>]+|/uploads/[A-Za-z0-9_./-]+)$")
IMAGE_SRC_MAX = 500
IMAGE_MAX = 10
IMAGE_KINDS = ("upload", "brand")

NODES = {
    "doc",
    "paragraph",
    "text",
    "hardBreak",
    "heading",
    "bulletList",
    "orderedList",
    "listItem",
    "blockquote",
    "horizontalRule",
    "mailButton",
    "mailImage",
}
MARKS = {"bold", "italic", "underline", "link"}
MAX_NODES = 2000
MAX_DEPTH = 8
TEXT_MAX = 5000

BODY = f"font-family:{FONT};font-size:16px;font-weight:500;line-height:24px"
HEADING = {
    1: f"font-family:{FONT};font-size:20px;font-weight:600;line-height:28px;letter-spacing:-0.08px",
    2: f"font-family:{FONT};font-size:18px;font-weight:600;line-height:26px",
    3: f"font-family:{FONT};font-size:16px;font-weight:700;line-height:24px",
}
GAP = "padding-bottom:17px"

# 버튼 — 그라데이션 기본은 admix 로고 색(파랑 → 보라 → 분홍).
STYLE_DEFAULT_GRADIENT = {"style": "gradient", "from": "#6D8BFF", "via": "#B95BEC", "to": "#FF5FA2", "color": PURPLE.upper(), "shape": "pill"}
STYLE_DEFAULT_SOLID = {**STYLE_DEFAULT_GRADIENT, "style": "solid", "shape": "rounded"}


@dataclass(frozen=True)
class Val:
    """변수 값 — text 는 글 본문, html 은 메일 HTML(escape 끝난 것). present=False 면 그 줄을 뺀다."""

    text: str
    html: str
    present: bool = True
    block: bool = False


def val(text: str | None) -> Val:
    text = text or ""
    return Val(text, escape(text).replace("\n", "<br>"), bool(text.strip()))


def block_val(text: str, html: str) -> Val:
    return Val(text, html, bool(text.strip() or html.strip()), True)


def picture_val(html: str) -> Val:
    """글 줄 안에 끼우는 그림 — 글 본문에선 빠지고, 그림이 없어도 줄은 남긴다."""
    return Val("", html, True)


# ── 저장 전 확인 ──────────────────────────────────────────────────────────────


class DocError(ValueError):
    pass


def clean(doc) -> dict:
    """허용한 형식만 남긴 새 문서. 맞지 않으면 DocError(화면에 보일 문구)."""
    if not isinstance(doc, dict) or doc.get("type") != "doc":
        raise DocError("본문을 다시 적어 주세요.")
    count = 0
    total = 0
    images = 0

    def walk(node, depth: int) -> dict:
        nonlocal count, total, images
        count += 1
        if count > MAX_NODES or depth > MAX_DEPTH:
            raise DocError("본문이 너무 길어요.")
        if not isinstance(node, dict) or node.get("type") not in NODES:
            raise DocError("본문에 쓸 수 없는 형식이 있어요.")
        kind = node["type"]
        out: dict = {"type": kind}
        if kind == "text":
            text = node.get("text")
            if not isinstance(text, str) or not text:
                raise DocError("본문을 다시 적어 주세요.")
            total += len(text)
            out["text"] = text
            marks = []
            for m in node.get("marks") or []:
                mt = m.get("type") if isinstance(m, dict) else None
                if mt not in MARKS:
                    continue
                if mt == "link":
                    href = ((m.get("attrs") or {}).get("href") or "").strip()
                    if not LINK_RE.match(href):
                        raise DocError("링크는 https:// 로 시작하는 주소만 걸 수 있어요.")
                    marks.append({"type": "link", "attrs": {"href": href}})
                else:
                    marks.append({"type": mt})
            if marks:
                out["marks"] = marks
            return out
        if kind == "heading":
            level = (node.get("attrs") or {}).get("level")
            out["attrs"] = {"level": level if level in (1, 2, 3) else 3}
        if kind == "orderedList":
            start = (node.get("attrs") or {}).get("start")
            out["attrs"] = {"start": start if isinstance(start, int) and 1 <= start <= 999 else 1}
        if kind == "mailImage":
            if depth != 1:
                raise DocError("사진은 본문 맨 바깥 줄에만 넣을 수 있어요.")
            images += 1
            if images > IMAGE_MAX:
                raise DocError(f"사진은 {IMAGE_MAX}장까지 넣을 수 있어요.")
            attrs = node.get("attrs") or {}
            image_kind = attrs.get("kind")
            if image_kind not in IMAGE_KINDS:
                raise DocError("사진을 다시 넣어 주세요.")
            if image_kind == "brand":
                return {"type": kind, "attrs": {"kind": "brand"}}
            src = (attrs.get("src") or "").strip() if isinstance(attrs.get("src"), str) else ""
            if len(src) > IMAGE_SRC_MAX or not IMAGE_SRC_RE.match(src):
                raise DocError("사진을 다시 올려 주세요.")
            return {"type": kind, "attrs": {"kind": "upload", "src": src}}
        children = node.get("content") or []
        if not isinstance(children, list):
            raise DocError("본문을 다시 적어 주세요.")
        if children and kind not in ("text", "hardBreak", "horizontalRule", "mailButton", "mailImage"):
            out["content"] = [walk(c, depth + 1) for c in children]
        return out

    out = walk(doc, 0)
    # 에디터가 맨 끝에 붙이는 빈 줄은 뺀다.
    content = out.get("content") or []
    while content and content[-1] == {"type": "paragraph"}:
        content.pop()
    if content:
        out["content"] = content
    else:
        out.pop("content", None)
    if total > TEXT_MAX:
        raise DocError(f"본문은 {TEXT_MAX:,}자까지예요.")
    return out


def clean_style(style) -> dict:
    s = {**STYLE_DEFAULT_GRADIENT, **(style if isinstance(style, dict) else {})}
    if s["style"] not in ("gradient", "solid") or s["shape"] not in ("pill", "rounded"):
        raise DocError("버튼 모양을 다시 골라 주세요.")
    for k in ("color", "from", "via", "to"):
        if not isinstance(s[k], str) or not HEX_RE.match(s[k]):
            raise DocError("버튼 색을 다시 골라 주세요.")
        s[k] = s[k].upper()
    return {k: s[k] for k in ("style", "color", "from", "via", "to", "shape")}


def texts(doc: dict) -> list[str]:
    """글자 조각 모두 — 변수 확인용."""
    out: list[str] = []

    def walk(n: dict) -> None:
        if n.get("type") == "text":
            out.append(n["text"])
        for c in n.get("content") or []:
            walk(c)

    walk(doc)
    return out


def has_button(doc: dict) -> bool:
    def walk(n: dict) -> bool:
        return n.get("type") == "mailButton" or any(walk(c) for c in n.get("content") or [])

    return walk(doc)


def has_text(doc: dict) -> bool:
    return any(t.strip() for t in texts(doc))


def has_brand_image(doc: dict) -> bool:
    return any(
        n.get("type") == "mailImage" and (n.get("attrs") or {}).get("kind") == "brand" for n in doc.get("content") or []
    )


# ── 그리기 ────────────────────────────────────────────────────────────────────


def _row(style: str, inner: str) -> str:
    return f"""
          <tr>
            <td style="{style}">
              {inner}
            </td>
          </tr>"""


def _rgb(hex_color: str) -> tuple[int, int, int]:
    return int(hex_color[1:3], 16), int(hex_color[3:5], 16), int(hex_color[5:7], 16)


def button_html(link: str, label: str, style: dict) -> str:
    """본문 표의 한 줄 — 글자만큼 폭의 버튼.
    그라데이션은 눈에 띄는 알약(그림자 · 화살표), 단색은 문의 답변 · 기획안 메일과 같은 수수한 버튼(화살표 없음).
    그라데이션 · 그림자를 못 그리는 메일 앱(Outlook 등)은 bgcolor 단색으로 보인다."""
    radius = "999px" if style["shape"] == "pill" else "8px"
    if style["style"] == "gradient":
        base = style["via"]
        r, g, b = _rgb(base)
        cell = (
            f"border-radius:{radius};background-color:{base};"
            f"background-image:linear-gradient(90deg,{style['from']} 0%,{style['via']} 50%,{style['to']} 100%);"
            f"box-shadow:0 6px 16px rgba({r},{g},{b},0.28)"
        )
        anchor = (
            f"display:block;padding:13px 28px;font-family:{FONT};font-size:15px;font-weight:700;line-height:22px;"
            f"letter-spacing:-0.2px;color:#ffffff;text-decoration:none;text-align:center;border-radius:{radius}"
        )
        text = f"{escape(label)}&nbsp;&nbsp;&rarr;"
        align = ' align="center"'
    else:
        base = style["color"]
        cell = f"border-radius:{radius}"
        anchor = (
            f"display:inline-block;padding:12px 24px;font-family:{FONT};font-size:15px;font-weight:600;line-height:1;"
            f"color:#ffffff;text-decoration:none;border-radius:{radius}"
        )
        text = escape(label)
        align = ""
    return f"""
          <tr>
            <td style="padding:4px 0 28px">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td{align} bgcolor="{base}" style="{cell}">
                    <a href="{escape(link)}" style="{anchor}">{text}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>"""


def image_html(src: str) -> str:
    """본문 폭에 맞춘 사진 한 장 — Outlook 은 width 속성(600)을, 다른 앱은 max-width 를 따른다."""
    return _row(
        GAP,
        f'<img src="{escape(src)}" alt="" width="600" '
        'style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:8px">',
    )


# 콜라보 브랜드 사진은 로고 크기로 고정 — 원본이 작아(200px 안팎) 본문 폭으로 늘리면 크고 흐려진다.
BRAND_IMAGE_SIZE = 120


def brand_image_html(src: str) -> str:
    s = BRAND_IMAGE_SIZE
    return _row(
        GAP,
        f'<img src="{escape(src)}" alt="" width="{s}" height="{s}" '
        f'style="display:block;width:{s}px;height:{s}px;object-fit:cover;border:0;border-radius:12px">',
    )


def image_placeholder_html(label: str) -> str:
    """미리보기에서 값이 정해지지 않은 사진 자리(콜라보 브랜드 사진) — 실제 사진과 같은 크기."""
    s = BRAND_IMAGE_SIZE
    return _row(
        GAP,
        f'<table role="presentation" width="{s}" cellpadding="0" cellspacing="0"><tr>'
        f'<td align="center" style="width:{s}px;height:{s}px;border-radius:12px;background-color:#EEF0F3;'
        f'font-family:{FONT};font-size:12px;line-height:17px;font-weight:500;color:#8B95A1">{escape(label)}</td>'
        "</tr></table>",
    )


BRAND_IMAGE_LABEL = "콜라보 브랜드 사진"


class _Renderer:
    def __init__(
        self,
        values: dict[str, Val],
        *,
        link: str,
        label: str,
        style: dict,
        brand_image: str | None,
        placeholder: bool,
    ) -> None:
        self.values = values
        self.link = link
        self.label = label
        self.style = style
        self.brand_image = brand_image
        self.placeholder = placeholder

    # 글 조각
    def _value(self, name: str) -> Val | None:
        return self.values.get(name)

    def _present(self, nodes: list[dict]) -> bool:
        for n in nodes:
            if n.get("type") == "text":
                for name in VAR_RE.findall(n["text"]):
                    v = self._value(name)
                    if v is None or not v.present:
                        return False
        return True

    def _text_html(self, node: dict) -> tuple[str, str]:
        html_parts, text_parts = [], []
        pos = 0
        s = node["text"]
        for m in VAR_RE.finditer(s):
            html_parts.append(escape(s[pos : m.start()]))
            text_parts.append(s[pos : m.start()])
            v = self._value(m.group(1)) or val("")
            html_parts.append(v.html)
            text_parts.append(v.text)
            pos = m.end()
        html_parts.append(escape(s[pos:]))
        text_parts.append(s[pos:])
        html, text = "".join(html_parts), "".join(text_parts)
        for mark in node.get("marks") or []:
            kind = mark["type"]
            if kind == "bold":
                html = f"<strong>{html}</strong>"
            elif kind == "italic":
                html = f"<em>{html}</em>"
            elif kind == "underline":
                html = f"<u>{html}</u>"
            elif kind == "link":
                href = mark["attrs"]["href"]
                html = f'<a href="{escape(href)}" style="color:{PURPLE};text-decoration:underline">{html}</a>'
                if text.strip() != href:
                    text = f"{text} ({href})"
        return text, html

    def _lines(self, nodes: list[dict]) -> tuple[list[str], list[str]]:
        """한 문단의 줄들(hardBreak 로 나눔) — 값이 빈 변수가 든 줄은 뺀다."""
        groups: list[list[dict]] = [[]]
        for n in nodes:
            if n.get("type") == "hardBreak":
                groups.append([])
            else:
                groups[-1].append(n)
        texts_out, html_out = [], []
        for g in groups:
            if not self._present(g):
                continue
            pieces = [self._text_html(n) for n in g if n.get("type") == "text"]
            texts_out.append("".join(p[0] for p in pieces))
            html_out.append("".join(p[1] for p in pieces))
        return texts_out, html_out

    def _block_var(self, node: dict) -> Val | None:
        """문단이 묶음 변수 하나뿐이면 그 값."""
        content = node.get("content") or []
        if len(content) != 1 or content[0].get("type") != "text":
            return None
        m = VAR_RE.fullmatch(content[0]["text"].strip())
        v = self._value(m.group(1)) if m else None
        return v if v is not None and v.block else None

    # 목록 · 인용 안
    def _inner(self, nodes: list[dict], nested: int) -> tuple[list[str], str] | None:
        """목록 칸 · 인용 안의 내용 — (글 줄들, HTML). 문단 사이는 <br>, 묶음 · 목록은 그대로 잇는다."""
        text_lines: list[str] = []
        html = ""
        last_was_text = False
        for child in nodes:
            kind = child.get("type")
            if kind in ("paragraph", "heading"):
                bv = self._block_var(child)
                if bv is not None:
                    if bv.present:
                        text_lines += bv.text.split("\n") if bv.text else []
                        html += bv.html
                        last_was_text = False
                    continue
                t, h = self._lines(child.get("content") or [])
                if not t:
                    continue
                text_lines += t
                html += ("<br>" if last_was_text else "") + "<br>".join(h)
                last_was_text = True
            elif kind in ("bulletList", "orderedList"):
                sub = self._list(child, nested + 1)
                if sub:
                    text_lines += ["  " + line for line in sub[0]]
                    html += sub[1]
                    last_was_text = False
        if not text_lines and not html:
            return None
        return text_lines, html

    def _list(self, node: dict, nested: int = 0) -> tuple[list[str], str] | None:
        ordered = node["type"] == "orderedList"
        start = (node.get("attrs") or {}).get("start", 1) if ordered else 1
        text_lines: list[str] = []
        items: list[str] = []
        for li in node.get("content") or []:
            inner = self._inner(li.get("content") or [], nested)
            if inner is None:
                continue
            lines, html = inner
            marker = f"{start + len(items)}. " if ordered else ("- " if nested == 0 else "· ")
            first, *rest = lines or [""]
            text_lines.append(marker + first)
            text_lines += rest
            gap = ";margin-top:4px" if items else ""
            items.append(f'<li style="line-height:24px{gap}">{html}</li>')
        if not items:
            return None
        tag = "ol" if ordered else "ul"
        start_attr = f' start="{start}"' if ordered and start != 1 else ""
        style = "margin:0;padding-left:24px" if nested == 0 else "margin:4px 0 0;padding-left:20px;list-style-type:circle"
        return text_lines, f'<{tag}{start_attr} style="{style}">{"".join(items)}</{tag}>'

    # 맨 위 묶음
    def render(self, doc: dict) -> tuple[list[str], str]:
        """(글 본문 묶음들, HTML 표 줄들)."""
        blocks: list[str] = []
        rows: list[str] = []
        for node in doc.get("content") or []:
            kind = node.get("type")
            if kind == "paragraph":
                if not node.get("content"):
                    rows.append(_row(BODY, "&nbsp;"))
                    continue
                bv = self._block_var(node)
                if bv is not None:
                    if bv.present:
                        blocks.append(bv.text)
                        rows.append(_row(f"{GAP};{BODY}", bv.html))
                    continue
                t, h = self._lines(node["content"])
                if t:
                    blocks.append("\n".join(t))
                    rows.append(_row(f"{GAP};{BODY}", "<br>".join(h)))
            elif kind == "heading":
                t, h = self._lines(node.get("content") or [])
                if t:
                    level = (node.get("attrs") or {}).get("level", 1)
                    blocks.append("\n".join(t))
                    rows.append(_row(f"{GAP};{HEADING.get(level, HEADING[3])}", "<br>".join(h)))
            elif kind in ("bulletList", "orderedList"):
                out = self._list(node)
                if out:
                    blocks.append("\n".join(out[0]))
                    rows.append(_row(f"{GAP};{BODY}", out[1]))
            elif kind == "blockquote":
                inner = self._inner(node.get("content") or [], 0)
                if inner:
                    blocks.append("\n".join(inner[0]))
                    rows.append(
                        _row(
                            GAP,
                            '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
                            f'<td style="border-left:3px solid {PURPLE};padding:2px 0 2px 14px;{BODY}">{inner[1]}</td>'
                            "</tr></table>",
                        )
                    )
            elif kind == "horizontalRule":
                rows.append(_row(f"border-top:1px solid {LINE};padding-top:20px;font-size:0;line-height:0", "&nbsp;"))
            elif kind == "mailButton":
                if self.link and self.label:
                    blocks.append(f"{self.label} : {self.link}")
                    rows.append(button_html(self.link, self.label, self.style))
            elif kind == "mailImage":
                attrs = node.get("attrs") or {}
                brand = attrs.get("kind") == "brand"
                src = self.brand_image if brand else attrs.get("src")
                if src:
                    rows.append(brand_image_html(src) if brand else image_html(src))
                elif attrs.get("kind") == "brand" and self.placeholder:
                    rows.append(image_placeholder_html(BRAND_IMAGE_LABEL))
        return blocks, "".join(rows)


def render(
    doc: dict,
    values: dict[str, Val],
    *,
    link: str,
    label: str,
    style: dict,
    brand_image: str | None = None,
    placeholder: bool = False,
) -> tuple[str, str]:
    """(글 본문, HTML 표 줄들). link 가 비면 버튼은 빠진다. 사진은 글 본문엔 없다.
    brand_image — 콜라보 브랜드 사진 주소(없으면 그 사진 줄은 빠지고, placeholder 면 미리보기용 회색 자리)."""
    blocks, rows = _Renderer(
        values, link=link, label=label, style=style, brand_image=brand_image, placeholder=placeholder
    ).render(doc)
    return "\n\n".join(b for b in blocks if b.strip()), rows


# ── 기본 문서 만들기(메일 모듈 상수로) ─────────────────────────────────────────


def t(text: str, *marks: str) -> dict:
    node: dict = {"type": "text", "text": text}
    if marks:
        node["marks"] = [{"type": m} for m in marks]
    return node


def _inline(line) -> list[dict]:
    if isinstance(line, str):
        return [t(line)] if line else []
    if isinstance(line, dict):
        return [line]
    return list(line)


def p(*lines) -> dict:
    content: list[dict] = []
    for i, line in enumerate(lines):
        if i:
            content.append({"type": "hardBreak"})
        content += _inline(line)
    node: dict = {"type": "paragraph"}
    if content:
        node["content"] = content
    return node


def h(text: str, level: int = 1) -> dict:
    return {"type": "heading", "attrs": {"level": level}, "content": [t(text)]}


def ul(*items) -> dict:
    """items — 글 한 줄 또는 문단 묶음(list)."""
    out = []
    for item in items:
        blocks = [p(*item)] if isinstance(item, tuple) else ([p(item)] if not isinstance(item, list) else item)
        out.append({"type": "listItem", "content": blocks})
    return {"type": "bulletList", "content": out}


def quote(*blocks: dict) -> dict:
    return {"type": "blockquote", "content": list(blocks)}


HR = {"type": "horizontalRule"}
BUTTON = {"type": "mailButton"}


def doc(*blocks: dict) -> dict:
    return {"type": "doc", "content": list(blocks)}
