import { getSupabase } from '@/lib/supabase';
import { AppError, isNetworkError, NETWORK_ERROR_MESSAGE } from '@/lib/errors';
import { invokeRpc, rpcErrorDetails, type RpcErrorPayload } from '@/lib/rpc';
import { isUuid } from '@/lib/utils';
import type { SessionRow } from '@/types/database';
import type {
  CreateLiveSessionResponse,
  HostSessionSummary,
  PublicSessionResponse,
  SessionActionResponse,
  SessionState,
} from '@/types/session';

const SESSION_LOAD_FALLBACK = "We couldn't load this session. Please try again.";
const SESSION_NOT_FOUND = "We couldn't find that session. It may have been removed.";

function assertRpcOk<T extends { ok: boolean }>(
  result: T,
  fallback: string,
): asserts result is T & { ok: true } {
  if (!result.ok) {
    const details = rpcErrorDetails(
      result as unknown as Partial<RpcErrorPayload>,
      fallback,
    );
    throw new AppError(details.code, details.message);
  }
}

/** Creates a `waiting` session with an immutable snapshot of the questionnaire. */
export async function createLiveSession(questionnaireId: string): Promise<CreateLiveSessionResponse['session']> {
  const result = await invokeRpc<CreateLiveSessionResponse | RpcErrorPayload>(
    'create_live_session',
    { p_questionnaire_id: questionnaireId },
    "We couldn't start a session for this questionnaire. Please try again.",
  );
  assertRpcOk(result, "We couldn't start a session for this questionnaire. Please try again.");
  return result.session;
}

/** Fetches the authoritative session snapshot for the host or a joined participant. */
export async function getSessionState(sessionId: string): Promise<SessionState> {
  if (!isUuid(sessionId)) {
    throw new AppError('session_not_found', SESSION_NOT_FOUND);
  }
  const result = await invokeRpc<SessionState | RpcErrorPayload>(
    'get_session_state',
    { p_session_id: sessionId },
    SESSION_LOAD_FALLBACK,
  );
  assertRpcOk(result, SESSION_LOAD_FALLBACK);
  return result;
}

async function sessionAction(
  fn: 'start_session' | 'pause_session' | 'resume_session' | 'end_session',
  params: Record<string, unknown>,
  fallback: string,
): Promise<SessionActionResponse> {
  const result = await invokeRpc<SessionActionResponse | RpcErrorPayload>(fn, params, fallback);
  assertRpcOk(result, fallback);
  return result;
}

export function startSession(sessionId: string): Promise<SessionActionResponse> {
  return sessionAction('start_session', { p_session_id: sessionId }, "We couldn't start the session. Please try again.");
}

export function pauseSession(sessionId: string): Promise<SessionActionResponse> {
  return sessionAction('pause_session', { p_session_id: sessionId }, "We couldn't pause the session. Please try again.");
}

export function resumeSession(sessionId: string): Promise<SessionActionResponse> {
  return sessionAction('resume_session', { p_session_id: sessionId }, "We couldn't resume the session. Please try again.");
}

export function endSession(sessionId: string, asCancelled = false): Promise<SessionActionResponse> {
  return sessionAction(
    'end_session',
    { p_session_id: sessionId, p_as_cancelled: asCancelled },
    asCancelled ? "We couldn't cancel the session. Please try again." : "We couldn't end the session. Please try again.",
  );
}

/**
 * Public session metadata for the join screen. Callable without signing in.
 * Domain errors (invalid code, etc.) are returned as `{ ok: false }` payloads.
 */
export async function getPublicSession(
  code: string,
): Promise<PublicSessionResponse | RpcErrorPayload> {
  const result = await invokeRpc<PublicSessionResponse | RpcErrorPayload>(
    'get_public_session',
    { p_session_code: code },
    "We couldn't look up that session. Please try again.",
  );
  return result;
}

function mapSessionRow(row: SessionRow): HostSessionSummary {
  return {
    id: row.id,
    questionnaireId: row.questionnaire_id,
    sessionCode: row.session_code,
    title: row.title,
    questionnaireTitle: row.questionnaire_title,
    status: row.status,
    totalQuestions: row.total_questions,
    currentQuestionOrder: row.current_question_order,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

/**
 * Sessions hosted by the current user (newest first). Used by the dashboard's
 * recent-sessions and per-questionnaire history views.
 */
export async function listHostSessions(limit = 50): Promise<HostSessionSummary[]> {
  const { data, error } = await getSupabase()
    .from('sessions')
    .select(
      'id, questionnaire_id, session_code, title, questionnaire_title, status, current_question_order, total_questions, started_at, completed_at, created_at',
    )
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    if (isNetworkError(error)) throw new AppError('network_error', NETWORK_ERROR_MESSAGE);
    throw new AppError('request_failed', "We couldn't load your sessions. Please try again.");
  }

  return ((data ?? []) as unknown as SessionRow[]).map(mapSessionRow);
}
