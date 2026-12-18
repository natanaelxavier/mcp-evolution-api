import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const TOKEN = "test-token-not-a-real-secret-123456789";
const mock = http.createServer(async (req, res) => {
  assert.equal(req.headers.apikey, "fake-key");
  res.setHeader("content-type", "application/json");
  if (req.url === "/") {
    res.end(JSON.stringify({ version: "2.mock", status: "ok" }));
  } else if (req.url === "/instance/connectionState/mock-instance") {
    res.end(JSON.stringify({ instance: { instanceName: "mock-instance", state: "open" } }));
  } else if (req.url === "/message/sendText/mock-instance" && req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    assert.deepEqual(body, { number: "5500000000000", text: "Oi" });
    res.writeHead(201);
    res.end(JSON.stringify({ key: {id:"test-id"}, status:"PENDING" }));
  } else {
    res.writeHead(404);
    res.end(JSON.stringify({ error:"Not Found" }));
  }
});

await new Promise(resolve => mock.listen(0, "127.0.0.1", resolve));
const mockUrl = `http://127.0.0.1:${mock.address().port}`;
Object.assign(process.env, {
  EVOLUTION_API_URL: mockUrl,
  EVOLUTION_API_KEY: "fake-key",
  EVOLUTION_API_INSTANCE: "mock-instance",
});

const { startHttpServer } = await import("../dist/index.js");

test("MCP remoto rejeita acesso sem token e permite cliente autorizado", async () => {
  delete process.env.MCP_AUTH_TOKEN;
  await assert.rejects(startHttpServer(0), /MCP_AUTH_TOKEN/);
  process.env.MCP_AUTH_TOKEN = TOKEN;

  const server = await startHttpServer(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = new Client({ name: "smoke-test", version: "1.0.0" });
  try {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/mcp`, { method: "POST" })).status, 401);
    assert.equal((await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: "Bearer wrong-token" } })).status, 401);
    assert.equal((await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, Origin: "https://untrusted.example" } })).status, 403);

    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } }
    }));
    const { tools } = await client.listTools();
    assert.ok(tools.some(tool => tool.name === "sendTextMessage"));
    const result = await client.callTool({ name: "getApiStatus", arguments: {} });
    assert.match(result.content[0].text, /2\.mock/);
    const state = await client.callTool({ name: "getInstanceStatus", arguments: {} });
    assert.match(state.content[0].text, /mock-instance: open/);
    const send = await client.callTool({ name: "sendTextMessage", arguments: {number:"5500000000000",text:"Oi"} });
    assert.match(send.content[0].text, /test-id; status: PENDING/);
    const failure = await client.callTool({ name: "checkWhatsAppNumber", arguments: { phone:"5500000000000" } });
    assert.equal(failure.isError, true);
    assert.match(failure.content[0].text, /HTTP 404/);
  } finally {
    await client.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test("STDIO continua funcional sem corromper stdout", async () => {
  const client = new Client({ name: "smoke-stdio", version: "1.0.0" });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ["dist/index.js"],
      env: {
        ...process.env,
        MCP_TRANSPORT: "stdio",
        EVOLUTION_API_URL: mockUrl,
        EVOLUTION_API_KEY: "fake-key"
      },
      stderr: "pipe"
    }));
    const { tools } = await client.listTools();
    assert.ok(tools.some(tool => tool.name === "getApiStatus"));
    const result = await client.callTool({ name: "getApiStatus", arguments: {} });
    assert.match(result.content[0].text, /2\.mock/);
  } finally {
    await client.close();
  }
});

test.after(async () => {
  mock.closeAllConnections();
  await new Promise(resolve => mock.close(resolve));
});
