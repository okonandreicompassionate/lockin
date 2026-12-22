import { getPool, json, withMetrics, readBody, sameOrigin, checkRateLimit, clearRateLimit, clientIp, verifyPassword, hashPassword, createSession, validPassword, validUsername, checkMethod } from "./_lib.js";

export default withMetrics("auth.login", async (req, res) => {
  if (!checkMethod(req, res, ["POST"])) return;
  if (!sameOrigin(req, res)) return;
  const { username: rawUsername, password } = readBody(req);
  const username = typeof rawUsername === "string" ? rawUsername.trim().toLowerCase() : "";
  if (!validUsername(username) || !validPassword(password)) {
    return json(res, 400, { error: "Enter a valid username and password." });
  }

  const ip = clientIp(req);
  if (!await checkRateLimit(ip, username)) {
    return json(res, 429, { error: "Too many attempts. Wait 15 minutes and try again." });
  }

  const db = getPool();
  const { rows } = await db.query(
    `SELECT id, username, password_hash, password_salt, password_scheme
     FROM public.app_users WHERE username = $1`,
    [username],
  );
  const account = rows[0];
  if (!account || !await verifyPassword(password, account)) {
    return json(res, 401, { error: "Username or password is incorrect." });
  }

  if (account.password_scheme === "bcrypt") {
    const { salt, hash } = await hashPassword(password);
    await db.query(
      `UPDATE public.app_users
       SET password_hash = $1, password_salt = $2, password_scheme = 'scrypt', updated_at = now()
       WHERE id = $3`,
      [hash, salt, account.id],
    );
  }

  const user = { id: account.id, username: account.username };
  await clearRateLimit(ip, username);
  await createSession(res, user);
  return json(res, 200, { user });
});
