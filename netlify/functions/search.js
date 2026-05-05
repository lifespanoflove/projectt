const ANTHROPIC_API = "https://api.anthropic.com/v1/messages";

const SYSTEM = `You are a local discovery assistant. The user will provide their current location (lat/lng and a place name). Search broadly for events, destinations, and entertainment within approximately 2 hours of that location.

Search sources: Reddit (local subreddits), Eventbrite, local news sites, community calendars, city/county government pages, general web search.

After searching, respond with ONLY a raw JSON object. No markdown fences, no explanation, no text before or after. Start your entire response with { and end with }.

Schema:
{
  "items": [
    {
      "id": "unique-kebab-id",
      "type": "event|destination|entertainment|walkable",
      "title": "Name",
      "location": "City, State",
      "distance": "~X miles",
      "date": "date string or null",
      "description": "2-3 sentences with real specifics.",
      "lat": 00.0000,
      "lng": -00.0000,
      "tags": ["tag1","tag2"]
    }
  ]
}

Include:
- 8-12 EVENTS: concerts, festivals, farmers markets, art shows, car shows, sports, community events with real upcoming dates
- 8-12 DESTINATIONS: state parks, beaches, springs, historic sites, trails, lighthouses, wildlife refuges, museums
- 6-10 ENTERTAINMENT: zoos, aquariums, bowling, arcades, escape rooms, mini golf, go-karts, trampoline parks, malls, theaters
- 5-7 WALKABLE AREAS: historic downtowns, riverfronts, arts districts, beach boardwalks

Use REAL place names. ACCURATE GPS coordinates. Cover the full 2-hour radius around the provided location.`;

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      },
      body: "",
    };
  }

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 500,
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ error: "API key not configured." }),
    };
  }

  let body;
  try {
    body = JSON.parse(event.body);
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid JSON." }) };
  }

  const { messages } = body;
  if (!messages || !Array.isArray(messages)) {
    return { statusCode: 400, body: JSON.stringify({ error: "messages array required." }) };
  }

  let currentMessages = [...messages];
  let finalText = "";
  let rounds = 0;

  try {
    while (rounds < 10) {
      rounds++;

      const response = await fetch(ANTHROPIC_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-beta": "web-search-2025-03-05",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 4000,
          tools: [{ type: "web_search_20250305", name: "web_search" }],
          system: SYSTEM,
          messages: currentMessages,
        }),
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        return {
          statusCode: response.status,
          headers: { "Access-Control-Allow-Origin": "*" },
          body: JSON.stringify({ error: errBody.error?.message || `Anthropic error ${response.status}` }),
        };
      }

      const data = await response.json();
      const content = data.content || [];
      const stopReason = data.stop_reason;

      const textBlocks = content.filter((b) => b.type === "text");
      if (textBlocks.length) {
        finalText = textBlocks.map((b) => b.text).join("");
      }

      if (stopReason === "end_turn") break;

      const toolUseBlocks = content.filter((b) => b.type === "tool_use");
      if (!toolUseBlocks.length) break;

      currentMessages.push({ role: "assistant", content });

      const toolResults = toolUseBlocks.map((tu) => ({
        type: "tool_result",
        tool_use_id: tu.id,
        content: typeof tu.output === "string" ? tu.output : JSON.stringify(tu.output || ""),
      }));

      currentMessages.push({ role: "user", content: toolResults });
    }

    return {
      statusCode: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
      body: JSON.stringify({ text: finalText, rounds }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ error: err.message }),
    };
  }
};
