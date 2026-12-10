"""Render the printable squares PDFs and preview images from web/public/printables/sheet.html.

Usage: serve web/public on port 8811 (python3 -m http.server 8811), then run:
  python3 scripts/render-printables.py
Requires Python Playwright with Chromium and Pillow.
"""
import io
import sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parent.parent / "web" / "public"
BASE = "http://localhost:8811/printables/sheet.html"
SHEETS = [
    ("gotsquares-football-squares", "size=100&sport=football"),
    ("gotsquares-50-square-football", "size=50&sport=football"),
    ("gotsquares-25-square-football", "size=25&sport=football"),
    ("gotsquares-basketball-squares", "size=100&sport=basketball"),
]

def main(chrome=None):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
        page = browser.new_page(viewport={"width": 1000, "height": 760}, device_scale_factor=2)
        for name, query in SHEETS:
            page.goto(f"{BASE}?{query}")
            page.wait_for_function("document.querySelector('.sh-qr img').complete")
            page.pdf(path=str(OUT / f"{name}.pdf"), prefer_css_page_size=True, print_background=True)
            png = page.locator(".sheet").screenshot()
            img = Image.open(io.BytesIO(png)).convert("RGB")
            img.thumbnail((1320, 1020), Image.LANCZOS)
            img.save(OUT / f"{name}.webp", "WEBP", quality=82, method=6)
            print("rendered", name, img.size)
        browser.close()

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)
