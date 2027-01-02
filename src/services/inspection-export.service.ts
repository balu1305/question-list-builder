import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateTime, toIsoString } from '@/lib/utils';
import {
  CHECKPOINT_STATUS_META,
  type CheckpointStatus,
  type InspectionActivity,
  type InspectionState,
  type ReportInspection,
} from '@/types/inspection';

const STATUS_FILL: Record<CheckpointStatus, [number, number, number]> = {
  not_checked: [248, 250, 252],
  ok: [209, 250, 229],
  not_ok: [254, 226, 226],
  minor_issue: [254, 243, 199],
  na: [241, 245, 249],
};

const STATUS_TEXT: Record<CheckpointStatus, [number, number, number]> = {
  not_checked: [100, 116, 139],
  ok: [6, 95, 70],
  not_ok: [185, 28, 28],
  minor_issue: [146, 64, 14],
  na: [71, 85, 105],
};

const ACTION_LABELS: Record<string, string> = {
  vehicle_created: 'Vehicle created',
  vehicle_metadata_updated: 'Vehicle details updated',
  vehicle_archived: 'Vehicle archived',
  vehicle_restored: 'Vehicle restored',
  checkpoint_updated: 'Checkpoint updated',
  checkpoint_added: 'Checkpoint added',
  checkpoint_admin_updated: 'Checkpoint definition updated',
};

export function sanitizeFilenamePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'inspection';
}

export function inspectionExcelFilename(vin: string): string {
  return `inspection-${sanitizeFilenamePart(vin)}-${new Date().toISOString().slice(0, 10)}.xlsx`;
}

export function inspectionPdfFilename(vin: string): string {
  return `inspection-${sanitizeFilenamePart(vin)}-${new Date().toISOString().slice(0, 10)}.pdf`;
}

export function consolidatedFilename(extension: 'xlsx' | 'pdf'): string {
  return `consolidated-inspections-${new Date().toISOString().slice(0, 10)}.${extension}`;
}

function statusLabel(status: CheckpointStatus): string {
  return CHECKPOINT_STATUS_META[status].label;
}

function describeValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function writeWorkbook(workbook: XLSX.WorkBook, filename: string): void {
  const array = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  downloadBlob(
    new Blob([array], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename,
  );
}

function autoWidths(rows: unknown[][], maxWidth = 48): Array<{ wch: number }> {
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, index) => {
      const text = cell === null || cell === undefined ? '' : String(cell);
      const longestLine = text
        .split(/\r?\n/)
        .reduce((max, line) => Math.max(max, line.length), 0);
      widths[index] = Math.min(maxWidth, Math.max(widths[index] ?? 8, longestLine + 2));
    });
  }
  return widths.map((wch) => ({ wch }));
}

function activityRows(activity: InspectionActivity[]): unknown[][] {
  return activity.map((entry) => {
    const oldValue = entry.old_value ?? {};
    const newValue = entry.new_value ?? {};
    const oldStatus =
      typeof oldValue.status === 'string'
        ? statusLabel(oldValue.status as CheckpointStatus)
        : '';
    const newStatus =
      typeof newValue.status === 'string'
        ? statusLabel(newValue.status as CheckpointStatus)
        : '';
    const checkpoint = entry.checkpoint_title
      ? `${entry.checkpoint_code ? `${entry.checkpoint_code} · ` : ''}${entry.checkpoint_title}`
      : typeof newValue.vin === 'string'
        ? `VIN ${newValue.vin}`
        : '—';
    return [
      formatDateTime(entry.created_at),
      toIsoString(entry.created_at),
      entry.actor_name,
      ACTION_LABELS[entry.action] ?? entry.action,
      checkpoint,
      oldStatus || describeValue(oldValue.status),
      newStatus || describeValue(newValue.status),
      describeValue(oldValue.remarks),
      describeValue(newValue.remarks),
      describeValue(oldValue.measurement),
      describeValue(newValue.measurement),
    ];
  });
}

export function exportIndividualExcel(state: InspectionState): void {
  const { inspection, items, activity } = state;
  const progress =
    inspection.total_checkpoints > 0
      ? Math.round((inspection.checked_count / inspection.total_checkpoints) * 100)
      : 0;

  const inspectionRows: unknown[][] = [
    ['Assembly Line Checkpoint Inspection Report'],
    [],
    ['VIN / Vehicle Number', inspection.vin],
    ['Model', inspection.model ?? '—'],
    ['Production Line', inspection.production_line ?? '—'],
    ['Notes', inspection.notes ?? '—'],
    ['Created By', inspection.created_by_name],
    ['Created At', formatDateTime(inspection.created_at)],
    ['Progress', `${inspection.checked_count} / ${inspection.total_checkpoints} (${progress}%)`],
    [
      'Summary',
      `OK: ${inspection.ok_count} · Not OK: ${inspection.not_ok_count} · Minor: ${inspection.minor_issue_count} · NA: ${inspection.na_count} · Not Checked: ${inspection.not_checked_count}`,
    ],
    ['Report Generated', formatDateTime(new Date())],
    [],
    [
      '#',
      'Checkpoint Code',
      'Checkpoint',
      'Description',
      'Status',
      'Remarks',
      'Measurement',
      'Updated By',
      'Version',
    ],
  ];

  for (const item of items) {
    inspectionRows.push([
      item.display_order,
      item.checkpoint_code,
      item.checkpoint_title,
      item.checkpoint_description ?? '',
      statusLabel(item.status),
      item.remarks ?? '',
      item.measurement ?? '',
      item.updated_by_name ?? '',
      item.version,
    ]);
  }

  const historyRows: unknown[][] = [
    ['Date / Time', 'Timestamp (ISO 8601)', 'User', 'Action', 'Checkpoint', 'Previous Status', 'New Status', 'Previous Remarks', 'New Remarks', 'Previous Measurement', 'New Measurement'],
    ...activityRows(activity),
  ];

  const workbook = XLSX.utils.book_new();
  const inspectionSheet = XLSX.utils.aoa_to_sheet(inspectionRows);
  inspectionSheet['!cols'] = autoWidths(inspectionRows);
  XLSX.utils.book_append_sheet(workbook, inspectionSheet, 'Inspection');

  const historySheet = XLSX.utils.aoa_to_sheet(historyRows);
  historySheet['!cols'] = autoWidths(historyRows);
  XLSX.utils.book_append_sheet(workbook, historySheet, 'History');

  writeWorkbook(workbook, inspectionExcelFilename(inspection.vin));
}

function addPdfFooter(doc: jsPDF): void {
  const total = doc.getNumberOfPages();
  for (let page = 1; page <= total; page += 1) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${page} of ${total}`, doc.internal.pageSize.getWidth() - 14, doc.internal.pageSize.getHeight() - 7, {
      align: 'right',
    });
  }
}

export function exportIndividualPdf(state: InspectionState): void {
  const { inspection, items, activity } = state;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('Assembly Line Checkpoint Inspection Report', 14, 14);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `VIN: ${inspection.vin}   |   Model: ${inspection.model ?? '—'}   |   Line: ${inspection.production_line ?? '—'}`,
    14,
    21,
  );
  doc.text(
    `Created by ${inspection.created_by_name} on ${formatDateTime(inspection.created_at)}   |   Last updated ${formatDateTime(inspection.updated_at)}`,
    14,
    26,
  );
  const progress =
    inspection.total_checkpoints > 0
      ? Math.round((inspection.checked_count / inspection.total_checkpoints) * 100)
      : 0;
  doc.text(
    `Progress: ${inspection.checked_count}/${inspection.total_checkpoints} (${progress}%)   |   OK ${inspection.ok_count} · Not OK ${inspection.not_ok_count} · Minor ${inspection.minor_issue_count} · NA ${inspection.na_count} · Not Checked ${inspection.not_checked_count}`,
    14,
    31,
  );

  autoTable(doc, {
    startY: 36,
    head: [['#', 'Checkpoint', 'Status', 'Remarks', 'Measurement', 'Last Updated By', 'Last Updated']],
    body: items.map((item) => [
      String(item.display_order),
      `${item.checkpoint_title}${item.checkpoint_description ? `\n${item.checkpoint_description}` : ''}`,
      statusLabel(item.status),
      item.remarks ?? '',
      item.measurement ?? '',
      item.updated_by_name ?? '',
      item.status === 'not_checked' ? '' : formatDateTime(item.updated_at),
    ]),
    styles: { fontSize: 7, cellPadding: 1.4, overflow: 'linebreak', valign: 'top' },
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 7.5 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 74 },
      2: { cellWidth: 22 },
      3: { cellWidth: 68 },
      4: { cellWidth: 26 },
      5: { cellWidth: 32 },
      6: { cellWidth: 30 },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const item = items[data.row.index];
        if (item) {
          data.cell.styles.fillColor = STATUS_FILL[item.status];
          data.cell.styles.textColor = STATUS_TEXT[item.status];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
  });

  if (activity.length > 0) {
    doc.addPage();
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(`Update History — ${inspection.vin}`, 14, 14);
    autoTable(doc, {
      startY: 20,
      head: [['Date / Time', 'User', 'Action', 'Checkpoint', 'Previous Status', 'New Status', 'Remarks / Measurement Changes']],
      body: activity.map((entry) => {
        const oldValue = entry.old_value ?? {};
        const newValue = entry.new_value ?? {};
        const changeParts: string[] = [];
        if (oldValue.remarks !== newValue.remarks) {
          changeParts.push(`Remarks: ${describeValue(oldValue.remarks)} → ${describeValue(newValue.remarks)}`);
        }
        if (oldValue.measurement !== newValue.measurement) {
          changeParts.push(
            `Measurement: ${describeValue(oldValue.measurement)} → ${describeValue(newValue.measurement)}`,
          );
        }
        return [
          formatDateTime(entry.created_at),
          entry.actor_name,
          ACTION_LABELS[entry.action] ?? entry.action,
          entry.checkpoint_title
            ? `${entry.checkpoint_code ?? ''} ${entry.checkpoint_title}`.trim()
            : describeValue(newValue.vin ?? '—'),
          typeof oldValue.status === 'string' ? statusLabel(oldValue.status as CheckpointStatus) : '—',
          typeof newValue.status === 'string' ? statusLabel(newValue.status as CheckpointStatus) : '—',
          changeParts.join(' | ') || '—',
        ];
      }),
      styles: { fontSize: 7, cellPadding: 1.4, overflow: 'linebreak', valign: 'top' },
      headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 7.5 },
      columnStyles: {
        0: { cellWidth: 34 },
        1: { cellWidth: 32 },
        2: { cellWidth: 38 },
        3: { cellWidth: 62 },
        4: { cellWidth: 24 },
        5: { cellWidth: 24 },
        6: { cellWidth: 58 },
      },
    });
  }

  doc.setFontSize(7);
  doc.setTextColor(148, 163, 184);
  doc.text(`Generated ${formatDateTime(new Date())}`, 14, doc.internal.pageSize.getHeight() - 7);
  addPdfFooter(doc);
  downloadBlob(doc.output('blob'), inspectionPdfFilename(inspection.vin));
}

function consolidatedSummaryRows(inspections: ReportInspection[]): unknown[][] {
  const header = [
    'VIN',
    'Model',
    'Production Line',
    'Progress %',
    'Checked',
    'Pending',
    'Total',
    'OK',
    'Not OK',
    'Minor Issue',
    'NA',
    'Not Checked',
    'Issues',
    'Last Updated By',
    'Created By',
    'Created At',
    'Archived',
  ];
  const rows = inspections.map((inspection) => {
    const progress =
      inspection.total_checkpoints > 0
        ? Math.round((inspection.checked_count / inspection.total_checkpoints) * 100)
        : 0;
    const lastItem = [...inspection.items]
      .filter((item) => item.updated_by_name)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
    return [
      inspection.vin,
      inspection.model ?? '',
      inspection.production_line ?? '',
      progress,
      inspection.checked_count,
      inspection.total_checkpoints - inspection.checked_count,
      inspection.total_checkpoints,
      inspection.ok_count,
      inspection.not_ok_count,
      inspection.minor_issue_count,
      inspection.na_count,
      inspection.not_checked_count,
      inspection.not_ok_count + inspection.minor_issue_count,
      lastItem?.updated_by_name ?? inspection.created_by_name,
      inspection.created_by_name,
      formatDateTime(inspection.created_at),
      inspection.is_archived ? 'Yes' : 'No',
    ];
  });
  return [header, ...rows];
}

function consolidatedCheckpointRows(inspections: ReportInspection[]): unknown[][] {
  const rows: unknown[][] = [
    ['VIN', 'Model', '#', 'Checkpoint Code', 'Checkpoint', 'Status', 'Remarks', 'Measurement', 'Updated By'],
  ];
  for (const inspection of inspections) {
    for (const item of inspection.items) {
      rows.push([
        inspection.vin,
        inspection.model ?? '',
        item.display_order,
        item.checkpoint_code,
        item.checkpoint_title,
        statusLabel(item.status),
        item.remarks ?? '',
        item.measurement ?? '',
        item.updated_by_name ?? '',
      ]);
    }
  }
  return rows;
}

function consolidatedIssueRows(inspections: ReportInspection[]): unknown[][] {
  const rows: unknown[][] = [
    ['VIN', 'Model', '#', 'Checkpoint Code', 'Checkpoint', 'Status', 'Remarks', 'Measurement', 'Updated By'],
  ];
  for (const inspection of inspections) {
    for (const item of inspection.items) {
      if (item.status === 'not_ok' || item.status === 'minor_issue') {
        rows.push([
          inspection.vin,
          inspection.model ?? '',
          item.display_order,
          item.checkpoint_code,
          item.checkpoint_title,
          statusLabel(item.status),
          item.remarks ?? '',
          item.measurement ?? '',
          item.updated_by_name ?? '',
        ]);
      }
    }
  }
  return rows;
}

function vinDetailRows(inspection: ReportInspection): unknown[][] {
  const progress =
    inspection.total_checkpoints > 0
      ? Math.round((inspection.checked_count / inspection.total_checkpoints) * 100)
      : 0;
  const rows: unknown[][] = [
    ['VIN', inspection.vin],
    ['Model', inspection.model ?? '—'],
    ['Production Line', inspection.production_line ?? '—'],
    ['Notes', inspection.notes ?? '—'],
    ['Created By', inspection.created_by_name],
    ['Progress', `${inspection.checked_count} / ${inspection.total_checkpoints} (${progress}%)`],
    [
      'Summary',
      `OK: ${inspection.ok_count} · Not OK: ${inspection.not_ok_count} · Minor: ${inspection.minor_issue_count} · NA: ${inspection.na_count} · Not Checked: ${inspection.not_checked_count}`,
    ],
    ['Archived', inspection.is_archived ? 'Yes' : 'No'],
    [],
    [
      '#',
      'Checkpoint Code',
      'Checkpoint',
      'Description',
      'Status',
      'Remarks',
      'Measurement',
      'Updated By',
    ],
  ];
  for (const item of inspection.items) {
    rows.push([
      item.display_order,
      item.checkpoint_code,
      item.checkpoint_title,
      item.checkpoint_description ?? '',
      statusLabel(item.status),
      item.remarks ?? '',
      item.measurement ?? '',
      item.updated_by_name ?? '',
    ]);
  }
  return rows;
}

function makeUniqueSheetName(vin: string, usedNames: Set<string>): string {
  const base =
    sanitizeFilenamePart(vin)
      .replace(/[\[\]:*?/\\]/g, '-')
      .slice(0, 31) || 'VIN';
  let candidate = base;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffixText = `-${suffix}`;
    candidate = `${base.slice(0, 31 - suffixText.length)}${suffixText}`;
    suffix += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

export function exportConsolidatedExcel(inspections: ReportInspection[]): void {
  const workbook = XLSX.utils.book_new();

  const usedSheetNames = new Set(['summary', 'checkpoints', 'issues']);
  const summaryRows = consolidatedSummaryRows(inspections);
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = autoWidths(summaryRows);
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

  // One detailed question/checkpoint sheet per VIN, mirroring the PDF report.
  for (const inspection of inspections) {
    const detailRows = vinDetailRows(inspection);
    const detailSheet = XLSX.utils.aoa_to_sheet(detailRows);
    detailSheet['!cols'] = autoWidths(detailRows);
    XLSX.utils.book_append_sheet(
      workbook,
      detailSheet,
      makeUniqueSheetName(inspection.vin, usedSheetNames),
    );
  }

  const checkpointRows = consolidatedCheckpointRows(inspections);
  const checkpointSheet = XLSX.utils.aoa_to_sheet(checkpointRows);
  checkpointSheet['!cols'] = autoWidths(checkpointRows);
  XLSX.utils.book_append_sheet(workbook, checkpointSheet, 'Checkpoints');

  const issueRows = consolidatedIssueRows(inspections);
  const issueSheet = XLSX.utils.aoa_to_sheet(issueRows);
  issueSheet['!cols'] = autoWidths(issueRows);
  XLSX.utils.book_append_sheet(workbook, issueSheet, 'Issues');

  writeWorkbook(workbook, consolidatedFilename('xlsx'));
}

export function exportConsolidatedPdf(inspections: ReportInspection[]): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text('Consolidated Vehicle Inspection Report', 14, 14);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Vehicles: ${inspections.length}   |   Generated ${formatDateTime(new Date())}`, 14, 20);

  autoTable(doc, {
    startY: 25,
    head: [['VIN', 'Model', 'Line', 'Progress', 'Checked', 'Not OK', 'Minor', 'NA', 'Not Checked', 'Last Updated By', 'Last Updated']],
    body: inspections.map((inspection) => {
      const progress =
        inspection.total_checkpoints > 0
          ? Math.round((inspection.checked_count / inspection.total_checkpoints) * 100)
          : 0;
      const lastItem = [...inspection.items]
        .filter((item) => item.updated_by_name)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      return [
        inspection.vin,
        inspection.model ?? '—',
        inspection.production_line ?? '—',
        `${progress}%`,
        `${inspection.checked_count}/${inspection.total_checkpoints}`,
        String(inspection.not_ok_count),
        String(inspection.minor_issue_count),
        String(inspection.na_count),
        String(inspection.not_checked_count),
        lastItem?.updated_by_name ?? inspection.created_by_name,
        formatDateTime(inspection.updated_at),
      ];
    }),
    styles: { fontSize: 7.5, cellPadding: 1.5, overflow: 'linebreak' },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  for (const inspection of inspections) {
    doc.addPage();
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${inspection.vin} — ${inspection.model ?? 'Vehicle'} (${inspection.production_line ?? 'No line'})`,
      14,
      14,
    );
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Progress ${inspection.checked_count}/${inspection.total_checkpoints} · OK ${inspection.ok_count} · Not OK ${inspection.not_ok_count} · Minor ${inspection.minor_issue_count} · NA ${inspection.na_count} · Not Checked ${inspection.not_checked_count}`,
      14,
      19,
    );
    autoTable(doc, {
      startY: 23,
      head: [['#', 'Checkpoint', 'Status', 'Remarks', 'Measurement', 'Last Updated By', 'Last Updated']],
      body: inspection.items.map((item) => [
        String(item.display_order),
        item.checkpoint_title,
        statusLabel(item.status),
        item.remarks ?? '',
        item.measurement ?? '',
        item.updated_by_name ?? '',
        item.status === 'not_checked' ? '' : formatDateTime(item.updated_at),
      ]),
      styles: { fontSize: 7, cellPadding: 1.3, overflow: 'linebreak', valign: 'top' },
      headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 7.5 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 8 },
        1: { cellWidth: 74 },
        2: { cellWidth: 22 },
        3: { cellWidth: 68 },
        4: { cellWidth: 26 },
        5: { cellWidth: 32 },
        6: { cellWidth: 30 },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 2) {
          const item = inspection.items[data.row.index];
          if (item) {
            data.cell.styles.fillColor = STATUS_FILL[item.status];
            data.cell.styles.textColor = STATUS_TEXT[item.status];
            data.cell.styles.fontStyle = 'bold';
          }
        }
      },
    });
  }

  addPdfFooter(doc);
  downloadBlob(doc.output('blob'), consolidatedFilename('pdf'));
}
