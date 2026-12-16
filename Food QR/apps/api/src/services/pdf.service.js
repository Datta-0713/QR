import PDFDocument from 'pdfkit';
import { formatPaise } from '../utils/money.js';
import { formatInTimeZone } from '../utils/time.js';
import { receiptDocumentTitle, splitTaxForDisplay } from './billing.service.js';

const COLORS = {
  green: '#246B4D',
  greenSoft: '#E7F2EB',
  text: '#202623',
  muted: '#6D756F',
  border: '#DDE1DC',
  amber: '#B7791F',
  amberSoft: '#FFF2DA',
  danger: '#B9433B',
  white: '#FFFFFF',
  surface: '#F7F6F2',
};

/** Built-in PDF fonts are WinAnsi; strip unsupported glyphs rather than render garbage. */
function pdfSafe(value) {
  return String(value ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function money(paise) {
  return `Rs. ${formatPaise(paise, { withSymbol: false })}`;
}

function bufferFromPdf(build) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 46, bottom: 54, left: 46, right: 46 },
      bufferPages: true,
      info: { Producer: 'Food QR' },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      build(doc);
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

function contentWidth(doc) {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

function bottomLimit(doc) {
  return doc.page.height - doc.page.margins.bottom - 8;
}

function ensureSpace(doc, needed) {
  if (doc.y + needed > bottomLimit(doc)) {
    doc.addPage();
    return true;
  }
  return false;
}

function sectionTitle(doc, title, subtitle) {
  ensureSpace(doc, subtitle ? 40 : 28);
  doc.moveDown(0.6);
  doc.font('Helvetica-Bold').fontSize(11.5).fillColor(COLORS.text).text(pdfSafe(title), { width: contentWidth(doc) });
  if (subtitle) {
    doc.font('Helvetica').fontSize(8).fillColor(COLORS.muted).text(pdfSafe(subtitle), { width: contentWidth(doc) });
  }
  doc.moveDown(0.35);
}

function drawTableHeader(doc, columns) {
  ensureSpace(doc, 24);
  const y = doc.y;
  doc.rect(doc.page.margins.left, y, contentWidth(doc), 20).fill(COLORS.surface);
  let x = doc.page.margins.left + 6;
  for (const column of columns) {
    doc
      .font('Helvetica-Bold')
      .fontSize(7.6)
      .fillColor(COLORS.muted)
      .text(pdfSafe(column.label), x, y + 6, { width: column.width, align: column.align || 'left', lineBreak: false });
    x += column.width;
  }
  doc.y = y + 24;
}

function drawTableRow(doc, columns, cells, options = {}) {
  const rowHeight = options.rowHeight || 22;
  if (ensureSpace(doc, rowHeight + 4)) {
    drawTableHeader(doc, columns);
  }
  const y = doc.y - 4;
  if (options.fill) doc.rect(doc.page.margins.left, y, contentWidth(doc), rowHeight).fill(options.fill);
  let x = doc.page.margins.left + 6;
  columns.forEach((column, index) => {
    doc
      .font(options.boldFirst && index === 0 ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(8.4)
      .fillColor(options.color || COLORS.text)
      .text(pdfSafe(cells[index] ?? ''), x, y + 6, { width: column.width, align: column.align || 'left', ellipsis: true, lineBreak: false });
    x += column.width;
  });
  doc.y = y + rowHeight;
  doc.x = doc.page.margins.left;
}

function addFooters(doc, leftText) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const page = doc.page;
    const y = page.height - 34;
    doc
      .font('Helvetica')
      .fontSize(7.4)
      .fillColor(COLORS.muted)
      .text(pdfSafe(leftText), page.margins.left, y, { width: page.width * 0.68, lineBreak: false, ellipsis: true });
    doc
      .font('Helvetica')
      .fontSize(7.4)
      .fillColor(COLORS.muted)
      .text(`Page ${i - range.start + 1} of ${range.count}`, page.width - page.margins.right - 100, y, { width: 100, align: 'right', lineBreak: false });
  }
}

function formattedDateTime(date, settings) {
  return formatInTimeZone(date || new Date(), settings.timezone || 'Asia/Kolkata', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Sales PDF built from the exact same report object returned by the Sales page API,
 * so totals, range, rankings and the item breakdown always agree.
 */
export async function generateSalesReportPdf(report, settings) {
  return bufferFromPdf((doc) => {
    const left = doc.page.margins.left;
    const width = contentWidth(doc);
    const generatedAt = new Date();

    // Header band
    doc.rect(0, 0, doc.page.width, 96).fill(COLORS.green);
    doc.font('Helvetica-Bold').fontSize(19).fillColor(COLORS.white).text(pdfSafe(settings.name), left, 28, { width: width * 0.62, ellipsis: true, lineBreak: false });
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#E7F2EB')
      .text(pdfSafe([settings.address, settings.phone].filter(Boolean).join('  |  ') || 'Food QR restaurant'), left, 56, { width: width * 0.62, ellipsis: true, lineBreak: false });
    const showGstin = settings.tax?.enabled && settings.tax?.gstRegistered && settings.tax?.gstin;
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#E7F2EB')
      .text(pdfSafe(showGstin ? `GSTIN: ${settings.tax.gstin}` : 'GST not applicable'), left, 70, { width: width * 0.62, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(14).fillColor(COLORS.white).text('SALES REPORT', left + width * 0.62, 32, { width: width * 0.38, align: 'right', lineBreak: false });
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#E7F2EB')
      .text(`Generated: ${pdfSafe(formattedDateTime(generatedAt, settings))}`, left + width * 0.62, 55, { width: width * 0.38, align: 'right', lineBreak: false });

    doc.y = 112;
    // Range card
    doc.roundedRect(left, doc.y, width, 42, 6).fill(COLORS.greenSoft);
    doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.green).text('REPORTING PERIOD', left + 12, doc.y + 9, { lineBreak: false });
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor(COLORS.text)
      .text(`${report.from}  to  ${report.to}  (${pdfSafe(report.period.replaceAll('_', '-'))})`, left + 12, doc.y + 22, { lineBreak: false });
    doc.y += 56;

    // Summary cards
    const cards = [
      { label: 'Collected sales (paid only)', value: money(report.totals.collectedTotalPaise), accent: COLORS.green },
      { label: 'Paid tickets', value: String(report.totals.paidOrderCount), accent: COLORS.text },
      { label: 'Units / portions sold', value: String(report.totals.totalUnits), accent: COLORS.text },
      { label: 'Tax collected', value: report.totals.taxCollectedPaise ? money(report.totals.taxCollectedPaise) : 'Not applicable', accent: report.totals.taxCollectedPaise ? COLORS.text : COLORS.muted },
    ];
    const gap = 10;
    const cardWidth = (width - gap * 3) / 4;
    const cardY = doc.y;
    cards.forEach((card, index) => {
      const x = left + index * (cardWidth + gap);
      doc.roundedRect(x, cardY, cardWidth, 56, 6).fill(COLORS.surface).strokeColor(COLORS.border).lineWidth(0.7).roundedRect(x, cardY, cardWidth, 56, 6).stroke();
      doc.font('Helvetica').fontSize(7.2).fillColor(COLORS.muted).text(pdfSafe(card.label), x + 9, cardY + 9, { width: cardWidth - 18, lineBreak: false, ellipsis: true });
      doc.font('Helvetica-Bold').fontSize(13).fillColor(card.accent).text(pdfSafe(card.value), x + 9, cardY + 26, { width: cardWidth - 18, lineBreak: false, ellipsis: true });
    });
    doc.y = cardY + 70;

    // Payment breakdown
    sectionTitle(doc, 'Payment mode breakdown');
    const paymentColumns = [
      { label: 'Mode', width: width * 0.34 },
      { label: 'Collected', width: width * 0.33, align: 'right' },
      { label: 'Share of collected sales', width: width * 0.33, align: 'right' },
    ];
    drawTableHeader(doc, paymentColumns);
    for (const [mode, paise] of Object.entries(report.paymentBreakdown)) {
      const share = report.totals.collectedTotalPaise > 0 ? ((paise / report.totals.collectedTotalPaise) * 100).toFixed(1) : '0.0';
      drawTableRow(doc, paymentColumns, [mode, money(paise), `${share}%`]);
    }

    // Best and lowest sellers
    const rankingColumns = [
      { label: 'Dish', width: width * 0.58 },
      { label: 'Qty sold', width: width * 0.18, align: 'right' },
      { label: 'Share of units', width: width * 0.24, align: 'right' },
    ];
    sectionTitle(doc, 'Top 3 best sellers', 'Ranked by net quantity of portions sold in the selected period.');
    if (report.topSellers.length) {
      drawTableHeader(doc, rankingColumns);
      report.topSellers.forEach((item, index) => {
        drawTableRow(doc, rankingColumns, [`${index + 1}. ${item.name}`, String(item.quantitySold), `${item.sharePercent.toFixed(2)}%`], { boldFirst: true });
      });
    } else {
      doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted).text('No dishes were sold in this period.');
      doc.moveDown(0.6);
    }

    sectionTitle(doc, 'Lowest 3 sellers', 'Includes active dishes with zero sales in this period; not a profit or quality ranking.');
    if (report.lowestSellers.length) {
      drawTableHeader(doc, rankingColumns);
      report.lowestSellers.forEach((item, index) => {
        drawTableRow(
          doc,
          rankingColumns,
          [`${index + 1}. ${item.name}${item.quantitySold === 0 ? ' (0 sold)' : ''}`, String(item.quantitySold), `${item.sharePercent.toFixed(2)}%`],
          { boldFirst: true },
        );
      });
    } else {
      doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted).text('No dish sales to compare in this period.');
      doc.moveDown(0.6);
    }

    // Daily totals
    sectionTitle(doc, 'Daily totals', 'Business dates follow the restaurant timezone and business-day cutover.');
    const dailyColumns = [
      { label: 'Business date', width: width * 0.3 },
      { label: 'Paid tickets', width: width * 0.17, align: 'right' },
      { label: 'Tax', width: width * 0.24, align: 'right' },
      { label: 'Collected', width: width * 0.29, align: 'right' },
    ];
    if (report.daily.length) {
      drawTableHeader(doc, dailyColumns);
      for (const day of report.daily) {
        drawTableRow(doc, dailyColumns, [day.businessDate, String(day.paidOrderCount), money(day.taxCollectedPaise), money(day.collectedTotalPaise)]);
      }
    } else {
      doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted).text('No paid tickets in this period.');
      doc.moveDown(0.6);
    }

    // Dish breakdown (sold items only)
    const dishRows = report.items.filter((item) => item.quantitySold > 0);
    sectionTitle(doc, 'Dish sales by quantity', 'Share = dish units sold / total units sold in this period x 100. Not profit or margin.');
    const dishColumns = [
      { label: 'Dish', width: width * 0.5 },
      { label: 'Qty sold', width: width * 0.14, align: 'right' },
      { label: 'Sales (incl. tax)', width: width * 0.2, align: 'right' },
      { label: 'Share of units', width: width * 0.16, align: 'right' },
    ];
    if (dishRows.length) {
      drawTableHeader(doc, dishColumns);
      for (const item of dishRows) {
        drawTableRow(doc, dishColumns, [item.name, String(item.quantitySold), money(item.salesPaise), `${item.sharePercent.toFixed(2)}%`]);
      }
    } else {
      doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted).text('No dishes were sold in the selected period.');
      doc.moveDown(0.6);
    }

    addFooters(doc, `${pdfSafe(settings.name)} | Sales report ${report.from} to ${report.to} | Collected sales only`);
  });
}

/** Optional customer receipt PDF. Never labels an unregistered receipt as a GST tax invoice. */
export async function generateReceiptPdf(order, settings) {
  const doc = order.toObject ? order.toObject() : order;
  const width = 227;
  const title = receiptDocumentTitle(doc.taxSnapshot);
  const taxEnabled = Boolean(doc.taxSnapshot?.enabled);
  const lineItems = (doc.lines || []).filter((line) => line.state !== 'CANCELLED' && line.quantity > 0);
  const paidDate = doc.paidAt || doc.createdAt || new Date();

  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: [width, 740],
      margins: { top: 16, bottom: 18, left: 14, right: 14 },
      bufferPages: true,
      info: { Producer: 'Food QR' },
    });
    const chunks = [];
    pdf.on('data', (chunk) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    const innerWidth = width - 28;
    const left = 14;
    const line = () => {
      pdf.moveDown(0.35);
      pdf.save().strokeColor(COLORS.border).lineWidth(0.6).dash(1.5, { space: 2 });
      pdf.moveTo(left, pdf.y).lineTo(width - 14, pdf.y).stroke().restore();
      pdf.moveDown(0.45);
    };
    const row = (label, value, options = {}) => {
      pdf.font(options.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(options.size || 8.4).fillColor(options.color || COLORS.text);
      const y = pdf.y;
      pdf.text(pdfSafe(label), left, y, { width: innerWidth * 0.62, lineBreak: false, ellipsis: true });
      pdf.text(pdfSafe(value), left + innerWidth * 0.55, y, { width: innerWidth * 0.45, align: 'right', lineBreak: false });
      pdf.y = y + (options.spacing || 12);
    };

    try {
      pdf.font('Helvetica-Bold').fontSize(13).fillColor(COLORS.text).text(pdfSafe(settings.name), left, pdf.y, { width: innerWidth, align: 'center' });
      pdf.font('Helvetica').fontSize(7.4).fillColor(COLORS.muted);
      if (settings.address) pdf.text(pdfSafe(settings.address), { width: innerWidth, align: 'center' });
      if (settings.phone) pdf.text(pdfSafe(`Phone: ${settings.phone}`), { width: innerWidth, align: 'center' });
      if (taxEnabled && doc.taxSnapshot?.gstin) pdf.text(pdfSafe(`GSTIN: ${doc.taxSnapshot.gstin}`), { width: innerWidth, align: 'center' });
      pdf.moveDown(0.5);
      pdf.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.green).text(title, { width: innerWidth, align: 'center' });
      pdf.moveDown(0.45);
      line();

      row('Receipt No', `R-${doc.orderNumber}`);
      row('Order No', doc.orderNumber);
      row('Table', doc.tableLabelSnapshot);
      row('Date', formattedDateTime(paidDate, settings));
      row('Payment', doc.paymentMethod || '-');
      line();

      for (const item of lineItems) {
        const itemTitle = `${item.menuItemNameSnapshot}${item.variantNameSnapshot ? ` (${item.variantNameSnapshot})` : ''}`;
        pdf.font('Helvetica-Bold').fontSize(8.4).fillColor(COLORS.text).text(pdfSafe(itemTitle), left, pdf.y, { width: innerWidth * 0.64 });
        pdf.font('Helvetica').fontSize(8.4).fillColor(COLORS.text).text(money(item.totalPaise), left + innerWidth * 0.6, pdf.y, { width: innerWidth * 0.4, align: 'right' });
        pdf.font('Helvetica').fontSize(7.4).fillColor(COLORS.muted).text(`${item.quantity} x ${money(item.unitPricePaise)}`, left, pdf.y, { width: innerWidth * 0.7 });
        if (item.note) pdf.font('Helvetica-Oblique').fontSize(7).fillColor(COLORS.muted).text(pdfSafe(`Note: ${item.note}`), left, pdf.y, { width: innerWidth });
        pdf.moveDown(0.32);
      }
      line();

      if (taxEnabled) {
        row('Subtotal (excl. tax)', money(doc.totals.subtotalPaise));
        for (const part of splitTaxForDisplay(doc.totals.taxPaise, doc.taxSnapshot.taxType)) {
          row(part.label, money(part.paise));
        }
      } else {
        row('Subtotal', money(doc.totals.totalPaise));
      }
      if ((doc.totals.discountPaise || 0) > 0) row('Discount', `- ${money(doc.totals.discountPaise)}`);
      pdf.moveDown(0.25);
      row('TOTAL PAID', money(doc.totals.totalPaise), { bold: true, size: 10.5, color: COLORS.green, spacing: 15 });
      if (taxEnabled) {
        pdf.font('Helvetica').fontSize(6.8).fillColor(COLORS.muted).text(
          doc.taxSnapshot.pricesIncludeTax ? 'Menu prices include applicable GST.' : 'GST is charged in addition to menu prices.',
          { width: innerWidth, align: 'center' },
        );
        pdf.moveDown(0.4);
      }
      line();
      pdf.font('Helvetica').fontSize(7.6).fillColor(COLORS.muted).text('Thank you for dining with us!', { width: innerWidth, align: 'center' });
      if (title !== 'TAX INVOICE') {
        pdf.moveDown(0.25);
        pdf.font('Helvetica').fontSize(6.6).fillColor(COLORS.muted).text('This is a payment receipt. GST is not applicable on this bill.', { width: innerWidth, align: 'center' });
      }

      // Thermal-style PDF: repeat a small page marker if content spilled to a second page.
      const range = pdf.bufferedPageRange();
      if (range.count > 1) {
        for (let i = range.start; i < range.start + range.count; i += 1) {
          pdf.switchToPage(i);
          pdf.font('Helvetica').fontSize(6.5).fillColor(COLORS.muted).text(`Page ${i - range.start + 1} of ${range.count}`, left, pdf.page.height - 12, { width: innerWidth, align: 'center', lineBreak: false });
        }
      }
      pdf.end();
    } catch (error) {
      reject(error);
    }
  });
}
