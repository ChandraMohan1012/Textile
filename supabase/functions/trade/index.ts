import postgres from "npm:postgres@3.4.7";
import { trade } from "./core.mjs";
const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, {
  prepare: false,
  types: {
    jsonText: {
      to: 3802,
      from: [3802],
      serialize: (v: unknown) =>
        typeof v === "string" ? v : JSON.stringify(v),
      parse: (v: string) => JSON.parse(v),
    },
  },
  max: 2,
});
Deno.serve(async (req) => {
  const request_id = crypto.randomUUID();
  const send = (status: number, data: unknown) =>
    Response.json({ request_id, data }, { status });
  try {
    if (req.method !== "POST") return send(405, null);
    const op = new URL(req.url).pathname.split("/").pop();
    const key = req.headers.get("idempotency-key");
    const device = req.headers.get("x-device-secret");
    let user;
    if (device && op === "ingest") {
      user = { deviceOnly: true, id: "00000000-0000-0000-0000-000000000000" };
    } else {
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
      user = await response.json();
    }
    const raw = await req.text();
    if (raw.length > 262144) return send(413, null);
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return send(422, null);
    body.data ??= {};
    if (typeof body.data !== "object" || Array.isArray(body.data))
      return send(422, null);
    if (user.deviceOnly) body.data.secret = device;
    if (key && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key))
      return send(422, null);
    if (
      op === "invite" &&
      body.data.send_email === true &&
      (!Deno.env.get("TMS_MAIL_KEY") || !Deno.env.get("TMS_MAIL_FROM"))
    )
      return send(503, { error: "mail_not_configured" });
    const result = await db.begin(async (tx) =>
      trade(
        (sql: string, args = []) => tx.unsafe(sql, args),
        user,
        op,
        body,
        key,
      ),
    );
    if (
      (op === "report" || op === "receipt") &&
      ["pdf", "xlsx"].includes(body.data.format)
    ) {
      const { render } = await import("./files.mjs");
      const format = body.data.format;
      const bytes = await render(result, body.data);
      return new Response(new Uint8Array(bytes), {
        headers: {
          "content-type":
            format === "pdf"
              ? "application/pdf"
              : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "cache-control": "private,no-store",
          "content-disposition":
            "attachment; filename=TMS-" + op + "." + format,
        },
      });
    }
    if (op === "invite" && body.data.send_email === true) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + Deno.env.get("TMS_MAIL_KEY"),
          "Idempotency-Key": "tms-" + body.business_id + "-" + key,
        },
        body: JSON.stringify({
          from: Deno.env.get("TMS_MAIL_FROM"),
          to: [body.data.email],
          subject: "TMS business invitation",
          text:
            "Join business " +
            body.business_id +
            " in TMS with this one-time code within 24 hours: " +
            result.token,
        }),
      });
      if (!response.ok)
        return send(502, { error: "delivery_failed_retry_same_key" });
    }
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
