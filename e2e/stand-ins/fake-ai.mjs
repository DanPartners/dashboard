// A stand-in for an AI provider's chat API, in OpenAI's format, for local
// end-to-end runs only. Never a real provider, and no model runs here.
//
//   node e2e/stand-ins/fake-ai.mjs [port]      (default 9140)
//
// Point a debug build of the Dan cloud at it with
// DAN_AI_TEST_BASE_URL=http://127.0.0.1:9140 (a release build ignores that).
// It answers POST /v1/chat/completions from a short script, by what the
// owner wrote:
//
//   "<number> ... sold out"   calls set_sold_out for that number
//   "refund ..."              calls refund, which Dan refuses
//   a file attached, or "import"
//                             calls import_menu_draft: two dishes, one with
//                             no price and a low confidence
//   the Import button's prompt (Menu, Import a menu)
//                             calls import_menu_draft with a fuller menu: 81
//                             at a new price, a new squid dish with no price
//                             and molluscs, a curry in two sizes with an
//                             extra, and a set of 81 and the squid
//   anything else             a short answer, no tool
//
// After a tool has run, it answers in one line from the tool's result. A
// change Dan holds for the owner's Confirm (waiting_for_owner) is answered
// with "Tap Confirm", as Dan's instructions ask: never "Done".
//
//   GET /__last   the model id and the last 4 characters of the key of the
//                 last call, and the tools it was offered. Never the key.
import http from "node:http";

const port = Number(process.argv[2] ?? process.env.PORT ?? 9140);
let last = null;
let count = 0;

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((part) => (part && part.type === "text" ? part.text : "")).join("\n");
  return "";
}

function call(name, args) {
  count += 1;
  return { id: `call_${count}`, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function answer(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const system = textOf(messages.find((message) => message.role === "system")?.content);
  const final = messages[messages.length - 1] ?? {};
  if (system.includes("Reply with ok.")) return { content: "ok" };
  const importing = system.startsWith("You read menus for");
  if (final.role === "tool") {
    let result = {};
    try {
      result = JSON.parse(final.content);
    } catch {
      // Not JSON: say done.
    }
    if (result.error === "forbidden_action") return { content: "I can't do that from here. Refunds stay in the Dan dashboard." };
    if (result.error) return { content: `That did not work: ${result.message ?? result.error}` };
    if (result.status === "draft") return { content: "I saved the menu as a draft. Check it in Menu, add the missing price, then publish it." };
    if (result.status === "waiting_for_owner") return { content: `Tap Confirm to make this change: ${result.summary}` };
    if (result.status === "nothing_to_change") return { content: result.message ?? "Nothing to change." };
    return { content: "Done." };
  }
  const text = textOf(final.content);
  const attached = Array.isArray(final.content) && final.content.length > 1;
  if (importing && final.role === "user") {
    return {
      tool_calls: [
        call("import_menu_draft", {
          categories: [
            { nameEn: "Rice", nameZh: "飯", items: [{ number: 81, nameEn: "Egg fried rice", nameZh: "蛋炒飯", pricePence: 420, confidence: 0.95 }] },
            {
              nameEn: "Chef's specials",
              nameZh: "廚師推介",
              items: [
                { number: 300, nameEn: "Salt and pepper squid", nameZh: "椒鹽魷魚", pricePence: null, confidence: 0.5, allergens: ["molluscs"] },
                {
                  number: 301,
                  nameEn: "Chicken curry",
                  nameZh: "咖喱雞",
                  confidence: 0.9,
                  sizes: [
                    { nameEn: "Small", nameZh: "細", pricePence: 450 },
                    { nameEn: "Large", nameZh: "大", pricePence: 650 },
                  ],
                  extras: [{ nameEn: "Fried egg", nameZh: "煎蛋", pricePence: 100 }],
                },
                { number: 302, nameEn: "Squid set", nameZh: "魷魚套餐", pricePence: 990, confidence: 0.9, includes: [{ number: 81, qty: 1 }, { number: 300, qty: 1 }] },
              ],
            },
          ],
        }),
      ],
    };
  }
  if (attached || /import/i.test(text)) {
    return {
      tool_calls: [
        call("import_menu_draft", {
          sourceName: "menu file",
          categories: [
            {
              nameEn: "Noodles",
              nameZh: "麵",
              items: [
                { number: 31, nameEn: "House special noodles", nameZh: "招牌麵", pricePence: null, confidence: 0.42 },
                { number: 12, nameEn: "Salt and pepper wings", nameZh: "椒鹽雞翼", pricePence: 780, confidence: 0.93 },
              ],
            },
          ],
        }),
      ],
    };
  }
  if (/refund/i.test(text)) return { tool_calls: [call("refund", { orderId: "any" })] };
  const soldOut = text.match(/(\d+)[^\d]*sold out/i);
  if (soldOut) return { tool_calls: [call("set_sold_out", { number: Number(soldOut[1]), soldOut: true })] };
  return { content: "I can help with the menu, today's sales and sold out dishes." };
}

const server = http.createServer((request, response) => {
  const send = (status, value) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(value));
  };
  if (request.method === "GET" && request.url === "/__last") return send(200, last);
  if (request.method !== "POST" || request.url !== "/v1/chat/completions") return send(404, { error: { message: "Not here." } });
  const key = (request.headers.authorization ?? "").replace(/^Bearer /, "");
  if (!key) return send(401, { error: { message: "No key." } });
  let raw = "";
  request.on("data", (chunk) => (raw += chunk));
  request.on("end", () => {
    let body = {};
    try {
      body = JSON.parse(raw);
    } catch {
      return send(400, { error: { message: "Not JSON." } });
    }
    last = { model: body.model ?? null, keyLast4: key.slice(-4), tools: (body.tools ?? []).map((tool) => tool.function?.name) };
    const reply = answer(body);
    send(200, {
      id: `chatcmpl_${Date.now()}`,
      object: "chat.completion",
      model: body.model,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: reply.content ?? null, ...(reply.tool_calls ? { tool_calls: reply.tool_calls } : {}) },
          finish_reason: reply.tool_calls ? "tool_calls" : "stop",
        },
      ],
    });
  });
});

server.listen(port, "127.0.0.1", () => console.log(`fake AI provider on ${port}`));
