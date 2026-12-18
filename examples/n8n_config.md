# Configuração do MCP Server para Evolution API no n8n

Este documento fornece instruções para configurar o MCP Server da Evolution API para uso com o n8n.

## Configuração via STDIO (Command Line)

1. No n8n, adicione um nó "MCP Client (STDIO)".
2. Configure os campos conforme abaixo:

### Para Windows:

**Command:**
```
powershell
```

**Arguments:**
```
/c cd C:\caminho\completo\para\mcp-evolution-api && node dist/index.js
```

**Environments:**
```
EVOLUTION_API_URL=https://seu-servidor-evolution-api.com
EVOLUTION_API_KEY=sua-chave-api
EVOLUTION_API_INSTANCE=sua-instancia
```

### Para Linux/Mac:

**Command:**
```
bash
```

**Arguments:**
```
-c "cd /caminho/completo/para/mcp-evolution-api && node dist/index.js"
```

**Environments:**
```
EVOLUTION_API_URL=https://seu-servidor-evolution-api.com
EVOLUTION_API_KEY=sua-chave-api
EVOLUTION_API_INSTANCE=sua-instancia
```

## Configuração via Streamable HTTP

Para usar n8n com o serviço remoto, inicie o servidor com `MCP_TRANSPORT=http`, `PORT=3000` e um `MCP_AUTH_TOKEN` exclusivo com pelo menos 32 caracteres.

Em um cliente com suporte a Streamable HTTP, use `https://seu-dominio/mcp` e o cabeçalho `Authorization: Bearer <MCP_AUTH_TOKEN>`. Não use uma URL WebSocket nem selecione SSE legado para esse endpoint.

## Solução de problemas

### Erro de conexão fechada

Se você encontrar o erro "Connection closed", verifique:

1. O servidor MCP está em execução?
2. Você configurou corretamente o caminho no n8n?
3. As variáveis de ambiente estão corretas?
4. Use Streamable HTTP se o cliente suportar esse transporte

### Problemas com Docker

Se estiver executando o n8n em Docker, certifique-se de:

1. Usar Streamable HTTP em vez de STDIO para a comunicação remota
2. Configurar as redes Docker para que o contêiner n8n possa acessar o servidor MCP

### Testando a conexão

Você pode testar a conexão listando as ferramentas disponíveis. Após configurar, clique em "List Available Tools" no nó MCP Client. 