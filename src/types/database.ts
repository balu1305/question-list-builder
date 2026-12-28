/**
 * Row shapes for the tables the frontend reads directly through the Supabase
 * Data API (protected by Row Level Security). Everything else flows through
 * the PostgreSQL RPC functions and is typed in `session.ts` / `response.ts`.
 */

export type SessionStatus = 'waiting' | 'active' | 'paused' | 'completed' | 'cancelled';

export type UserRole = 'admin' | 'inspector' | 'viewer' | 'guest';

export interface ProfileRow {
  id: string;
  display_name: string;
  role?: UserRole;
  created_at: string;
  updated_at: string;
}

export interface QuestionnaireRow {
  id: string;
  host_id: string;
  title: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface QuestionRow {
  id: string;
  questionnaire_id: string;
  question_text: string;
  helper_text: string | null;
  display_order: number;
  created_at: string;
  updated_at: string;
}

export interface SessionRow {
  id: string;
  questionnaire_id: string | null;
  host_id: string;
  session_code: string;
  title: string;
  questionnaire_title: string;
  status: SessionStatus;
  current_question_order: number;
  total_questions: number;
  state_version: number;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Base shape returned by every RPC: `{ ok: true, ... }` or `{ ok: false, error_code, message }`. */
export interface RpcErrorResult {
  ok: false;
  error_code: string;
  message: string;
}

export interface RpcSuccessResult {
  ok: true;
}
