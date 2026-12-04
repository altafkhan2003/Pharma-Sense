"""Render a saved invoice and its recorded line items as a PDF."""
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import KeepTogether, LongTable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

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

    mode = invoice.get("documentType")
    gst_invoice = mode == "gst_local"
    seller = invoice.get("seller") or {}
    local_component = seller.get("localTaxLabel") or "SGST"
    heading = {"gst_local": "GST TAX INVOICE", "receipt": "SALES RECEIPT"}.get(mode, "HISTORICAL INVOICE")
    story = [paragraph(heading), paragraph(number, title), Spacer(1, 8)]
    if seller:
        story.append(paragraph(seller["sellerName"]))
        story.append(Paragraph("<br/>".join(escape(part) for part in seller["address"].splitlines()), small))
        facts = [
            f"GSTIN {seller['gstin']}" if seller.get("gstin") else None,
            f"License {seller['licenseNumber']}" if seller.get("licenseNumber") else None,
            f"Phone {seller['phone']}" if seller.get("phone") else None,
        ]
        if any(facts):
            story.append(paragraph("  ·  ".join(value for value in facts if value), small))
        if gst_invoice:
            story.append(paragraph(f"Place of supply {seller['stateName']} ({seller['gstin'][:2]}) · Reverse charge No", small))
        story.append(Spacer(1, 9))
    if mode is None:
        story.append(paragraph("Seller, expiry and tax-component details appear only when recorded at issue.", small))
    method = invoice["paymentMethod"]
    issued_amount = invoice.get("issuedAmountPaid")
    status = ("At issue" if issued_amount is not None else
              invoice["paymentStatus"].replace("_", " ").capitalize())
    story.extend([paragraph(f"Issued {invoice['saleDate']}"),
                  paragraph(f"Customer {invoice['customerName'] or 'Walk-in customer'}")])
    if invoice.get("customerPhone"):
        story.append(paragraph(f"Phone {invoice['customerPhone']}"))
    story.extend([paragraph(f"Payment {method} · {status}"), Spacer(1, 14)])

    rows = [[paragraph(label, header) for label in
             ("Medicine and lot", "Quantity", "Unit price", "Tax", "Line total")]]
    for line in invoice["lines"]:
        lot = [f"Batch {line['batchNumber']}"] if line.get("batchNumber") else []
        if line.get("expirySnapshot"):
            lot.append(f"Expiry {line['expirySnapshot']}")
        identifiers = [line.get("sku")]
        if line.get("hsnSnapshot"):
            identifiers.append(f"HSN {line['hsnSnapshot']}")
        identity = " · ".join(value for value in identifiers if value)
        labels = [paragraph(line["medicineName"], small)]
        labels.extend(paragraph(value, small) for value in (identity, " · ".join(lot)) if value)
        if line.get("quantityMode") == "loose" and line.get("packQuantitySnapshot"):
            labels.append(paragraph(f"{line['packQuantitySnapshot']} {line['baseUnitSnapshot']} per {line['packUnitSnapshot']}", small))
        if gst_invoice:
            rate = Decimal(str(line["taxRate"])) / 2
            taxes = [paragraph(f"CGST {rate:g}% {currency(line['cgstAmount'])}", right),
                     paragraph(f"{local_component} {rate:g}% {currency(line['localTaxAmount'])}", right)]
        else:
            taxes = paragraph(f"{line['taxRate']:g}% / {currency(line['taxAmount'])}", right)
        price_labels = [paragraph(currency(line["unitPrice"]), right)]
        if line["discountAmount"]:
            price_labels.append(paragraph(f"Discount {currency(line['discountAmount'])}", right))
        line_total = [paragraph(currency(line["lineTotal"]), right)]
        if gst_invoice:
            taxable = Decimal(str(line["lineTotal"])) - Decimal(str(line["taxAmount"]))
            line_total.append(paragraph(f"Taxable {currency(taxable)}", right))
        rows.append([labels, paragraph(f"{line['quantity']} {line.get('unitSnapshot') or 'pack'}", small),
                     price_labels, taxes, line_total])
    table = LongTable(rows, colWidths=[147, 58, 72, 115, 118], repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), INK), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, LINE),
    ]))
    story.extend([table, Spacer(1, 14)])
    values = [("Taxable subtotal" if gst_invoice else "Subtotal", invoice["subtotal"])]
    if invoice["discountAmount"]:
        values.append(("Discount", invoice["discountAmount"]))
    if gst_invoice:
        values.extend([
            ("CGST", sum(Decimal(str(line["cgstAmount"])) for line in invoice["lines"])),
            (local_component, sum(Decimal(str(line["localTaxAmount"])) for line in invoice["lines"])),
        ])
    else:
        values.append(("GST", invoice["taxAmount"]))
    total_index = len(values)
    values.extend([("Total", invoice["totalAmount"]),
                   ("Amount paid at issue" if issued_amount is not None else "Amount paid",
                    issued_amount if issued_amount is not None else invoice["amountPaid"])])
    totals = Table([[paragraph(label), paragraph(currency(value), right)] for label, value in values],
                   colWidths=[145, 110], hAlign="RIGHT")
    totals.setStyle(TableStyle([("LINEABOVE", (0, total_index), (-1, total_index), 0.75, INK)]))
    closing = [totals]
    if gst_invoice:
        closing.extend([Spacer(1, 22), paragraph("Authorized signatory ____________________", right)])
    story.append(KeepTogether(closing))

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
