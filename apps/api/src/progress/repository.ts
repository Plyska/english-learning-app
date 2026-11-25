import type { Pool } from "pg";

function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function activityHistory(
  today: string,
  entries: { day: string; count: number }[],
) {
  const counts = new Map(entries.map((entry) => [entry.day, entry.count]));
  const history = Array.from({ length: 30 }, (_, index) => {
    const day = shiftDate(today, index - 29);
    return { day, count: counts.get(day) ?? 0 };
  });
  let cursor = counts.has(today) ? today : shiftDate(today, -1);
  let streak = 0;
  while ((counts.get(cursor) ?? 0) > 0) {
    streak++;
    cursor = shiftDate(cursor, -1);
  }
  return { history, streak, todayCount: counts.get(today) ?? 0 };
}

type CollectionRow = {
  id: string;
  title: string;
  total: string;
  mastered: string;
  learning: string;
  new_cards: string;
  due: string;
  due_direction: "en-to-uk" | "uk-to-en" | null;
};
export async function getProgress(
  pool: Pool,
  timeZone: string,
  asOf = new Date(),
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const date = await client.query<{ today: string }>(
      "SELECT to_char(($1::timestamptz AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS today",
      [asOf, timeZone],
    );
    const today = date.rows[0].today;
    const preferences = await client.query<{ daily_goal: number }>(
      "SELECT daily_goal FROM preferences WHERE id=true",
    );
    const activity = await client.query<{ day: string; count: string }>(
      `SELECT to_char(local_date,'YYYY-MM-DD') AS day, count(DISTINCT (card_id,direction)) AS count
      FROM review_events WHERE local_date <= $1::date AND reviewed_at <= $2 GROUP BY local_date ORDER BY local_date DESC`,
      [today, asOf],
    );
    const { history, streak, todayCount } = activityHistory(
      today,
      activity.rows.map((row) => ({ day: row.day, count: Number(row.count) })),
    );
    const collections = await client.query<CollectionRow>(
      `WITH states AS (
      SELECT c.id,c.collection_id,
        EXISTS(SELECT 1 FROM card_progress cp WHERE cp.card_id=c.id AND cp.review_count>0) AS reviewed,
        (SELECT bool_and(COALESCE(cp.stage>=4 AND cp.review_count>0,false))
         FROM (SELECT unnest(col.enabled_directions) AS direction UNION SELECT cp2.direction FROM card_progress cp2 WHERE cp2.card_id=c.id) directions
         LEFT JOIN card_progress cp ON cp.card_id=c.id AND cp.direction=directions.direction) AS mastered
      FROM cards c JOIN collections col ON col.id=c.collection_id
    ) SELECT col.id,col.title,count(s.id) AS total,
      count(s.id) FILTER (WHERE s.reviewed AND s.mastered) AS mastered,
      count(s.id) FILTER (WHERE s.reviewed AND NOT s.mastered) AS learning,
      count(s.id) FILTER (WHERE NOT s.reviewed) AS new_cards,
      (SELECT count(*) FROM card_progress cp JOIN cards c ON c.id=cp.card_id WHERE c.collection_id=col.id AND cp.review_count>0 AND (cp.due_at IS NULL OR cp.due_at<=$1)) AS due,
      (SELECT cp.direction FROM card_progress cp JOIN cards c ON c.id=cp.card_id WHERE c.collection_id=col.id AND cp.review_count>0 AND (cp.due_at IS NULL OR cp.due_at<=$1) ORDER BY cp.due_at NULLS FIRST,c.id,cp.direction LIMIT 1) AS due_direction
      FROM collections col LEFT JOIN states s ON s.collection_id=col.id
      GROUP BY col.id ORDER BY col.updated_at DESC,col.id`,
      [asOf],
    );
    const metrics = await client.query<{
      mode: string;
      total: string;
      correct: string;
    }>(
      "SELECT mode,count(*) AS total,count(*) FILTER (WHERE result='correct') AS correct FROM review_events WHERE reviewed_at <= $1 GROUP BY mode",
      [asOf],
    );
    const active = await client.query<{
      id: string;
      collection_id: string;
      title: string;
      mode: string;
      round: number;
      remaining: string;
      unknown: string;
    }>(`SELECT s.id,s.collection_id,c.title,s.mode,s.round,
      count(f.card_id) FILTER (WHERE f.result IS NULL) AS remaining,
      count(f.card_id) FILTER (WHERE f.result='unknown') AS unknown
      FROM flashcard_sessions s JOIN collections c ON c.id=s.collection_id
      LEFT JOIN flashcard_session_cards f ON f.session_id=s.id AND f.round=s.round
      WHERE s.completed_at IS NULL GROUP BY s.id,c.title ORDER BY s.started_at DESC,s.id DESC LIMIT 1`);
    const list = collections.rows.map((row) => ({
      id: row.id,
      title: row.title,
      total: Number(row.total),
      mastered: Number(row.mastered),
      learning: Number(row.learning),
      newCards: Number(row.new_cards),
      due: Number(row.due),
      dueDirection: row.due_direction,
    }));
    const totals = list.reduce(
      (sum, item) => ({
        cards: sum.cards + item.total,
        mastered: sum.mastered + item.mastered,
        learning: sum.learning + item.learning,
        newCards: sum.newCards + item.newCards,
        due: sum.due + item.due,
      }),
      { cards: 0, mastered: 0, learning: 0, newCards: 0, due: 0 },
    );
    function metric(mode: string) {
      const item = metrics.rows.find((row) => row.mode === mode);
      return {
        correct: Number(item?.correct ?? 0),
        total: Number(item?.total ?? 0),
      };
    }
    const current = active.rows[0];
    await client.query("COMMIT");
    return {
      today,
      timeZone,
      dailyGoal: preferences.rows[0]?.daily_goal ?? 20,
      todayCount,
      streak,
      history,
      collections: list,
      totals,
      written: metric("written"),
      selfRated: metric("review"),
      activeSession: current
        ? {
            id: current.id,
            collectionId: current.collection_id,
            title: current.title,
            mode: current.mode,
            round: current.round,
            remaining: Number(current.remaining),
            unknown: Number(current.unknown),
          }
        : null,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
export async function setDailyGoal(
  pool: Pool,
  goal: number,
  theme: "light" | "dark",
  timeZone: string,
) {
  await pool.query(
    `INSERT INTO preferences (id,theme,level,daily_goal,time_zone,default_direction) VALUES (true,$1,'B2',$2,$3,'en-to-uk')
    ON CONFLICT (id) DO UPDATE SET daily_goal=EXCLUDED.daily_goal`,
    [theme, goal, timeZone],
  );
}
