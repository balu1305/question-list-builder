import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeInspections } from '@/hooks/useRealtimeInspections';
import { InspectionDetailPage } from '@/pages/inspection/InspectionDetailPage';
import {
  deleteInspection,
  getInspectionState,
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
} from '@/types/inspection';
import { makeAuth } from './test-utils';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/useRealtimeInspections', () => ({
  useRealtimeInspections: vi.fn(),
}));
vi.mock('@/services/inspection.service', () => ({
  deleteInspection: vi.fn(),
  getInspectionState: vi.fn(),
  setInspectionArchived: vi.fn(),
  updateInspectionDetails: vi.fn(),
  updateInspectionItem: vi.fn(),
}));
vi.mock('@/services/inspection-export.service', () => ({
  exportIndividualExcel: vi.fn(),
  exportIndividualPdf: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockedRealtime = vi.mocked(useRealtimeInspections);
const mockedGetState = vi.mocked(getInspectionState);
const mockedUpdateItem = vi.mocked(updateInspectionItem);
const mockedUpdateDetails = vi.mocked(updateInspectionDetails);
const mockedSetArchived = vi.mocked(setInspectionArchived);
const mockedDelete = vi.mocked(deleteInspection);

const INSPECTION_ID = '99999999-9999-4999-8999-999999999999';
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
});
