import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countItemStatuses,
  isValidVin,
  normalizeVin,
  parseVinInput,
  progressPercent,
  requiresRemarks,
  validateCheckpointDraft,
} from '@/lib/inspection-utils';
import {
  consolidatedFilename,
  exportConsolidatedExcel,
  exportConsolidatedPdf,
  exportIndividualExcel,
  exportIndividualPdf,
  inspectionExcelFilename,
  inspectionPdfFilename,
  sanitizeFilenamePart,
} from '@/services/inspection-export.service';
import type {
  InspectionActivity,
  InspectionInfo,
  InspectionItem,
  InspectionState,
  ReportInspection,
} from '@/types/inspection';

function makeItem(overrides: Partial<InspectionItem> = {}): InspectionItem {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    inspection_id: '99999999-9999-4999-8999-999999999999',
    checkpoint_id: '22222222-2222-4222-8222-222222222222',
    checkpoint_code: 'VIN_VERIFICATION',
    checkpoint_title: 'VIN verification',
    checkpoint_description: 'VIN plate matches the work order.',
    display_order: 1,
    is_checkpoint_active: true,
    status: 'ok',
    remarks: null,
    measurement: '12.5 mm',
    version: 2,
    updated_by: '33333333-3333-4333-8333-333333333333',
    updated_by_name: 'Ivan Inspector',
    updated_at: '2026-12-28T10:05:00.000Z',
    created_at: '2026-12-28T10:00:00.000Z',
    ...overrides,
  };
}

function makeInfo(overrides: Partial<InspectionInfo> = {}): InspectionInfo {
  return {
    id: '99999999-9999-4999-8999-999999999999',
    vin: 'VIN-REPORT-1',
    model: 'Sedan X',
    production_line: 'Line A',
    notes: 'Report test vehicle',
    is_archived: false,
    created_by: '44444444-4444-4444-8444-444444444444',
    created_by_name: 'Ada Admin',
    state_version: 3,
    created_at: '2026-12-28T09:00:00.000Z',
    updated_at: '2026-12-28T10:05:00.000Z',
    total_checkpoints: 2,
    checked_count: 2,
    ok_count: 1,
    not_ok_count: 1,
    minor_issue_count: 0,
    na_count: 0,
    not_checked_count: 0,
    ...overrides,
  };
}

function makeActivity(overrides: Partial<InspectionActivity> = {}): InspectionActivity {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    inspection_id: makeInfo().id,
    item_id: makeItem().id,
    checkpoint_id: makeItem().checkpoint_id,
    checkpoint_code: 'VIN_VERIFICATION',
    checkpoint_title: 'VIN verification',
    action: 'checkpoint_updated',
    actor_id: '33333333-3333-4333-8333-333333333333',
    actor_name: 'Ivan Inspector',
    old_value: {
      status: 'not_checked',
      remarks: null,
      measurement: null,
    },
    new_value: {
      status: 'ok',
      remarks: 'Looks good',
      measurement: '12.5 mm',
    },
    created_at: '2026-12-28T10:05:00.000Z',
    ...overrides,
  };
}

function makeState(): InspectionState {
  return {
    ok: true,
    inspection: makeInfo(),
    items: [
      makeItem(),
      makeItem({
        id: '66666666-6666-4666-8666-666666666666',
        checkpoint_id: '77777777-7777-4777-8777-777777777777',
        checkpoint_code: 'BRAKE_PEDAL',
        checkpoint_title: 'Brake pedal',
        display_order: 2,
        status: 'not_ok',
        remarks: 'Pedal travel exceeds spec',
        measurement: '80 mm',
        version: 2,
        updated_at: '2026-12-28T10:06:00.000Z',
      }),
    ],
    activity: [makeActivity()],
    server_time: '2026-12-28T10:07:00.000Z',
  };
}

function makeReportInspection(overrides: Partial<ReportInspection> = {}): ReportInspection {
  const info = makeInfo();
  const state = makeState();
  return {
    ...info,
    items: state.items.map((item) => ({
      id: item.id,
      checkpoint_id: item.checkpoint_id,
      checkpoint_code: item.checkpoint_code,
      checkpoint_title: item.checkpoint_title,
      checkpoint_description: item.checkpoint_description,
      display_order: item.display_order,
      status: item.status,
      remarks: item.remarks,
      measurement: item.measurement,
      version: item.version,
      updated_by_name: item.updated_by_name,
      updated_at: item.updated_at,
      created_at: item.created_at,
    })),
    ...overrides,
  };
}

describe('inspection utilities', () => {
  it('normalizes and validates VIN input and splits pasted lists', () => {
    expect(normalizeVin('  vin-test-001 ')).toBe('VIN-TEST-001');
    expect(isValidVin('vin-test-001')).toBe(true);
    expect(isValidVin('MH12AB1234')).toBe(true);
    expect(isValidVin('ab')).toBe(false);
    expect(isValidVin('bad vin!')).toBe(false);
    expect(parseVinInput('vin-a-1, VIN-A-1\nvin-b-2;vin-c-3')).toEqual([
      'VIN-A-1',
      'VIN-B-2',
      'VIN-C-3',
    ]);
  });

  it('requires remarks only for Not OK and Minor Issue', () => {
    expect(requiresRemarks('ok')).toBe(false);
    expect(requiresRemarks('na')).toBe(false);
    expect(requiresRemarks('not_ok')).toBe(true);
    expect(requiresRemarks('minor_issue')).toBe(true);

    expect(
      validateCheckpointDraft({ status: 'not_ok', remarks: '   ', measurement: '' }),
    ).toMatch(/remarks are required/i);
    expect(
      validateCheckpointDraft({ status: 'minor_issue', remarks: '', measurement: '' }),
    ).toMatch(/remarks are required/i);
    expect(
      validateCheckpointDraft({ status: 'ok', remarks: '', measurement: '12.5 mm' }),
    ).toBeNull();
    expect(
      validateCheckpointDraft({ status: 'na', remarks: '', measurement: '' }),
    ).toBeNull();
    expect(
      validateCheckpointDraft({ status: 'not_ok', remarks: 'Brake issue', measurement: '' }),
    ).toBeNull();
    expect(
      validateCheckpointDraft({ status: 'not_checked', remarks: '', measurement: '' }),
    ).toMatch(/select a status/i);
  });

  it('counts checkpoint statuses and computes progress', () => {
    const counts = countItemStatuses([
      { status: 'ok' },
      { status: 'ok' },
      { status: 'not_ok' },
      { status: 'minor_issue' },
      { status: 'na' },
      { status: 'not_checked' },
    ]);
    expect(counts).toEqual({
      total_checkpoints: 6,
      checked_count: 5,
      ok_count: 2,
      not_ok_count: 1,
      minor_issue_count: 1,
      na_count: 1,
      not_checked_count: 1,
    });
    expect(progressPercent(38, 54)).toBe(70);
    expect(progressPercent(0, 0)).toBe(0);
    expect(progressPercent(60, 54)).toBe(100);
  });
});

describe('inspection export filenames', () => {
  it('sanitizes VINs and dates filenames', () => {
    expect(sanitizeFilenamePart('VIN/ A B')).toBe('VIN-A-B');
    expect(inspectionExcelFilename('VIN-TEST-1')).toMatch(
      /^inspection-VIN-TEST-1-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );
    expect(inspectionPdfFilename('VIN-TEST-1')).toMatch(
      /^inspection-VIN-TEST-1-\d{4}-\d{2}-\d{2}\.pdf$/,
    );
    expect(consolidatedFilename('xlsx')).toMatch(
      /^consolidated-inspections-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );
  });
});

describe('inspection report exports', () => {
  let clickSpy: ReturnType<typeof vi.spyOn>;
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let downloads: string[];

  beforeEach(() => {
    downloads = [];
    createObjectURL = vi.fn(() => 'blob:mock-download');
    revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });
    clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function mockClick(this: HTMLAnchorElement) {
        downloads.push(this.download);
      });
  });

  afterEach(() => {
    clickSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('produces individual Excel, PDF and consolidated Excel/PDF files', () => {
    const state = makeState();
    exportIndividualExcel(state);
    exportIndividualPdf(state);
    expect(downloads[0]).toMatch(/^inspection-VIN-REPORT-1-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(downloads[1]).toMatch(/^inspection-VIN-REPORT-1-\d{4}-\d{2}-\d{2}\.pdf$/);

    const report = [makeReportInspection()];
    exportConsolidatedExcel(report);
    exportConsolidatedPdf(report);
    expect(downloads[2]).toMatch(/^consolidated-inspections-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(downloads[3]).toMatch(/^consolidated-inspections-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(createObjectURL).toHaveBeenCalled();
  });

  it('includes a detailed question/checkpoint sheet for every VIN in consolidated Excel', async () => {
    const report: ReportInspection[] = [
      makeReportInspection(),
      makeReportInspection({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        vin: 'VIN-REPORT-2',
        items: [
          makeItem({
            id: '66666666-6666-4666-8666-666666666666',
            checkpoint_code: 'BRAKE_CHECK',
            checkpoint_title: 'Brake check',
            display_order: 2,
          }),
        ],
      }),
    ];

    exportConsolidatedExcel(report);

    const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const workbook = XLSX.read(buffer, { type: 'array' });
    expect(workbook.SheetNames).toEqual(
      expect.arrayContaining(['Summary', 'VIN-REPORT-1', 'VIN-REPORT-2', 'Checkpoints', 'Issues']),
    );

    const firstRows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets['VIN-REPORT-1']!, {
      header: 1,
    });
    expect(firstRows.flat()).toEqual(
      expect.arrayContaining(['VIN', 'VIN-REPORT-1', 'VIN verification', 'Checkpoint']),
    );

    const secondRows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets['VIN-REPORT-2']!, {
      header: 1,
    });
    expect(secondRows.flat()).toEqual(
      expect.arrayContaining(['VIN-REPORT-2', 'Brake check']),
    );
  });
});
