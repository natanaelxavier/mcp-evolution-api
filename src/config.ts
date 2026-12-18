import "dotenv/config";

export const config = {
  // Configuração da Evolution API
  evolutionApi: {
    baseUrl: (process.env.EVOLUTION_API_URL || "https://seu-servidor-evolution-api.com").trim().replace(/\/+$/, ""),
    apiKey: process.env.EVOLUTION_API_KEY || "sua-chave-api",
    instanceName: (process.env.EVOLUTION_API_INSTANCE || "instancia-padrao").trim()
  },
  // Configuração do servidor MCP
  mcp: {
    name: "Evolution API Server",
    version: "1.0.0"
  }
}; 