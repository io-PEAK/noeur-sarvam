import assert from "node:assert";
import { handleRequest, type Env } from "../../worker-reset/src/index";

type BrevoMessage = {
  sender: { name: string; email: string };
  to: { email: string }[];
  replyTo?: { email: string };
  subject: string;
  textContent: string;
  htmlContent: string;
};

const sent: BrevoMessage[] = [];
const env: Env = {
  DB: {
    prepare: () => {
      throw new Error("Database should not be used by inbox routes.");
    },
    batch: async () => {
      throw new Error("Database should not be used by inbox routes.");
    },
  },
  BREVO_API_KEY: "test-key",
  MAIL_FROM_EMAIL: "noeur.help@outlook.com",
};
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  assert.equal(String(input), "https://api.brevo.com/v3/smtp/email");
  sent.push(JSON.parse(String(init?.body)) as BrevoMessage);
  return new Response(null, { status: 201 });
};

let ip = 0;
async function request(path: string, body: string): Promise<Response> {
  return handleRequest(
    new Request(`https://worker.test/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": `203.0.113.${++ip}`,
      },
      body,
    }),
    env,
  );
}

async function post(path: string, body: unknown): Promise<Response> {
  return request(path, JSON.stringify(body));
}

try {
  let response = await post("support", {
    topic: "Bug",
    note: 'Where: Logging\r\nWhat went wrong: <script>alert("x")</script>\nSteps: Reopen the app',
    from: "User@Example.com",
    diagnostics: {
      version: "1.2.0\nTopic: forged",
      os: "iOS 19",
      model: "iPhone 17 <img>",
    },
  });
  assert.equal(response.status, 200);
  let mail = sent.at(-1)!;
  assert.equal(mail.subject, "Noeur support · Bug");
  assert.deepEqual(mail.to, [{ email: "noeur.help@outlook.com" }]);
  assert.deepEqual(mail.replyTo, { email: "user@example.com" });
  assert.match(mail.textContent, /Topic: Bug/);
  assert.match(mail.textContent, /App version: 1\.2\.0 Topic: forged/);
  assert.doesNotMatch(mail.textContent, /\nTopic: forged/);
  assert.match(mail.textContent, /Operating system: iOS 19/);
  assert.match(mail.textContent, /Device: iPhone 17 <img>/);
  assert.match(mail.textContent, /What went wrong: <script>alert\("x"\)<\/script>/);
  assert.match(mail.htmlContent, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.match(mail.htmlContent, /Where: Logging<br>/);
  assert.match(mail.htmlContent, /Diagnostics/);
  assert.match(mail.htmlContent, /iPhone 17 &lt;img&gt;/);
  assert.doesNotMatch(mail.htmlContent, /<script|<img|@font-face/i);

  response = await post("support", { topic: "Account", note: "Please help" });
  assert.equal(response.status, 200);
  mail = sent.at(-1)!;
  assert.match(mail.textContent, /Diagnostics:\nNot shared/);
  assert.doesNotMatch(mail.textContent, /App version:/);

  const countBeforeInvalid = sent.length;
  response = await post("support", { topic: "<img>", note: "No" });
  assert.equal(response.status, 400);
  response = await post("support", {
    topic: "Bug",
    note: "No",
    from: "user@example.com\r\nBcc: attacker@example.com",
  });
  assert.equal(response.status, 400);
  response = await post("feedback", { stars: 5, chips: ["Logging", "Injected"], note: "" });
  assert.equal(response.status, 400);
  response = await post("feedback", { stars: "5", chips: [], note: "" });
  assert.equal(response.status, 400);
  assert.equal(sent.length, countBeforeInvalid);
  response = await request("feedback", "{");
  assert.equal(response.status, 400);

  response = await post("feedback", {
    stars: 5,
    chips: ["Logging", "AI"],
    note: "Works\nwell",
    from: "User@Example.com",
  });
  assert.equal(response.status, 200);
  mail = sent.at(-1)!;
  assert.equal(mail.subject, "Noeur feedback · 5/5");
  assert.deepEqual(mail.replyTo, { email: "user@example.com" });
  assert.match(mail.textContent, /Topics: Logging, AI/);
  assert.match(mail.textContent, /Works\nwell/);
  assert.match(mail.htmlContent, /Works<br>well/);

  const countBeforeOversize = sent.length;
  response = await post("support", { topic: "Bug", note: "x".repeat(9_000) });
  assert.equal(response.status, 413);
  assert.equal(sent.length, countBeforeOversize);
} finally {
  globalThis.fetch = originalFetch;
}
