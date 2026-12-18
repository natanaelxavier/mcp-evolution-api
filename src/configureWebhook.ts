// Execute explicitamente, uma vez, após configurar as variáveis no Easypanel.
import { EvolutionApiService } from "./services/evolutionApiService.js";
const api = new EvolutionApiService();
async function configure() {
  if (process.env.MCP_CONVERSATION_MODE === "legacy") throw new Error("Ative MCP_CONVERSATION_MODE=restricted antes de configurar o webhook.");
  const raw = process.env.MCP_WEBHOOK_URL;
  const token = process.env.MCP_WEBHOOK_TOKEN;
  if (!raw || !token || token.length < 32 || token === process.env.MCP_AUTH_TOKEN) {
    throw new Error("Configure MCP_WEBHOOK_URL e MCP_WEBHOOK_TOKEN (exclusivo, mínimo 32 caracteres).");
  }
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.pathname !== "/webhooks/evolution" || url.username || url.password || url.search || url.hash) {
    throw new Error("MCP_WEBHOOK_URL deve ser uma URL HTTPS terminada em /webhooks/evolution, sem credenciais.");
  }
  const current = await api.getWebhook();
  if (current?.enabled && current?.url !== url.toString()) {
    throw new Error("Já existe webhook ativo nesta instância com outro destino. Revise manualmente antes de substituir.");
  }
  await api.setWebhook({
    enabled: true, url: url.toString(), byEvents: false, base64: false,
    headers: { Authorization: `Bearer ${token}` },
    events: ["MESSAGES_UPSERT", "SEND_MESSAGE", "MESSAGES_UPDATE", "MESSAGES_EDITED", "MESSAGES_DELETE", "SEND_MESSAGE_UPDATE"]
  });
  console.log("Webhook da instância configurado; nenhum token foi exibido.");
}
configure().catch(error => {
  console.error(error instanceof Error ? error.message : "Falha ao configurar webhook.");
  process.exitCode = 1;
});
