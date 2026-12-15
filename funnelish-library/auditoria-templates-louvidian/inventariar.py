"""Inspeciona as referências estáticas sem abrir URLs nem executar os scripts."""
import hashlib
import json
import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin

ROOT = Path(__file__).resolve().parent
TEMPLATES = ROOT / "Templates"
EXPORTS = ("navbar.json", "body.json", "FAQs_FOOTER.json")


class Reference(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.tags = {}
        self.node_ids = set()
        self.feed(source)

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        self.tags.setdefault(tag, []).append(attrs)
        if attrs.get("data-eid"):
            self.node_ids.add(attrs["data-eid"])
        for name in (attrs.get("class") or "").split():
            match = re.fullmatch(r"el-(\d+)", name)
            if match:
                self.node_ids.add(match[1])


def editor_nodes(node):
    if isinstance(node, dict):
        if "id" in node:
            yield node
        for child in node.get("children", []):
            yield from editor_nodes(child)


def inspect_export(file, reference):
    root = json.loads(file.read_text(encoding="utf-8-sig"))
    nodes = list(editor_nodes(root))
    counts = Counter(node["id"] for node in nodes)
    return {
        "rootId": root["id"],
        "rootType": root["type"],
        "rootParent": root.get("parent"),
        "nodeCount": len(nodes),
        "repeatedIds": sorted(key for key, count in counts.items() if count > 1),
        "nodes": [
            {
                "id": node["id"],
                "parent": node.get("parent"),
                "type": node.get("type"),
                "presentInArchivedMarkup": str(node["id"]) in reference.node_ids,
            }
            for node in nodes
        ],
    }


def inspect_page(item):
    page = item["page"]
    folder = TEMPLATES / page
    origin = item["reference_url"]
    html = (folder / "reference.html").read_bytes()
    reference = Reference(html.decode("utf-8-sig"))
    metadata = json.loads((folder / "referencias.json").read_text(encoding="utf-8-sig"))
    images = reference.tags.get("img", [])
    stylesheet_nodes = reference.tags.get("link", [])
    expected_hash = item["sha256"]
    actual_hash = hashlib.sha256(html).hexdigest()
    if len(html) != item["bytes"] or actual_hash != expected_hash:
        raise ValueError(f"{page}: HTML não corresponde ao manifesto.")

    return {
        "page": page,
        "publicUrl": origin,
        "archiveSha256Verified": actual_hash,
        "archiveSectionIds": metadata["section_ids"],
        "sectionIdsPresentInArchive": {
            node_id: node_id in reference.node_ids for node_id in metadata["section_ids"]
        },
        "archiveActions": metadata["visible_markup_actions"],
        "archiveStylesheets": [
            urljoin(origin, attrs["href"])
            for attrs in stylesheet_nodes
            if (attrs.get("rel") or "").lower() == "stylesheet" and attrs.get("href")
        ],
        "archiveInlineStyleCount": len(reference.tags.get("style", [])),
        "archiveScriptCount": len(reference.tags.get("script", [])),
        "archiveImageCount": len(images),
        "archiveLazyImageCount": sum("data-src" in attrs for attrs in images),
        "archiveImages": [
            {
                "order": index,
                "source": urljoin(origin, raw) if raw and not raw.startswith("data:") else None,
                "lazy": bool(attrs.get("data-src") or attrs.get("data-srcset")),
                "inlineImage": bool(raw and raw.startswith("data:")),
                "width": attrs.get("width"),
                "height": attrs.get("height"),
            }
            for index, attrs in enumerate(images, start=1)
            for raw in [attrs.get("data-src") or attrs.get("src")]
        ],
        "editorExports": {
            name: inspect_export(folder / name, reference)
            for name in EXPORTS
            if (folder / name).is_file()
        },
    }


def main():
    manifest = json.loads((TEMPLATES / "manifest.json").read_text(encoding="utf-8-sig"))
    pages = [inspect_page(item) for item in manifest]
    output = {"schemaVersion": 1, "scope": "archived-html-and-editor-exports", "pages": pages}
    print(json.dumps(output, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
