import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeInspections } from '@/hooks/useRealtimeInspections';
import { InspectionDetailPage } from '@/pages/inspection/InspectionDetailPage';
import { exportConsolidatedExcel } from '@/services/inspection-export.service';
import {
  deleteInspection,
  getInspectionState,
  getReportData,
  listInspections,
  setInspectionArchived,
  updateInspectionDetails,
  updateInspectionItem,
} from '@/services/inspection.service';
import type {
  InspectionActivity,
  InspectionInfo,
  InspectionItem,
  InspectionRealtimeHint,
  InspectionState,
  InspectionSummary,
} from '@/types/inspection';
import { makeAuth } from './test-utils';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/useRealtimeInspections', () => ({
  useRealtimeInspections: vi.fn(),
}));
vi.mock('@/services/inspection.service', () => ({
  deleteInspection: vi.fn(),
  getInspectionState: vi.fn(),
  getReportData: vi.fn(),
  listInspections: vi.fn(),
  setInspectionArchived: vi.fn(),
  updateInspectionDetails: vi.fn(),
  updateInspectionItem: vi.fn(),
}));
vi.mock('@/services/inspection-export.service', () => ({
  exportConsolidatedExcel: vi.fn(),
  exportIndividualExcel: vi.fn(),
  exportIndividualPdf: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockedRealtime = vi.mocked(useRealtimeInspections);
const mockedGetState = vi.mocked(getInspectionState);
const mockedListInspections = vi.mocked(listInspections);
const mockedGetReportData = vi.mocked(getReportData);
const mockedExportConsolidatedExcel = vi.mocked(exportConsolidatedExcel);
const mockedUpdateItem = vi.mocked(updateInspectionItem);
const mockedUpdateDetails = vi.mocked(updateInspectionDetails);
const mockedSetArchived = vi.mocked(setInspectionArchived);
const mockedDelete = vi.mocked(deleteInspection);

const INSPECTION_ID = '99999999-9999-4999-8999-999999999999';
const OTHER_INSPECTION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ITEM_1_ID = '11111111-1111-4111-8111-111111111111';
const ITEM_2_ID = '22222222-2222-4222-8222-222222222222';
const CHECKPOINT_1_ID = '33333333-3333-4333-8333-333333333333';
const CHECKPOINT_2_ID = '44444444-4444-4444-8444-444444444444';
const ACTOR_ID = '55555555-5555-4555-8555-555555555555';

function makeItem(overrides: Partial<InspectionItem> = {}): InspectionItem {
  return {
    id: ITEM_1_ID,
    inspection_id: INSPECTION_ID,
    checkpoint_id: CHECKPOINT_1_ID,
    checkpoint_code: 'VIN_VERIFICATION',
    checkpoint_title: 'VIN verification',
    checkpoint_description: 'VIN plate and chassis number match the work order.',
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
    id: INSPECTION_ID,
    vin: 'VIN-DETAIL-1',
    model: 'Sedan X',
    production_line: 'Line A',
    notes: null,
    is_archived: false,
    created_by: ACTOR_ID,
    created_by_name: 'Ada Admin',
    state_version: 1,
    created_at: '2026-12-28T10:00:00.000Z',
    updated_at: '2026-12-28T10:00:00.000Z',
    total_checkpoints: 2,
    checked_count: 0,
    ok_count: 0,
    not_ok_count: 0,
    minor_issue_count: 0,
    na_count: 0,
    not_checked_count: 2,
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

function makeActivity(overrides: Partial<InspectionActivity> = {}): InspectionActivity {
  return {
    id: '66666666-6666-4666-8666-666666666666',
    inspection_id: INSPECTION_ID,
    item_id: ITEM_1_ID,
    checkpoint_id: CHECKPOINT_1_ID,
    checkpoint_code: 'VIN_VERIFICATION',
    checkpoint_title: 'VIN verification',
    action: 'checkpoint_updated',
    actor_id: ACTOR_ID,
    actor_name: 'Ivan Inspector',
    old_value: { status: 'not_checked', remarks: null, measurement: null },
    new_value: { status: 'ok', remarks: null, measurement: null },
    created_at: '2026-12-28T10:05:00.000Z',
    ...overrides,
  };
}

function makeState(overrides: Partial<InspectionState> = {}): InspectionState {
  return {
    ok: true,
    inspection: makeInfo(),
    items: [
      makeItem(),
      makeItem({
        id: ITEM_2_ID,
        checkpoint_id: CHECKPOINT_2_ID,
        checkpoint_code: 'BRAKE_PEDAL',
        checkpoint_title: 'Brake pedal',
        display_order: 2,
      }),
    ],
    activity: [makeActivity()],
    server_time: '2026-12-28T10:06:00.000Z',
    ...overrides,
  };
}

function renderDetail() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[`/inspections/${INSPECTION_ID}`]}>
        <Routes>
          <Route path="/inspections/:id" element={<InspectionDetailPage />} />
          <Route path="/dashboard" element={<div>Dashboard probe</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUseAuth.mockReturnValue(makeAuth({ role: 'admin', isAdmin: true, canEdit: true }));
  mockedRealtime.mockReturnValue({ connectionStatus: 'connected' });
  mockedGetState.mockResolvedValue(makeState());
  mockedListInspections.mockResolvedValue([]);
  mockedGetReportData.mockResolvedValue({ generatedAt: '2026-12-28T10:00:00.000Z', inspections: [] });
  mockedUpdateDetails.mockResolvedValue({ ok: true, inspection: {} });
  mockedSetArchived.mockResolvedValue({ inspectionId: INSPECTION_ID, isArchived: true });
  mockedDelete.mockResolvedValue({ inspectionId: INSPECTION_ID, vin: 'VIN-DETAIL-1' });
});

describe('InspectionDetailPage', () => {
  it('renders the checkpoint sheet and auto-saves a selected status', async () => {
    const user = userEvent.setup();
    mockedUpdateItem.mockResolvedValue({
      ok: true,
      item: makeItem({
        status: 'ok',
        version: 2,
        updated_by: ACTOR_ID,
        updated_by_name: 'Ada Admin',
        updated_at: '2026-12-28T10:07:00.000Z',
      }),
    });

    renderDetail();

    const row = await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    expect(within(row).getByText('VIN verification')).toBeInTheDocument();
    expect(screen.getByText('VIN-DETAIL-1')).toBeInTheDocument();
    expect(within(row).getByText('Not Checked')).toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: 'OK' }));

    await waitFor(() => expect(mockedUpdateItem).toHaveBeenCalledTimes(1));
    expect(mockedUpdateItem).toHaveBeenCalledWith({
      inspectionId: INSPECTION_ID,
      itemId: ITEM_1_ID,
      status: 'ok',
      remarks: '',
      measurement: '',
      expectedVersion: 1,
    });
    expect(await within(row).findByText('Saved')).toBeInTheDocument();
  });

  it('requires remarks for Not OK and saves them after the debounce', async () => {
    const user = userEvent.setup();
    mockedUpdateItem.mockResolvedValue({
      ok: true,
      item: makeItem({
        status: 'not_ok',
        remarks: 'Pedal travel exceeds spec',
        version: 2,
        updated_by: ACTOR_ID,
        updated_by_name: 'Ada Admin',
        updated_at: '2026-12-28T10:07:00.000Z',
      }),
    });

    renderDetail();

    const row = await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    await user.click(within(row).getByRole('button', { name: 'Not OK' }));

    expect(
      within(row).getByText('Remarks are required for Not OK and Minor Issue.'),
    ).toBeInTheDocument();
    expect(mockedUpdateItem).not.toHaveBeenCalled();

    await user.type(within(row).getByLabelText(/remarks/i), 'Pedal travel exceeds spec');

    await waitFor(() => expect(mockedUpdateItem).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect(mockedUpdateItem).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'not_ok',
        remarks: 'Pedal travel exceeds spec',
        expectedVersion: 1,
      }),
    );
  });

  it('shows a conflict and overwrites only after explicit confirmation', async () => {
    const user = userEvent.setup();
    const serverItem = makeItem({
      status: 'ok',
      version: 2,
      updated_by: ACTOR_ID,
      updated_by_name: 'Other Inspector',
      updated_at: '2026-12-28T10:08:00.000Z',
    });
    mockedUpdateItem
      .mockResolvedValueOnce({
        ok: false,
        error_code: 'version_conflict',
        message: 'This checkpoint was updated by Other Inspector.',
        current_item: serverItem,
      })
      .mockResolvedValueOnce({
        ok: true,
        item: makeItem({
          status: 'ok',
          remarks: 'My overwrite',
          version: 3,
          updated_by: ACTOR_ID,
          updated_by_name: 'Ada Admin',
          updated_at: '2026-12-28T10:09:00.000Z',
        }),
      });

    renderDetail();

    const row = await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    await user.click(within(row).getByRole('button', { name: 'OK' }));

    expect(await screen.findByText('Checkpoint update conflict')).toBeInTheDocument();
    expect(screen.getByText('Latest saved value')).toBeInTheDocument();
    expect(screen.getAllByText(/Other Inspector/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /overwrite with mine/i }));

    await waitFor(() => expect(mockedUpdateItem).toHaveBeenCalledTimes(2));
    expect(mockedUpdateItem.mock.calls[1]![0]).toMatchObject({
      itemId: ITEM_1_ID,
      status: 'ok',
      expectedVersion: 2,
    });
  });

  it('keeps edits typed while a conflicting save is in flight', async () => {
    const user = userEvent.setup();
    let resolveFirst!: (value: Awaited<ReturnType<typeof updateInspectionItem>>) => void;
    mockedUpdateItem
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce({
        ok: true,
        item: makeItem({
          status: 'ok',
          remarks: 'Typed while saving',
          version: 3,
          updated_by: ACTOR_ID,
          updated_by_name: 'Ada Admin',
          updated_at: '2026-12-28T10:10:00.000Z',
        }),
      });

    renderDetail();

    const row = await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    await user.click(within(row).getByRole('button', { name: 'OK' }));
    expect(within(row).getByText('Saving…')).toBeInTheDocument();

    const remarks = within(row).getByLabelText(/remarks/i);
    await user.type(remarks, 'Typed while saving');

    resolveFirst({
      ok: false,
      error_code: 'version_conflict',
      message: 'This checkpoint was updated by Other Inspector.',
      current_item: makeItem({
        status: 'ok',
        version: 2,
        updated_by: ACTOR_ID,
        updated_by_name: 'Other Inspector',
        updated_at: '2026-12-28T10:08:00.000Z',
      }),
    });

    expect(await screen.findByText('Checkpoint update conflict')).toBeInTheDocument();
    expect(screen.getAllByText('Typed while saving').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /overwrite with mine/i }));

    await waitFor(() => expect(mockedUpdateItem).toHaveBeenCalledTimes(2));
    expect(mockedUpdateItem.mock.calls[1]![0]).toMatchObject({
      itemId: ITEM_1_ID,
      status: 'ok',
      remarks: 'Typed while saving',
      expectedVersion: 2,
    });
  });

  it('refreshes other checkpoints from realtime hints without discarding an unsaved draft', async () => {
    const user = userEvent.setup();
    let hintHandler: ((hint: InspectionRealtimeHint) => void) | null = null;
    mockedRealtime.mockImplementation((options) => {
      hintHandler = options.onHint;
      return { connectionStatus: 'connected' };
    });
    mockedGetState
      .mockResolvedValueOnce(makeState())
      .mockResolvedValueOnce(
        makeState({
          inspection: makeInfo({ state_version: 2 }),
          items: [
            makeItem(),
            makeItem({
              id: ITEM_2_ID,
              checkpoint_id: CHECKPOINT_2_ID,
              checkpoint_code: 'BRAKE_PEDAL',
              checkpoint_title: 'Brake pedal',
              display_order: 2,
              status: 'ok',
              version: 2,
              updated_by: ACTOR_ID,
              updated_by_name: 'Other Inspector',
              updated_at: '2026-12-28T10:07:00.000Z',
            }),
          ],
        }),
      );

    renderDetail();

    const firstRow = await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    const remarks = within(firstRow).getByLabelText(/remarks/i);
    await user.type(remarks, 'Local draft');

    expect(hintHandler).toBeTypeOf('function');
    await act(async () => {
      hintHandler!({
        type: 'checkpoint_updated',
        inspectionId: INSPECTION_ID,
        actorName: 'Other Inspector',
        checkpointTitle: 'Brake pedal',
        status: 'ok',
      });
    });

    const secondRow = await screen.findByTestId('checkpoint-row-BRAKE_PEDAL');
    await waitFor(() =>
      expect(within(secondRow).getByRole('button', { name: 'OK' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    expect(within(firstRow).getByLabelText(/remarks/i)).toHaveValue('Local draft');
  });

  it('keeps viewers read-only', async () => {
    mockedUseAuth.mockReturnValue(
      makeAuth({ role: 'viewer', isAdmin: false, canEdit: false }),
    );
    renderDetail();

    const row = await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    expect(within(row).getByRole('button', { name: 'OK' })).toBeDisabled();
    expect(within(row).getByLabelText(/remarks/i)).toBeDisabled();
    expect(screen.getByText('Read-only access')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^delete$/i })).not.toBeInTheDocument();
    expect(mockedUpdateItem).not.toHaveBeenCalled();
  });

  it('shows a share button for the inspection link', async () => {
    renderDetail();

    await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument();
  });

  it('permanently deletes the inspection after confirmation and returns to the dashboard', async () => {
    const user = userEvent.setup();
    renderDetail();

    await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    await user.click(screen.getByRole('button', { name: /^delete$/i }));

    expect(
      await screen.findByRole('heading', { name: 'Delete this inspection?' }),
    ).toBeInTheDocument();
    expect(mockedDelete).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(
      screen.queryByRole('heading', { name: 'Delete this inspection?' }),
    ).not.toBeInTheDocument();
    expect(mockedDelete).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /^delete$/i }));
    await user.click(screen.getByRole('button', { name: 'Delete inspection' }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(INSPECTION_ID));
    expect(await screen.findByText('Dashboard probe')).toBeInTheDocument();
  });

  it('shows the checkpoint/question count in the opened sheet', async () => {
    renderDetail();

    await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    expect(screen.getByTestId('sheet-question-count')).toHaveTextContent('Questions: 2');
  });

  it('filters checkpoints when a status summary pill is clicked', async () => {
    const user = userEvent.setup();
    mockedGetState.mockResolvedValue(
      makeState({
        items: [
          makeItem({ status: 'ok' }),
          makeItem({
            id: ITEM_2_ID,
            checkpoint_id: CHECKPOINT_2_ID,
            checkpoint_code: 'BRAKE_PEDAL',
            checkpoint_title: 'Brake pedal',
            display_order: 2,
          }),
        ],
      }),
    );

    renderDetail();

    await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    const okPill = screen.getByTitle('Show OK checkpoints');
    await user.click(okPill);

    expect(okPill).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('checkpoint-row-VIN_VERIFICATION')).toBeInTheDocument();
    expect(screen.queryByTestId('checkpoint-row-BRAKE_PEDAL')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /show all checkpoints/i }));
    expect(screen.getByTestId('checkpoint-row-BRAKE_PEDAL')).toBeInTheDocument();
  });

  it('navigates to the next and previous vehicle and supports swipe', async () => {
    const user = userEvent.setup();
    mockedListInspections.mockResolvedValue([
      makeSummary({ id: INSPECTION_ID, vin: 'VIN-DETAIL-1' }),
      makeSummary({
        id: OTHER_INSPECTION_ID,
        vin: 'VIN-NEXT-2',
        created_by: ACTOR_ID,
        created_by_name: 'Ada Admin',
        last_updated_by_name: 'Ada Admin',
      }),
    ]);
    mockedGetState.mockImplementation(async (id) =>
      id === OTHER_INSPECTION_ID
        ? makeState({
            inspection: makeInfo({ id: OTHER_INSPECTION_ID, vin: 'VIN-NEXT-2' }),
          })
        : makeState(),
    );

    renderDetail();

    await screen.findByText('Vehicle 1 of 2');
    const nextButton = screen.getByRole('button', { name: 'Next vehicle' });
    expect(nextButton).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Previous vehicle' })).toBeDisabled();

    await user.click(nextButton);
    expect(await screen.findByText('VIN-NEXT-2')).toBeInTheDocument();
    await waitFor(() => expect(mockedGetState).toHaveBeenCalledWith(OTHER_INSPECTION_ID));
    expect(await screen.findByText('Vehicle 2 of 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Previous vehicle' }));
    expect(await screen.findByText('VIN-DETAIL-1')).toBeInTheDocument();

    // Swipe left moves to the next vehicle.
    await screen.findByText('Vehicle 1 of 2');
    const sheet = screen.getByTestId('inspection-sheet');
    fireEvent.touchStart(sheet, { touches: [{ clientX: 320, clientY: 120 }] });
    fireEvent.touchEnd(sheet, { changedTouches: [{ clientX: 160, clientY: 124 }] });
    expect(await screen.findByText('VIN-NEXT-2')).toBeInTheDocument();
  });

  it('exports all VINs into a single Excel workbook from the sheet', async () => {
    const user = userEvent.setup();
    const reportInspection = {
      ...makeInfo(),
      items: makeState().items.map((item) => ({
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
    };
    mockedGetReportData.mockResolvedValue({
      generatedAt: '2026-12-28T10:10:00.000Z',
      inspections: [reportInspection, { ...reportInspection, id: OTHER_INSPECTION_ID, vin: 'VIN-NEXT-2' }],
    });

    renderDetail();
    await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    await user.click(screen.getByRole('button', { name: /all vins excel/i }));

    await waitFor(() => expect(mockedGetReportData).toHaveBeenCalledTimes(1));
    expect(mockedExportConsolidatedExcel).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ vin: 'VIN-DETAIL-1' }),
        expect.objectContaining({ vin: 'VIN-NEXT-2' }),
      ]),
    );
    expect(
      await screen.findByText('All 2 vehicle(s) exported in one Excel workbook.'),
    ).toBeInTheDocument();
  });
});
