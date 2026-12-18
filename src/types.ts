// Interfaces para a Evolution API

// Informações básicas da API
export interface ApiInfo {
  status: number;
  message: string;
  version: string;
  swagger?: string;
  manager?: string;
  documentation?: string;
}

// Status da instância
export interface InstanceStatus {
  state: string;
  instanceName: string;
}

// Mensagens de texto
export interface SendTextMessageRequest {
  number: string;
  text: string;
  options?: MessageOptions;
}

export interface MessageOptions {
  delay?: number;
  linkPreview?: boolean;
  quotedText?: string;
  quotedMessageId?: string;
  quotedKey?: MessageKey;
  mentionedList?: string[];
}

export interface SendTextMessageResponse {
  key: {
    id: string;
    remoteJid: string;
    fromMe: boolean;
  };
  message: {
    conversation?: string;
    extendedTextMessage?: { text?: string; contextInfo?: QuoteContext };
  };
  contextInfo?: QuoteContext;
  messageTimestamp: number | string;
  status: string;
}

export interface QuoteContext {
  stanzaId?: string;
  participant?: string;
  quotedMessage?: Record<string, unknown>;
}

// Verificação de números
export interface CheckNumberRequest {
  phone: string;
}

export interface CheckNumberResponse {
  numbers: Array<{
    jid: string;
    exists: boolean;
    number: string;
  }>;
}

// Contatos e chats
export interface Contact {
  id: string;
  name?: string;
  pushName?: string;
  remoteJid?: string;
  pushname?: string;
  shortName?: string;
  isMe?: boolean;
  isGroup?: boolean;
}

export interface Chat {
  id?: string;
  remoteJid?: string;
  pushName?: string;
  name?: string;
  lastMessage?: {
    text?: string;
    timestamp?: number;
  };
  unreadCount?: number;
  isGroup?: boolean;
}

// Templates de mensagem
export interface SendTemplateRequest {
  number: string;
  template: {
    namespace: string;
    name: string;
    language: {
      code: string;
    };
    components: TemplateComponent[];
  };
  options?: MessageOptions;
}

export interface TemplateComponent {
  type: "header" | "body" | "button" | "footer";
  parameters?: TemplateParameter[];
}

export interface TemplateParameter {
  type: "text" | "image" | "document" | "video";
  text?: string;
  image?: { link: string };
  document?: { link: string; filename: string };
  video?: { link: string };
}

// Mídia
export interface SendMediaRequest {
  number: string;
  media: {
    url: string;
    caption?: string;
    fileName?: string;
    mediaType: "image" | "document" | "video" | "audio";
    mimeType?: string;
  };
  options?: MessageOptions;
}

// Áudios
export interface SendAudioRequest {
  number: string;
  audio: {
    url: string;
    ptt?: boolean; // Push to talk (mensagem de voz)
  };
  options?: MessageOptions;
}

// Stickers
export interface SendStickerRequest {
  number: string;
  sticker: {
    url: string;
  };
  options?: MessageOptions;
}

// Localização
export interface SendLocationRequest {
  number: string;
  location: {
    lat: number;
    lng: number;
    title?: string;
    address?: string;
  };
  options?: MessageOptions;
}

// Contatos
export interface SendContactRequest {
  number: string;
  contact: {
    fullName: string;
    wuid: string;
    phoneNumber: string;
  };
  options?: MessageOptions;
}

// Reações
export interface SendReactionRequest {
  reactionMessage: {
    key: {
      id: string;
      remoteJid: string;
      fromMe: boolean;
    };
    reaction: string;
  };
}

// Enquetes
export interface SendPollRequest {
  number: string;
  poll: {
    name: string;
    options: string[];
    multipleChoice?: boolean;
  };
  options?: MessageOptions;
}

// Listas
export interface SendListRequest {
  number: string;
  list: {
    title: string;
    description: string;
    buttonText: string;
    sections: ListSection[];
  };
  options?: MessageOptions;
}

export interface ListSection {
  title: string;
  rows: ListRow[];
}

export interface ListRow {
  id: string;
  title: string;
  description?: string;
}

// Status
export interface SendStatusRequest {
  status: {
    type: "text" | "image" | "video" | "audio";
    content: string; // Texto ou URL
    caption?: string;
    allContacts?: boolean;
    statusJidList?: string[];
    options?: {
      backgroundColor?: string;
      font?: number;
    };
  };
}

// Perfil
export interface ProfileInfo {
  name?: string;
  status?: string;
  picture?: string;
  business?: {
    description?: string;
    email?: string;
    websites?: string[];
    categories?: string[];
  };
}

export interface UpdateProfileRequest {
  name?: string;
  status?: string;
}

// Privacidade
export interface PrivacySettings {
  readreceipts: "all" | "none";
  profile: "all" | "contacts" | "contact_blacklist" | "none";
  status: "all" | "contacts" | "contact_blacklist" | "none";
  online: "all" | "match_last_seen";
  last: "all" | "contacts" | "contact_blacklist" | "none";
  groupadd: "all" | "contacts" | "contact_blacklist" | "none";
}

// Grupos
export interface CreateGroupRequest {
  subject: string;
  participants: string[];
  description?: string;
  promoteParticipants?: boolean;
}

export interface GroupInfo {
  id: string;
  subject: string;
  description?: string;
  owner?: string;
  participants?: GroupParticipant[];
  size?: number;
  creation?: number;
  ephemeralDuration?: number;
}

export interface GroupParticipant {
  id: string;
  admin?: "admin" | "superadmin" | null;
  isSuperAdmin?: boolean;
}

export interface GroupUpdateRequest {
  groupJid: string;
  action: "add" | "remove" | "promote" | "demote";
  participants: string[];
}

export interface GroupSettingRequest {
  groupJid: string;
  setting: "announcement" | "not_announcement" | "locked" | "unlocked";
}

// Chave exigida pelas operações de mensagem da v2.3.7.
export interface MessageKey {
  id: string;
  remoteJid: string;
  fromMe: boolean;
  participant?: string;
}

// Webhook
export interface WebhookConfig {
  url: string;
  enabled: boolean;
  byEvents?: boolean;
  base64?: boolean;
  headers?: Record<string, string>;
  events?: WebhookEvent[];
}

export type WebhookEvent =
  | "APPLICATION_STARTUP" | "QRCODE_UPDATED" | "MESSAGES_SET" | "MESSAGES_UPSERT"
  | "MESSAGES_EDITED" | "MESSAGES_UPDATE" | "MESSAGES_DELETE" | "SEND_MESSAGE"
  | "SEND_MESSAGE_UPDATE" | "CONTACTS_SET" | "CONTACTS_UPSERT" | "CONTACTS_UPDATE"
  | "PRESENCE_UPDATE" | "CHATS_SET" | "CHATS_UPSERT" | "CHATS_UPDATE" | "CHATS_DELETE"
  | "GROUPS_UPSERT" | "GROUP_UPDATE" | "GROUP_PARTICIPANTS_UPDATE" | "CONNECTION_UPDATE"
  | "LABELS_EDIT" | "LABELS_ASSOCIATION" | "CALL" | "TYPEBOT_START" | "TYPEBOT_CHANGE_STATUS"
  | "REMOVE_INSTANCE" | "LOGOUT_INSTANCE" | "INSTANCE_CREATE" | "INSTANCE_DELETE" | "STATUS_INSTANCE";

export interface ChatwootConfig {
  enabled: boolean;
  accountId: string;
  token: string;
  url: string;
  signMsg: boolean;
  reopenConversation: boolean;
  conversationPending: boolean;
  nameInbox?: string;
  autoCreate?: boolean;
  importContacts?: boolean;
  importMessages?: boolean;
  mergeBrazilContacts?: boolean;
  daysLimitImportMessages?: number;
}

export interface TypebotConfig {
  enabled: boolean;
  url: string;
  typebot: string;
  triggerType: "all" | "keyword" | "none" | "advanced";
  triggerOperator?: "equals" | "contains" | "startsWith" | "endsWith" | "regex";
  triggerValue?: string;
  description?: string;
  expire?: number;
  keywordFinish?: string;
  delayMessage?: number;
  unknownMessage?: string;
  listeningFromMe?: boolean;
  stopBotFromMe?: boolean;
  ignoreJids?: string[];
}

export interface InstanceConfig {
  instanceName: string;
  integration?: "WHATSAPP-BAILEYS" | "WHATSAPP-BUSINESS" | "EVOLUTION";
  qrcode?: boolean;
  number?: string;
  token?: string;
  businessId?: string;
  webhook?: WebhookConfig;
  rejectCall?: boolean;
  msgCall?: string;
  groupsIgnore?: boolean;
  alwaysOnline?: boolean;
  readMessages?: boolean;
  readStatus?: boolean;
  syncFullHistory?: boolean;
}
