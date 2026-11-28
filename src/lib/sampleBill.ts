/**
 * Renders a crisp synthetic Indian mobile postpaid bill onto a canvas and exports it as PNG base64.
 * Planted errors:
 *  - "Music Pack" ₹49.00 appears twice (duplicate + add-on charge)
 *  - Stated Total ₹900.96 is exactly ₹49.00 higher than the true sum of line items (₹851.96)
 */
export async function generateSampleBillPng(): Promise<{
  base64: string;
  dataUrl: string;
  mimeType: 'image/png';
  fileName: string;
}> {
  const width = 920;
  const height = 1220;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas for sample bill.');
  }

  // Crisp white bill paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer invoice border
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, width - 72, height - 72);

  // Header band
  ctx.fillStyle = '#111111';
  ctx.fillRect(36, 36, width - 72, 132);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('INDITEL MOBILE POSTPAID', 68, 96);

  ctx.font = '18px monospace';
  ctx.fillStyle = '#D4D4D4';
  ctx.fillText('TAX INVOICE  |  MAHARASHTRA TELECOM CIRCLE', 68, 134);

  // Customer & Billing Metadata
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 17px monospace';
  ctx.fillText('ACCOUNT SUMMARY', 68, 214);

  ctx.strokeStyle = '#D4D4D4';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(68, 228);
  ctx.lineTo(width - 68, 228);
  ctx.stroke();

  const metaLeft = [
    ['Subscriber Name:', 'A. Sharma'],
    ['Mobile Number:', '+91 98200 XXXXX'],
    ['Account Number:', 'ITL-MH-40829173'],
    ['Customer State:', 'Maharashtra'],
  ];

  const metaRight = [
    ['Bill Number:', 'INV-2026-10-88412'],
    ['Billing Period:', '01 Oct 2026 to 31 Oct 2026'],
    ['Bill Date:', '02 Nov 2026'],
    ['Payment Due Date:', '18 Nov 2026'],
  ];

  metaLeft.forEach(([label, val], idx) => {
    const y = 264 + idx * 34;
    ctx.font = '17px sans-serif';
    ctx.fillStyle = '#555555';
    ctx.fillText(label, 68, y);
    ctx.font = 'bold 17px sans-serif';
    ctx.fillStyle = '#111111';
    ctx.fillText(val, 226, y);
  });

  metaRight.forEach(([label, val], idx) => {
    const y = 264 + idx * 34;
    ctx.font = '17px sans-serif';
    ctx.fillStyle = '#555555';
    ctx.fillText(label, 488, y);
    ctx.font = 'bold 17px sans-serif';
    ctx.fillStyle = '#111111';
    ctx.fillText(val, 650, y);
  });

  // Table header
  const tableTop = 430;
  ctx.fillStyle = '#F2F2F2';
  ctx.fillRect(68, tableTop, width - 136, 48);
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(68, tableTop, width - 136, 48);

  ctx.fillStyle = '#111111';
  ctx.font = 'bold 18px monospace';
  ctx.fillText('DESCRIPTION OF CHARGES', 88, tableTop + 31);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT (INR)', width - 88, tableTop + 31);
  ctx.textAlign = 'left';

  // Line items (True sum = 499 + 125 + 49 + 49 + 64.98 + 64.98 = 851.96)
  const rows: Array<[string, string, string]> = [
    ['Monthly Postpaid Plan 499 (Unlimited Calls + 75GB)', 'Plan', 'Rs. 499.00'],
    ['Extra Data Usage (2.5 GB)', 'Usage', 'Rs. 125.00'],
    ['Music Pack', 'Add-on / VAS', 'Rs. 49.00'],
    ['Music Pack', 'Add-on / VAS', 'Rs. 49.00'],
    ['CGST (9%)', 'Tax', 'Rs. 64.98'],
    ['SGST (9%)', 'Tax', 'Rs. 64.98'],
  ];

  rows.forEach(([desc, cat, amt], idx) => {
    const rowY = tableTop + 48 + idx * 64;
    ctx.strokeStyle = '#E5E5E5';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(68, rowY + 64);
    ctx.lineTo(width - 68, rowY + 64);
    ctx.stroke();

    ctx.fillStyle = '#111111';
    ctx.font = '600 19px sans-serif';
    ctx.fillText(desc, 88, rowY + 32);

    ctx.fillStyle = '#666666';
    ctx.font = '14px monospace';
    ctx.fillText(cat.toUpperCase(), 88, rowY + 53);

    ctx.fillStyle = '#111111';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(amt, width - 88, rowY + 40);
    ctx.textAlign = 'left';
  });

  // Totals summary box (Planted error: stated total is Rs. 900.96, Rs. 49 higher than Rs. 851.96)
  const summaryTop = tableTop + 48 + rows.length * 64 + 34;

  ctx.fillStyle = '#555555';
  ctx.font = '18px sans-serif';
  ctx.fillText('Charges Subtotal (Before Tax):', 430, summaryTop);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 19px monospace';
  ctx.fillText('Rs. 722.00', width - 88, summaryTop);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#555555';
  ctx.font = '18px sans-serif';
  ctx.fillText('Total GST (18%):', 430, summaryTop + 36);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 19px monospace';
  ctx.fillText('Rs. 129.96', width - 88, summaryTop + 36);
  ctx.textAlign = 'left';

  // Highlighted Total Amount Payable bar
  const totalBoxY = summaryTop + 62;
  ctx.fillStyle = '#111111';
  ctx.fillRect(68, totalBoxY, width - 136, 74);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('TOTAL AMOUNT PAYABLE', 92, totalBoxY + 45);

  ctx.font = 'bold 30px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('Rs. 900.96', width - 92, totalBoxY + 47);
  ctx.textAlign = 'left';

  // Footer note
  ctx.fillStyle = '#666666';
  ctx.font = '15px sans-serif';
  ctx.fillText(
    'Please pay on or before 18 Nov 2026 to avoid late payment charges. Synthetic sample bill for Bilingo.',
    68,
    height - 76,
  );

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.split(',')[1];
  return {
    base64,
    dataUrl,
    mimeType: 'image/png',
    fileName: 'sample-inditel-mobile-bill.png',
  };
}
