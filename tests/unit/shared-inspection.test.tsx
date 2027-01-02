import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeInspections } from '@/hooks/useRealtimeInspections';
import { STORAGE_KEYS } from '@/lib/constants';
import { AppError } from '@/lib/errors';
import { SharedInspectionPage } from '@/pages/inspection/SharedInspectionPage';
import * as inspectionService from '@/services/inspection.service';
import { getInspectionState } from '@/services/inspection.service';
import * as inspectionParticipantService from '@/services/inspection-participant.service';
import type {
  InspectionParticipantIdentity,
  InspectionState,
} from '@/types/inspection';
import { makeAuth } from './test-utils';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/useRealtimeInspections', () => ({
  useRealtimeInspections: vi.fn(),
}));
vi.mock('@/services/inspection.service', () => ({
  getInspectionState: vi.fn(),
  getReportData: vi.fn(),
  listInspections: vi.fn(),
  createOrGetInspection: vi.fn(),
  deleteInspection: vi.fn(),
  setInspectionArchived: vi.fn(),
  updateInspectionDetails: vi.fn(),
  updateInspectionItem: vi.fn(),
}));
vi.mock('@/services/inspection-participant.service', async (importOriginal) => {
  const actual = await importOriginal<typeof inspectionParticipantService>();
  return {
    ...actual,
    guestGetInspectionPreview: vi.fn(),
    guestGetInspectionState: vi.fn(),
    guestListInspections: vi.fn(),
    guestUpdateInspectionItem: vi.fn(),
    guestCreateOrGetInspection: vi.fn(),
    guestUpdateInspectionDetails: vi.fn(),
    guestSetInspectionArchived: vi.fn(),
    guestDeleteInspection: vi.fn(),
    registerInspectionParticipant: vi.fn(),
  };
});
vi.mock('@/services/inspection-export.service', () => ({
  exportConsolidatedExcel: vi.fn(),
  exportIndividualExcel: vi.fn(),
  exportIndividualPdf: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockedRealtime = vi.mocked(useRealtimeInspections);
const mockedPreview = vi.mocked(inspectionParticipantService.guestGetInspectionPreview);
const mockedRegister = vi.mocked(inspectionParticipantService.registerInspectionParticipant);
const mockedGuestState = vi.mocked(inspectionParticipantService.guestGetInspectionState);
const mockedGuestUpdate = vi.mocked(inspectionParticipantService.guestUpdateInspectionItem);
const mockedGuestDelete = vi.mocked(inspectionParticipantService.guestDeleteInspection);
const mockedGuestList = vi.mocked(inspectionParticipantService.guestListInspections);
const mockedAuthState = vi.mocked(getInspectionState);
const mockedListInspections = vi.mocked(inspectionService.listInspections);

const INSPECTION_ID = '99999999-9999-4999-8999-999999999999';
const ITEM_ID = '11111111-1111-4111-8111-111111111111';
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
const TOKEN = 'a'.repeat(64);

const PARTICIPANT: InspectionParticipantIdentity = {
  id: PARTICIPANT_ID,
  displayName: 'Maya Patel',
  token: TOKEN,
};

function makeState(): InspectionState {
  return {
    ok: true,
    inspection: {
      id: INSPECTION_ID,
      vin: 'VIN-SHARE-1',
      model: 'Sedan X',
      production_line: 'Line A',
      notes: null,
      is_archived: false,
      created_by: null,
      created_by_name: 'Ada Admin',
      state_version: 1,
      created_at: '2026-12-28T10:00:00.000Z',
      updated_at: '2026-12-28T10:00:00.000Z',
      total_checkpoints: 1,
      checked_count: 0,
      ok_count: 0,
      not_ok_count: 0,
      minor_issue_count: 0,
      na_count: 0,
      not_checked_count: 1,
    },
    items: [
      {
        id: ITEM_ID,
        inspection_id: INSPECTION_ID,
        checkpoint_id: '33333333-3333-4333-8333-333333333333',
        checkpoint_code: 'VIN_VERIFICATION',
        checkpoint_title: 'VIN verification',
        checkpoint_description: 'Verify VIN plate.',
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
      },
    ],
    activity: [],
    server_time: '2026-12-28T10:00:00.000Z',
  };
}

function renderShared() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[`/inspections/${INSPECTION_ID}`]}>
        <Routes>
          <Route path="/inspections/:id" element={<SharedInspectionPage />} />
          <Route path="/auth/login" element={<div>Login page</div>} />
          <Route path="/" element={<div>Home page</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mockedRealtime.mockReturnValue({ connectionStatus: 'disconnected' });
  mockedUseAuth.mockReturnValue(
    makeAuth({ isHost: false, isAdmin: false, canEdit: false, role: 'guest' }),
  );
  mockedPreview.mockResolvedValue({
    id: INSPECTION_ID,
    vin: 'VIN-SHARE-1',
    model: 'Sedan X',
    production_line: 'Line A',
    is_archived: false,
  });
  mockedRegister.mockResolvedValue(PARTICIPANT);
  mockedGuestState.mockResolvedValue(makeState());
  mockedGuestList.mockResolvedValue([]);
  mockedAuthState.mockResolvedValue(makeState());
  mockedListInspections.mockResolvedValue([]);
});

describe('SharedInspectionPage', () => {
  it('asks unauthenticated visitors only for their name and then opens the sheet', async () => {
    const user = userEvent.setup();
    mockedGuestUpdate.mockResolvedValue({
      ok: true,
      item: {
        ...makeState().items[0]!,
        status: 'ok',
        version: 2,
        updated_by_name: 'Maya Patel',
      },
    });

    renderShared();

    expect(await screen.findByText('Enter your name to continue')).toBeInTheDocument();
    expect(screen.getByText('VIN-SHARE-1')).toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();

    // Validation on empty submit
    await user.click(screen.getByRole('button', { name: /open inspection sheet/i }));
    expect(screen.getByText('Please enter a display name.')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/full name/i), 'Maya Patel');
    await user.click(screen.getByRole('button', { name: /open inspection sheet/i }));

    await waitFor(() =>
      expect(mockedRegister).toHaveBeenCalledWith({
        name: 'Maya Patel',
      }),
    );

    const row = await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    expect(screen.getByText('Maya Patel')).toBeInTheDocument();
    expect(screen.queryByText('maya@example.com')).not.toBeInTheDocument();
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(mockedGuestUpdate).toHaveBeenCalledTimes(1));
    expect(mockedGuestUpdate).toHaveBeenCalledWith(
      {
        inspectionId: INSPECTION_ID,
        itemId: ITEM_ID,
        status: 'ok',
        remarks: '',
        measurement: '',
        expectedVersion: 1,
      },
      PARTICIPANT,
    );
  });

  it('reuses a saved participant identity and supports switching via Change', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(STORAGE_KEYS.inspectionParticipant, JSON.stringify(PARTICIPANT));

    renderShared();

    expect(await screen.findByTestId('checkpoint-row-VIN_VERIFICATION')).toBeInTheDocument();
    expect(mockedPreview).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /change participant/i }));
    expect(await screen.findByText('Enter your name to continue')).toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEYS.inspectionParticipant)).toBeNull();
  });

  it('clears an invalid participant session and prompts again', async () => {
    window.localStorage.setItem(STORAGE_KEYS.inspectionParticipant, JSON.stringify(PARTICIPANT));
    mockedGuestState.mockRejectedValueOnce(
      new AppError('invalid_participant', 'Please enter your name to continue.'),
    );

    renderShared();

    expect(await screen.findByText('Enter your name to continue')).toBeInTheDocument();
    expect(screen.getByText(/session expired/i)).toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEYS.inspectionParticipant)).toBeNull();
  });

  it('renders the authenticated inspection layout directly for signed-in team members', async () => {
    mockedUseAuth.mockReturnValue(
      makeAuth({ isHost: true, role: 'admin', isAdmin: true, canEdit: true }),
    );
    renderShared();

    expect(await screen.findByTestId('checkpoint-row-VIN_VERIFICATION')).toBeInTheDocument();
    expect(mockedAuthState).toHaveBeenCalledWith(INSPECTION_ID);
    expect(mockedGuestState).not.toHaveBeenCalled();
    expect(screen.queryByText('Enter your details to continue')).not.toBeInTheDocument();
  });

  it('lets a guest participant share and delete the inspection from the shared link', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(STORAGE_KEYS.inspectionParticipant, JSON.stringify(PARTICIPANT));
    mockedGuestDelete.mockResolvedValue({ inspectionId: INSPECTION_ID, vin: 'VIN-SHARE-1' });

    renderShared();

    await screen.findByTestId('checkpoint-row-VIN_VERIFICATION');
    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^delete$/i }));
    expect(
      await screen.findByRole('heading', { name: 'Delete this inspection?' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete inspection' }));

    await waitFor(() =>
      expect(mockedGuestDelete).toHaveBeenCalledWith(INSPECTION_ID, PARTICIPANT),
    );
    expect(await screen.findByText('Inspection for VIN-SHARE-1 deleted.')).toBeInTheDocument();
  });
});
