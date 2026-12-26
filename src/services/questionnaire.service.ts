import { getSupabase } from '@/lib/supabase';
import { AppError, isNetworkError, NETWORK_ERROR_MESSAGE } from '@/lib/errors';
import { invokeRpc, rpcErrorDetails } from '@/lib/rpc';
import { LIVE_SESSION_STATUSES } from '@/lib/constants';
import { isUuid } from '@/lib/utils';
import type {
  QuestionRow,
  QuestionnaireRow,
} from '@/types/database';
import type {
  DuplicateQuestionnaireResult,
  Question,
  Questionnaire,
  QuestionnaireInput,
  QuestionnaireSummary,
  SaveQuestionnaireResult,
} from '@/types/questionnaire';

const QUESTIONNAIRE_NOT_FOUND = "We couldn't find that questionnaire. It may have been deleted.";

function translateQueryError(error: unknown, fallback: string): AppError {
  if (isNetworkError(error)) return new AppError('network_error', NETWORK_ERROR_MESSAGE);
  return new AppError('request_failed', fallback);
}

interface QuestionnaireListRow extends QuestionnaireRow {
  questions?: Array<{ id: string }> | null;
}

/**
 * All questionnaires owned by the signed-in host, newest activity first.
 * Questions are embedded only to count them; row visibility is enforced by RLS.
 */
export async function listQuestionnaires(): Promise<QuestionnaireSummary[]> {
  const supabase = getSupabase();
  const [questionnairesResult, sessionsResult] = await Promise.all([
    supabase
      .from('questionnaires')
      .select('id, title, description, created_at, updated_at, questions(id)')
      .order('updated_at', { ascending: false }),
    supabase.from('sessions').select('questionnaire_id, status'),
  ]);

  if (questionnairesResult.error) {
    throw translateQueryError(
      questionnairesResult.error,
      "We couldn't load your questionnaires. Please try again.",
    );
  }
  if (sessionsResult.error) {
    throw translateQueryError(
      sessionsResult.error,
      "We couldn't load your sessions. Please try again.",
    );
  }

  const rows = (questionnairesResult.data ?? []) as unknown as QuestionnaireListRow[];
  const sessions = (sessionsResult.data ?? []) as Array<{
    questionnaire_id: string | null;
    status: string;
  }>;

  const liveCounts = new Map<string, number>();
  const totalCounts = new Map<string, number>();
  for (const session of sessions) {
    if (!session.questionnaire_id) continue;
    totalCounts.set(session.questionnaire_id, (totalCounts.get(session.questionnaire_id) ?? 0) + 1);
    if (LIVE_SESSION_STATUSES.includes(session.status as (typeof LIVE_SESSION_STATUSES)[number])) {
      liveCounts.set(session.questionnaire_id, (liveCounts.get(session.questionnaire_id) ?? 0) + 1);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    questionCount: Array.isArray(row.questions) ? row.questions.length : 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    liveSessionCount: liveCounts.get(row.id) ?? 0,
    totalSessionCount: totalCounts.get(row.id) ?? 0,
  }));
}

/** Loads one questionnaire (with ordered questions) or returns null if not found/owned. */
export async function getQuestionnaire(id: string): Promise<Questionnaire | null> {
  if (!isUuid(id)) return null;

  const supabase = getSupabase();
  const { data: questionnaireData, error: questionnaireError } = await supabase
    .from('questionnaires')
    .select('id, title, description, created_at, updated_at')
    .eq('id', id)
    .maybeSingle();

  if (questionnaireError) {
    throw translateQueryError(
      questionnaireError,
      "We couldn't load that questionnaire. Please try again.",
    );
  }
  if (!questionnaireData) return null;

  const row = questionnaireData as QuestionnaireRow;

  const [questionsResult, liveSessionsResult] = await Promise.all([
    supabase
      .from('questions')
      .select('id, question_text, helper_text, display_order')
      .eq('questionnaire_id', id)
      .order('display_order', { ascending: true }),
    supabase
      .from('sessions')
      .select('id', { count: 'exact', head: true })
      .eq('questionnaire_id', id)
      .in('status', LIVE_SESSION_STATUSES),
  ]);

  if (questionsResult.error) {
    throw translateQueryError(
      questionsResult.error,
      "We couldn't load the questions for this questionnaire. Please try again.",
    );
  }

  const questionRows = (questionsResult.data ?? []) as Array<
    Pick<QuestionRow, 'id' | 'question_text' | 'helper_text' | 'display_order'>
  >;

  const questions: Question[] = questionRows
    .slice()
    .sort((a, b) => a.display_order - b.display_order)
    .map((q) => ({
      id: q.id,
      question_text: q.question_text,
      helper_text: q.helper_text,
      display_order: q.display_order,
    }));

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    questions,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    liveSessionCount: liveSessionsResult.error ? 0 : (liveSessionsResult.count ?? 0),
  };
}

/**
 * Creates or replaces a questionnaire and its ordered questions atomically.
 * Existing live sessions keep their own immutable snapshots.
 */
export async function saveQuestionnaire(
  existingId: string | null,
  input: QuestionnaireInput,
): Promise<Extract<SaveQuestionnaireResult, { ok: true }>> {
  const payload = {
    p_questionnaire_id: existingId,
    p_title: input.title,
    p_description: input.description ?? null,
    p_questions: input.questions.map((question) => ({
      question_text: question.question_text,
      helper_text: question.helper_text ?? null,
    })),
  };

  try {
    const result = await invokeRpc<SaveQuestionnaireResult>(
      'save_questionnaire',
      payload,
      "We couldn't save your questionnaire. Please try again.",
    );
    if (!result.ok) {
      const details = rpcErrorDetails(result, "We couldn't save your questionnaire. Please try again.");
      throw new AppError(details.code, details.message);
    }
    return result;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('save_failed', "We couldn't save your questionnaire. Please try again.");
  }
}

export async function duplicateQuestionnaire(
  id: string,
): Promise<Extract<DuplicateQuestionnaireResult, { ok: true }>> {
  const result = await invokeRpc<DuplicateQuestionnaireResult>(
    'duplicate_questionnaire',
    { p_questionnaire_id: id },
    "We couldn't duplicate that questionnaire. Please try again.",
  );
  if (!result.ok) {
    const details = rpcErrorDetails(result, "We couldn't duplicate that questionnaire. Please try again.");
    throw new AppError(details.code, details.message);
  }
  return result;
}

/** Deletes a questionnaire. Sessions created from it keep their snapshots & results. */
export async function deleteQuestionnaire(id: string): Promise<void> {
  const { data, error } = await getSupabase()
    .from('questionnaires')
    .delete()
    .eq('id', id)
    .select('id');

  if (error) {
    throw translateQueryError(error, "We couldn't delete that questionnaire. Please try again.");
  }
  if (!data || data.length === 0) {
    throw new AppError('not_found', QUESTIONNAIRE_NOT_FOUND);
  }
}
