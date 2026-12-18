# MCP Server para Evolution API

Este projeto implementa um servidor MCP (Model Context Protocol) com ferramentas para a Evolution API v2. Os endpoints e payloads implementados pelo cliente foram revisados contra a [tag oficial 2.3.7](https://github.com/evolution-foundation/evolution-api/tree/2.3.7). As integrações opcionais dependem de habilitação e permissões no servidor Evolution API.

## Funcionalidades

O servidor expõe todas as categorias de funcionalidades da Evolution API:

### Gestão de Instâncias
- Verificação de status da API e instância
- Criação, exclusão e reinicialização de instâncias
- Gestão de presença
- Logout

### Envio de Mensagens
- Mensagens de texto
- Mensagens com mídia (imagens, documentos, vídeos, áudios)
- Stickers
- Localização
- Contatos
- Enquetes e listas
- Status

### Gestão de Chat
- Verificação de números WhatsApp
- Marcação de mensagens como lidas
- Arquivamento de conversas
- Exclusão de mensagens
- Gestão de presença no chat
- Busca de mensagens e contatos

### Perfil
- Busca e atualização de informações de perfil
- Atualização de foto de perfil
- Configuração de privacidade

### Grupos
- Criação e gestão de grupos
- Adição/remoção de participantes
- Configuração de mensagens efêmeras
- Convites de grupo

### Integrações Adicionais
- Typebot
- Chatwoot

## Requisitos

- Node.js 22+
- NPM ou Yarn
- Acesso a um servidor Evolution API v2

## Instalação

### Via NPM (localmente)

```bash
# Instalar localmente
git clone https://github.com/IntuitivePhella/mcp-evolution-api.git
cd mcp-evolution-api
npm ci
npm run build
```

### Via NPX (sem instalação)

```bash
# Executar diretamente via npx (quando publicado)
npx mcp-evolution-api
```

### Via Docker

```bash
# Construir a imagem
docker build -t mcp-evolution-api .

# Executar o container
docker run -p 3000:3000 --env-file .env mcp-evolution-api
```

## Configuração

Crie um arquivo `.env` na raiz do projeto com as seguintes variáveis:

```bash
# URL do servidor Evolution API
EVOLUTION_API_URL=https://seu-servidor-evolution-api.com

# Chave API da Evolution API
EVOLUTION_API_KEY=sua-chave-api

# Nome EXATO da instância no Manager (ex.: Pen), não o UUID nem o número
EVOLUTION_API_INSTANCE=instancia-padrao

# Transporte remoto autenticado
MCP_TRANSPORT=http
PORT=3000
# Gere um token exclusivo com: openssl rand -hex 32
MCP_AUTH_TOKEN=seu-token-de-pelo-menos-32-caracteres
```

## Execução

### Linha de comando

Para iniciar o servidor em modo de desenvolvimento:

```bash
npm run dev
```

Para compilar e executar em produção:

```bash
npm run build
npm start
```

### Docker

```bash
# Usando os scripts do npm
npm run docker:build
npm run docker:run
```

## Métodos de Conexão

Este servidor MCP suporta dois métodos de conexão:

### 1. STDIO (padrão fora do Docker)

Usado para clientes MCP locais. Defina `MCP_TRANSPORT=stdio` explicitamente caso seu arquivo .env configure HTTP.

### 2. Streamable HTTP (padrão no Docker)

O servidor remoto usa o endpoint `/mcp` com o cabeçalho `Authorization: Bearer <MCP_AUTH_TOKEN>`. O token é obrigatório (mínimo de 32 caracteres); ele é diferente da chave da Evolution API.

```bash
MCP_TRANSPORT=http
PORT=3000
MCP_AUTH_TOKEN=<token-gerado>
```

`GET /health` retorna o estado do processo sem expor dados ou credenciais. Configure HTTPS no proxy reverso. Por padrão, requisições com cabeçalho Origin são rejeitadas; autorize somente origens confiáveis via `MCP_ALLOWED_ORIGINS` (lista separada por vírgula), se necessário.

A variável antiga `ENABLE_WEBSOCKET=true` é aceita como alias de HTTP quando `MCP_TRANSPORT` não está definido; este servidor não implementa WebSocket.

### Deploy no Easypanel

1. Fonte: repositório GitHub, branch desejada, diretório raiz e build Dockerfile.
2. Defina as variáveis do arquivo .env.example no **ambiente de execução** do serviço (não são necessárias como argumentos de build).
3. Gere um token exclusivo para o MCP, configure a chave da Evolution API e o nome exato da instância.
4. Configure o domínio com HTTPS e a porta interna 3000.
5. Confira `https://seu-dominio/health` e conecte um cliente compatível a `https://seu-dominio/mcp` por Streamable HTTP, com autenticação Bearer.

O Docker compila o TypeScript durante a construção. Não publique credenciais no GitHub ou no URL. Restrinja a instância e os clientes autorizados: o MCP contém também ferramentas de administração e leitura de dados. Este deploy não implementa webhook de entrada, fila de mensagens ou conversas temporárias; também não garante que clientes MCP aceitem o transporte/autenticação.

## Integração com Ferramentas

### Claude Desktop

Adicione ao seu arquivo `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "evolution-api": {
      "command": "node",
      "args": [
        "/caminho/completo/para/mcp-evolution-api/dist/index.js"
      ],
      "env": {
        "MCP_TRANSPORT": "stdio",
        "EVOLUTION_API_URL": "https://seu-servidor-evolution-api.com",
        "EVOLUTION_API_KEY": "sua-chave-api",
        "EVOLUTION_API_INSTANCE": "sua-instancia"
      }
    }
  }
}
```

Veja um exemplo completo em [examples/claude_desktop_config.json](examples/claude_desktop_config.json).

### n8n

Para configurar no n8n, consulte o guia detalhado em [examples/n8n_config.md](examples/n8n_config.md).

## Ferramentas Disponíveis

O servidor MCP expõe as seguintes ferramentas que podem ser chamadas pelo cliente MCP:

### Informações Gerais
- `getApiStatus`: Verifica o status da Evolution API

### Gestão de Instâncias
- `getInstanceStatus`: Verifica o status da conexão do WhatsApp
- `setPresence`: Define o status de presença
- `logoutInstance`: Desconecta a instância
- `restartInstance`: Reinicia a instância

### Mensagens
- `sendTextMessage`: Envia uma mensagem de texto
- `sendMedia`: Envia mídia (imagem, documento, vídeo, áudio)
- `sendAudio`: Envia áudio/mensagem de voz
- `sendSticker`: Envia um sticker
- `sendLocation`: Envia uma localização
- `sendContact`: Envia um contato
- `sendPoll`: Envia uma enquete

### Controle de Chat
- `checkWhatsAppNumber`: Verifica se um número é do WhatsApp
- `markMessageAsRead`: Marca mensagem como lida (ID, remoteJid e fromMe)
- `archiveChat`: Arquiva/desarquiva um chat (shouldArchive: true/false)
- `deleteMessageForEveryone`: Exclui mensagem para todos (ID, remoteJid, fromMe e participant opcional)

### Perfil
- `updateProfileName`: Atualiza o nome do perfil
- `updateProfileStatus`: Atualiza o status do perfil

### Grupos
- `createGroup`: Cria um novo grupo
- `addGroupParticipants`: Adiciona participantes a um grupo

## Recursos Disponíveis

O servidor MCP disponibiliza os seguintes recursos:

- `contacts://list`: Lista todos os contatos disponíveis
- `chats://list`: Lista todas as conversas disponíveis
- `groups://list`: Lista todos os grupos disponíveis
- `profile://info`: Exibe informações do perfil
- `privacy://settings`: Exibe configurações de privacidade

## Exemplo de uso com Claude via MCP

```typescript
import { McpClient } from "@modelcontextprotocol/sdk/client/mcp.js";

// Conecte-se ao servidor MCP
const client = new McpClient();
await client.connect(mcpServerTransport);

// Verificar status da API
const status = await client.callTool("getApiStatus", {});
console.log(status.content[0].text);

// Enviar uma mensagem
const msgResult = await client.callTool("sendTextMessage", {
  number: "5511999999999",
  text: "Olá, esta é uma mensagem de teste!"
});
console.log(msgResult.content[0].text);

// Enviar uma mídia
const mediaResult = await client.callTool("sendMedia", {
  number: "5511999999999",
  url: "https://exemplo.com/imagem.jpg",
  caption: "Veja esta imagem!",
  mediaType: "image"
});
console.log(mediaResult.content[0].text);

// Carregar recursos
const groups = await client.loadResource("groups://list");
console.log(groups.contents[0].text);
```

## Compatibilidade e testes da Evolution API 2.3.7

- O nome da instância é o segmento de URL para as rotas da Evolution; não utilize o UUID exibido no URL do Manager.
- `getInstanceStatus` lê `instance.state` (por exemplo, open, close ou connecting).
- `sendTextMessage` chama POST /message/sendText/{instance} com number e text diretamente no JSON. O retorno indica aceitação da mensagem pela API e seu status, não confirma entrega ao WhatsApp.
- Chats e perfis usam /chat; grupos usam os parâmetros e métodos definidos na v2.3.7.
- Os testes de contrato verificam os métodos, caminhos, parâmetros e payloads do cliente a partir de respostas simuladas. Execute `npm ci && npm test`; não são enviadas mensagens reais.
- O MCP não recebe webhooks automaticamente, nem implementa autorização temporária por conversa. A leitura de mensagens no cliente interno utiliza filtros de JID e paginação, mas não está exposta como nova ferramenta MCP neste ajuste.

## Licença

MIT 