"""Rebuild the three blank game-day sheets with Python, ReportLab and Node."""
import json
from pathlib import Path
from subprocess import check_output
from reportlab.lib.colors import HexColor
from reportlab.pdfgen.canvas import Canvas

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "web/public"
QUESTIONS = json.loads(check_output([
    "node", "--input-type=module", "-e",
    "import { template } from './shared/games.js'; console.log(JSON.stringify(template(20)))"
], cwd=ROOT))


def sheet(slug, title, intro, headings, rows, foot):
    page = Canvas(str(OUTPUT / (slug + ".pdf")), pagesize=(612, 792), invariant=True)
    page.setTitle(title + " | GotSquares")

    def text(x, y, value, size=10, bold=False, color="#131c2f"):
        page.setFont("Helvetica-Bold" if bold else "Helvetica", size)
        page.setFillColor(HexColor(color))
        page.drawString(x, y, value)

    text(36, 742, "GotSquares   /   GAME DAY", 12, True, "#087743")
    text(36, 703, title, 26, True)
    text(36, 682, intro, 10)
    text(36, 647, "Away ___________________      Home ___________________      Name ________________", 11)
    page.setFillColor(HexColor("#131c2f"))
    page.rect(36, 603, 540, 24, fill=1, stroke=0)
    for x, label in headings:
        text(x + 7, 611, label, 10, True, "#ffffff")
    page.setStrokeColor(HexColor("#b5c6d7"))
    page.setLineWidth(.5)
    for i, row in enumerate(rows):
        y = 603 - (i + 1) * 24
        if i % 2 == 0:
            page.setFillColor(HexColor("#eff5fa"))
            page.rect(36, y, 540, 24, fill=1, stroke=0)
        page.line(36, y, 576, y)
        for (x, _), label in zip(headings, row):
            page.line(x, y, x, y + 24)
            text(x + 7, y + 8, label, 9, x == 36)
        page.line(576, y, 576, y + 24)
    text(36, 74, foot, 10, True)
    text(36, 43, "Run this game on your phone at www.gotsquares.com", 11, True, "#087743")
    page.save()


sheet("point-differential-football-pool", "Point differential pool",
      "Draw one margin per slot. Use the score difference at each period end. The two end slots include larger leads.",
      [(36, "Margin"), (162, "Player"), (353, "Paid"), (405, "Periods won")],
      [(("Tie" if i == 0 else ("Home" if i > 0 else "Away") + " by " + str(abs(i)) + ("+" if abs(i) == 10 else "")),
        "", "", "") for i in range(-10, 11)],
      "Q1 ____________    Halftime ____________    Q3 ____________    Final ____________")
sheet("super-bowl-mvp-pool", "Super Bowl MVP draw",
      "List 15 candidates plus The field. Randomly draw one per guest. The field covers anyone outside the list.",
      [(36, "Slot"), (96, "Candidate"), (307, "Guest"), (510, "Paid")],
      [(str(i), "The field" if i == 16 else "", "", "") for i in range(1, 17)], "MVP ____________________________      Winning guest ____________________________")
sheet("super-bowl-prop-sheet", "Super Bowl prop sheet",
      "Circle one choice per question before kickoff. Each correct pick earns one point. Closest total breaks ties.",
      [(36, "#"), (62, "Question"), (348, "Your pick")],
      [(str(i), q["prompt"].replace("’", "'") + (" " + str(q["line"]) if q["line"] else ""),
        " / ".join(q["options"]).replace("Yellow / green", "Yellow-green")) for i, q in enumerate(QUESTIONS, 1)],
      "Predicted total points __________       Correct picks __________       Rank __________")
