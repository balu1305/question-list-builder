import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeInspections } from '@/hooks/useRealtimeInspections';
import { InspectionDashboardPage } from '@/pages/inspection/InspectionDashboardPage';
import {
  exportConsolidatedExcel,
  exportConsolidatedPdf,
} from '@/services/inspection-export.service';
import {
  getRecentActivity,
  getReportData,
  listInspections,
} from '@/services/inspection.service';
import type {
  InspectionInfo,
  InspectionItem,
  InspectionSummary,
  ReportInspection,
} from '@/types/inspection';
import { makeAuth } from './test-utils';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/useRealtimeInspections', () => ({
  useRealtimeInspections: vi.fn(),
}));
vi.mock('@/services/inspection.service', () => ({
  getRecentActivity: vi.fn(),
  getReportData: vi.fn(),
  listInspections: vi.fn(),
}));
vi.mock('@/services/inspection-export.service', () => ({
  exportConsolidatedExcel: vi.fn(),
  exportConsolidatedPdf: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockedRealtime = vi.mocked(useRealtimeInspections);
const mockedListInspections = vi.mocked(listInspections);
const mockedGetReportData = vi.mocked(getReportData);
const mockedGetRecentActivity = vi.mocked(getRecentActivity);
const mockedExportExcel = vi.mocked(exportConsolidatedExcel);
const mockedExportPdf = vi.mocked(exportConsolidatedPdf);

const VEHICLE_1_ID = '99999999-9999-4999-8999-999999999999';
const VEHICLE_2_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ITEM_ID = '11111111-1111-4111-8111-111111111111';
const CHECKPOINT_ID = '22222222-2222-4222-8222-222222222222';

function makeItem(overrides: Partial<InspectionItem> = {}): InspectionItem {
  return {
    id: ITEM_ID,
    inspection_id: VEHICLE_1_ID,
    checkpoint_id: CHECKPOINT_ID,
    checkpoint_code: 'VIN_VERIFICATION',
    checkpoint_title: 'VIN verification',
    checkpoint_description: null,
    display_order: 1,
    is_checkpoint_active: true,
    status: 'not_checked',
    remarks: null,
    measurement: null,
    version: 1,
    updated_by: null,
    updated_by_name: null,
    updated_at: '2026-12-28T10:00:00.000Z',
    created_at: '2026-12-28T10:00:00.000Z',
    ...overrides,
  };
}

function makeInfo(overrides: Partial<InspectionInfo> = {}): InspectionInfo {
  return {
    id: VEHICLE_1_ID,
    vin: 'VIN-ACTIVE-1',
    model: 'Model S',
    production_line: 'Line A',
    notes: null,
    is_archived: false,
    created_by: null,
    created_by_name: 'Ada Admin',
    state_version: 1,
    created_at: '2026-12-28T10:00:00.000Z',
    updated_at: '2026-12-28T10:00:00.000Z',
    total_checkpoints: 54,
    checked_count: 0,
    ok_count: 0,
    not_ok_count: 0,
    minor_issue_count: 0,
    na_count: 0,
    not_checked_count: 54,
    ...overrides,
  };
}

function makeSummary(overrides: Partial<InspectionSummary> = {}): InspectionSummary {
  const info = makeInfo();
  return {
    ...info,
    last_updated_by_name: info.created_by_name,
    last_updated_at: info.updated_at,
    critical_concerns: [],
    ...overrides,
  };
}

function makeReportInspection(overrides: Partial<ReportInspection> = {}): ReportInspection {
  const { created_by: _createdBy, ...info } = makeInfo();
  return {
    ...info,
    items: [makeItem()],
    ...overrides,
  };
}

function renderDashboard() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/dashboard" element={<InspectionDashboardPage />} />
          <Route path="/inspections/:id" element={<div>Inspection sheet probe</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUseAuth.mockReturnValue(makeAuth({ role: 'admin', isAdmin: true, canEdit: true }));
  mockedRealtime.mockReturnValue({ connectionStatus: 'connected' });
  mockedGetRecentActivity.mockResolvedValue([]);
  mockedListInspections.mockResolvedValue([
    makeSummary(),
    makeSummary({ id: VEHICLE_2_ID, vin: 'VIN-ACTIVE-2' }),
  ]);
  mockedGetReportData.mockResolvedValue({
    generatedAt: '2026-12-28T10:00:00.000Z',
    inspections: [
      makeReportInspection(),
      makeReportInspection({ id: VEHICLE_2_ID, vin: 'VIN-ACTIVE-2' }),
    ],
  });
});

describe('InspectionDashboardPage super download', () => {
  it('downloads all active VINs into one PDF and one Excel file', async () => {
    const user = userEvent.setup();
    renderDashboard();

    expect(await screen.findByText('VIN-ACTIVE-1')).toBeInTheDocument();
    expect(screen.getByText(/Super Download — All Active VINs/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /all active vins pdf/i }));

    await waitFor(() =>
      expect(mockedGetReportData).toHaveBeenCalledWith([VEHICLE_1_ID, VEHICLE_2_ID]),
    );
    expect(mockedListInspections).toHaveBeenCalledWith({ scope: 'active' });
    expect(mockedExportPdf).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ vin: 'VIN-ACTIVE-1' }),
        expect.objectContaining({ vin: 'VIN-ACTIVE-2' }),
      ]),
    );
    expect(
      await screen.findByText('Downloaded 2 active VIN(s) as one PDF file.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /all active vins excel/i }));
    await waitFor(() => expect(mockedExportExcel).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText('Downloaded 2 active VIN(s) as one Excel file.'),
    ).toBeInTheDocument();
  });

  it('informs the user when there are no active VINs to download', async () => {
    const user = userEvent.setup();
    mockedListInspections.mockResolvedValue([]);
    renderDashboard();

    await user.click(await screen.findByRole('button', { name: /all active vins excel/i }));

    expect(await screen.findByText('There are no active VINs to download yet.')).toBeInTheDocument();
    expect(mockedGetReportData).not.toHaveBeenCalled();
    expect(mockedExportExcel).not.toHaveBeenCalled();
  });
});
