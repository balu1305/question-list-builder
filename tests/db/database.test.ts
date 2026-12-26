/**
 * End-to-end database tests against a real PostgreSQL instance:
 *  - business logic (questionnaires, sessions, joins, submissions, host controls)
 *  - first-submission-wins concurrency
 *  - RLS / privilege / credential security
 *  - Realtime Authorization policies
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import {
  type DbActor,
  type TestDatabase,
  adminRpc,
  createAnonUser,
  createHost,
  rpc,
  startDatabase,
} from './harness';

let db: TestDatabase;
let actors: DbActor[] = [];

async function actor(uid: string | null, role: 'authenticated' | 'anon' = 'authenticated'): Promise<DbActor> {
  const a = await db.actor(uid, role);
  actors.push(a);
  return a;
}

async function newHost(label = 'host'): Promise<{ id: string; actor: DbActor }> {
  const id = await createHost(db, `${label}-${randomUUID()}@example.com`, `Host ${label}`);
  return { id, actor: await actor(id) };
}

interface QuestionInput {
  question_text: string;
  helper_text?: string | null;
}

async function saveQuestionnaire(
  host: DbActor,
  title: string,
  questions: QuestionInput[],
  id: string | null = null,
  description: string | null = null,
): Promise<string> {
  const result = await rpc<{ ok: boolean; questionnaire_id?: string; error_code?: string }>(
    host,
    'save_questionnaire',
    [id, title, description, JSON.stringify(questions)],
  );
  expect(result.ok, `save_questionnaire failed: ${result.error_code}`).toBe(true);
  return result.questionnaire_id as string;
}

async function createWaitingSession(host: DbActor, questions: string[]): Promise<{
  questionnaireId: string;
  sessionId: string;
  code: string;
}> {
  const questionnaireId = await saveQuestionnaire(
    host,
    `Questionnaire ${randomUUID().slice(0, 8)}`,
    questions.map((question_text) => ({ question_text })),
  );
  const result = await rpc<{
    ok: boolean;
    session: { id: string; session_code: string; status: string };
    error_code?: string;
  }>(host, 'create_live_session', [questionnaireId]);
  expect(result.ok, `create_live_session failed: ${result.error_code}`).toBe(true);
  return { questionnaireId, sessionId: result.session.id, code: result.session.session_code };
}

interface JoinedParticipant {
  uid: string;
  actor: DbActor;
  participantId: string;
  credential: string;
  name: string;
}

async function joinParticipant(
  sessionCode: string,
  name: string,
): Promise<JoinedParticipant> {
  const uid = await createAnonUser(db);
  const a = await actor(uid);
  const result = await rpc<{
    ok: boolean;
    error_code?: string;
    identity_credential?: string;
    participant?: { id: string; display_name: string };
  }>(a, 'join_session', [sessionCode, name]);
  expect(result.ok, `join_session failed: ${result.error_code}`).toBe(true);
  return {
    uid,
    actor: a,
    participantId: result.participant!.id,
    credential: result.identity_credential!,
    name: result.participant!.display_name,
  };
}

interface SessionState {
  ok: boolean;
  error_code?: string;
  session: {
    id: string;
    session_code: string;
    title: string;
    questionnaire_title: string;
    status: string;
    current_question_order: number;
    total_questions: number;
    state_version: number;
    is_host: boolean;
    participant_count: number;
    answered_count: number;
    started_at: string | null;
    completed_at: string | null;
  };
  current_question: {
    id: string;
    display_order: number;
    question_number: number;
    question_text: string;
    helper_text: string | null;
  } | null;
  history: Array<{
    id: string;
    session_question_id: string;
    question_order: number;
    question_text: string;
    answer_text: string;
    participant_id: string;
    participant_name: string;
    submitted_at: string;
  }>;
  participants: Array<{ id: string; display_name: string; joined_at: string; last_seen_at: string }> | null;
}

interface SubmitResult {
  ok: boolean;
  error_code?: string;
  message?: string;
  response_id?: string;
  accepted_answer?: string;
  submitted_by?: string;
  answered_question_order?: number;
  next_question_order?: number | null;
  next_question?: { id: string; display_order: number; question_text: string } | null;
  session_status?: string;
  state_version?: number;
  answered_by?: string;
  answer_text?: string;
}

async function sessionState(a: DbActor, sessionId: string): Promise<SessionState> {
  return rpc<SessionState>(a, 'get_session_state', [sessionId]);
}

async function submit(
  p: JoinedParticipant,
  sessionId: string,
  sessionQuestionId: string,
  answer: string,
  opts: Partial<{ participantId: string; credential: string }> = {},
): Promise<SubmitResult> {
  return rpc<SubmitResult>(p.actor, 'submit_answer', [
    sessionId,
    opts.participantId ?? p.participantId,
    answer,
    opts.credential ?? p.credential,
    sessionQuestionId,
  ]);
}

beforeAll(async () => {
  db = await startDatabase();
});

afterEach(async () => {
  const toRelease = actors;
  actors = [];
  for (const a of toRelease) {
    await a.release();
  }
});

afterAll(async () => {
  await db.stop();
});

// ============================================================================
// Questionnaires & snapshots
// ============================================================================
describe('questionnaires and question snapshots', () => {
  it('validates inputs, orders questions, and supports duplicate', async () => {
    const host = await newHost('author');

    const emptyTitle = await rpc<{ ok: boolean; error_code: string }>(host.actor, 'save_questionnaire', [
      null,
      '   ',
      null,
      JSON.stringify([{ question_text: 'Q1' }]),
    ]);
    expect(emptyTitle).toMatchObject({ ok: false, error_code: 'invalid_title' });

    const noQuestions = await rpc<{ ok: boolean; error_code: string }>(host.actor, 'save_questionnaire', [
      null,
      'No questions',
      null,
      JSON.stringify([]),
    ]);
    expect(noQuestions).toMatchObject({ ok: false, error_code: 'questions_required' });

    const blankQuestion = await rpc<{ ok: boolean; error_code: string }>(host.actor, 'save_questionnaire', [
      null,
      'Blank question',
      null,
      JSON.stringify([{ question_text: 'Q1' }, { question_text: '   ' }]),
    ]);
    expect(blankQuestion).toMatchObject({ ok: false, error_code: 'question_text_required' });

    const tooLong = await rpc<{ ok: boolean; error_code: string }>(host.actor, 'save_questionnaire', [
      null,
      'Too long',
      null,
      JSON.stringify([{ question_text: 'x'.repeat(501) }]),
    ]);
    expect(tooLong).toMatchObject({ ok: false, error_code: 'question_text_too_long' });

    const id = await saveQuestionnaire(
      host.actor,
      '  Team Kickoff  ',
      [
        { question_text: '  First question?  ', helper_text: '  Be specific  ' },
        { question_text: 'Second question?' },
        { question_text: 'Third question?' },
      ],
      null,
      '  Warm-up  ',
    );

    const stored = await host.actor.query(
      `select title, description from public.questionnaires where id = $1`,
      [id],
    );
    expect(stored.rows[0]).toEqual({ title: 'Team Kickoff', description: 'Warm-up' });

    const questions = await host.actor.query(
      `select question_text, helper_text, display_order from public.questions where questionnaire_id = $1 order by display_order`,
      [id],
    );
    expect(questions.rows).toEqual([
      { question_text: 'First question?', helper_text: 'Be specific', display_order: 1 },
      { question_text: 'Second question?', helper_text: null, display_order: 2 },
      { question_text: 'Third question?', helper_text: null, display_order: 3 },
    ]);

    // Update replaces + normalizes order.
    await saveQuestionnaire(
      host.actor,
      'Team Kickoff v2',
      [{ question_text: 'Only question now?' }],
      id,
      null,
    );
    const updated = await host.actor.query(
      `select question_text, display_order from public.questions where questionnaire_id = $1 order by display_order`,
      [id],
    );
    expect(updated.rows).toEqual([{ question_text: 'Only question now?', display_order: 1 }]);

    const duplicate = await rpc<{ ok: boolean; questionnaire_id: string }>(
      host.actor,
      'duplicate_questionnaire',
      [id],
    );
    expect(duplicate.ok).toBe(true);
    const copy = await host.actor.query(
      `select title from public.questionnaires where id = $1`,
      [duplicate.questionnaire_id],
    );
    expect(copy.rows[0].title).toBe('Team Kickoff v2 (copy)');
    const copyQuestions = await host.actor.query(
      `select question_text from public.questions where questionnaire_id = $1`,
      [duplicate.questionnaire_id],
    );
    expect(copyQuestions.rows).toEqual([{ question_text: 'Only question now?' }]);
  });

  it('creates a session snapshot that is unaffected by later questionnaire edits', async () => {
    const host = await newHost('snapshot');
    const { questionnaireId, sessionId } = await createWaitingSession(host.actor, [
      'Original Q1',
      'Original Q2',
    ]);

    expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);

    // Edit the original questionnaire after the session was created.
    await saveQuestionnaire(
      host.actor,
      'Completely rewritten',
      [{ question_text: 'Rewritten Q1' }],
      questionnaireId,
    );

    const snapshot = await host.actor.query(
      `select question_text, display_order from public.session_questions where session_id = $1 order by display_order`,
      [sessionId],
    );
    expect(snapshot.rows).toEqual([
      { question_text: 'Original Q1', display_order: 1 },
      { question_text: 'Original Q2', display_order: 2 },
    ]);

    await rpc(host.actor, 'start_session', [sessionId]);
    const p = await joinParticipant(
      (await sessionState(host.actor, sessionId)).session.session_code,
      'Reader',
    );
    const state = await sessionState(p.actor, sessionId);
    expect(state.ok).toBe(true);
    expect(state.current_question?.question_text).toBe('Original Q1');
    expect(state.session.title).toMatch(/^Questionnaire /);
    expect(state.session.questionnaire_title).toBe(state.session.title);
  });

  it('deleting a questionnaire keeps sessions, snapshots and results intact', async () => {
    const host = await newHost('delete-q');
    const { questionnaireId, sessionId, code } = await createWaitingSession(host.actor, ['Q1']);
    await rpc(host.actor, 'start_session', [sessionId]);
    const p = await joinParticipant(code, 'Solver');
    const stateBefore = await sessionState(host.actor, sessionId);
    const result = await submit(p, sessionId, stateBefore.current_question!.id, 'The answer');
    expect(result.ok).toBe(true);

    const deleted = await host.actor.query(`delete from public.questionnaires where id = $1 returning id`, [
      questionnaireId,
    ]);
    expect(deleted.rowCount).toBe(1);

    const stateAfter = await sessionState(host.actor, sessionId);
    expect(stateAfter.ok).toBe(true);
    expect(stateAfter.session.status).toBe('completed');
    expect(stateAfter.history).toHaveLength(1);
    expect(stateAfter.history[0].answer_text).toBe('The answer');
    expect(stateAfter.session.questionnaire_title).toContain('Questionnaire');
  });
});

// ============================================================================
// Joining
// ============================================================================
describe('join_session', () => {
  it('validates code & name, reconnects securely, and enforces access', async () => {
    const host = await newHost('join');
    const { sessionId, code } = await createWaitingSession(host.actor, ['Q1', 'Q2']);

    const unknown = await (async () => {
      const a = await actor(await createAnonUser(db));
      return rpc<{ ok: boolean; error_code: string }>(a, 'join_session', ['ZZZZZZ', 'Nobody']);
    })();
    expect(unknown).toMatchObject({ ok: false, error_code: 'session_not_found' });

    const invalidCode = await (async () => {
      const a = await actor(await createAnonUser(db));
      return rpc<{ ok: boolean; error_code: string }>(a, 'join_session', ['abc', 'Nobody']);
    })();
    expect(invalidCode).toMatchObject({ ok: false, error_code: 'session_not_found' });

    const publicInfo = await (async () => {
      const a = await actor(null, 'anon');
      return rpc<{ ok: boolean; session: { title: string; status: string; joinable: boolean } }>(
        a,
        'get_public_session',
        [code.toLowerCase()],
      );
    })();
    expect(publicInfo.ok).toBe(true);
    expect(publicInfo.session).toMatchObject({ status: 'waiting', joinable: true });

    const emptyName = await (async () => {
      const a = await actor(await createAnonUser(db));
      return rpc<{ ok: boolean; error_code: string }>(a, 'join_session', [code, '   ']);
    })();
    expect(emptyName).toMatchObject({ ok: false, error_code: 'display_name_required' });

    const longName = await (async () => {
      const a = await actor(await createAnonUser(db));
      return rpc<{ ok: boolean; error_code: string }>(a, 'join_session', [code, 'x'.repeat(41)]);
    })();
    expect(longName).toMatchObject({ ok: false, error_code: 'display_name_too_long' });

    // Anonymous (not signed in) users cannot join; only authenticated JWTs can.
    const anonActor = await actor(null, 'anon');
    await expect(rpc(anonActor, 'join_session', [code, 'Anon'])).rejects.toThrow(/permission denied/i);

    // Register a participant with messy whitespace.
    const uid = await createAnonUser(db);
    const p1 = await actor(uid);
    const firstJoin = await rpc<{
      ok: boolean;
      reconnected: boolean;
      identity_credential: string;
      participant: { id: string; display_name: string; session_id: string };
    }>(p1, 'join_session', [code.toLowerCase(), '  Alice   Smith  ']);
    expect(firstJoin.ok).toBe(true);
    expect(firstJoin.reconnected).toBe(false);
    expect(firstJoin.participant.display_name).toBe('Alice Smith');
    expect(firstJoin.identity_credential).toMatch(/^[0-9a-f]{64}$/);

    // Only the hash is stored.
    const stored = await db.pool.query(
      `select identity_token_hash, auth_user_id from public.participants where id = $1`,
      [firstJoin.participant.id],
    );
    expect(stored.rows[0].identity_token_hash).toBe(
      createHash('sha256').update(firstJoin.identity_credential).digest('hex'),
    );
    expect(stored.rows[0].identity_token_hash).not.toBe(firstJoin.identity_credential);

    // Duplicate names (case-insensitive) are rejected for other users.
    const dupActor = await actor(await createAnonUser(db));
    const dupName = await rpc<{ ok: boolean; error_code: string }>(dupActor, 'join_session', [
      code,
      'alice smith',
    ]);
    expect(dupName).toMatchObject({ ok: false, error_code: 'display_name_taken' });

    // Same browser (same auth user) reconnects to the SAME participant record
    // and gets a rotated credential (old credential is invalidated).
    const rejoin = await rpc<{
      ok: boolean;
      reconnected: boolean;
      identity_credential: string;
      participant: { id: string; display_name: string };
    }>(p1, 'join_session', [code, 'Different Name']);
    expect(rejoin.ok).toBe(true);
    expect(rejoin.reconnected).toBe(true);
    expect(rejoin.participant.id).toBe(firstJoin.participant.id);
    expect(rejoin.participant.display_name).toBe('Alice Smith');
    expect(rejoin.identity_credential).not.toBe(firstJoin.identity_credential);

    const count = await db.pool.query(
      `select count(*)::int as c from public.participants where session_id = $1`,
      [sessionId],
    );
    expect(count.rows[0].c).toBe(1);

    // Participant's snapshot view: no participant list, no secrets.
    const state = await sessionState(p1, sessionId);
    expect(state.ok).toBe(true);
    expect(state.participants).toBeNull();
    expect(state.session.participant_count).toBe(1);
    const serialized = JSON.stringify(state);
    expect(serialized).not.toContain(firstJoin.identity_credential);
    expect(serialized).not.toContain(rejoin.identity_credential);
    expect(serialized).not.toContain('identity_token_hash');
    expect(serialized).not.toContain('auth_user_id');
    expect(serialized).not.toContain(uid);

    // Host sees participant list (safe fields only).
    const hostState = await sessionState(host.actor, sessionId);
    expect(hostState.participants).toHaveLength(1);
    expect(hostState.participants![0].display_name).toBe('Alice Smith');
    const hostSerialized = JSON.stringify(hostState);
    expect(hostSerialized).not.toContain(rejoin.identity_credential);
    expect(hostSerialized).not.toContain('identity_token_hash');

    // Outsider participants cannot read another session.
    const outsider = await actor(await createAnonUser(db));
    expect(await sessionState(outsider, sessionId)).toMatchObject({ ok: false, error_code: 'forbidden' });
  });

  it('allows late joins while active/paused and rejects completed/cancelled sessions', async () => {
    const host = await newHost('join-status');
    const waiting = await createWaitingSession(host.actor, ['Q1']);

    await rpc(host.actor, 'start_session', [waiting.sessionId]);
    const late = await joinParticipant(waiting.code, 'Late Comer');
    expect((await sessionState(late.actor, waiting.sessionId)).ok).toBe(true);

    await rpc(host.actor, 'pause_session', [waiting.sessionId]);
    const duringPause = await joinParticipant(waiting.code, 'Paused Joiner');
    expect(duringPause.participantId).toBeTruthy();

    await rpc(host.actor, 'end_session', [waiting.sessionId, false]);
    const afterComplete = await actor(await createAnonUser(db));
    expect(await rpc(afterComplete, 'join_session', [waiting.code, 'Too Late'])).toMatchObject({
      ok: false,
      error_code: 'session_completed',
    });

    const toCancel = await createWaitingSession(host.actor, ['Q1']);
    await rpc(host.actor, 'end_session', [toCancel.sessionId, true]);
    const afterCancel = await actor(await createAnonUser(db));
    expect(await rpc(afterCancel, 'join_session', [toCancel.code, 'Too Late'])).toMatchObject({
      ok: false,
      error_code: 'session_cancelled',
    });
    const publicInfo = await (async () => {
      const a = await actor(null, 'anon');
      return rpc<{ ok: boolean; session: { joinable: boolean; status: string } }>(
        a,
        'get_public_session',
        [toCancel.code],
      );
    })();
    expect(publicInfo.session).toMatchObject({ joinable: false, status: 'cancelled' });
  });
});

// ============================================================================
// Submission & progression
// ============================================================================
describe('submit_answer', () => {
  it('enforces validation, accepts only one answer per question, advances and completes', async () => {
    const host = await newHost('flow');
    const { sessionId, code } = await createWaitingSession(host.actor, ['First Q', 'Second Q']);
    await rpc(host.actor, 'start_session', [sessionId]);

    const p1 = await joinParticipant(code, 'Alice');
    const p2 = await joinParticipant(code, 'Bob');

    const initial = await sessionState(host.actor, sessionId);
    expect(initial.session.status).toBe('active');
    expect(initial.current_question?.question_text).toBe('First Q');
    const q1 = initial.current_question!.id;
    const versionBefore = initial.session.state_version;

    // Validation errors.
    expect(await submit(p1, sessionId, q1, '   ')).toMatchObject({ ok: false, error_code: 'empty_answer' });
    expect(await submit(p1, sessionId, q1, 'x'.repeat(5001))).toMatchObject({
      ok: false,
      error_code: 'answer_too_long',
    });
    expect(await submit(p1, sessionId, q1, 'Answer', { credential: 'a'.repeat(64) })).toMatchObject({
      ok: false,
      error_code: 'invalid_credential',
    });
    expect(await submit(p1, sessionId, q1, 'Answer', { participantId: randomUUID() })).toMatchObject({
      ok: false,
      error_code: 'invalid_participant',
    });
    // P2 cannot submit using P1's participant id, even with P2's own credential.
    expect(await submit(p2, sessionId, q1, 'Spoof', { participantId: p1.participantId })).toMatchObject({
      ok: false,
      error_code: 'invalid_credential',
    });
    // Random question id.
    expect(await submit(p1, sessionId, randomUUID(), 'Answer')).toMatchObject({
      ok: false,
      error_code: 'invalid_question',
    });

    // No rejected submission created a response or moved the session.
    const untouched = await sessionState(host.actor, sessionId);
    expect(untouched.history).toHaveLength(0);
    expect(untouched.session.current_question_order).toBe(1);
    expect(untouched.session.state_version).toBe(versionBefore);

    // First valid submission wins.
    const accepted = await submit(p1, sessionId, q1, '  First answer  ');
    expect(accepted).toMatchObject({
      ok: true,
      accepted_answer: 'First answer',
      submitted_by: 'Alice',
      answered_question_order: 1,
      next_question_order: 2,
      session_status: 'active',
      next_question: { display_order: 2, question_text: 'Second Q' },
    });
    expect(accepted.response_id).toBeTruthy();
    expect(accepted.state_version).toBe(versionBefore + 1);

    // Losing submission on the SAME question is rejected with the winner's name.
    const late = await submit(p2, sessionId, q1, 'Too late');
    expect(late).toMatchObject({
      ok: false,
      error_code: 'question_already_answered',
      answered_by: 'Alice',
      answer_text: 'First answer',
    });

    // Double-submit by the winner is also rejected.
    expect(await submit(p1, sessionId, q1, 'Again')).toMatchObject({
      ok: false,
      error_code: 'question_already_answered',
      answered_by: 'Alice',
    });

    const mid = await sessionState(p2.actor, sessionId);
    expect(mid.current_question?.question_text).toBe('Second Q');
    expect(mid.history).toHaveLength(1);
    expect(mid.history[0]).toMatchObject({
      question_order: 1,
      question_text: 'First Q',
      answer_text: 'First answer',
      participant_name: 'Alice',
      participant_id: p1.participantId,
    });
    expect(Date.parse(mid.history[0].submitted_at)).not.toBeNaN();
    expect(Date.parse(mid.history[0].submitted_at)).toBeLessThanOrEqual(Date.now());

    // Submitting with the stale first-question id must NOT answer question 2.
    const stale = await submit(p2, sessionId, q1, 'Trying to answer Q2 with Q1 id');
    expect(stale).toMatchObject({ ok: false, error_code: 'question_already_answered' });
    expect((await sessionState(host.actor, sessionId)).session.current_question_order).toBe(2);

    // Bob answers the final question -> completed.
    const final = await submit(p2, sessionId, mid.current_question!.id, 'Second answer');
    expect(final).toMatchObject({
      ok: true,
      accepted_answer: 'Second answer',
      submitted_by: 'Bob',
      answered_question_order: 2,
      next_question_order: null,
      next_question: null,
      session_status: 'completed',
    });
    expect(final.state_version).toBe(versionBefore + 2);

    const done = await sessionState(host.actor, sessionId);
    expect(done.session.status).toBe('completed');
    expect(done.session.current_question_order).toBe(3);
    expect(done.session.answered_count).toBe(2);
    expect(done.session.completed_at).toBeTruthy();
    expect(done.current_question).toBeNull();
    expect(done.history).toHaveLength(2);

    // Further submissions are rejected after completion.
    expect(await submit(p1, sessionId, mid.current_question!.id, 'After end')).toMatchObject({
      ok: false,
      error_code: 'question_already_answered',
    });

    // Database invariants.
    const rows = await db.pool.query(
      `select count(*)::int as c from public.responses where session_id = $1`,
      [sessionId],
    );
    expect(rows.rows[0].c).toBe(2);

    // Realtime notifications were produced for the session topic.
    const broadcasts = await db.pool.query(
      `select event, topic, "private", payload from realtime.messages where topic = $1 order by id`,
      [`session:${sessionId}`],
    );
    const eventNames = broadcasts.rows.map((r) => r.event);
    expect(eventNames).toContain('answer_submitted');
    expect(eventNames).toContain('session_completed');
    expect(broadcasts.rows.every((r) => r.private === true)).toBe(true);
    const answerBroadcast = broadcasts.rows.find((r) => r.event === 'answer_submitted');
    expect(answerBroadcast.payload).toMatchObject({
      type: 'answer_submitted',
      session_id: sessionId,
      participant_name: 'Alice',
      status: 'active',
    });
    // Broadcast payloads never contain participant credentials or secrets.
    expect(JSON.stringify(broadcasts.rows)).not.toContain(p1.credential);
    expect(JSON.stringify(broadcasts.rows)).not.toContain('identity_token_hash');
  });

  it('rejects submissions when waiting, paused, or ended by the host', async () => {
    const host = await newHost('states');
    const { sessionId, code } = await createWaitingSession(host.actor, ['Q1', 'Q2']);
    const p = await joinParticipant(code, 'Waiter');

    // Waiting: session_questions exist, but current question is not answerable.
    const waitingState = await sessionState(host.actor, sessionId);
    const q1 = waitingState.current_question!.id;
    expect(await submit(p, sessionId, q1, 'Too early')).toMatchObject({
      ok: false,
      error_code: 'session_not_started',
    });

    await rpc(host.actor, 'start_session', [sessionId]);
    await rpc(host.actor, 'pause_session', [sessionId]);
    const pauseState = await sessionState(p.actor, sessionId);
    expect(pauseState.session.status).toBe('paused');
    expect(pauseState.current_question?.id).toBe(q1);
    expect(await submit(p, sessionId, q1, 'While paused')).toMatchObject({
      ok: false,
      error_code: 'session_paused',
    });

    // Resume keeps the same question.
    await rpc(host.actor, 'resume_session', [sessionId]);
    const resumed = await sessionState(p.actor, sessionId);
    expect(resumed.session.status).toBe('active');
    expect(resumed.current_question?.id).toBe(q1);
    const accepted = await submit(p, sessionId, q1, 'Now allowed');
    expect(accepted.ok).toBe(true);

    // Host ends session before Q2 is answered.
    const endResult = await rpc<{ ok: boolean; status: string }>(host.actor, 'end_session', [
      sessionId,
      false,
    ]);
    expect(endResult).toMatchObject({ ok: true, status: 'completed' });

    const q2 = (await sessionState(host.actor, sessionId)).current_question!.id;
    expect(await submit(p, sessionId, q2, 'After host ended')).toMatchObject({
      ok: false,
      error_code: 'session_completed',
    });
    const finalState = await sessionState(host.actor, sessionId);
    expect(finalState.session.answered_count).toBe(1);
    expect(finalState.history).toHaveLength(1);
    expect(finalState.session.current_question_order).toBe(2);
    expect(finalState.current_question?.id).toBe(q2);
  });
});

// ============================================================================
// Concurrency
// ============================================================================
describe('concurrency (first submission wins)', () => {
  it('accepts exactly one of 10 near-simultaneous submissions and advances exactly once', async () => {
    const host = await newHost('race');
    const { sessionId, code } = await createWaitingSession(host.actor, ['Race Q1', 'Race Q2', 'Race Q3']);
    await rpc(host.actor, 'start_session', [sessionId]);

    const participants: JoinedParticipant[] = [];
    for (let i = 0; i < 10; i += 1) {
      participants.push(await joinParticipant(code, `Racer ${i + 1}`));
    }

    for (let q = 1; q <= 3; q += 1) {
      const before = await sessionState(host.actor, sessionId);
      const questionId = before.current_question!.id;
      const versionBefore = before.session.state_version;

      const results = await Promise.all(
        participants.map((p, index) =>
          submit(p, sessionId, questionId, `Answer from racer ${index + 1} for Q${q}`),
        ),
      );

      const winners = results.filter((r) => r.ok);
      const losers = results.filter((r) => !r.ok);
      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(9);
      expect(losers.every((r) => r.error_code === 'question_already_answered')).toBe(true);

      const winnerName = winners[0].submitted_by!;
      expect(losers.every((r) => r.answered_by === winnerName)).toBe(true);

      const after = await sessionState(host.actor, sessionId);
      expect(after.session.state_version).toBe(versionBefore + 1);
      expect(after.session.answered_count).toBe(q);
      expect(after.history).toHaveLength(q);
      expect(after.history[q - 1].participant_name).toBe(winnerName);

      if (q < 3) {
        expect(after.session.status).toBe('active');
        expect(after.session.current_question_order).toBe(q + 1);
        expect(after.current_question?.display_order).toBe(q + 1);
      } else {
        expect(after.session.status).toBe('completed');
        expect(after.session.current_question_order).toBe(4);
        expect(after.current_question).toBeNull();
      }

      const rows = await db.pool.query(
        `select count(*)::int as c from public.responses where session_id = $1 and session_question_id = $2`,
        [sessionId, questionId],
      );
      expect(rows.rows[0].c).toBe(1);

      // Every participant sees the identical authoritative state.
      const snapshots = await Promise.all(participants.map((p) => sessionState(p.actor, sessionId)));
      for (const snapshot of snapshots) {
        expect(snapshot.session.status).toBe(after.session.status);
        expect(snapshot.session.current_question_order).toBe(after.session.current_question_order);
        expect(snapshot.session.state_version).toBe(after.session.state_version);
        expect(snapshot.history).toEqual(after.history);
      }
    }

    const total = await db.pool.query(
      `select count(*)::int as c from public.responses where session_id = $1`,
      [sessionId],
    );
    expect(total.rows[0].c).toBe(3);
  });

  it('handles a double-submit by the same participant and a paused-in-the-middle race', async () => {
    const host = await newHost('double');
    const { sessionId, code } = await createWaitingSession(host.actor, ['Q1', 'Q2', 'Q3']);
    await rpc(host.actor, 'start_session', [sessionId]);
    const p = await joinParticipant(code, 'Double Clicker');
    const q1 = (await sessionState(host.actor, sessionId)).current_question!.id;

    const [a, b] = await Promise.all([
      submit(p, sessionId, q1, 'First click'),
      submit(p, sessionId, q1, 'Second click'),
    ]);
    expect([a, b].filter((r) => r.ok)).toHaveLength(1);
    expect([a, b].filter((r) => !r.ok)).toHaveLength(1);
    expect([a, b].find((r) => !r.ok)?.error_code).toBe('question_already_answered');

    // Host pause racing with an answer: either the pause lands first (submit is
    // rejected with session_paused) or the answer lands first (accepted, and the
    // pause applies to the next question). Either way the session ends paused.
    const q2 = (await sessionState(host.actor, sessionId)).current_question!.id;
    const [submitResult, pauseResult] = await Promise.all([
      submit(p, sessionId, q2, 'Racing answer'),
      rpc<{ ok: boolean; status: string }>(host.actor, 'pause_session', [sessionId]),
    ]);
    expect(pauseResult).toMatchObject({ ok: true, status: 'paused' });

    const state = await sessionState(host.actor, sessionId);
    if (submitResult.ok) {
      expect(state.session.answered_count).toBe(2);
      expect(state.session.status).toBe('paused');
      expect(state.session.current_question_order).toBe(3);
      expect(state.current_question?.display_order).toBe(3);
    } else {
      expect(submitResult.error_code).toBe('session_paused');
      expect(state.session.answered_count).toBe(1);
      expect(state.session.current_question_order).toBe(2);
      expect(state.session.status).toBe('paused');
      expect(state.current_question?.id).toBe(q2);
    }
    const rows = await db.pool.query(
      `select count(*)::int as c from public.responses where session_id = $1 and session_question_id = $2`,
      [sessionId, q2],
    );
    expect(rows.rows[0].c).toBe(submitResult.ok ? 1 : 0);
  });
});

// ============================================================================
// Host controls & authorization
// ============================================================================
describe('host controls and authorization', () => {
  it('only the host can start, pause, resume or end a session', async () => {
    const hostA = await newHost('owner');
    const hostB = await newHost('intruder');
    const { sessionId, code } = await createWaitingSession(hostA.actor, ['Q1']);
    const p = await joinParticipant(code, 'Participant');

    for (const intruder of [hostB.actor, p.actor]) {
      expect(await rpc(intruder, 'start_session', [sessionId])).toMatchObject({
        ok: false,
        error_code: 'forbidden',
      });
      expect(await rpc(intruder, 'pause_session', [sessionId])).toMatchObject({
        ok: false,
        error_code: 'forbidden',
      });
      expect(await rpc(intruder, 'resume_session', [sessionId])).toMatchObject({
        ok: false,
        error_code: 'forbidden',
      });
      expect(await rpc(intruder, 'end_session', [sessionId, false])).toMatchObject({
        ok: false,
        error_code: 'forbidden',
      });
    }
    // A different host cannot read the session; a joined participant can.
    expect(await sessionState(hostB.actor, sessionId)).toMatchObject({
      ok: false,
      error_code: 'forbidden',
    });
    expect(await sessionState(p.actor, sessionId)).toMatchObject({ ok: true });

    // B cannot start A's questionnaire either.
    const bQuestionnaire = await saveQuestionnaire(hostA.actor, 'A only', [{ question_text: 'Q' }]);
    expect(await rpc(hostB.actor, 'create_live_session', [bQuestionnaire])).toMatchObject({
      ok: false,
      error_code: 'questionnaire_not_found',
    });
    expect(await rpc(hostA.actor, 'create_live_session', [bQuestionnaire])).toMatchObject({ ok: true });

    // None of the denied attempts changed the session.
    const stillWaiting = await sessionState(hostA.actor, sessionId);
    expect(stillWaiting.session.status).toBe('waiting');
    expect(stillWaiting.session.current_question_order).toBe(1);
    expect(stillWaiting.history).toHaveLength(0);

    // Idempotent start / pause / resume / end and invalid transitions.
    expect(await rpc(hostA.actor, 'pause_session', [sessionId])).toMatchObject({
      ok: false,
      error_code: 'invalid_state',
    });
    expect(await rpc(hostA.actor, 'resume_session', [sessionId])).toMatchObject({
      ok: false,
      error_code: 'invalid_state',
    });
    const started = await rpc<{ ok: boolean; state_version: number }>(hostA.actor, 'start_session', [
      sessionId,
    ]);
    expect(started.ok).toBe(true);
    const startedAgain = await rpc<{ ok: boolean; state_version: number }>(hostA.actor, 'start_session', [
      sessionId,
    ]);
    expect(startedAgain.state_version).toBe(started.state_version);

    const paused = await rpc<{ ok: boolean; state_version: number }>(hostA.actor, 'pause_session', [
      sessionId,
    ]);
    expect(paused.ok).toBe(true);
    const pausedAgain = await rpc<{ ok: boolean; state_version: number }>(hostA.actor, 'pause_session', [
      sessionId,
    ]);
    expect(pausedAgain.state_version).toBe(paused.state_version);

    const resumed = await rpc<{ ok: boolean; state_version: number }>(hostA.actor, 'resume_session', [
      sessionId,
    ]);
    expect(resumed.ok).toBe(true);
    expect(resumed.state_version).toBe(paused.state_version + 1);

    const ended = await rpc<{ ok: boolean; status: string; state_version: number }>(
      hostA.actor,
      'end_session',
      [sessionId, false],
    );
    expect(ended).toMatchObject({ ok: true, status: 'completed' });
    const endedAgain = await rpc<{ ok: boolean; status: string; state_version: number }>(
      hostA.actor,
      'end_session',
      [sessionId, false],
    );
    expect(endedAgain.state_version).toBe(ended.state_version);

    // Start/resume/pause after completion are rejected.
    expect(await rpc(hostA.actor, 'start_session', [sessionId])).toMatchObject({
      ok: false,
      error_code: 'invalid_state',
    });
    expect(await rpc(hostA.actor, 'pause_session', [sessionId])).toMatchObject({
      ok: false,
      error_code: 'invalid_state',
    });
    expect(await rpc(hostA.actor, 'resume_session', [sessionId])).toMatchObject({
      ok: false,
      error_code: 'invalid_state',
    });

    // Unknown session / unauthenticated calls.
    expect(await rpc(hostA.actor, 'start_session', [randomUUID()])).toMatchObject({
      ok: false,
      error_code: 'session_not_found',
    });
    const anonActor = await actor(null, 'anon');
    await expect(rpc(anonActor, 'start_session', [sessionId])).rejects.toThrow(/permission denied/i);

    const events = await db.pool.query(
      `select event from realtime.messages where topic = $1 order by id`,
      [`session:${sessionId}`],
    );
    const names = events.rows.map((r) => r.event);
    expect(names).toEqual(expect.arrayContaining(['session_state_changed', 'session_paused', 'session_resumed', 'session_completed']));
  });

  it('creates unique, well-formed session codes and sets waiting -> active state', async () => {
    const host = await newHost('codes');
    const qId = await saveQuestionnaire(host.actor, 'Code test', [{ question_text: 'Q' }]);
    const codes = new Set<string>();
    for (let i = 0; i < 8; i += 1) {
      const res = await rpc<{ ok: boolean; session: { id: string; session_code: string; status: string } }>(
        host.actor,
        'create_live_session',
        [qId],
      );
      expect(res.ok).toBe(true);
      expect(res.session.session_code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
      expect(res.session.status).toBe('waiting');
      codes.add(res.session.session_code);
    }
    expect(codes.size).toBe(8);

    const empty = await rpc<{ ok: boolean; error_code: string }>(host.actor, 'create_live_session', [
      randomUUID(),
    ]);
    expect(empty).toMatchObject({ ok: false, error_code: 'questionnaire_not_found' });
  });
});

// ============================================================================
// RLS, privileges, credential protection
// ============================================================================
describe('RLS and privilege hardening', () => {
  it('blocks cross-host access, participant table access, and direct mutation bypasses', async () => {
    const hostA = await newHost('rls-a');
    const hostB = await newHost('rls-b');
    const { questionnaireId, sessionId, code } = await createWaitingSession(hostA.actor, ['Secret Q1', 'Secret Q2']);
    await rpc(hostA.actor, 'start_session', [sessionId]);
    const p1 = await joinParticipant(code, 'Ada');
    const p2 = await joinParticipant(code, 'Grace');
    const state = await sessionState(hostA.actor, sessionId);
    const accepted = await submit(p1, sessionId, state.current_question!.id, 'Ada answer');
    expect(accepted.ok).toBe(true);

    // Prepare one owned questionnaire for host B.
    const bQuestionnaire = await saveQuestionnaire(hostB.actor, 'B questionnaire', [{ question_text: 'B Q' }]);

    // --- Host B cannot see or modify Host A's data -------------------------
    for (const [table, id] of [
      ['questionnaires', questionnaireId],
      ['sessions', sessionId],
      ['session_questions', null],
      ['participants', null],
      ['responses', null],
      ['session_events', null],
    ] as const) {
      if (table === 'questionnaires') {
        const r = await hostB.actor.query(`select id from public.${table} where id = $1`, [id]);
        expect(r.rowCount).toBe(0);
      } else if (id) {
        const r = await hostB.actor.query(`select id from public.${table} where id = $1`, [id]);
        expect(r.rowCount).toBe(0);
      } else {
        const r = await hostB.actor.query(`select id from public.${table} where session_id = $1`, [sessionId]);
        expect(r.rowCount).toBe(0);
      }
    }

    const bOwn = await hostB.actor.query(`select id from public.questionnaires`);
    expect(bOwn.rows.map((r) => r.id)).toEqual([bQuestionnaire]);

    expect(
      (await hostB.actor.query(`update public.questionnaires set title = 'hacked' where id = $1`, [
        questionnaireId,
      ])).rowCount,
    ).toBe(0);
    expect(
      (await hostB.actor.query(`delete from public.questionnaires where id = $1`, [questionnaireId])).rowCount,
    ).toBe(0);
    expect(
      (await hostB.actor.query(`delete from public.questions where questionnaire_id = $1`, [
        questionnaireId,
      ])).rowCount,
    ).toBe(0);
    await expect(
      hostB.actor.query(`insert into public.questions (questionnaire_id, question_text, display_order) values ($1, 'x', 99)`, [
        questionnaireId,
      ]),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      hostB.actor.query(`insert into public.questionnaires (host_id, title) values ($1, 'Spoof')`, [
        hostA.id,
      ]),
    ).rejects.toThrow(/row-level security/i);

    // --- Direct mutation of live session tables is impossible -------------
    const mutationAttempts: Array<{ sql: string; params: unknown[] }> = [
      {
        sql: `insert into public.sessions (questionnaire_id, host_id, session_code, title, questionnaire_title, total_questions) values ($1, $2, 'ABCDEF', 'x', 'x', 1)`,
        params: [questionnaireId, hostA.id],
      },
      { sql: `update public.sessions set status = 'active' where id = $1`, params: [sessionId] },
      { sql: `delete from public.sessions where id = $1`, params: [sessionId] },
      {
        sql: `insert into public.session_questions (session_id, question_text, display_order) values ($1, 'x', 99)`,
        params: [sessionId],
      },
      {
        sql: `insert into public.participants (session_id, display_name, identity_token_hash) values ($1, 'Mallory', repeat('a', 64))`,
        params: [sessionId],
      },
      { sql: `update public.participants set display_name = 'Mallory' where session_id = $1`, params: [sessionId] },
      { sql: `delete from public.participants where session_id = $1`, params: [sessionId] },
      {
        sql: `insert into public.responses (session_id, session_question_id, participant_id, participant_name, answer_text) values ($1, $1, $1, 'x', 'y')`,
        params: [sessionId],
      },
      { sql: `update public.responses set answer_text = 'tampered' where session_id = $1`, params: [sessionId] },
      { sql: `delete from public.responses where session_id = $1`, params: [sessionId] },
      { sql: `insert into public.session_events (session_id, event_type) values ($1, 'fake')`, params: [sessionId] },
    ];
    for (const attempt of mutationAttempts) {
      await expect(hostA.actor.query(attempt.sql, attempt.params)).rejects.toThrow(/permission denied/i);
    }

    // Host A cannot read the participant credential hash column.
    await expect(
      hostA.actor.query(`select identity_token_hash from public.participants where session_id = $1`, [sessionId]),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      hostA.actor.query(`select auth_user_id from public.participants where session_id = $1`, [sessionId]),
    ).rejects.toThrow(/permission denied/i);

    // Host A CAN read safe columns of its own participants / responses.
    const safeParticipants = await hostA.actor.query(
      `select id, display_name, joined_at, last_seen_at from public.participants where session_id = $1 order by display_name`,
      [sessionId],
    );
    expect(safeParticipants.rows.map((r) => r.display_name)).toEqual(['Ada', 'Grace']);
    const safeResponses = await hostA.actor.query(
      `select answer_text, participant_name from public.responses where session_id = $1`,
      [sessionId],
    );
    expect(safeResponses.rows).toEqual([{ answer_text: 'Ada answer', participant_name: 'Ada' }]);
    const ownSessions = await hostA.actor.query(
      `select session_code from public.sessions where id = $1`,
      [sessionId],
    );
    expect(ownSessions.rows[0].session_code).toBe(code);

    // --- Participants have zero direct table access ------------------------
    for (const table of [
      'profiles',
      'questionnaires',
      'questions',
      'sessions',
      'session_questions',
      'participants',
      'responses',
      'session_events',
    ]) {
      const r = await p1.actor.query(`select count(*)::int as c from public.${table}`);
      // The anonymous auth user has its own auto-created profile row, so
      // profiles is the only table where a row owned by this uid is visible.
      if (table === 'profiles') {
        expect(r.rows[0].c).toBe(1);
      } else {
        expect(r.rows[0].c, `participant should not see rows in ${table}`).toBe(0);
      }
    }

    for (const statement of [
      `update public.sessions set status = 'completed' where id = $1`,
      `update public.participants set display_name = 'Mallory' where id = $1`,
      `delete from public.participants where id = $1`,
      `insert into public.responses (session_id, session_question_id, participant_id, participant_name, answer_text) values ($1, $1, $1, 'x', 'y')`,
      `update public.responses set answer_text = 'tampered' where participant_id = $1`,
      `delete from public.responses where participant_id = $1`,
    ]) {
      await expect(p1.actor.query(statement, [sessionId])).rejects.toThrow(/permission denied/i);
    }

    // Tables where participants technically hold a grant still yield zero rows
    // through RLS (questions / questionnaires are host-owned only).
    const tamperQuestion = await p1.actor.query(
      `update public.questions set question_text = 'tampered' where id = $1`,
      [state.current_question!.id],
    );
    expect(tamperQuestion.rowCount).toBe(0);
    const tamperQuestionnaire = await p1.actor.query(
      `delete from public.questionnaires where id = $1`,
      [questionnaireId],
    );
    expect(tamperQuestionnaire.rowCount).toBe(0);

    // Participant cannot access another session through the RPC.
    const otherSession = await createWaitingSession(hostA.actor, ['Other']);
    expect(await sessionState(p1.actor, otherSession.sessionId)).toMatchObject({
      ok: false,
      error_code: 'forbidden',
    });

    // --- Spoofing another participant's identity fails ---------------------
    const spoofWithOwnCredential = await submit(p2, sessionId, state.current_question!.id, 'Spoof', {
      participantId: p1.participantId,
    });
    expect(spoofWithOwnCredential.ok).toBe(false);
    expect(spoofWithOwnCredential.error_code).toBe('invalid_credential');

    const spoofWithSwappedCredential = await submit(p1, sessionId, state.current_question!.id, 'Spoof', {
      participantId: p2.participantId,
      credential: p1.credential,
    });
    expect(spoofWithSwappedCredential.ok).toBe(false);
    expect(spoofWithSwappedCredential.error_code).toBe('invalid_credential');

    // Submitting for a participant of another session fails.
    const otherP = await joinParticipant(otherSession.code, 'Other');
    // P1 cannot borrow another participant's id.
    expect(
      await submit(p1, otherSession.sessionId, otherSession.sessionId, 'x', {
        participantId: otherP.participantId,
      }),
    ).toMatchObject({ ok: false, error_code: 'invalid_credential' });
    // P1's own participant row does not exist in the other session.
    expect(
      await submit(p1, otherSession.sessionId, otherSession.sessionId, 'x', {
        participantId: p1.participantId,
      }),
    ).toMatchObject({ ok: false, error_code: 'invalid_participant' });
    // The legitimate participant of the other session cannot answer a
    // question that belongs to a different session.
    expect(
      await submit(otherP, otherSession.sessionId, state.current_question!.id, 'x'),
    ).toMatchObject({ ok: false, error_code: 'invalid_question' });

    // --- Anonymous role has no access to tables / privileged RPCs ----------
    const anonActor = await actor(null, 'anon');
    for (const table of ['questionnaires', 'sessions', 'participants', 'responses']) {
      await expect(anonActor.query(`select count(*) from public.${table}`)).rejects.toThrow(/permission denied/i);
    }
    await expect(rpc(anonActor, 'get_session_state', [sessionId])).rejects.toThrow(/permission denied/i);
    await expect(rpc(anonActor, 'submit_answer', [sessionId, p1.participantId, 'x', p1.credential, state.current_question!.id])).rejects.toThrow(/permission denied/i);
    expect(await rpc(anonActor, 'get_public_session', [code])).toMatchObject({ ok: true });
  });

  it('keeps profiles private and allows only the owner to update their own display name', async () => {
    const hostA = await newHost('profile-a');
    const hostB = await newHost('profile-b');

    const profileA = await hostA.actor.query(`select id, display_name from public.profiles`);
    expect(profileA.rows).toEqual([{ id: hostA.id, display_name: 'Host profile-a' }]);

    const updated = await hostA.actor.query(
      `update public.profiles set display_name = 'Renamed Host' where id = $1 returning display_name`,
      [hostA.id],
    );
    expect(updated.rows[0].display_name).toBe('Renamed Host');

    const attack = await hostB.actor.query(
      `update public.profiles set display_name = 'Pwned' where id = $1 returning id`,
      [hostA.id],
    );
    expect(attack.rowCount).toBe(0);

    await expect(
      hostB.actor.query(`insert into public.profiles (id, display_name) values ($1, 'Fake')`, [randomUUID()]),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      hostA.actor.query(`update public.profiles set id = $1 where id = $1`, [randomUUID()]),
    ).rejects.toThrow(/permission denied/i);
  });
});

// ============================================================================
// Realtime Authorization
// ============================================================================
describe('Realtime authorization policies', () => {
  it('authorizes private session channels only for the host and joined participants', async () => {
    const hostA = await newHost('rt-a');
    const hostB = await newHost('rt-b');
    const session = await createWaitingSession(hostA.actor, ['Q1']);
    const p1 = await joinParticipant(session.code, 'Member');
    const outsiderUid = await createAnonUser(db);
    const outsider = await actor(outsiderUid);
    const topic = `session:${session.sessionId}`;
    const otherTopic = `session:${randomUUID()}`;

    // Seed a broadcast + presence message directly (as the service would).
    await db.pool.query(
      `insert into realtime.messages (topic, extension, event, payload) values ($1, 'broadcast', 'answer_submitted', '{}'::jsonb)`,
      [topic],
    );
    await db.pool.query(
      `insert into realtime.messages (topic, extension, event, payload) values ($1, 'presence', null, '{}'::jsonb)`,
      [topic],
    );

    const canAccess = async (a: DbActor, t: string) =>
      (await a.query(`select public.can_access_realtime_topic($1) as ok`, [t])).rows[0].ok as boolean;

    expect(await canAccess(hostA.actor, topic)).toBe(true);
    expect(await canAccess(p1.actor, topic)).toBe(true);
    expect(await canAccess(hostB.actor, topic)).toBe(false);
    expect(await canAccess(outsider, topic)).toBe(false);
    expect(await canAccess(hostA.actor, otherTopic)).toBe(false);
    expect(await canAccess(hostA.actor, 'not-a-session-topic')).toBe(false);
    expect(await canAccess(hostA.actor, `session:${session.sessionId}:extra`)).toBe(false);
    expect(await canAccess(hostA.actor, `session:${session.sessionId.toUpperCase()}`)).toBe(true);

    const countMessages = async (a: DbActor, t: string): Promise<number> => {
      await a.query(`select set_config('realtime.topic', $1, false)`, [t]);
      const r = await a.query(`select count(*)::int as c from realtime.messages`);
      await a.query(`select set_config('realtime.topic', '', false)`);
      return r.rows[0].c as number;
    };

    // Host + participant can receive broadcast/presence messages for their
    // session (2 seeded rows + the participant_joined event from join_session).
    expect(await countMessages(hostA.actor, topic)).toBe(3);
    expect(await countMessages(p1.actor, topic)).toBe(3);
    // Others, and members of a different topic, receive nothing.
    expect(await countMessages(hostB.actor, topic)).toBe(0);
    expect(await countMessages(outsider, topic)).toBe(0);
    expect(await countMessages(p1.actor, otherTopic)).toBe(0);
    expect(await countMessages(hostA.actor, otherTopic)).toBe(0);

    // Members may publish presence on their own session topic...
    const insertPresence = async (a: DbActor, t: string) => {
      await a.query(`select set_config('realtime.topic', $1, false)`, [t]);
      try {
        await a.query(`insert into realtime.messages (topic, extension, payload) values ($1, 'presence', '{}'::jsonb)`, [t]);
      } finally {
        await a.query(`select set_config('realtime.topic', '', false)`);
      }
    };

    await insertPresence(p1.actor, topic);
    await insertPresence(hostA.actor, topic);
    // ...but not on another session's topic.
    await expect(insertPresence(outsider, topic)).rejects.toThrow(/row-level security/i);
    await expect(insertPresence(p1.actor, otherTopic)).rejects.toThrow(/row-level security/i);

    // Clients may NEVER broadcast (only the database sends broadcast events).
    const insertBroadcast = async (a: DbActor, t: string) => {
      await a.query(`select set_config('realtime.topic', $1, false)`, [t]);
      try {
        await a.query(
          `insert into realtime.messages (topic, extension, event, payload) values ($1, 'broadcast', 'spoofed', '{}'::jsonb)`,
          [t],
        );
      } finally {
        await a.query(`select set_config('realtime.topic', '', false)`);
      }
    };
    await expect(insertBroadcast(p1.actor, topic)).rejects.toThrow(/row-level security/i);
    await expect(insertBroadcast(hostA.actor, topic)).rejects.toThrow(/row-level security/i);

    // Anonymous (not signed in) clients cannot invoke the helper or read anything.
    const anonActor = await actor(null, 'anon');
    await expect(canAccess(anonActor, topic)).rejects.toThrow(/permission denied/i);
    expect(await countMessages(anonActor, topic)).toBe(0);
  });
});
