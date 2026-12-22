import { getPool, json, withMetrics, readBody, sameOrigin, requireUser, validState, checkMethod } from "./_lib.js";

export default withMetrics("data.state", async (req, res) => {
  if (!checkMethod(req, res, ["GET", "PUT"])) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const db = getPool();

  if (req.method === "GET") {
    const { rows } = await db.query(
      "SELECT data FROM public.states WHERE user_id = $1",
      [user.id],
    );
    return json(res, 200, { data: rows[0] ? rows[0].data : null });
  }

  if (!sameOrigin(req, res)) return;
  const { data } = readBody(req);
  if (!validState(data)) {
    return json(res, 400, { error: "Tracker data is invalid or too large." });
  }
  await db.query(
    `INSERT INTO public.states (user_id, data, updated_at)
     VALUES ($1, $2::jsonb, now())
     ON CONFLICT (user_id) DO UPDATE
     SET data = EXCLUDED.data, updated_at = now()`,
    [user.id, JSON.stringify(data)],
  );
  return json(res, 200, { ok: true });
});
