"""Render a saved invoice and its recorded line items as a PDF."""
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

FONT = "PharmaSenseInvoice"
pdfmetrics.registerFont(TTFont(FONT, str(Path(__file__).resolve().parents[1] / "assets" / "NotoSans-Regular.ttf")))
INK = colors.HexColor("#172b50")
MUTED = colors.HexColor("#475975")
LINE = colors.HexColor("#d5deed")


def currency(value):
    return f"₹{value:,.2f}"


def invoice_pdf(invoice):
    output = BytesIO()
    number = invoice["invoiceNumber"]
    document = SimpleDocTemplate(output, pagesize=A4, leftMargin=36, rightMargin=36,
                                 topMargin=38, bottomMargin=43, title=f"Invoice {number}")
    body = ParagraphStyle("invoice-body", fontName=FONT, fontSize=10, leading=15, textColor=INK)
    title = ParagraphStyle("invoice-title", parent=body, fontSize=26, leading=33)
    small = ParagraphStyle("invoice-table", parent=body, fontSize=8.5, leading=12)
    right = ParagraphStyle("invoice-amount", parent=small, alignment=TA_RIGHT)
    header = ParagraphStyle("invoice-table-header", parent=small, textColor=colors.white)

    def paragraph(value, style=body):
        return Paragraph(escape(str(value or "")), style)

    story = [paragraph("INVOICE"), paragraph(number, title), Spacer(1, 10),
             paragraph(f"Date {invoice['saleDate']}"), paragraph(f"Customer {invoice['customerName'] or 'Walk-in customer'}")]
    if invoice.get("customerPhone"):
        story.append(paragraph(f"Phone {invoice['customerPhone']}"))
    status = invoice["paymentStatus"].replace("_", " ").capitalize()
    story.extend([paragraph(f"Payment {invoice['paymentMethod']} · {status}"), Spacer(1, 18)])

    rows = [[paragraph(label, header) for label in ("Medicine / SKU", "Quantity", "Unit price", "Discount", "GST", "Line total")]]
    for line in invoice["lines"]:
        medicine = paragraph(line["medicineName"], small)
        label = [medicine, paragraph(line["sku"], small)] if line.get("sku") else medicine
        rows.append([
            label, paragraph(f"{line['quantity']} {line.get('unitSnapshot') or 'pack'}", small),
            paragraph(currency(line["unitPrice"]), right), paragraph(currency(line["discountAmount"]), right),
            paragraph(f"{line['taxRate']:g}% / {currency(line['taxAmount'])}", right),
            paragraph(currency(line["lineTotal"]), right),
        ])
    table = LongTable(rows, colWidths=[145, 56, 76, 74, 79, 81], repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), INK), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, LINE),
    ]))
    story.extend([table, Spacer(1, 14)])
    totals = Table([[paragraph(label), paragraph(currency(invoice[key]), right)] for label, key in (
        ("Subtotal", "subtotal"), ("Discount", "discountAmount"), ("GST", "taxAmount"),
        ("Total", "totalAmount"), ("Amount paid", "amountPaid"),
    )], colWidths=[120, 105], hAlign="RIGHT")
    totals.setStyle(TableStyle([("LINEABOVE", (0, 3), (-1, 3), 0.75, INK)]))
    story.append(totals)

    def footer(canvas, doc):
        canvas.setStrokeColor(LINE)
        canvas.line(36, 33, A4[0] - 36, 33)
        canvas.setFont(FONT, 8)
        canvas.setFillColor(MUTED)
        canvas.drawString(36, 20, number)
        canvas.drawRightString(A4[0] - 36, 20, f"Page {doc.page}")

    document.build(story, onFirstPage=footer, onLaterPages=footer)
    output.seek(0)
    return output
