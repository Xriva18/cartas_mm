export default async (req, context) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const contentType = req.headers.get("content-type") || "";
    let body;
    
    if (contentType.includes("application/json")) {
      body = await req.json();
    } else {
      const text = await req.text();
      body = JSON.parse(text);
    }

    const timestampEc = getEcuadorTimestamp();

    const ip = req.headers.get("x-nf-client-connection-ip") 
      || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() 
      || "unknown";

    let location = "unknown";
    const geoHeader = req.headers.get("x-nf-geo");
    if (geoHeader) {
      try {
        const geoData = JSON.parse(atob(geoHeader));
        const parts = [];
        if (geoData.city) parts.push(geoData.city);
        if (geoData.country?.name) parts.push(geoData.country.name);
        if (parts.length > 0) {
          location = parts.join(", ");
        }
      } catch {
        location = "unknown";
      }
    }

    const userAgent = req.headers.get("user-agent") || "";
    const device = detectDevice(userAgent);

    const payload = {
      timestamp_ec: timestampEc,
      event: body.event || "unknown",
      page: body.page || "",
      card_code: body.card_code || "",
      entered_code: body.entered_code || "",
      is_valid: body.is_valid ?? "",
      device: device,
      location: location,
      ip: ip,
      referrer: body.referrer || "",
      screen: body.screen || "",
      language: body.language || "",
      user_agent: userAgent,
    };

    const webhookUrl = process.env.VISITS_WEBHOOK_URL;
    
    if (webhookUrl) {
      try {
        const webhookResponse = await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          redirect: "follow",
        });
        
        if (!webhookResponse.ok) {
          console.error(`Webhook responded with status: ${webhookResponse.status}`);
        }
      } catch (webhookError) {
        console.error("Webhook error:", webhookError.message);
      }
    } else {
      console.error("VISITS_WEBHOOK_URL not configured");
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });

  } catch (err) {
    console.error("Track function error:", err.message);
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }
};

function getEcuadorTimestamp() {
  const now = new Date();
  const ecuadorOffset = -5 * 60;
  const utcTime = now.getTime() + (now.getTimezoneOffset() * 60000);
  const ecuadorTime = new Date(utcTime + (ecuadorOffset * 60000));
  
  const year = ecuadorTime.getFullYear();
  const month = String(ecuadorTime.getMonth() + 1).padStart(2, "0");
  const day = String(ecuadorTime.getDate()).padStart(2, "0");
  const hours = String(ecuadorTime.getHours()).padStart(2, "0");
  const minutes = String(ecuadorTime.getMinutes()).padStart(2, "0");
  const seconds = String(ecuadorTime.getSeconds()).padStart(2, "0");
  
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

function detectDevice(userAgent) {
  const ua = userAgent.toLowerCase();
  
  if (/tablet|ipad|playbook|silk/i.test(ua)) {
    return "Tablet";
  }
  
  if (/mobile|iphone|ipod|android.*mobile|windows phone|blackberry|bb10|opera mini|opera mobi|iemobile/i.test(ua)) {
    return "Móvil";
  }
  
  return "Escritorio";
}
