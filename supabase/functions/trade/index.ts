import postgres from "npm:postgres@3.4.7";
import { trade } from "./core.mjs";
const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, {
  prepare: false,
  max: 2,
});
Deno.serve(async (req) => {
  const request_id = crypto.randomUUID();
  const send = (status: number, data: unknown) =>
    Response.json({ request_id, data }, { status });
  try {
    if (req.method !== "POST") return send(405, null);
    const auth = req.headers.get("authorization");
    if (!auth) return send(401, null);
    const response = await fetch(
      Deno.env.get("SUPABASE_URL") + "/auth/v1/user",
      {
        headers: {
          Authorization: auth,
          apikey: Deno.env.get("SUPABASE_ANON_KEY")!,
        },
      },
    );
    if (!response.ok) return send(401, null);
    const user = await response.json();
    const op = new URL(req.url).pathname.split("/").pop();
    const key = req.headers.get("idempotency-key");
    const body = await req.json();
    const result = await db.begin(async (tx) =>
      trade(
        (sql: string, args = []) => tx.unsafe(sql, args),
        user,
        op,
        body,
        key,
      ),
    );
    return send(200, result);
  } catch (e) {
    const error = e as { status?: number; code?: string };
    const code = error.code || "";
    const status =
      error.status ||
      (code === "23505"
        ? 409
        : /^2[23]/.test(code) || e instanceof SyntaxError
          ? 422
          : 500);
    console.error(request_id, status, code);
    return send(status, null);
  }
});
