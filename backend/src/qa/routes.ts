import { Router } from 'express';
import { z } from 'zod';
import { notify } from '../notifications/notify.js';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { hit } from '../auth/rateLimit.js';
import { requireActive } from '../auth/middleware.js';
import { ADULT_AGE, ageInYears } from '../me/age.js';
import { toIsoDate } from '../me/dates.js';

const PAGE = 20;
const uuid = z.string().uuid();
const verses = z.array(z.string().regex(/^[A-Z0-9]{3}\.\d{1,3}\.\d{1,3}(-[A-Z0-9]{3}\.\d{1,3}\.\d{1,3})?$/)).max(5).default([]);
type Row = Record<string, any>;

async function limit(deps: Deps, key: string, max: number, windowSeconds: number) {
  const r = await hit(deps.redis, key, max, windowSeconds);
  if (!r.allowed) throw new HttpError(429, 'too_many_requests', 'Too many tries. Try again later.', { retryAfter: r.retryAfter });
}

async function adultOnly(deps: Deps, userId: string) {
  const u = await deps.db('users').where({ id: userId }).first('birth_date');
  if (!u?.birth_date || ageInYears(toIsoDate(u.birth_date)) < ADULT_AGE) {
    throw new HttpError(403, 'adults_only', 'Asking and answering is for people aged 18 and over for now. You can read and vote.');
  }
}

/** Public questions only. Church and pastor questions come with church membership. */
function publicQuestions(deps: Deps) {
  return deps.db('questions')
    .join('users', 'users.id', 'questions.author_user_id')
    .leftJoin('handles', 'handles.user_id', 'users.id')
    .where('questions.audience', 'public')
    .whereIn('questions.status', ['open', 'answered'])
    .whereNull('questions.deleted_at');
}

const authorOf = (r: Row) => (r.is_anonymous ? { name: null, username: null, anonymous: true } : { name: r.author_name, username: r.author_username, anonymous: false });

export function qaRoutes(deps: Deps): Router {
  const r = Router();

  r.get('/topics', async (_req, res) => {
    res.json({ topics: await deps.db('topics').orderBy('name_en').select('code', 'name_en as en', 'name_sw as sw') });
  });

  r.get('/questions', async (req, res) => {
    const q = z.object({ cursor: z.string().max(80).optional(), topic: z.string().max(40).optional(), q: z.string().trim().max(80).optional() }).parse(req.query);
    const query = publicQuestions(deps)
      .select('questions.id', 'questions.title', 'questions.body', 'questions.scripture_refs', 'questions.status', 'questions.answer_count', 'questions.created_at',
        'questions.is_anonymous', 'users.name as author_name', 'handles.handle as author_username')
      .orderBy([{ column: 'questions.created_at', order: 'desc' }, { column: 'questions.id', order: 'desc' }])
      .limit(PAGE + 1);
    if (q.topic) {
      query.whereIn('questions.id', deps.db('question_topics').join('topics', 'topics.id', 'question_topics.topic_id').where('topics.code', q.topic).select('question_id'));
    }
    if (q.q) {
      const like = `%${q.q.replace(/[%_\\]/g, '\\$&')}%`;
      query.where((b) => b.whereILike('questions.title', like).orWhereILike('questions.body', like));
    }
    if (q.cursor) {
      const [at, id] = q.cursor.split('_');
      if (!at || !id || Number.isNaN(Date.parse(at)) || !uuid.safeParse(id).success) throw new HttpError(400, 'bad_cursor', 'Bad page.');
      query.whereRaw('(questions.created_at, questions.id) < (?, ?)', [at, id]);
    }
    const rows: Row[] = await query;
    const page = rows.slice(0, PAGE);
    // The best answer of each question: marked helpful first, then the highest score.
    const tops: Row[] = page.length
      ? await deps.db('answers').join('users', 'users.id', 'answers.author_user_id').leftJoin('handles', 'handles.user_id', 'users.id')
          .whereIn('answers.question_id', page.map((p) => p.id)).where('answers.status', 'visible')
          .distinctOn('answers.question_id')
          .orderBy([{ column: 'answers.question_id' }, { column: 'answers.is_helpful', order: 'desc' }, { column: 'answers.score', order: 'desc' }, { column: 'answers.created_at', order: 'asc' }])
          .select('answers.question_id', 'answers.body', 'answers.is_leader', 'answers.title_snapshot', 'users.name as author_name', 'handles.handle as author_username')
      : [];
    const topOf = new Map(tops.map((t) => [t.question_id, t]));
    const last = page.at(-1);
    res.json({
      questions: page.map((p) => {
        const t = topOf.get(p.id);
        return {
          id: p.id, title: p.title, body: p.body, verses: p.scripture_refs, answered: p.status === 'answered', answers: p.answer_count, at: p.created_at, author: authorOf(p),
          top: t ? { body: t.body, name: t.author_name, username: t.author_username, leader: t.is_leader, role: t.title_snapshot } : null,
        };
      }),
      next: rows.length > PAGE && last ? `${new Date(last.created_at).toISOString()}_${last.id}` : null,
    });
  });

  r.get('/questions/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const qn: Row | undefined = await publicQuestions(deps).where('questions.id', id)
      .first('questions.id', 'questions.title', 'questions.body', 'questions.scripture_refs', 'questions.status', 'questions.answer_count', 'questions.created_at',
        'questions.is_anonymous', 'questions.author_user_id', 'users.name as author_name', 'handles.handle as author_username');
    if (!qn) throw new HttpError(404, 'not_found', 'This question is not available.');
    const rows: Row[] = await deps.db('answers').join('users', 'users.id', 'answers.author_user_id').leftJoin('handles', 'handles.user_id', 'users.id')
      .leftJoin('units', 'units.id', 'answers.church_unit_id').leftJoin('traditions', 'traditions.id', 'answers.tradition_id')
      .where({ 'answers.question_id': id, 'answers.status': 'visible' })
      .orderBy([{ column: 'answers.is_helpful', order: 'desc' }, { column: 'answers.score', order: 'desc' }, { column: 'answers.created_at', order: 'asc' }])
      .limit(100)
      .select('answers.id', 'answers.body', 'answers.scripture_refs', 'answers.is_helpful', 'answers.is_leader', 'answers.title_snapshot', 'answers.score', 'answers.created_at',
        'answers.author_user_id', 'users.name as author_name', 'handles.handle as author_username', 'units.name as church', 'traditions.name_en as tradition');
    const mine = new Map<string, number>();
    if (req.auth) {
      for (const v of await deps.db('answer_votes').where({ user_id: req.auth.userId }).whereIn('answer_id', rows.map((a) => a.id))) mine.set(v.answer_id, v.value);
    }
    res.json({
      question: { id: qn.id, title: qn.title, body: qn.body, verses: qn.scripture_refs, answered: qn.status === 'answered', at: qn.created_at, author: authorOf(qn), mine: qn.author_user_id === req.auth?.userId },
      answers: rows.map((a) => ({
        id: a.id, body: a.body, verses: a.scripture_refs, helpful: a.is_helpful, leader: a.is_leader, role: a.title_snapshot, score: a.score, at: a.created_at,
        church: a.church, tradition: a.tradition, mine: a.author_user_id === req.auth?.userId, myVote: mine.get(a.id) ?? 0,
        author: { name: a.author_name, username: a.author_username },
      })),
    });
  });

  r.post('/questions', requireActive, async (req, res) => {
    const body = z.strictObject({
      title: z.string().trim().min(8).max(160),
      body: z.string().trim().max(2000).optional(),
      anonymous: z.boolean().default(false),
      verses,
      topics: z.array(z.string().max(40)).max(3).default([]),
    }).parse(req.body);
    await adultOnly(deps, req.auth!.userId);
    await limit(deps, `question:day:${req.auth!.userId}`, 10, 86400);
    const id = await deps.db.transaction(async (trx) => {
      const [q] = await trx('questions').insert({
        author_user_id: req.auth!.userId, is_anonymous: body.anonymous, audience: 'public', title: body.title, body: body.body || null, scripture_refs: body.verses,
      }).returning('id');
      if (body.topics.length) {
        const topics = await trx('topics').whereIn('code', body.topics).select('id');
        if (topics.length) await trx('question_topics').insert(topics.map((t) => ({ question_id: q.id, topic_id: t.id })));
      }
      return q.id as string;
    });
    res.status(201).json({ id });
  });

  r.post('/questions/:id/answers', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const body = z.strictObject({ body: z.string().trim().min(5).max(3000), verses }).parse(req.body);
    await adultOnly(deps, req.auth!.userId);
    await limit(deps, `answer:day:${req.auth!.userId}`, 30, 86400);
    const out = await deps.db.transaction(async (trx) => {
      const q = await trx('questions').where({ id, audience: 'public' }).whereIn('status', ['open', 'answered']).whereNull('deleted_at').forUpdate().first('id', 'author_user_id', 'is_anonymous');
      if (!q) throw new HttpError(404, 'not_found', 'This question is not available.');
      const [a] = await trx('answers').insert({ question_id: id, author_user_id: req.auth!.userId, body: body.body, scripture_refs: body.verses }).returning('id');
      await trx('questions').where({ id }).increment('answer_count', 1);
      await notify(trx, { userId: q.author_user_id, kind: 'answer', actorUserId: req.auth!.userId, targetType: 'question', targetId: id });
      return a.id as string;
    });
    res.status(201).json({ id: out });
  });

  // Vote on an answer: 1 up, -1 down, 0 to take the vote back. Not on your own answer.
  r.put('/answers/:id/vote', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const value = z.strictObject({ value: z.union([z.literal(1), z.literal(0), z.literal(-1)]) }).parse(req.body).value;
    await limit(deps, `vote:${req.auth!.userId}`, 200, 3600);
    const score = await deps.db.transaction(async (trx) => {
      const a = await trx('answers').where({ id, status: 'visible' }).forUpdate().first('id', 'author_user_id');
      if (!a) throw new HttpError(404, 'not_found', 'This answer is not available.');
      if (a.author_user_id === req.auth!.userId) throw new HttpError(403, 'own_answer', 'You cannot vote on your own answer.');
      const old = await trx('answer_votes').where({ answer_id: id, user_id: req.auth!.userId }).first('value');
      if (value === 0) await trx('answer_votes').where({ answer_id: id, user_id: req.auth!.userId }).del();
      else await trx('answer_votes').insert({ answer_id: id, user_id: req.auth!.userId, value }).onConflict(['answer_id', 'user_id']).merge({ value });
      const delta = value - (old?.value ?? 0);
      if (delta) await trx('answers').where({ id }).increment('score', delta);
      const row = await trx('answers').where({ id }).first('score');
      return (row as { score: number }).score;
    });
    res.json({ score, myVote: value });
  });

  // The person who asked marks the answer that helped. Only one at a time.
  r.put('/answers/:id/helpful', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const on = z.strictObject({ on: z.boolean() }).parse(req.body).on;
    await deps.db.transaction(async (trx) => {
      const a = await trx('answers').where({ id, status: 'visible' }).first('id', 'question_id');
      if (!a) throw new HttpError(404, 'not_found', 'This answer is not available.');
      const q = await trx('questions').where({ id: a.question_id }).forUpdate().first('author_user_id');
      if (q?.author_user_id !== req.auth!.userId) throw new HttpError(403, 'not_asker', 'Only the person who asked can mark an answer as helpful.');
      await trx('answers').where({ question_id: a.question_id }).update({ is_helpful: false });
      if (on) await trx('answers').where({ id }).update({ is_helpful: true });
      await trx('questions').where({ id: a.question_id }).update({ status: on ? 'answered' : 'open' });
    });
    res.json({ helpful: on });
  });

  r.delete('/questions/:id', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const n = await deps.db('questions').where({ id, author_user_id: req.auth!.userId }).whereNull('deleted_at').update({ deleted_at: new Date(), status: 'removed' });
    if (!n) throw new HttpError(404, 'not_found', 'This question is not available.');
    res.status(204).end();
  });

  return r;
}
