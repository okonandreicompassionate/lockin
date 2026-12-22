import { getPool, json, withMetrics, readBody, sameOrigin, checkRateLimit, clearRateLimit, clientIp, hashPassword, createSession, validPassword, validUsername, checkMethod } from "./_lib.js";

export default withMetrics("auth.register", async (req, res) => {
  if (!checkMethod(req, res, ["POST"])) return;
  if (!sameOrigin(req, res)) return;
  const { username: rawUsername, password } = readBody(req);
  const username = typeof rawUsername === "string" ? rawUsername.trim().toLowerCase() : "";
  if (!validUsername(username)) {
    return json(res, 400, { error: "Username must be 3–20 lowercase letters, numbers, or underscores." });
  }
  if (!validPassword(password)) {
    return json(res, 400, { error: "Password must be at least 8 characters." });
  }

  const ip = clientIp(req);
  if (!await checkRateLimit(ip, username)) {
    return json(res, 429, { error: "Too many attempts. Wait 15 minutes and try again." });
  }

  const { salt, hash } = await hashPassword(password);
  const db = getPool();
  const client = await db.connect();
  let user;
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `INSERT INTO public.app_users (username, password_hash, password_salt, password_scheme)
       VALUES ($1, $2, $3, 'scrypt')
       RETURNING id, username`,
      [username, hash, salt],
    );
    user = result.rows[0];
    await client.query(
      `INSERT INTO public.profiles (id, username)
       VALUES ($1, $2)`,
      [user.id, user.username],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23505") {
      return json(res, 409, { error: "That username is already taken." });
    }
    throw error;
  } finally {
    client.release();
  }

  await clearRateLimit(ip, username);
  await createSession(res, user);
  return json(res, 201, { user });
});
