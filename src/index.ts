import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { config } from "./config.js";
import { EvolutionApiService } from "./services/evolutionApiService.js";
import * as http from "http";
import { createHash, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ConversationStore, normalizeNumber } from "./conversations/store.js";
import { createConversationServer } from "./conversations/tools.js";

// Inicializa o serviço da Evolution API
const evolutionService = new EvolutionApiService();

// Cria um servidor independente por transporte/requisição.
export function createMcpServer() {
const server = new McpServer({
  name: config.mcp.name,
  version: config.mcp.version
});

// ===== FERRAMENTAS PARA INFORMAÇÕES GERAIS =====

// Adiciona ferramenta para verificar o status da API
server.registerTool("getApiStatus",
  { inputSchema: {} },
  async () => {
    try {
      const apiInfo = await evolutionService.getApiInfo();
      return {
        content: [{ 
          type: "text", 
          text: `Evolution API v${apiInfo.version} está rodando. Status: ${apiInfo.status}` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao conectar à Evolution API: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// ===== FERRAMENTAS PARA GESTÃO DE INSTÂNCIAS =====

// Adiciona ferramenta para verificar status da instância
server.registerTool("getInstanceStatus",
  { inputSchema: {} },
  async () => {
    try {
      const status = await evolutionService.getInstanceStatus();
      return {
        content: [{ 
          type: "text", 
          text: `Status da instância ${status.instanceName}: ${status.state}`
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao verificar status da instância: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para definir presença
server.registerTool("setPresence",
  { inputSchema: {
    presence: z.enum(["available", "unavailable", "composing", "recording", "paused"])
      .describe("Status de presença para definir")
  } },
  async ({ presence }) => {
    try {
      await evolutionService.setPresence(presence);
      return {
        content: [{ 
          type: "text", 
          text: `Presença definida como "${presence}" com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao definir presença: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para logout da instância
server.registerTool("logoutInstance",
  { inputSchema: {} },
  async () => {
    try {
      await evolutionService.logout();
      return {
        content: [{ 
          type: "text", 
          text: "Instância desconectada com sucesso." 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao desconectar instância: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para reiniciar a instância
server.registerTool("restartInstance",
  { inputSchema: {} },
  async () => {
    try {
      await evolutionService.restartInstance();
      return {
        content: [{ 
          type: "text", 
          text: "Instância reiniciada com sucesso." 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao reiniciar instância: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// ===== FERRAMENTAS PARA MENSAGENS =====

// Adiciona ferramenta para enviar mensagem de texto
server.registerTool("sendTextMessage",
  { inputSchema: {
    number: z.string().min(1).describe("Número do destinatário no formato internacional (ex: 5511999999999)"),
    text: z.string().min(1).describe("Texto da mensagem a ser enviada"),
    options: z.object({
      delay: z.number().int().nonnegative().optional().describe("Atraso em milissegundos"),
      linkPreview: z.boolean().optional().describe("Mostrar prévia do link"),
      quotedMessageId: z.string().optional().describe("ID da mensagem a ser citada"),
      quotedText: z.string().optional().describe("Texto original da mensagem citada"),
      mentionedList: z.array(z.string()).min(1).optional().describe("Números a mencionar")
    }).optional().describe("Opções adicionais para o envio")
  } },
  async ({ number, text, options }) => {
    try {
      const result = await evolutionService.sendTextMessage({ number, text, options });
      return {
        content: [{ 
          type: "text", 
          text: `Mensagem aceita pela Evolution API. ID: ${result?.key?.id || "ID não disponível"}; status: ${result?.status || "não informado"}`
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao enviar mensagem: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para enviar mídia
server.registerTool("sendMedia",
  { inputSchema: {
    number: z.string().min(1).describe("Número do destinatário no formato internacional"),
    url: z.string().url().describe("URL da mídia a ser enviada"),
    caption: z.string().optional().describe("Legenda para a mídia"),
    fileName: z.string().optional().describe("Nome do arquivo"),
    mediaType: z.enum(["image", "document", "video", "audio"]).describe("Tipo de mídia")
  } },
  async ({ number, url, caption, fileName, mediaType }) => {
    try {
      const result = await evolutionService.sendMedia({
        number,
        media: {
          url,
          caption,
          fileName,
          mediaType
        }
      });
      return {
        content: [{ 
          type: "text", 
          text: `Mídia enviada com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao enviar mídia: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para enviar mensagem de áudio
server.registerTool("sendAudio",
  { inputSchema: {
    number: z.string().min(1).describe("Número do destinatário no formato internacional"),
    url: z.string().url().describe("URL do áudio a ser enviado"),
    ptt: z.boolean().optional().describe("Se é uma mensagem de voz (Push-to-talk)")
  } },
  async ({ number, url, ptt }) => {
    try {
      await evolutionService.sendAudio({
        number,
        audio: {
          url,
          ptt
        }
      });
      return {
        content: [{ 
          type: "text", 
          text: `Áudio enviado com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao enviar áudio: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para enviar sticker
server.registerTool("sendSticker",
  { inputSchema: {
    number: z.string().min(1).describe("Número do destinatário no formato internacional"),
    url: z.string().url().describe("URL do sticker a ser enviado")
  } },
  async ({ number, url }) => {
    try {
      await evolutionService.sendSticker({
        number,
        sticker: { url }
      });
      return {
        content: [{ 
          type: "text", 
          text: `Sticker enviado com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao enviar sticker: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para enviar localização
server.registerTool("sendLocation",
  { inputSchema: {
    number: z.string().min(1).describe("Número do destinatário no formato internacional"),
    lat: z.number().describe("Latitude"),
    lng: z.number().describe("Longitude"),
    title: z.string().optional().describe("Título da localização"),
    address: z.string().optional().describe("Endereço da localização")
  } },
  async ({ number, lat, lng, title, address }) => {
    try {
      await evolutionService.sendLocation({
        number,
        location: { lat, lng, title, address }
      });
      return {
        content: [{ 
          type: "text", 
          text: `Localização enviada com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao enviar localização: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para enviar contato
server.registerTool("sendContact",
  { inputSchema: {
    number: z.string().min(1).describe("Número do destinatário no formato internacional"),
    fullName: z.string().min(1).describe("Nome completo do contato"),
    wuid: z.string().min(1).describe("ID do WhatsApp do contato"),
    phoneNumber: z.string().min(1).describe("Número de telefone do contato")
  } },
  async ({ number, fullName, wuid, phoneNumber }) => {
    try {
      await evolutionService.sendContact({
        number,
        contact: { fullName, wuid, phoneNumber }
      });
      return {
        content: [{ 
          type: "text", 
          text: `Contato enviado com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao enviar contato: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para enviar enquete
server.registerTool("sendPoll",
  { inputSchema: {
    number: z.string().min(1).describe("Número do destinatário no formato internacional"),
    name: z.string().min(1).describe("Pergunta da enquete"),
    options: z.array(z.string()).min(2).max(10).refine(values => new Set(values).size === values.length, "As opções devem ser únicas").describe("Opções de resposta"),
    multipleChoice: z.boolean().optional().describe("Permite múltiplas escolhas")
  } },
  async ({ number, name, options, multipleChoice }) => {
    try {
      await evolutionService.sendPoll({
        number,
        poll: { name, options, multipleChoice }
      });
      return {
        content: [{ 
          type: "text", 
          text: `Enquete enviada com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao enviar enquete: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// ===== FERRAMENTAS PARA GESTÃO DE CHAT =====

// Adiciona ferramenta para verificar número de WhatsApp
server.registerTool("checkWhatsAppNumber",
  { inputSchema: {
    phone: z.string().min(1).describe("Número a ser verificado no formato internacional (ex: 5511999999999)")
  } },
  async ({ phone }) => {
    try {
      const result = await evolutionService.checkWhatsAppNumber({ phone });
      const record = result.numbers[0];
      if (!record) throw new Error("A Evolution API não retornou o resultado da consulta.");
      const isWhatsApp = record.exists;
      return {
        content: [{ 
          type: "text", 
          text: isWhatsApp 
            ? `O número ${phone} é um número de WhatsApp válido.` 
            : `O número ${phone} não é um número de WhatsApp válido.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao verificar número: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para marcar mensagem como lida
server.registerTool("markMessageAsRead",
  { inputSchema: {
    messageId: z.string().min(1).describe("ID da mensagem a ser marcada como lida"),
    remoteJid: z.string().min(1).describe("JID do chat de origem"),
    fromMe: z.boolean().default(false).describe("Se a mensagem foi enviada pelo próprio número")
  } },
  async ({ messageId, remoteJid, fromMe }) => {
    try {
      await evolutionService.markMessageAsRead({ id: messageId, remoteJid, fromMe });
      return {
        content: [{ 
          type: "text", 
          text: `Mensagem marcada como lida com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao marcar mensagem como lida: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para arquivar chat
server.registerTool("archiveChat",
  { inputSchema: {
    number: z.string().min(1).describe("Número no formato internacional"),
    shouldArchive: z.boolean().default(true).describe("True para arquivar, false para desarquivar")
  } },
  async ({ number, shouldArchive }) => {
    try {
      await evolutionService.archiveChat(number, shouldArchive);
      return {
        content: [{ 
          type: "text", 
          text: shouldArchive 
            ? `Chat arquivado com sucesso.` 
            : `Chat desarquivado com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao ${shouldArchive ? 'arquivar' : 'desarquivar'} chat: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para excluir mensagem para todos
server.registerTool("deleteMessageForEveryone",
  { inputSchema: {
    messageId: z.string().min(1).describe("ID da mensagem a ser excluída"),
    remoteJid: z.string().min(1).describe("JID do chat de origem"),
    fromMe: z.boolean().describe("Se a mensagem foi enviada pelo próprio número"),
    participant: z.string().optional().describe("JID do participante, quando aplicável")
  } },
  async ({ messageId, remoteJid, fromMe, participant }) => {
    try {
      await evolutionService.deleteMessageForEveryone({ id: messageId, remoteJid, fromMe, participant });
      return {
        content: [{ 
          type: "text", 
          text: `Mensagem excluída para todos com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao excluir mensagem: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// ===== FERRAMENTAS DE PERFIL =====

// Adiciona ferramenta para atualizar nome do perfil
server.registerTool("updateProfileName",
  { inputSchema: {
    name: z.string().min(1).describe("Novo nome para o perfil")
  } },
  async ({ name }) => {
    try {
      await evolutionService.updateProfileName(name);
      return {
        content: [{ 
          type: "text", 
          text: `Nome do perfil atualizado para "${name}" com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao atualizar nome do perfil: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para atualizar status do perfil
server.registerTool("updateProfileStatus",
  { inputSchema: {
    status: z.string().min(1).describe("Novo status para o perfil")
  } },
  async ({ status }) => {
    try {
      await evolutionService.updateProfileStatus(status);
      return {
        content: [{ 
          type: "text", 
          text: `Status do perfil atualizado para "${status}" com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao atualizar status do perfil: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// ===== FERRAMENTAS DE GRUPO =====

// Adiciona ferramenta para criar grupo
server.registerTool("createGroup",
  { inputSchema: {
    subject: z.string().min(1).describe("Nome do grupo"),
    participants: z.array(z.string()).min(1).describe("Lista de números de participantes"),
    description: z.string().optional().describe("Descrição do grupo")
  } },
  async ({ subject, participants, description }) => {
    try {
      const result = await evolutionService.createGroup({
        subject,
        participants,
        description
      });
      return {
        content: [{ 
          type: "text", 
          text: `Grupo "${subject}" criado com sucesso. ID: ${result.id}`
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao criar grupo: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// Adiciona ferramenta para adicionar participantes ao grupo
server.registerTool("addGroupParticipants",
  { inputSchema: {
    groupId: z.string().min(1).describe("ID do grupo"),
    participants: z.array(z.string()).min(1).describe("Lista de números de participantes")
  } },
  async ({ groupId, participants }) => {
    try {
      await evolutionService.updateGroupMembers({
        groupJid: groupId,
        action: "add",
        participants
      });
      return {
        content: [{ 
          type: "text", 
          text: `${participants.length} participante(s) adicionado(s) ao grupo com sucesso.` 
        }]
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ 
          type: "text", 
          text: `Erro ao adicionar participantes: ${(error as Error).message}` 
        }]
      };
    }
  }
);

// ===== RECURSOS PARA CONSULTAR INFORMAÇÕES =====

// Adiciona recurso para visualizar contatos
server.registerResource(
  "contacts",
  "contacts://list",
  {},
  async (uri) => {
    try {
      const contactsData = await evolutionService.fetchContacts();
      const contacts = contactsData?.data || [];
      
      return {
        contents: [{
          uri: uri.href,
          text: `Contatos disponíveis (${contacts.length}):\n${contacts
            .map((contact: any) => `- ${contact.pushName || contact.name || "Sem nome"}: ${(contact.remoteJid || contact.id || "").replace(/@(s\.whatsapp\.net|c\.us)$/, "")}`)
            .join("\n")}`
        }]
      };
    } catch (error) {
      return {
        contents: [{
          uri: uri.href,
          text: `Erro ao buscar contatos: ${(error as Error).message}`
        }]
      };
    }
  }
);

// Adiciona recurso para visualizar conversas
server.registerResource(
  "chats",
  "chats://list",
  {},
  async (uri) => {
    try {
      const chatsData = await evolutionService.fetchChats();
      const chats = chatsData?.data || [];
      
      return {
        contents: [{
          uri: uri.href,
          text: `Conversas disponíveis (${chats.length}):\n${chats
            .map((chat: any) => `- ${chat.pushName || chat.name || chat.remoteJid || chat.id || "Chat sem nome"}`)
            .join("\n")}`
        }]
      };
    } catch (error) {
      return {
        contents: [{
          uri: uri.href,
          text: `Erro ao buscar conversas: ${(error as Error).message}`
        }]
      };
    }
  }
);

// Adiciona recurso para visualizar grupos
server.registerResource(
  "groups",
  "groups://list",
  {},
  async (uri) => {
    try {
      const groupsData = await evolutionService.fetchAllGroups();
      const groups = groupsData?.data || [];
      
      return {
        contents: [{
          uri: uri.href,
          text: `Grupos disponíveis (${groups.length}):\n${groups
            .map((group: any) => `- ${group.subject || group.id || "Grupo sem nome"} (${group.size ?? group.participants?.length ?? 0} membros)`)
            .join("\n")}`
        }]
      };
    } catch (error) {
      return {
        contents: [{
          uri: uri.href,
          text: `Erro ao buscar grupos: ${(error as Error).message}`
        }]
      };
    }
  }
);

// Adiciona recurso para visualizar detalhes do perfil
server.registerResource(
  "profile",
  "profile://info",
  {},
  async (uri) => {
    try {
      const profile = await evolutionService.fetchProfile();
      
      return {
        contents: [{
          uri: uri.href,
          text: `Informações do perfil:\n- Nome: ${profile.name || "Não definido"}\n- Status: ${profile.status || "Não definido"}`
        }]
      };
    } catch (error) {
      return {
        contents: [{
          uri: uri.href,
          text: `Erro ao buscar informações do perfil: ${(error as Error).message}`
        }]
      };
    }
  }
);

// Adiciona recurso para visualizar configurações de privacidade
server.registerResource(
  "privacy",
  "privacy://settings",
  {},
  async (uri) => {
    try {
      const privacy = await evolutionService.fetchPrivacySettings();
      
      return {
        contents: [{
          uri: uri.href,
          text: `Configurações de privacidade:\n- Confirmações de leitura: ${privacy.readreceipts}\n- Perfil: ${privacy.profile}\n- Status: ${privacy.status}\n- Online: ${privacy.online}\n- Último visto: ${privacy.last}\n- Adição a grupos: ${privacy.groupadd}`
        }]
      };
    } catch (error) {
      return {
        contents: [{
          uri: uri.href,
          text: `Erro ao buscar configurações de privacidade: ${(error as Error).message}`
        }]
      };
    }
  }
);

  return server;
}

// Em STDIO, stdout é reservado ao protocolo JSON-RPC.
export async function startServer() {
  if (conversationMode() === "restricted") throw new Error("Modo restrito exige MCP_TRANSPORT=http para receber webhooks.");
  const server = createMcpServer();
  await server.connect(new StdioServerTransport());
  console.error("Servidor MCP STDIO iniciado.");
  return server;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest();
}

function conversationMode() {
  const mode = process.env.MCP_CONVERSATION_MODE || (process.env.MCP_WEBHOOK_TOKEN ? "restricted" : "legacy");
  if (mode !== "restricted" && mode !== "legacy") throw new Error("MCP_CONVERSATION_MODE deve ser restricted ou legacy.");
  return mode;
}

function integerEnv(name: string, fallback: number, min: number, max: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} deve estar entre ${min} e ${max}.`);
  return value;
}

async function handleEvolutionWebhook(req: http.IncomingMessage, res: http.ServerResponse, store: ConversationStore, expected: Buffer) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }
  if (!timingSafeEqual(expected, sha256(req.headers.authorization || ""))) {
    sendJson(res, 401, { error: "Unauthorized" });
    return;
  }
  const limit = 1024 * 1024;
  if (Number(req.headers["content-length"] || 0) > limit) {
    req.resume();
    sendJson(res, 413, { error: "Payload too large" });
    return;
  }
  let size = 0;
  const chunks: Buffer[] = [];
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) {
        sendJson(res, 413, { error: "Payload too large" });
        return;
      }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    let payload: unknown;
    try { payload = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { sendJson(res, 400, { error: "Invalid JSON" }); return; }
    store.ingest(payload, config.evolutionApi.instanceName);
    // Não informar se o número tem sessão ativa; eventos desconhecidos são descartados.
    sendJson(res, 200, { ok: true });
  } catch {
    if (!res.headersSent) sendJson(res, 500, { error: "Webhook processing failed" });
    else res.end();
  }
}

// Transporte remoto stateless: a Evolution API mantém o estado do WhatsApp.
export async function startHttpServer(port: number = 3000) {
  const token = process.env.MCP_AUTH_TOKEN;
  if (!token || token.length < 32) {
    throw new Error("Defina MCP_AUTH_TOKEN com pelo menos 32 caracteres para usar o MCP remoto.");
  }
  const expected = sha256(`Bearer ${token}`);
  const mode = conversationMode();
  let store: ConversationStore | undefined;
  let webhookExpected: Buffer | undefined;
  if (mode === "restricted") {
    const webhookToken = process.env.MCP_WEBHOOK_TOKEN;
    if (!webhookToken || webhookToken.length < 32 || webhookToken === token) {
      throw new Error("Defina MCP_WEBHOOK_TOKEN exclusivo, com pelo menos 32 caracteres, diferente de MCP_AUTH_TOKEN.");
    }
    const maxMinutes = integerEnv("MCP_MAX_SESSION_MINUTES", 120, 1, 1440);
    const maxActive = integerEnv("MCP_MAX_ACTIVE_CONVERSATIONS", 10, 1, 100);
    const allow = process.env.MCP_ALLOWED_NUMBERS?.split(",").map(value => value.trim()).filter(Boolean);
    store = new ConversationStore(resolve(process.env.MCP_DATA_DIR || "./data", "conversations.sqlite"), maxMinutes, maxActive,
      allow?.length ? new Set(allow.map(normalizeNumber)) : undefined);
    webhookExpected = sha256(`Bearer ${webhookToken}`);
  }
  const cleanup = store ? setInterval(() => {
    try { store?.cleanup(); } catch { console.error("Falha na limpeza de sessões expiradas."); }
  }, 30_000) : undefined;
  cleanup?.unref();
  const allowedOrigins = new Set(
    (process.env.MCP_ALLOWED_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean)
  );

  const httpServer = http.createServer(async (req, res) => {
    if (req.method === "GET" && (req.url === "/health" || req.url === "/")) {
      sendJson(res, 200, { status: "ok" });
      return;
    }
    if (req.url === "/webhooks/evolution" && store && webhookExpected) {
      await handleEvolutionWebhook(req, res, store, webhookExpected);
      return;
    }
    if (req.url !== "/mcp") {
      sendJson(res, 404, { error: "Not found" });
      return;
    }
    if (!timingSafeEqual(expected, sha256(req.headers.authorization || ""))) {
      res.setHeader("WWW-Authenticate", "Bearer");
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }
    if (req.headers.origin && !allowedOrigins.has(req.headers.origin)) {
      sendJson(res, 403, { error: "Origin not allowed" });
      return;
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      sendJson(res, 405, { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
      return;
    }

    const requestAbort = new AbortController();
    const server = store ? createConversationServer(store, evolutionService, requestAbort.signal) : createMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    });
    res.once("close", () => {
      requestAbort.abort();
      void server.close().catch(() => {});
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch {
      console.error("Falha ao processar a requisição MCP.");
      if (!res.headersSent) {
        sendJson(res, 500, { jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
      } else {
        res.end();
      }
    }
  });
  httpServer.once("close", () => {
    if (cleanup) clearInterval(cleanup);
    store?.close();
  });
  try {
    await new Promise<void>((resolveListen, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, "0.0.0.0", () => {
      httpServer.removeListener("error", reject);
      resolveListen();
    });
    });
  } catch (error) {
    if (cleanup) clearInterval(cleanup);
    store?.close();
    throw error;
  }
  console.error(`Modo de conversação: ${mode}`);
  console.error(`Servidor MCP HTTP iniciado na porta ${typeof httpServer.address() === "object" ? (httpServer.address() as import("node:net").AddressInfo).port : port}, endpoint /mcp.`);
  return httpServer;
}

export async function main() {
  const transport = process.env.MCP_TRANSPORT || (process.env.ENABLE_WEBSOCKET === "true" ? "http" : "stdio");
  if (transport === "http") {
    const port = Number(process.env.PORT || 3000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("PORT deve ser um número inteiro de 1 a 65535.");
    }
    if (!process.env.MCP_TRANSPORT && process.env.ENABLE_WEBSOCKET === "true") {
      console.error("ENABLE_WEBSOCKET está obsoleto; usando Streamable HTTP (/mcp).");
    }
    await startHttpServer(port);
  } else if (transport === "stdio") {
    await startServer();
  } else {
    throw new Error("MCP_TRANSPORT deve ser http ou stdio.");
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch(error => {
    console.error((error as Error).message);
    process.exitCode = 1;
  });
}
