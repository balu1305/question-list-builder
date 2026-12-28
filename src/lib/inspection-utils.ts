import type { CheckpointStatus, InspectionItem } from '@/types/inspection';

export const VIN_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,31}$/;

export function normalizeVin(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidVin(value: string): boolean {
  return VIN_PATTERN.test(normalizeVin(value));
}

/** Splits pasted input into unique uppercase VINs (newline, comma or semicolon separated). */
export function parseVinInput(value: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of value.split(/[\n,;]+/)) {
    const vin = normalizeVin(part);
    if (vin && !seen.has(vin)) {
      seen.add(vin);
      result.push(vin);
    }
  }
  return result;
}

export interface StatusCounts {
  total_checkpoints: number;
  checked_count: number;
  ok_count: number;
  not_ok_count: number;
  minor_issue_count: number;
  na_count: number;
  not_checked_count: number;
}

export function countItemStatuses(items: Array<{ status: CheckpointStatus }>): StatusCounts {
  const counts: StatusCounts = {
    total_checkpoints: items.length,
    checked_count: 0,
    ok_count: 0,
    not_ok_count: 0,
    minor_issue_count: 0,
    na_count: 0,
    not_checked_count: 0,
  };
  for (const item of items) {
    if (item.status === 'ok') counts.ok_count += 1;
    else if (item.status === 'not_ok') counts.not_ok_count += 1;
    else if (item.status === 'minor_issue') counts.minor_issue_count += 1;
    else if (item.status === 'na') counts.na_count += 1;
    else counts.not_checked_count += 1;
    if (item.status !== 'not_checked') counts.checked_count += 1;
  }
  return counts;
}

export function progressPercent(checked: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((checked / total) * 100)));
}

export function isIssueStatus(status: CheckpointStatus): boolean {
  return status === 'not_ok' || status === 'minor_issue';
}

export function requiresRemarks(status: CheckpointStatus): boolean {
  return status === 'not_ok' || status === 'minor_issue';
}

export function validateCheckpointDraft(values: {
  status: CheckpointStatus;
  remarks: string;
  measurement: string;
}): string | null {
  if (values.status === 'not_checked') {
    return 'Select a status to save this checkpoint.';
  }
  if (values.remarks.trim().length > 1000) {
    return 'Remarks must be 1,000 characters or fewer.';
  }
  if (values.measurement.trim().length > 200) {
    return 'Measurement must be 200 characters or fewer.';
  }
  if (requiresRemarks(values.status) && values.remarks.trim().length === 0) {
    return 'Remarks are required when marking a checkpoint Not OK or Minor Issue.';
  }
  return null;
}

export function getItemIssues(items: InspectionItem[]): InspectionItem[] {
  return items.filter((item) => isIssueStatus(item.status));
}
