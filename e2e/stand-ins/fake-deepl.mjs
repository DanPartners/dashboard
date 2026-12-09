// A stand-in for DeepL's translate API (DAN-137), for local end-to-end runs
// only. Never DeepL itself, and nothing is translated by a service here.
//
//   node e2e/stand-ins/fake-deepl.mjs [port]      (default 9150)
//
// Point the Dan cloud at it with DAN_DEEPL_API_KEY=fake-e2e and
// DAN_DEEPL_API_BASE=http://127.0.0.1:9150. It answers POST /v2/translate:
// the e2e shop's names in Japanese from a short list, and any other name, or
// any other language, as "[TARGET] name". A key other than "fake-e2e" is
// refused (403), as DeepL refuses a wrong key.
//
//   GET /__last   how many calls came, and the last one's languages and
//                 number of names. Never the key.
import http from "node:http";

const port = Number(process.argv[2] ?? 9150);

const JAPANESE = {
  Appetisers: "前菜",
  Beef: "牛肉",
  Rice: "ご飯",
  "Crispy aromatic duck (quarter)": "香ばしいダック（4分の1）",
  "Mini vegetable spring rolls": "ミニ野菜春巻き",
  "Prawn toast": "エビトースト",
  "Crispy chilli beef": "カリカリチリビーフ",
  "Boiled rice": "白ご飯",
  "Egg fried rice": "卵チャーハン",
};

let calls = 0;
let last = null;

const server = http.createServer((request, response) => {
  const send = (status, body) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  };
  if (request.method === "GET" && request.url === "/__last") return send(200, { calls, last });
  if (request.method !== "POST" || request.url !== "/v2/translate") return send(404, { message: "Not found" });
  let raw = "";
  request.on("data", (chunk) => {
    raw += chunk;
  });
  request.on("end", () => {
    if (request.headers.authorization !== "DeepL-Auth-Key fake-e2e") return send(403, { message: "Wrong key" });
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(400, { message: "Not JSON" });
    }
    const names = Array.isArray(body.text) ? body.text : [];
    const target = String(body.target_lang ?? "");
    calls += 1;
    last = { source: body.source_lang ?? null, target, names: names.length };
    const translations = names.map((name) => ({
      detected_source_language: body.source_lang ?? "EN",
      text: target === "JA" && JAPANESE[name] ? JAPANESE[name] : `[${target}] ${name}`,
    }));
    send(200, { translations });
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`fake DeepL on http://127.0.0.1:${port}`);
});
