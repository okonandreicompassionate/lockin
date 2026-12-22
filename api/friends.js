import { getPool, json, withMetrics, readBody, sameOrigin, requireUser, validUsername, checkMethod } from "./_lib.js";

export default withMetrics("data.friends", async (req, res) => {
  if (!checkMethod(req, res, ["GET", "POST"])) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const db = getPool();

  if (req.method === "GET") {
    const [profiles, requests] = await Promise.all([
      db.query(
        `SELECT p.id, p.username, p.pct, p.streak, p.stats
         FROM public.profiles p
         WHERE p.id = $1 OR EXISTS (
           SELECT 1 FROM public.friendships f
           WHERE f.accepted AND (
             (f.from_id = $1 AND f.to_id = p.id) OR
             (f.to_id = $1 AND f.from_id = p.id)
           )
         )
         ORDER BY p.streak DESC`,
        [user.id],
      ),
      db.query(
        `SELECT from_id, to_id, from_name, to_name, accepted, created_at
         FROM public.friendships
         WHERE from_id = $1 OR to_id = $1
         ORDER BY created_at DESC`,
        [user.id],
      ),
    ]);
    return json(res, 200, { profiles: profiles.rows, requests: requests.rows });
  }

  if (!sameOrigin(req, res)) return;
  const rawName = readBody(req).username;
  const name = typeof rawName === "string" ? rawName.trim().toLowerCase() : "";
  if (!validUsername(name)) {
    return json(res, 400, { error: "Enter a valid Lockin username." });
  }
  const recipient = await db.query(
    "SELECT id, username FROM public.profiles WHERE username = $1",
    [name],
  );
  if (!recipient.rows[0]) return json(res, 404, { error: "No account found with that username." });
  if (recipient.rows[0].id === user.id) return json(res, 400, { error: "You cannot add yourself." });
  const existing = await db.query(
    `SELECT accepted FROM public.friendships
     WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)
     LIMIT 1`,
    [user.id, recipient.rows[0].id],
  );
  if (existing.rows[0]) {
    return json(res, 409, { error: existing.rows[0].accepted ? "You are already friends." : "A request already exists." });
  }
  const requester = await db.query(
    "SELECT username FROM public.profiles WHERE id = $1",
    [user.id],
  );
  await db.query(
    `INSERT INTO public.friendships (from_id, to_id, from_name, to_name)
     VALUES ($1, $2, $3, $4)`,
    [user.id, recipient.rows[0].id, requester.rows[0].username, recipient.rows[0].username],
  );
  return json(res, 201, { ok: true });
});
