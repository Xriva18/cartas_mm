const MAX_LENGTH = 2000;

export default async (req, context) => {
  if (req.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  // Campo trampa: los bots suelen rellenarlo
  if (body?.website) {
    return Response.json({ ok: true });
  }

  const comment = typeof body?.comment === "string" ? body.comment.trim() : "";
  if (!comment || comment.length > MAX_LENGTH) {
    return Response.json({ ok: false, error: "Invalid comment" }, { status: 400 });
  }

  const webhookUrl = Netlify.env.get("COMMENTS_WEBHOOK_URL");
  if (!webhookUrl) {
    console.error("COMMENTS_WEBHOOK_URL not configured");
    return Response.json({ ok: false, error: "Not configured" }, { status: 503 });
  }

  const geo = context?.geo;
  const location = [geo?.city, geo?.country?.name].filter(Boolean).join(", ") || "unknown";

  const payload = {
    timestamp_ec: getEcuadorTimestamp(),
    comment,
    device: detectDevice(req.headers.get("user-agent") || ""),
    location,
  };

  try {
    const webhookResponse = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "follow",
    });

    const result = await webhookResponse.json().catch(() => null);
    if (!webhookResponse.ok || !result?.ok) {
      console.error(`Comments webhook failed with status: ${webhookResponse.status}`);
      return Response.json({ ok: false, error: "Save failed" }, { status: 502 });
    }
  } catch (error) {
    console.error("Comments webhook error:", error.message);
    return Response.json({ ok: false, error: "Save failed" }, { status: 502 });
  }

  return Response.json({ ok: true });
};

function getEcuadorTimestamp() {
  const ecuadorTime = new Date(Date.now() - 5 * 60 * 60 * 1000);
  return ecuadorTime.toISOString().slice(0, 19).replace("T", " ");
}

function detectDevice(userAgent) {
  const ua = userAgent.toLowerCase();
  if (/tablet|ipad|playbook|silk/i.test(ua)) return "Tablet";
  if (/mobile|iphone|ipod|android.*mobile|windows phone|blackberry|bb10|opera mini|opera mobi|iemobile/i.test(ua)) {
    return "Móvil";
  }
  return "Escritorio";
}
