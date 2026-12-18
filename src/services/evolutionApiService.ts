// Contrato conferido na tag 2.3.7 do evolution-foundation/evolution-api.
import axios, { type AxiosRequestConfig } from "axios";
import { config } from "../config.js";
import type {
  ApiInfo, InstanceStatus, InstanceConfig, WebhookConfig, MessageOptions,
  SendTextMessageRequest, SendTextMessageResponse, SendTemplateRequest,
  SendStatusRequest, SendMediaRequest, SendAudioRequest, SendStickerRequest,
  SendLocationRequest, SendContactRequest, SendReactionRequest, SendPollRequest,
  SendListRequest, CheckNumberRequest, CheckNumberResponse, Contact, Chat,
  MessageKey, ProfileInfo, PrivacySettings, CreateGroupRequest, GroupInfo,
  GroupUpdateRequest, GroupSettingRequest, TypebotConfig, ChatwootConfig,
} from "../types.js";

const apiClient = axios.create({
  baseURL: config.evolutionApi.baseUrl,
  headers: { "Content-Type": "application/json", apikey: config.evolutionApi.apiKey },
  timeout: 30_000,
  maxContentLength: 12 * 1024 * 1024,
  // Não siga redirecionamentos para outro host com credenciais.
  maxRedirects: 0,
});

function messageOptions(options?: MessageOptions) {
  return {
    delay: options?.delay,
    linkPreview: options?.linkPreview,
    mentioned: options?.mentionedList,
    ...(options?.quotedMessageId ? {
      quoted: {
        key: options.quotedKey ?? { id: options.quotedMessageId },
        // Um ID isolado requer que a Evolution busque a mensagem original.
        // Baileys precisa da chave completa quando o conteúdo é enviado inline.
        ...(options.quotedKey && options.quotedText !== undefined ? { message: { conversation: options.quotedText } } : {})
      }
    } : {})
  };
}

function jid(number: string) {
  return number.includes("@") ? number : `${number}@s.whatsapp.net`;
}

function groupJid(id: string) {
  return id.endsWith("@g.us") ? id : `${id}@g.us`;
}

function collection<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === "object" && "data" in data && Array.isArray(data.data)) return data.data as T[];
  throw new Error("Resposta inesperada da Evolution API: lista não encontrada.");
}

export class EvolutionApiService {
  private readonly instanceName: string;

  constructor(instanceName: string = config.evolutionApi.instanceName) {
    this.instanceName = instanceName.trim();
    if (!this.instanceName) throw new Error("Configure EVOLUTION_API_INSTANCE com o nome da instância.");
  }

  private route(resource: string, action: string) {
    return `/${resource}/${action}/${encodeURIComponent(this.instanceName)}`;
  }

  private async request<T = any>(method: string, path: string, data?: unknown, params?: AxiosRequestConfig["params"]): Promise<T> {
    try {
      const response = await apiClient.request<T>({ method, url: path, data, params });
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const code = error.response?.status;
        // Não exponha headers, payloads ou credenciais em erros.
        const detail = code === 404 ? " Confira o nome da instância (não o UUID), a URL e a rota da Evolution API." :
          code === 401 || code === 403 ? " Confira a chave e a permissão da instância." :
          code === 400 ? " A Evolution API rejeitou os parâmetros ou o estado da operação." : "";
        throw new Error(`Evolution API: ${method} ${path} — ${code ? `HTTP ${code}` : "falha de conexão"}.${detail}`);
      }
      throw error;
    }
  }

  // Instâncias e configuração
  getApiInfo() { return this.request<ApiInfo>("GET", "/"); }

  async getInstanceStatus(): Promise<InstanceStatus> {
    const data = await this.request<{ instance?: { instanceName?: string; state?: string }; state?: string }>(
      "GET", this.route("instance", "connectionState"));
    const state = data.instance?.state ?? data.state;
    if (!state) throw new Error("A Evolution API não retornou o estado da instância. Confira o nome e a conexão.");
    return { state, instanceName: data.instance?.instanceName ?? this.instanceName };
  }

  createInstance(instanceName: string, settings?: Omit<InstanceConfig, "instanceName">) {
    return this.request("POST", "/instance/create", { integration: "WHATSAPP-BAILEYS", ...settings, instanceName });
  }
  deleteInstance() { return this.request("DELETE", this.route("instance", "delete")); }
  restartInstance() { return this.request("POST", this.route("instance", "restart")); }
  setPresence(presence: "available" | "unavailable" | "composing" | "recording" | "paused") {
    return this.request("POST", this.route("instance", "setPresence"), { presence });
  }
  logout() { return this.request("DELETE", this.route("instance", "logout")); }
  setWebhook(webhook: WebhookConfig) { return this.request("POST", this.route("webhook", "set"), { webhook }); }
  getWebhook() { return this.request("GET", this.route("webhook", "find")); }
  setSettings(settings: {
    rejectCall: boolean; groupsIgnore: boolean; alwaysOnline: boolean; readMessages: boolean;
    readStatus: boolean; syncFullHistory: boolean; msgCall?: string; wavoipToken?: string;
  }) { return this.request("POST", this.route("settings", "set"), settings); }
  getSettings() { return this.request("GET", this.route("settings", "find")); }

  // Mensagens: payloads v2.3.7 são planos; não use textMessage/options aninhados.
  sendTextMessage({ number, text, options }: SendTextMessageRequest) {
    return this.request<SendTextMessageResponse>("POST", this.route("message", "sendText"), { number, text, ...messageOptions(options) });
  }
  sendTemplate({ number, template, options }: SendTemplateRequest) {
    return this.request("POST", this.route("message", "sendTemplate"), {
      number, name: template.name, language: template.language.code, components: template.components,
      ...messageOptions(options),
    });
  }
  sendStatus({ status }: SendStatusRequest) {
    if (!status.allContacts && !status.statusJidList?.length) throw new Error("Informe explicitamente os destinatários do status.");
    return this.request("POST", this.route("message", "sendStatus"), {
      type: status.type, content: status.content, caption: status.caption,
      allContacts: status.allContacts ?? false, statusJidList: status.statusJidList,
      ...status.options,
    });
  }
  sendMedia({ number, media, options }: SendMediaRequest) {
    return this.request("POST", this.route("message", "sendMedia"), {
      number, media: media.url, mediatype: media.mediaType, mimetype: media.mimeType,
      caption: media.caption, fileName: media.fileName, ...messageOptions(options),
    });
  }
  sendAudio({ number, audio, options }: SendAudioRequest) {
    if (audio.ptt === false) return this.sendMedia({ number, media: { url: audio.url, mediaType: "audio" }, options });
    return this.request("POST", this.route("message", "sendWhatsAppAudio"), { number, audio: audio.url, ...messageOptions(options) });
  }
  sendSticker({ number, sticker, options }: SendStickerRequest) {
    return this.request("POST", this.route("message", "sendSticker"), { number, sticker: sticker.url, ...messageOptions(options) });
  }
  sendLocation({ number, location, options }: SendLocationRequest) {
    return this.request("POST", this.route("message", "sendLocation"), {
      number, latitude: location.lat, longitude: location.lng, name: location.title ?? "", address: location.address ?? "",
      ...messageOptions(options),
    });
  }
  sendContact({ number, contact, options }: SendContactRequest) {
    return this.request("POST", this.route("message", "sendContact"), { number, contact: [contact], ...messageOptions(options) });
  }
  sendReaction({ reactionMessage }: SendReactionRequest) {
    return this.request("POST", this.route("message", "sendReaction"), reactionMessage);
  }
  sendPoll({ number, poll, options }: SendPollRequest) {
    return this.request("POST", this.route("message", "sendPoll"), {
      number, name: poll.name, values: poll.options, selectableCount: poll.multipleChoice ? poll.options.length : 1,
      ...messageOptions(options),
    });
  }
  sendList({ number, list, options }: SendListRequest) {
    return this.request("POST", this.route("message", "sendList"), {
      number, title: list.title, description: list.description, buttonText: list.buttonText,
      sections: list.sections.map(section => ({
        title: section.title, rows: section.rows.map(({ id, ...row }) => ({ ...row, rowId: id })),
      })),
      ...messageOptions(options),
    });
  }

  // Chat
  async checkWhatsAppNumber({ phone }: CheckNumberRequest): Promise<CheckNumberResponse> {
    const result = await this.request("POST", this.route("chat", "whatsappNumbers"), { numbers: [phone] });
    return { numbers: collection(result) };
  }
  markMessageAsRead(key: MessageKey) {
    return this.request("POST", this.route("chat", "markMessageAsRead"), { readMessages: [key] });
  }
  archiveChat(number: string, archive = true) {
    return this.request("POST", this.route("chat", "archiveChat"), { chat: jid(number), archive });
  }
  updateBlockStatus(number: string, status: "block" | "unblock") {
    return this.request<{ block?: string }>("POST", this.route("chat", "updateBlockStatus"), { number, status });
  }
  markChatUnread(key: MessageKey, messageTimestamp?: number) {
    return this.request("POST", this.route("chat", "markChatUnread"), { lastMessage: { key, messageTimestamp } });
  }
  getMedia(key: MessageKey) {
    return this.request<{ base64?: string; mimetype?: string; fileName?: string }>("POST", this.route("chat", "getBase64FromMediaMessage"), {
      message: { key }, convertToMp4: false,
    });
  }
  deleteMessageForEveryone(key: MessageKey & { participant?: string }) {
    return this.request("DELETE", this.route("chat", "deleteMessageForEveryone"), key);
  }
  sendPresence(presence: string, chatJid: string, delay = 0) {
    return this.request("POST", this.route("chat", "sendPresence"), { number: chatJid, presence, delay });
  }
  fetchProfilePictureUrl(number: string) {
    return this.request("POST", this.route("chat", "fetchProfilePictureUrl"), { number });
  }
  async fetchContacts(): Promise<{ data: Contact[] }> {
    return { data: collection(await this.request("POST", this.route("chat", "findContacts"), {})) };
  }
  // A busca da v2.3.7 usa where.key.remoteJid/id, com paginação. Não pesquisa texto livre.
  findMessages(remoteJid: string, offset = 50, page = 1, messageId?: string) {
    return this.request("POST", this.route("chat", "findMessages"), {
      where: { key: { remoteJid: jid(remoteJid), id: messageId } }, offset, page,
    });
  }
  findStatusMessages() {
    return this.request("POST", this.route("chat", "findStatusMessage"), {});
  }
  updateMessage(key: MessageKey, text: string) {
    return this.request("POST", this.route("chat", "updateMessage"), { number: key.remoteJid, key, text });
  }
  async fetchChats(): Promise<{ data: Chat[] }> {
    return { data: collection(await this.request("POST", this.route("chat", "findChats"), {})) };
  }

  // Perfil e privacidade pertencem a /chat, não /profile.
  fetchBusinessProfile(number: string) { return this.request("POST", this.route("chat", "fetchBusinessProfile"), { number }); }
  fetchProfile(number?: string) { return this.request<ProfileInfo>("POST", this.route("chat", "fetchProfile"), { number }); }
  updateProfileName(name: string) { return this.request("POST", this.route("chat", "updateProfileName"), { name }); }
  updateProfileStatus(status: string) { return this.request("POST", this.route("chat", "updateProfileStatus"), { status }); }
  updateProfilePicture(url: string) { return this.request("POST", this.route("chat", "updateProfilePicture"), { picture: url }); }
  removeProfilePicture() { return this.request("DELETE", this.route("chat", "removeProfilePicture")); }
  fetchPrivacySettings() { return this.request<PrivacySettings>("GET", this.route("chat", "fetchPrivacySettings")); }
  updatePrivacySettings(settings: PrivacySettings) {
    return this.request("POST", this.route("chat", "updatePrivacySettings"), settings);
  }

  // Grupos
  createGroup(data: CreateGroupRequest) { return this.request<GroupInfo>("POST", this.route("group", "create"), data); }
  updateGroupPicture(groupId: string, url: string) {
    return this.request("POST", this.route("group", "updateGroupPicture"), { groupJid: groupJid(groupId), image: url });
  }
  updateGroupSubject(groupId: string, subject: string) {
    return this.request("POST", this.route("group", "updateGroupSubject"), { groupJid: groupJid(groupId), subject });
  }
  updateGroupDescription(groupId: string, description: string) {
    return this.request("POST", this.route("group", "updateGroupDescription"), { groupJid: groupJid(groupId), description });
  }
  fetchInviteCode(groupId: string) {
    return this.request("GET", this.route("group", "inviteCode"), undefined, { groupJid: groupJid(groupId) });
  }
  acceptInviteCode(code: string) {
    return this.request("GET", this.route("group", "acceptInviteCode"), undefined, { inviteCode: code });
  }
  revokeInviteCode(groupId: string) {
    return this.request("POST", this.route("group", "revokeInviteCode"), { groupJid: groupJid(groupId) });
  }
  sendGroupInvite(groupId: string, numbers: string[], description: string) {
    return this.request("POST", this.route("group", "sendInvite"), { groupJid: groupJid(groupId), numbers, description });
  }
  findGroupByInviteCode(code: string) {
    return this.request("GET", this.route("group", "inviteInfo"), undefined, { inviteCode: code });
  }
  findGroupByJid(groupId: string) {
    return this.request<GroupInfo>("GET", this.route("group", "findGroupInfos"), undefined, { groupJid: groupJid(groupId) });
  }
  async fetchAllGroups(getParticipants = false): Promise<{ data: GroupInfo[] }> {
    return { data: collection(await this.request("GET", this.route("group", "fetchAllGroups"),
      undefined, { getParticipants: String(getParticipants) })) };
  }
  findGroupMembers(groupId: string) {
    return this.request("GET", this.route("group", "participants"), undefined, { groupJid: groupJid(groupId) });
  }
  updateGroupMembers(data: GroupUpdateRequest) {
    return this.request("POST", this.route("group", "updateParticipant"), { ...data, groupJid: groupJid(data.groupJid) });
  }
  updateGroupSetting(data: GroupSettingRequest) {
    return this.request("POST", this.route("group", "updateSetting"), { groupJid: groupJid(data.groupJid), action: data.setting });
  }
  toggleEphemeral(groupId: string, expiration: 0 | 86400 | 604800 | 7776000) {
    return this.request("POST", this.route("group", "toggleEphemeral"), { groupJid: groupJid(groupId), expiration });
  }
  leaveGroup(groupId: string) {
    return this.request("DELETE", this.route("group", "leaveGroup"), undefined, { groupJid: groupJid(groupId) });
  }

  // Integrações (dependem de habilitação na Evolution API).
  setTypebot(data: TypebotConfig) { return this.request("POST", this.route("typebot", "create"), data); }
  startTypebot(remoteJid: string, url: string, typebot: string) {
    return this.request("POST", this.route("typebot", "start"), { remoteJid: jid(remoteJid), url, typebot });
  }
  findTypebot() { return this.request<TypebotConfig[]>("GET", this.route("typebot", "find")); }
  changeTypebotStatus(remoteJid: string, status: "opened" | "closed" | "paused" | "delete") {
    return this.request("POST", this.route("typebot", "changeStatus"), { remoteJid: jid(remoteJid), status });
  }
  setChatwoot(data: ChatwootConfig) { return this.request("POST", this.route("chatwoot", "set"), data); }
  findChatwoot() { return this.request<ChatwootConfig>("GET", this.route("chatwoot", "find")); }
}
