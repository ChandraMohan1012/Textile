// Keep delivery separate from the database transaction so retrying a provider
// failure can reuse the original invitation and the same provider key.
export async function deliverInvite(
  { from, apiKey, email, business, key, token },
  send = fetch,
) {
  if (!apiKey || !from) return 503;
  try {
    const result = await send("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + apiKey,
        "Idempotency-Key": "tms-" + business + "-" + key,
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: "TMS business invitation",
        text:
          "Join business " +
          business +
          " in TMS with this one-time code within 24 hours: " +
          token,
      }),
    });
    return result.ok ? 200 : 502;
  } catch {
    return 502;
  }
}
