import type { BillFlag, CheckSummary, ExtractedBill } from '../types';

const ADDON_PATTERN =
  /\b(pack|vas|subscription|caller\s*tune|ott|premium|value[\s-]*added)\b/i;

const LATE_FEE_PATTERN = /\b(late|penalty|delayed\s*payment)\b/i;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function normalizeDescription(description: string): string {
  return description
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatRupees(amount: number): string {
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(abs) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-₹${formatted}` : `₹${formatted}`;
}

export function checkBill(
  bill: ExtractedBill,
  previousBill?: ExtractedBill | null,
): CheckSummary {
  const flags: BillFlag[] = [];
  const flaggedLineSet = new Set<number>();
  let flagCounter = 1;

  const nextId = () => `FLAG_${String(flagCounter++).padStart(2, '0')}`;

  const items = Array.isArray(bill.line_items) ? bill.line_items : [];
  const computedSum = round2(
    items.reduce((acc, item) => acc + (Number.isFinite(item.amount) ? item.amount : 0), 0),
  );
  const statedTotal = round2(Number.isFinite(bill.stated_total) ? bill.stated_total : 0);

  // 1. TOTAL_MISMATCH: sum(line_items) differs from stated_total by more than ₹1
  const diff = round2(statedTotal - computedSum);
  if (items.length > 0 && Math.abs(diff) > 1) {
    const direction = diff > 0 ? 'higher' : 'lower';
    flags.push({
      id: nextId(),
      type: 'TOTAL_MISMATCH',
      severity: 'high',
      amount: round2(Math.abs(diff)),
      reason_en: `Stated total (${formatRupees(statedTotal)}) is ${formatRupees(
        Math.abs(diff),
      )} ${direction} than the sum of line items (${formatRupees(computedSum)}).`,
      lineItemIndices: [],
    });
  }

  // 2. DUPLICATE_CHARGE: same normalised description + same amount appears twice or more
  const seenGroups = new Map<
    string,
    { indices: number[]; description: string; amount: number }
  >();

  items.forEach((item, index) => {
    const normDesc = normalizeDescription(item.description || '');
    const amt = round2(item.amount);
    if (!normDesc || amt <= 0) return;
    const key = `${normDesc}::${amt.toFixed(2)}`;
    const group = seenGroups.get(key);
    if (group) {
      group.indices.push(index);
    } else {
      seenGroups.set(key, {
        indices: [index],
        description: item.description.trim(),
        amount: amt,
      });
    }
  });

  for (const group of seenGroups.values()) {
    if (group.indices.length >= 2) {
      const extraCount = group.indices.length - 1;
      const duplicateAmount = round2(group.amount * extraCount);
      group.indices.forEach((idx) => flaggedLineSet.add(idx));
      flags.push({
        id: nextId(),
        type: 'DUPLICATE_CHARGE',
        severity: 'high',
        amount: duplicateAmount,
        reason_en: `"${group.description}" (${formatRupees(group.amount)}) appears ${
          group.indices.length
        } times on this bill — potential duplicate charge of ${formatRupees(
          duplicateAmount,
        )}.`,
        lineItemIndices: [...group.indices],
      });
    }
  }

  // 3. ADDON_CHARGE: category "addon" or keyword match
  // Group identical addon entries if already duplicated so we don't spam identical addon cards,
  // while still marking every matching line index.
  const addonHandledKeys = new Set<string>();
  items.forEach((item, index) => {
    const desc = item.description || '';
    const isAddon = item.category === 'addon' || ADDON_PATTERN.test(desc);
    if (!isAddon || item.amount <= 0) return;

    flaggedLineSet.add(index);
    const normKey = `${normalizeDescription(desc)}::${round2(item.amount).toFixed(2)}`;
    if (addonHandledKeys.has(normKey)) {
      const existing = flags.find(
        (f) => f.type === 'ADDON_CHARGE' && f.reason_en.includes(`"${desc.trim()}"`),
      );
      if (existing) {
        existing.lineItemIndices.push(index);
      }
      return;
    }
    addonHandledKeys.add(normKey);

    flags.push({
      id: nextId(),
      type: 'ADDON_CHARGE',
      severity: 'medium',
      amount: round2(item.amount),
      reason_en: `"${desc.trim()}" (${formatRupees(
        item.amount,
      )}) looks like an add-on, pack, or value-added subscription. Confirm that you opted in to this service.`,
      lineItemIndices: [index],
    });
  });

  // 4. LATE_FEE: category "late_fee" or description contains late / penalty / delayed payment
  items.forEach((item, index) => {
    const desc = item.description || '';
    const isLateFee = item.category === 'late_fee' || LATE_FEE_PATTERN.test(desc);
    if (!isLateFee || item.amount <= 0) return;

    flaggedLineSet.add(index);
    flags.push({
      id: nextId(),
      type: 'LATE_FEE',
      severity: 'medium',
      amount: round2(item.amount),
      reason_en: `"${desc.trim()}" (${formatRupees(
        item.amount,
      )}) is a late payment penalty or delayed-payment charge. Check your previous payment receipt if you paid before the due date.`,
      lineItemIndices: [index],
    });
  });

  // 5. SPIKE: previous bill uploaded and stated_total is >30% higher
  if (
    previousBill &&
    Number.isFinite(previousBill.stated_total) &&
    previousBill.stated_total > 0
  ) {
    const prevTotal = round2(previousBill.stated_total);
    const ratio = (statedTotal - prevTotal) / prevTotal;
    if (ratio > 0.3) {
      const pct = Math.round(ratio * 100);
      const increase = round2(statedTotal - prevTotal);
      flags.push({
        id: nextId(),
        type: 'SPIKE',
        severity: 'high',
        amount: increase,
        reason_en: `This bill (${formatRupees(statedTotal)}) is ${pct}% higher (+${formatRupees(
          increase,
        )}) than your previous bill (${formatRupees(prevTotal)}).`,
        lineItemIndices: [],
      });
    }
  }

  return {
    flags,
    computedSum,
    statedTotal,
    flaggedLineIndices: Array.from(flaggedLineSet).sort((a, b) => a - b),
  };
}
