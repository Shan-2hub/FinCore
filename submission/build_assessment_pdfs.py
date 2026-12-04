from pathlib import Path
import sys
try:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.enums import TA_CENTER
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak
    from reportlab.lib.units import mm
except ImportError:
    print("REPORTLAB_MISSING")
    sys.exit(3)

root = Path(__file__).resolve().parent
for folder in sorted(root.glob("A[0-9][0-9]")):
    if not folder.is_dir():
        continue
    script = folder / "VIDEO_SCRIPT.md"
    desc = folder / "SUBMISSION_DESCRIPTION.txt"
    if not script.exists() or not desc.exists():
        continue
    text = script.read_text(encoding="utf-8")
    description = desc.read_text(encoding="utf-8")
    out = folder / f"{folder.name}_Assessment_Summary.pdf"
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="DocTitle", parent=styles["Title"], alignment=TA_CENTER, spaceAfter=12))
    story = [Paragraph("FinCore - " + folder.name + " Assessment", styles["DocTitle"]), Spacer(1, 5*mm)]
    story.append(Paragraph("Submission description", styles["Heading2"]))
    story.append(Paragraph(description.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"), styles["BodyText"]))
    story.append(Spacer(1, 6*mm))
    story.append(Paragraph("Five-minute demonstration outline", styles["Heading2"]))
    for line in text.splitlines():
        line = line.strip()
        if not line:
            story.append(Spacer(1, 2*mm))
        elif line.startswith("# "):
            story.append(Paragraph(line[2:].replace("&", "&amp;"), styles["Heading1"]))
        elif line.startswith("## "):
            story.append(Paragraph(line[3:].replace("&", "&amp;"), styles["Heading2"]))
        elif line.startswith("- "):
            safe = line[2:].replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            story.append(Paragraph("- " + safe, styles["BodyText"]))
        else:
            safe = line.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            story.append(Paragraph(safe, styles["BodyText"]))
    story.append(Spacer(1, 8*mm))
    story.append(Paragraph("Evidence and honesty note", styles["Heading2"]))
    story.append(Paragraph("Attach the actual screenshots, test logs, and repository evidence required by the assessment. Do not present simulated integrations or local recovery drills as live production services.", styles["BodyText"]))
    SimpleDocTemplate(str(out), pagesize=A4, rightMargin=18*mm, leftMargin=18*mm, topMargin=18*mm, bottomMargin=18*mm).build(story)
    print(out.name)
